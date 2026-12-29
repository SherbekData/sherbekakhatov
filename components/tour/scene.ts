import { loadImage, loadMesh } from './assets';
import { clamp, distance, dot, invert, lerp, lookAt, multiply, normalize, perspective, subtract, type Vec3 } from './math';
import { shaders, type ShaderName } from './shaders';
import data from './stations.json';

// Manzara qanday ishlaydi: mehmonxona va atrofining 3D shakli bor (mesh.json), ustiga haqiqiy dron
// suratlari proyektor kabi tushiriladi. Dron turgan har bir joy "stansiya": kamera o'sha yerda
// to'xtaganda ekranda suratning o'zi turadi, stansiyalar orasida esa 3D shakl ustida uchadi.
// Qishki surat "hotel" stansiyasidan olingan suratga nuqtama-nuqta mos, shuning uchun qish faqat o'sha yerda.
//
// O'lchov birligi metr: x sharqqa, y shimolga, z yuqoriga; nol nuqta mehmonxona hovlisida.

const FILES = '/tour/v3/scene/';
export type StationId = keyof typeof data.stations;
export const WINTER_STATION: StationId = 'hotel';
const WINTER_WIDTH = 1920;

/** Trafik tejalsa yoki internet sekin bo'lsa: yengil suratlar, o'zi uchish yo'q */
export const isSavingData = () => {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
  return Boolean(connection?.saveData) || /2g|3g/.test(connection?.effectiveType ?? '');
};

/** Kamera nishon nuqtasi atrofida turadi: qaysi tomonda, qancha balandda va uzoqda */
export type View = {
  azimuth: number;
  elevation: number;
  distance: number;
  target: Vec3;
  /** Vertikal ko'rish burchagi, radian */
  fov: number;
  /** Tasvirning ekrandagi siljishi (chapga, pastga), yarim ekran ulushida */
  shiftX: number;
  shiftY: number;
};

export type SceneHooks = {
  /** Birinchi ko'rinadigan stansiya: surati boshqalardan oldin so'raladi */
  first: StationId;
  signal: AbortSignal;
  onProgress: (part: number) => void;
  /** Har kadr boshida, o'tgan soniyalar bilan */
  onTick: (seconds: number) => void;
  /** Har kadr chizilgach */
  onDraw: () => void;
  /** Odam ekranni ushlab turibdi */
  isHeld: () => boolean;
};

export type Scene = Awaited<ReturnType<typeof createScene>>;

type Tile = { texture: WebGLTexture | null; opacity: number; usedAt: number };
type Station = {
  id: StationId;
  position: Vec3;
  right: Vec3;
  down: Vec3;
  forward: Vec3;
  /** Fokus masofasi va bo'yi, suratning eniga nisbatan */
  focal: number;
  aspect: number;
  /** Yerdan yaqin olingan surat: tozalangan nusxasi yo'q, uzoq tepaliklarga tushirilmaydi */
  close: boolean;
  tileGrid: { width: number; height: number; columns: number; rows: number; padding: number };
  matrix: Float32Array;

  /** 3D ustiga tushadigan surat (daraxtlari olib tashlangan) va stansiyadan ko'ringan chuqurlik */
  surface: WebGLTexture | null;
  depth: WebGLTexture | null;
  /** To'xtaganda ko'rinadigan asl surat (yuklangan nusxasining eni bilan) va uning mayda bo'laklari */
  photo: WebGLTexture | null;
  photoWidth: number;
  tiles: Map<number, Tile>;
  surfaceLoaded: Promise<void> | null;
  photoLoaded: Promise<void> | null;
  failures: number;
  /** Kameraga yaqinligi 0..1 va shu surat ulushining silliqlangan qiymati */
  nearness: number;
  weight: number;
  visitedAt: number;
};

type Program = {
  name: ShaderName;
  program: WebGLProgram;
  vertex: WebGLShader;
  fragment: WebGLShader;
  uniforms: Record<string, WebGLUniformLocation | null>;
  checked: boolean;
};

type Flight = {
  from: View;
  startEye: Vec3;
  endEye: Vec3;
  time: number;
  duration: number;
  /** Kamera joyidan jilmaydi, faqat buriladi yoki yaqinlashtiradi */
  inPlace: boolean;
  lift: number;
};

const UP: Vec3 = [0, 0, 1];
const NEAR = 1;
const FAR = 12000;

const smootherstep = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const copy = (view: View): View => ({ ...view, target: [...view.target] });
const outward = ({ azimuth, elevation }: View): Vec3 => [
  Math.cos(azimuth) * Math.cos(elevation),
  Math.sin(azimuth) * Math.cos(elevation),
  Math.sin(elevation),
];
/** Kamera turgan nuqta */
export const eyeOf = (view: View): Vec3 => {
  const direction = outward(view);
  return [
    view.target[0] + direction[0] * view.distance,
    view.target[1] + direction[1] * view.distance,
    view.target[2] + direction[2] * view.distance,
  ];
};

function createStation(id: StationId): Station {
  const { position, right, down, forward, focal, aspect, close, tiles } = data.stations[id];
  const rows = [right, down, forward];
  const [x, y, depth] = rows.map((row) => -dot(row as Vec3, position as Vec3));
  const a = (FAR + NEAR) / (FAR - NEAR);
  const b = (-2 * FAR * NEAR) / (FAR - NEAR);
  const matrix = new Float32Array(16);
  for (let i = 0; i < 3; i++) {
    matrix[i * 4] = 2 * focal * right[i];
    matrix[i * 4 + 1] = ((-2 * focal) / aspect) * down[i];
    matrix[i * 4 + 2] = a * forward[i];
    matrix[i * 4 + 3] = forward[i];
  }
  matrix.set([2 * focal * x, ((-2 * focal) / aspect) * y, a * depth + b, depth], 12);
  return {
    id,
    position: position as Vec3,
    right: right as Vec3,
    down: down as Vec3,
    forward: forward as Vec3,
    focal,
    aspect,
    close,
    tileGrid: tiles,
    matrix,
    surface: null,
    depth: null,
    photo: null,
    photoWidth: 0,
    tiles: new Map(),
    surfaceLoaded: null,
    photoLoaded: null,
    failures: 0,
    nearness: 0,
    weight: 0,
    visitedAt: 0,
  };
}

export async function createScene(canvas: HTMLCanvasElement, hooks: SceneHooks) {
  const context = canvas.getContext('webgl2', {
    alpha: false,
    antialias: true,
    stencil: false,
    powerPreference: 'high-performance',
  });
  if (!context || context.isContextLost()) throw new Error('WebGL2 ishlamadi');
  const gl = context;
  const { signal } = hooks;

  const screenRatio = window.devicePixelRatio || 1;
  const isSmall = Math.min(window.innerWidth, window.innerHeight) < 700;
  const isFine = !isSmall && gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 8192;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const detail = isFine ? 2 : 1;
  const surfaceWidth = isFine ? 2800 : 1800;
  const isLight = isSmall && isSavingData();
  const maxPhotos = isSmall ? 3 : 5;
  const maxTiles = isSmall ? 6 : 14;

  // ---------- Dasturlar ----------

  const programs = Object.fromEntries(
    Object.entries(shaders).map(([name, [vertexSource, fragmentSource]]) => {
      const compile = (type: number, source: string) => {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        return shader;
      };
      const program = gl.createProgram();
      const vertex = compile(gl.VERTEX_SHADER, vertexSource);
      const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);
      return [name, { name, program, vertex, fragment, uniforms: {}, checked: false }];
    })
  ) as Record<ShaderName, Program>;

  // Holati birinchi ishlatilganda so'raladi: videokarta ularni orqada, parallel tayyorlaydi
  function check(item: Program) {
    if (item.checked) return item;
    const { program, vertex, fragment } = item;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = [gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment), gl.getProgramInfoLog(program)];
      throw new Error(`${item.name}: ${log.filter(Boolean).join(' ')}`);
    }
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const { name } = gl.getActiveUniform(program, i)!;
      item.uniforms[name] = gl.getUniformLocation(program, name);
    }
    item.checked = true;
    return item;
  }

  // ---------- Teksturalar ----------

  const anisotropic = gl.getExtension('EXT_texture_filter_anisotropic');
  const anisotropy = anisotropic
    ? Math.min(isFine ? 8 : 4, gl.getParameter(anisotropic.MAX_TEXTURE_MAX_ANISOTROPY_EXT))
    : 1;
  const UPLOAD = gl.TEXTURE15; // chizishda ishlatiladigan o'rinlarga tegmaslik uchun

  type TextureOptions = { kind?: 'color' | 'cutout' | 'gray'; repeat?: boolean; mipmaps?: boolean; maxLevel?: number };
  function createTexture(
    image: ImageBitmap | HTMLImageElement | ImageData,
    { kind = 'color', repeat = false, mipmaps = true, maxLevel }: TextureOptions = {}
  ) {
    const texture = gl.createTexture();
    gl.activeTexture(UPLOAD);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, kind === 'cutout');
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    const [internal, format] = {
      color: [gl.RGB8, gl.RGB],
      cutout: [gl.RGBA8, gl.RGBA],
      gray: [gl.R8, gl.RED],
    }[kind];
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, format, gl.UNSIGNED_BYTE, image);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (mipmaps) {
      gl.generateMipmap(gl.TEXTURE_2D);
      if (anisotropic) gl.texParameterf(gl.TEXTURE_2D, anisotropic.TEXTURE_MAX_ANISOTROPY_EXT, anisotropy);
      if (maxLevel) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, maxLevel);
    }
    if ('close' in image) image.close();
    return texture;
  }
  const fetchTexture = async (file: string, options?: TextureOptions) =>
    createTexture(await loadImage(`${FILES}${file}.webp`, signal), options);

  // ---------- Birinchi yuklash ----------

  // Hammasi birdaniga so'raladi. Sonlar yuklanish chizig'i uchun: har birining taxminiy ulushi
  const shares = { first: 20, mesh: 34, building: 37, grounds: 28, hills: 21, trees: 18, grass: 8, sky: 1 };
  const total = Object.values(shares).reduce((a, b) => a + b);
  let received = 0;
  const track = <T,>(name: keyof typeof shares, promise: Promise<T>) =>
    promise.then((value) => {
      received += shares[name];
      hooks.onProgress(received / total);
      return value;
    });

  let firstSurface: ReturnType<typeof loadImage> | null = track(
    'first',
    loadImage(`${FILES}${hooks.first}-clean-${surfaceWidth}.webp`, signal)
  );
  firstSurface.catch(() => {}); // xatosi loadSurface ichida ushlanadi
  const [mesh, building, grounds, hills, trees, grass, sky] = await Promise.all([
    track('mesh', loadMesh(`${FILES}mesh.json`, signal)),
    track('building', fetchTexture(`building-${detail}`)),
    track('grounds', fetchTexture(`grounds-${detail}`)),
    track('hills', fetchTexture(`hills-${detail}`)),
    track('trees', fetchTexture(`trees-${detail}`, { kind: 'cutout', maxLevel: 5 })),
    track('grass', fetchTexture('grass', { kind: 'gray', repeat: true })),
    track('sky', fetchTexture('sky', { mipmaps: false })),
  ]);
  const blank = createTexture(new ImageData(1, 1), { mipmaps: false });

  // ---------- Shakllar ----------

  function createBuffer(content: BufferSource, target: number, usage: number) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(target, buffer);
    gl.bufferData(target, content, usage);
    return buffer;
  }
  const uploadVertices = (content: BufferSource) => createBuffer(content, gl.ARRAY_BUFFER, gl.STATIC_DRAW);
  function attribute(slot: number, size: number, type: number, normalized: boolean, stride: number, offset: number) {
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot, size, type, normalized, stride, offset);
  }
  function createVertexArray(fill: () => void) {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    fill();
    gl.bindVertexArray(null);
    return array;
  }

  const nearParts = mesh.near.map((part) => ({
    count: part.indices.length,
    water: part.water,
    texture: part.texture === 'building' ? building : grounds,
    array: createVertexArray(() => {
      uploadVertices(part.vertices);
      attribute(0, 3, gl.SHORT, false, 16, 0);
      attribute(1, 2, gl.UNSIGNED_BYTE, false, 16, 6);
      attribute(2, 3, gl.BYTE, true, 16, 8);
      attribute(3, 2, gl.UNSIGNED_SHORT, true, 16, 12);
      createBuffer(part.indices, gl.ELEMENT_ARRAY_BUFFER, gl.STATIC_DRAW);
    }),
  }));
  const hillsPart = {
    count: mesh.hills.indices.length,
    array: createVertexArray(() => {
      uploadVertices(mesh.hills.vertices);
      attribute(0, 3, gl.FLOAT, false, 16, 0);
      attribute(1, 2, gl.UNSIGNED_SHORT, true, 16, 12);
      createBuffer(mesh.hills.indices, gl.ELEMENT_ARRAY_BUFFER, gl.STATIC_DRAW);
    }),
  };
  const empty = gl.createVertexArray();

  // Daraxt: x, y, z, bo'yi, teksturadagi bo'lagi (4 son), tanasining o'rni, eni
  const treeList = data.trees.map((tree) => Float32Array.from(tree));
  const treeData = new Float32Array(treeList.length * 10);
  let treeBuffer: WebGLBuffer | null = null;
  const treeArray = createVertexArray(() => {
    uploadVertices(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]));
    attribute(0, 2, gl.FLOAT, false, 8, 0);
    treeBuffer = createBuffer(treeData, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);
    for (const [slot, size, offset] of [
      [4, 4, 0],
      [5, 4, 16],
      [6, 2, 32],
    ]) {
      attribute(slot, size, gl.FLOAT, false, 40, offset);
      gl.vertexAttribDivisor(slot, 1);
    }
  });

  const { ground } = mesh;
  function groundHeight(x: number, y: number) {
    const u = clamp(0, ground.columns - 1.001, (x - ground.x) / ground.step);
    const v = clamp(0, ground.rows - 1.001, (y - ground.y) / ground.step);
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const at = (column: number, row: number) => ground.heights[row * ground.columns + column];
    return lerp(lerp(at(i, j), at(i + 1, j), u - i), lerp(at(i, j + 1), at(i + 1, j + 1), u - i), v - j);
  }

  // ---------- Stansiyalar ----------

  const stationIds = Object.keys(data.stations) as StationId[];
  const stations = Object.fromEntries(stationIds.map((id) => [id, createStation(id)])) as Record<StationId, Station>;
  const stationList = stationIds.map((id) => stations[id]);

  function loadSurface(station: Station): Promise<void> {
    if (station.close) return loadPhoto(station);
    const load = async () => {
      const prepared = station.id === hooks.first ? firstSurface : null;
      if (prepared) firstSurface = null;
      station.surface = createTexture(
        await (prepared ?? loadImage(`${FILES}${station.id}-clean-${surfaceWidth}.webp`, signal))
      );
      station.depth = renderDepth(station);
      wake();
    };
    station.surfaceLoaded ??= load().catch((error) => {
      station.surfaceLoaded = null;
      station.failures++;
      throw error;
    });
    return station.surfaceLoaded;
  }

  /** pixels: surat ekranni to'ldirishi uchun kerakli en. Yengil nusxasi yetsa, o'sha olinadi */
  function loadPhoto(station: Station, pixels = Infinity): Promise<void> {
    const load = async () => {
      const photoWidth = isLight || pixels < 1800 * 1.12 ? 1800 : 2800;
      if (!station.close) await loadSurface(station);
      station.photo = createTexture(await loadImage(`${FILES}${station.id}-${photoWidth}.webp`, signal));
      station.photoWidth = photoWidth;
      if (station.close) {
        station.surface = station.photo;
        station.depth = renderDepth(station);
      }
      freeOldStations();
      wake();
    };
    station.photoLoaded ??= load().catch((error) => {
      station.photoLoaded = null;
      throw error;
    });
    return station.photoLoaded;
  }

  /** Videoxotira cheklangan: kameraga yaqin va oxirgi borilgan stansiyalar qoladi */
  function freeOldStations() {
    const near = [...stationList].sort((a, b) => b.nearness - a.nearness).slice(0, 2);
    const byNeed = stationList
      .filter((station) => station.surface && !(station.photoLoaded && !station.photo))
      .sort((a, b) => Number(near.includes(b)) - Number(near.includes(a)) || b.visitedAt - a.visitedAt);
    const isShown = (station: Station) => station === first || station === second;

    for (const station of byNeed.filter(({ photo }) => photo).slice(maxPhotos)) {
      if (isShown(station)) continue;
      freeTiles(station);
      gl.deleteTexture(station.photo);
      if (station.close) freeSurface(station);
      station.photo = station.photoLoaded = null;
    }
    for (const station of byNeed.slice(maxPhotos + 1)) {
      if (!isShown(station) && !station.photo && station.surface) freeSurface(station);
    }
  }
  function freeSurface(station: Station) {
    gl.deleteTexture(station.surface);
    gl.deleteTexture(station.depth);
    station.surface = station.depth = station.surfaceLoaded = null;
    station.weight = 0;
  }

  function renderDepth(station: Station) {
    const width = isFine ? 2048 : 1400;
    const height = Math.round(width * station.aspect);
    const texture = gl.createTexture();
    gl.activeTexture(UPLOAD);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.viewport(0, 0, width, height);
    prepareSolid();
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const { program, uniforms } = check(programs.depth);
    gl.useProgram(program);
    gl.uniformMatrix4fv(uniforms.uView, false, station.matrix);
    gl.uniform1f(uniforms.uScale, mesh.scale);
    for (const part of nearParts) drawPart(part);
    gl.uniform1f(uniforms.uScale, 1);
    drawPart(hillsPart);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(frame);
    return texture;
  }

  // ---------- Kamera ----------

  const camera: View = {
    azimuth: -2.42,
    elevation: 0.3,
    distance: 150,
    target: [2, -6, 3],
    fov: 0.6,
    shiftX: 0,
    shiftY: 0,
  };
  const goal = copy(camera); // kamera shu holatga intiladi
  let pull = 9; // intilish tezligi
  let flight: Flight | null = null;
  let isLeaving = false; // stansiyadan endi uzoqlashyapti

  let width = 1; // ekrandagi o'lcham, CSS piksel
  let height = 1;
  let eye: Vec3 = [0, 0, 0];
  let view = new Float32Array(16);
  let inverse = new Float32Array(16);

  function updateCamera() {
    eye = eyeOf(camera);
    if (Math.hypot(eye[0], eye[1]) < 230) eye[2] = Math.max(eye[2], groundHeight(eye[0], eye[1]) + 2.2);
    const near = Math.max(0.35, camera.distance * 0.012);
    const projection = perspective(camera.fov, width / height, near, FAR, camera.shiftX, camera.shiftY);
    view = multiply(projection, lookAt(eye, camera.target, UP));
    inverse = invert(view);
  }

  function moveCamera(seconds: number) {
    if (flight) {
      flight.time += seconds;
      const { from, startEye, endEye, duration, inPlace, lift } = flight;
      const part = Math.min(1, flight.time / duration);
      const t = smootherstep(part);
      for (const key of ['azimuth', 'elevation', 'shiftX', 'shiftY'] as const) camera[key] = lerp(from[key], goal[key], t);
      camera.distance = from.distance * Math.pow(goal.distance / from.distance, t);
      camera.fov = from.fov * Math.pow(goal.fov / from.fov, t);
      if (inPlace) {
        const direction = outward(camera);
        for (let i = 0; i < 3; i++) {
          camera.target[i] = lerp(startEye[i], endEye[i], t) - direction[i] * camera.distance;
        }
      } else {
        for (let i = 0; i < 3; i++) camera.target[i] = lerp(from.target[i], goal.target[i], t);
        camera.elevation += Math.sin(Math.PI * t) * lift;
      }
      isLeaving = !inPlace && part < 0.5;
      if (part >= 1) {
        flight = null;
        Object.assign(camera, copy(goal));
      }
      return;
    }
    isLeaving = false;
    const ease = 1 - Math.exp(-seconds * pull);
    for (const key of ['azimuth', 'elevation', 'shiftX', 'shiftY', 'fov'] as const) {
      camera[key] += (goal[key] - camera[key]) * ease;
    }
    camera.distance *= Math.pow(goal.distance / camera.distance, ease);
    for (let i = 0; i < 3; i++) camera.target[i] += (goal.target[i] - camera.target[i]) * ease;
  }

  const isResting = () =>
    !flight &&
    !hooks.isHeld() &&
    Math.abs(goal.azimuth - camera.azimuth) < 2e-5 &&
    Math.abs(goal.elevation - camera.elevation) < 2e-5 &&
    Math.abs(goal.fov - camera.fov) < 2e-5 &&
    Math.abs(goal.distance - camera.distance) < 0.002 &&
    Math.abs(goal.shiftX - camera.shiftX) + Math.abs(goal.shiftY - camera.shiftY) < 1e-4;

  // ---------- Qaysi suratlar ko'rinadi ----------

  let time = 0;
  let first: Station | null = null; // kameraga eng yaqin ikki stansiya
  let second: Station | null = null;
  let weights: Vec3 = [0, 0, 1];
  let photoOpacity = 0;
  let photoOwner: Station | null = null;

  // snow: qor qayergacha tushgan (0..1). opacity: kamera stansiyadan siljisa nolga tushadi
  const winter = { texture: null as WebGLTexture | null, isWanted: false, snow: 0, opacity: 0 };
  let winterLoaded: Promise<void> | null = null;

  function chooseStations(seconds: number) {
    const centre: Vec3 = [6, -10, 3];
    const towards = normalize(subtract(eye, centre));
    const range = distance(eye, centre);
    for (const station of stationList) {
      const angle = Math.acos(clamp(-1, 1, dot(towards, normalize(subtract(station.position, centre)))));
      const zoom = Math.abs(Math.log(range / distance(station.position, centre)));
      const gap = Math.min(Math.hypot(angle / 0.34, zoom / 0.95), distance(eye, station.position) / 14);
      station.nearness = Math.exp(-gap * gap);
    }
    const byNearness = [...stationList].sort((a, b) => b.nearness - a.nearness);
    if (photoOpacity < 1 && winterCover() < 1) {
      // Kamera suratlar orasida: yonidan o'tayotgan stansiyaning yengil surati ham kerak bo'ladi
      for (const station of byNearness.slice(0, 2)) {
        const isMissing = !station.surfaceLoaded && !station.close && station.failures < 3;
        if (isMissing && station.nearness > 0.03) loadSurface(station).catch(() => {});
      }
    }
    // Uchinchisining ulushi ayiriladi: surat almashganda rang sakramaydi
    const floor = byNearness[2].nearness;
    const ease = seconds ? 1 - Math.exp(-seconds * 5) : 1;
    for (const station of stationList) {
      const wanted = station.depth ? Math.max(0, station.nearness - floor) : 0;
      station.weight += (wanted - station.weight) * ease;
    }
    const ready = stationList.filter((station) => station.depth).sort((a, b) => b.weight - a.weight);
    first = ready[0] ?? null;
    second = ready[1] ?? null;
    const [a, b] = [(first?.weight ?? 0) ** 2, (second?.weight ?? 0) ** 2];
    weights = [a, b, 0.012 + 0.5 * (1 - Math.max(a, b)) ** 2];
  }

  /** Kamera stansiya ustida bo'lsa, 3D o'rniga suratning o'zi chiqadi */
  function updatePhoto(seconds: number) {
    const gap = first ? distance(eye, first.position) : Infinity;
    const wanted = first?.photo && !isLeaving ? clamp(0, 1, (3.2 - gap) / 2.7) : 0;
    if (first !== photoOwner) {
      photoOpacity = 0;
      photoOwner = first;
    }
    if (seconds) photoOpacity += (wanted - photoOpacity) * (1 - Math.exp(-seconds * (wanted > photoOpacity ? 6 : 10)));
    else photoOpacity = wanted;
    if (wanted === 1 && photoOpacity > 0.985) photoOpacity = 1;
    return photoOpacity > 0.01 && first?.photo && gap < 6 ? first : null;
  }

  function updateWinter(seconds: number) {
    if (!winter.texture) return;
    const isHere = !isLeaving && distance(eye, stations[WINTER_STATION].position) < 1;
    if (!seconds || calm) {
      winter.opacity = isHere ? 1 : 0;
      winter.snow = isHere && winter.isWanted ? 1 : 0;
    } else if (isHere) {
      winter.opacity = winter.snow > 0 ? Math.min(1, winter.opacity + seconds * 5) : 1;
      // Qor yog'ishi kamera to'xtab, yozgi surat to'liq chiqqach boshlanadi
      const isReady = winter.snow > 0 || (!flight && photoOpacity === 1);
      if (winter.isWanted) winter.snow = Math.min(1, winter.snow + (isReady ? seconds / 2.8 : 0));
      else winter.snow = Math.max(0, winter.snow - seconds / 1.7);
    } else {
      winter.opacity = Math.max(0, winter.opacity - seconds * 2.6);
      if (winter.opacity === 0) winter.snow = 0;
    }
  }
  /** 1: ekranni qishki surat to'liq yopgan */
  const winterCover = () => (winter.texture ? winter.snow * winter.opacity : 0);

  // ---------- Chizish ----------

  type Part = { count: number; array: WebGLVertexArrayObject | null };
  function drawPart({ count, array }: Part) {
    gl.bindVertexArray(array);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
  }
  function drawScreen() {
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function prepareSolid() {
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  // Tekstura o'rinlari: 0-1 suratlar, 2-3 ularning chuqurligi, 6 shu dasturning o'z rasmi, 7 o't
  const PHOTO_SLOT = 6;
  function bind(slot: number, texture: WebGLTexture | null) {
    gl.activeTexture(gl.TEXTURE0 + slot);
    gl.bindTexture(gl.TEXTURE_2D, texture ?? blank);
  }
  function bindStations() {
    [first, second].forEach((station, i) => {
      bind(i, station?.surface ?? null);
      bind(2 + i, station?.depth ?? null);
    });
    bind(7, grass);
  }

  /** Bir dasturda yo'q nomlar null bo'ladi, WebGL ularni e'tiborsiz qoldiradi */
  function use(name: ShaderName, near: (Station | null)[] = [first, second]) {
    const { program, uniforms: u } = check(programs[name]);
    gl.useProgram(program);
    gl.uniformMatrix4fv(u.uView, false, view);
    gl.uniformMatrix4fv(u.uInverse, false, inverse);
    gl.uniform3fv(u.uCamera, eye);
    gl.uniform1f(u.uTime, time);
    gl.uniform1f(u.uScale, mesh.scale);
    gl.uniform1i(u.uPhoto, PHOTO_SLOT);
    gl.uniform1i(u.uGrass, 7);
    gl.uniform3fv(u.uWeights, weights);
    near.forEach((station, i) => {
      gl.uniform1i(u[`uSurface${i}`], i);
      gl.uniform1i(u[`uDepth${i}`], 2 + i);
      if (!station) return;
      gl.uniformMatrix4fv(u[`uStation${i}`], false, station.matrix);
      gl.uniform3fv(u[`uEye${i}`], station.position);
    });
    return u;
  }

  function draw(seconds: number) {
    chooseStations(seconds);
    const photoStation = updatePhoto(seconds);
    updateWinter(seconds);
    gl.viewport(0, 0, canvas.width, canvas.height);

    if (winterCover() < 1) {
      drawWorld();
      if (photoStation) drawPhoto(photoStation, seconds);
    }
    if (winterCover() > 0) drawWinter();
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }

  function drawWorld() {
    prepareSolid();
    gl.clearColor(0.6, 0.65, 0.72, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    bindStations();

    let u = use('near');
    for (const part of nearParts) {
      gl.uniform1f(u.uWater, part.water ? 1 : 0);
      bind(PHOTO_SLOT, part.texture);
      drawPart(part);
    }

    u = use('hills');
    gl.uniform3f(u.uWeights, first?.close ? 0 : weights[0], second?.close ? 0 : weights[1], weights[2]);
    bind(PHOTO_SLOT, hills);
    drawPart(hillsPart);

    gl.depthMask(false);
    u = use('sky');
    gl.uniform4f(u.uSky, ...mesh.sky);
    bind(PHOTO_SLOT, sky);
    drawScreen();

    // Daraxtlar uzoqdan yaqinga qarab chiziladi
    const away = (tree: Float32Array) => Math.hypot(tree[0] - eye[0], tree[1] - eye[1]);
    treeList.sort((a, b) => away(b) - away(a));
    treeList.forEach((tree, i) => treeData.set(tree, i * 10));
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(treeArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, treeBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, treeData);
    use('trees');
    bind(PHOTO_SLOT, trees);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, treeList.length);
  }

  // "above" stansiyasi tepadan pastga qaraydi, suratida osmon yo'q
  const hasSky = (station: Station) => station.id !== 'above';
  // Suratning pastki cheti yaqindagi o't: tik ekranda shu o't pastga davom ettiriladi, qolganlarida 3D yer ko'rinadi
  const endsInGrass = (station: Station) => station.id === 'poolside' || station.close;

  function drawPhoto(station: Station, seconds: number) {
    gl.disable(gl.DEPTH_TEST);
    const u = use('photo');
    gl.uniform1f(u.uOpacity, photoOpacity);
    gl.uniform1f(u.uSkyBlur, hasSky(station) ? (station.photoWidth > 2000 ? 6.6 : 5.9) : 0);
    gl.uniform1f(u.uBottom, endsInGrass(station) ? -1.42 : -1);
    bind(PHOTO_SLOT, station.photo);
    drawScreen();
    if (winter.snow === 0) drawTiles(station, seconds);
  }

  function drawWinter() {
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    let u = use('winter', [stations[WINTER_STATION]]);
    gl.uniform1f(u.uSnow, winter.snow);
    gl.uniform1f(u.uOpacity, winter.opacity);
    bind(PHOTO_SLOT, winter.texture);
    drawScreen();

    u = use('flakes');
    gl.uniform1f(u.uTime, calm ? 7 : time);
    gl.uniform1f(u.uSnow, winterCover());
    gl.uniform1f(u.uPixelRatio, pixelRatio * (isSmall ? 0.85 : 1));
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.POINTS, 0, isSmall ? 260 : 620);
  }

  // ---------- Suratning asl o'lchamdagi bo'laklari ----------

  let tileOwner: Station | null = null;
  let tileClock = 0;

  function freeTiles(station: Station) {
    for (const { texture } of station.tiles.values()) gl.deleteTexture(texture);
    station.tiles.clear();
  }

  /** Ekran asosiy nusxadan zichroq bo'lsa (yaqinlashtirilganda, zich ekranda) ko'ringan bo'laklar yuklanadi */
  function drawTiles(station: Station, seconds: number) {
    if (tileOwner !== station) {
      if (tileOwner) freeTiles(tileOwner);
      tileOwner = station;
    }
    const screenFocal = canvas.height / (2 * Math.tan(camera.fov / 2));
    if (photoOpacity < 0.9 || screenFocal < station.focal * station.photoWidth * 1.03) return;

    const { width: fullWidth, height: fullHeight, columns, rows, padding } = station.tileGrid;
    const toClip = (x: number, y: number) => {
      const across = (x / fullWidth - 0.5) / station.focal;
      const along = ((y / fullHeight - 0.5) * station.aspect) / station.focal;
      const p = [0, 1, 2].map(
        (i) => station.position[i] + (station.right[i] * across + station.down[i] * along + station.forward[i]) * 1e3
      );
      return [0, 1, 2, 3].map((i) => view[i] * p[0] + view[4 + i] * p[1] + view[8 + i] * p[2] + view[12 + i]);
    };

    const visible: { row: number; column: number; area: number[]; corners: number[][]; fromCentre: number }[] = [];
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const left = Math.round((column * fullWidth) / columns);
        const right = Math.round(((column + 1) * fullWidth) / columns);
        const top = Math.round((row * fullHeight) / rows);
        const bottom = Math.round(((row + 1) * fullHeight) / rows);
        const corners = [toClip(left, top), toClip(right, top), toClip(left, bottom), toClip(right, bottom)];
        if (corners.some((corner) => corner[3] <= 0)) continue;
        const xs = corners.map((corner) => corner[0] / corner[3]);
        const ys = corners.map((corner) => corner[1] / corner[3]);
        const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
        if (minX >= 1 || maxX <= -1 || minY >= 1 || maxY <= -1) continue;
        const fromCentre =
          Math.hypot(clamp(minX, maxX, 0), clamp(minY, maxY, 0)) + 0.01 * Math.hypot(minX + maxX, minY + maxY);
        visible.push({ row, column, area: [left, top, right, bottom], corners, fromCentre });
      }
    }
    visible.sort((a, b) => a.fromCentre - b.fromCentre);

    let u: Program['uniforms'] | null = null;
    for (const { row, column, area, corners } of visible.slice(0, maxTiles)) {
      const key = row * columns + column;
      let tile = station.tiles.get(key);
      if (!tile) {
        const added: Tile = { texture: null, opacity: 0, usedAt: 0 };
        tile = added;
        station.tiles.set(key, added);
        loadImage(`${FILES}${station.id}-tile-${row}${column}.webp`, signal)
          .then((image) => {
            if (station.tiles.get(key) !== added) return;
            added.texture = createTexture(image);
            wake();
          })
          .catch(() => {}); // bo'lak kelmasa asosiy nusxa ko'rinib turaveradi
      }
      tile.usedAt = ++tileClock;
      if (!tile.texture) continue;
      tile.opacity = seconds ? Math.min(1, tile.opacity + seconds * 4) : 1;
      if (!u) {
        u = use('tile');
        gl.uniform1f(u.uHasSky, hasSky(station) ? 1 : 0);
      }
      const [left, top, right, bottom] = area;
      const padX = padding / (right - left + 2 * padding);
      const padY = padding / (bottom - top + 2 * padding);
      gl.uniformMatrix4fv(u.uCorners, false, corners.flat());
      gl.uniform4f(u.uTileArea, padX, padY, 1 - padX, 1 - padY);
      gl.uniform4f(u.uPhotoArea, left / fullWidth, top / fullHeight, right / fullWidth, bottom / fullHeight);
      gl.uniform1f(u.uOpacity, tile.opacity);
      bind(PHOTO_SLOT, tile.texture);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    const extra = station.tiles.size - maxTiles - 2;
    if (extra > 0) {
      const oldest = [...station.tiles].sort(([, a], [, b]) => a.usedAt - b.usedAt).slice(0, extra);
      for (const [key, { texture }] of oldest) {
        gl.deleteTexture(texture);
        station.tiles.delete(key);
      }
    }
  }

  // ---------- Kadrlar ----------

  let pixelRatio = 1;
  let budget = 1; // qurilma ulgurmasa harakat paytidagi aniqlik kamayadi
  let isSharp = false;
  let canSnow = !calm; // sekin qurilmada qor yog'may, tinch turadi

  /** Harakatda yengilroq, to'xtaganda ekranning to'liq aniqligida */
  function resizeCanvas() {
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    const moving = Math.min(screenRatio, isSmall ? 2.6 : 2);
    pixelRatio = isSharp
      ? Math.max(moving, Math.min(screenRatio, 3, 4200 / width))
      : Math.max(moving * budget, Math.min(moving, 1.25));
    const [w, h] = [Math.round(width * pixelRatio), Math.round(height * pixelRatio)];
    if (canvas.width === w && canvas.height === h) return;
    canvas.width = w;
    canvas.height = h;
  }

  let request = 0;
  let previous = 0; // oldingi kadr vaqti, ms
  let restedFor = 0; // to'liq to'xtaganiga necha soniya
  let settledFor = 0; // shundan beri hech narsa o'zgarmadi
  let paces: number[] = [];

  const wake = () => {
    settledFor = 0;
  };

  function keepPace(elapsed: number, isSnowing: boolean) {
    paces.push(elapsed);
    if (paces.length < 40) return;
    const average = paces.reduce((a, b) => a + b) / paces.length;
    paces = [];
    if (isSnowing) {
      if (average > 70) canSnow = false;
    } else if (average > 30) {
      if (pixelRatio > 1.26 && budget > 0.45) budget *= 0.86;
    } else if (average < 17.5 && budget < 1) {
      budget = Math.min(1, budget * 1.08);
    }
  }

  let wasSnowing = false;
  function tick(now: number) {
    request = requestAnimationFrame(tick);
    const resting = isResting();
    const elapsed = now - previous;
    if (resting && elapsed < 30) return; // tinch turganda soniyasiga 30 kadr yetadi
    previous = now;

    const seconds = Math.min(0.05, elapsed / 1000);
    hooks.onTick(seconds);
    time += seconds;
    moveCamera(seconds);

    const isSnowing = resting && winterCover() === 1 && canSnow;
    const isChanging = winter.snow > 0 && winter.snow < 1; // qor tushyapti yoki eriyapti
    restedFor = resting && (photoOpacity === 1 || winterCover() === 1) ? restedFor + seconds : 0;
    isSharp = restedFor > 0.08;
    const [oldWidth, oldHeight] = [width, height];
    resizeCanvas();
    if (isSnowing || isChanging || width !== oldWidth || height !== oldHeight) settledFor = 0;
    settledFor = restedFor > 0 ? settledFor + seconds : 0;
    if (settledFor < 0.7) {
      updateCamera();
      draw(seconds);
      hooks.onDraw();
    }

    if (isSnowing !== wasSnowing) paces = [];
    wasSnowing = isSnowing;
    if ((!resting || isSnowing) && elapsed < 400) keepPace(elapsed, isSnowing);
  }

  resizeCanvas();
  updateCamera();

  const scene = {
    /** Kamera hozir turgan holat va u intilayotgan holat */
    camera,
    goal,
    stations,
    eye: () => eye,
    /** Chizish zichligi: ekrandagi bir piksel ichida nechta nuqta */
    screenRatio,
    /** Yaqinlashtirish chegarasi uchun: ekrandagi suratning haqiqiy eni */
    sourceWidth: (id: StationId) =>
      id === WINTER_STATION && winterCover() > 0 ? WINTER_WIDTH : stations[id].tileGrid.width,

    /** 3D nuqtaning ekrandagi o'rni, CSS piksel. depth manfiy bo'lsa kamera orqasida */
    project([x, y, z]: readonly [number, number, number]) {
      const depth = view[3] * x + view[7] * y + view[11] * z + view[15];
      return {
        x: width * (((view[0] * x + view[4] * y + view[8] * z + view[12]) / depth) * 0.5 + 0.5),
        y: height * (0.5 - ((view[1] * x + view[5] * y + view[9] * z + view[13]) / depth) * 0.5),
        depth,
      };
    },

    /** Stansiyadan suratning (u, v) nuqtasiga qarash */
    viewFrom(id: StationId, u: number, v: number, range: number) {
      const { position, right, down, forward, focal, aspect } = stations[id];
      const x = (u - 0.5) / focal;
      const y = ((v - 0.5) * aspect) / focal;
      const direction = normalize([0, 1, 2].map((i) => right[i] * x + down[i] * y + forward[i]) as Vec3);
      return {
        azimuth: Math.atan2(-direction[1], -direction[0]),
        elevation: Math.asin(-direction[2]),
        distance: range,
        target: position.map((value, i) => value + direction[i] * range) as Vec3,
      };
    },

    /** Kamera shu yerga, shu burchak bilan boradi: suratlari to'liq yuklanadi */
    load(id: StationId, fov: number) {
      const station = stations[id];
      station.visitedAt = performance.now();
      const screenPixels = height * Math.min(3, screenRatio);
      return loadPhoto(station, screenPixels / (2 * Math.tan(fov / 2)) / station.focal);
    },
    /** 3D ustiga tushadigan yengil suratning o'zi */
    loadSurface: (id: StationId) => loadSurface(stations[id]),
    hasPhoto: (id: StationId) => stations[id].photo !== null,

    loadWinter() {
      winterLoaded ??= fetchTexture('winter').then(
        (texture) => {
          winter.texture = texture;
          wake();
        },
        (error) => {
          winterLoaded = null;
          throw error;
        }
      );
      return winterLoaded;
    },
    /** Qish faqat "hotel" stansiyasida ko'rinadi: kamera yetib borgach qor tushadi */
    setWinter(isWanted: boolean) {
      winter.isWanted = isWanted;
      wake();
    },
    hasSnow: () => winterCover() > 0,

    fly(to: View, seconds: number) {
      Object.assign(goal, copy(to));
      pull = 9;
      wake();
      if (!(seconds > 0) || calm) {
        flight = null;
        Object.assign(camera, copy(to));
        return;
      }
      const from = copy(camera);
      const [startEye, endEye] = [eyeOf(from), eyeOf(goal)];
      const inPlace = distance(startEye, endEye) < 0.8;
      const lift = inPlace ? 0 : Math.min(0.16, Math.abs(goal.azimuth - from.azimuth) * 0.09);
      flight = { from, startEye, endEye, time: 0, duration: seconds, inPlace, lift };
    },
    isFlying: () => flight !== null,
    /** Odam boshqara boshlasa: kamera turgan joyidan davom etadi */
    stop() {
      if (!flight) return;
      flight = null;
      Object.assign(goal, copy(camera));
    },
    setPull(value: number) {
      pull = value;
    },
    wake,

    /** Bitta kadrni darhol, silliqlashsiz chizish */
    drawNow() {
      resizeCanvas();
      updateCamera();
      draw(0);
      hooks.onDraw();
    },
    start() {
      if (request) return;
      previous = performance.now();
      wake();
      request = requestAnimationFrame(tick);
    },
    pause() {
      cancelAnimationFrame(request);
      request = 0;
    },
    destroy() {
      scene.pause();
      for (const station of stationList) {
        freeTiles(station);
        for (const texture of [station.surface, station.photo, station.depth]) gl.deleteTexture(texture);
      }
      for (const texture of [building, grounds, hills, trees, grass, sky, blank, winter.texture]) gl.deleteTexture(texture);
      for (const { array } of [...nearParts, hillsPart, { array: treeArray }, { array: empty }]) gl.deleteVertexArray(array);
      for (const { program, vertex, fragment } of Object.values(programs)) {
        gl.deleteProgram(program);
        gl.deleteShader(vertex);
        gl.deleteShader(fragment);
      }
    },
  };
  return scene;
}
