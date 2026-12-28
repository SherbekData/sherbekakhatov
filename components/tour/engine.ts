import { anchorIds, anchors, flightAnchor, shots, type AnchorId, type PlaceId, type Shot } from './content';
import { SNOW_FRAGMENT, SNOW_VERTEX, SURFACE_FRAGMENT, SURFACE_VERTEX } from './shaders';
import { createGrid, createProgram, createSnow, loadTexture } from './webgl';

// Manzara qanday ishlaydi: har bir surat yonida chuqurlik xaritasi bor (yorug' = yaqin).
// Surat to'r ustiga tortiladi va to'r chuqurlikka qarab suriladi, shuning uchun kamera
// qimirlaganda yaqin va uzoq narsalar har xil siljiydi. Umumiy manzara ikki qatlamdan
// iborat: orqada tog'lar, oldinda bino va daraxtlar. WebGL bo'lmasa yoki telefon uni
// olib qo'ysa, "plain" rejimga o'tiladi: o'sha suratlar oddiy <img> bo'lib ko'rinadi.

export type Layout = {
  width: number;
  height: number;
  /** Tor ekran: yozuv paneli manzara ostida turadi */
  stacked: boolean;
  introHeight: number;
  placeHeight: number;
};

export type Geometry = {
  /** Poster suratini manzara bilan ustma-ust tushiradigan siljish */
  poster: { x: number; y: number; scale: number };
  /** Nuqtalarning kamera tinch turgandagi o'rni */
  points: Record<AnchorId, Point>;
  /** Tog' tizmasi ekranning qaysi balandligida */
  ridge: number;
};

export type View = {
  /** Bosilgan joy: menyuda darhol belgilanadi */
  selected: PlaceId | null;
  /** Ochilgan joy va undagi surat tartibi */
  place: PlaceId | null;
  index: number;
  /** Kamera uchyapti: yozuv va nuqtalar yashirin */
  moving: boolean;
};

export type Point = [x: number, y: number];
export type Project = (u: number, v: number, depth: number) => Point;

export type EngineHooks = {
  onMode: (mode: 'scene' | 'plain') => void;
  onView: (view: View) => void;
  onSeason: (season: number) => void;
  onProject: (project: Project) => void;
};

export type Engine = ReturnType<typeof createEngine>;

type Vec3 = [number, number, number];
type Vec4 = [number, number, number, number];
type Photo = { ready: Promise<void>; color: WebGLTexture | null; depth: WebGLTexture | null };
type Camera = { m: number[]; position: Vec3; focal: number; shiftX: number; shiftY: number };

type Mover = { x: number; y: number; targetX: number; targetY: number; speed: number };
type Layer = Mover & {
  shot: Shot;
  photo: Photo;
  opacity: number;
  zoom: number;
  /** Varaqlashdagi qo'shimcha burilish */
  turn: number;
  /** Kameraning oldinga yoki orqaga siljishi */
  dolly: number;
};

type Drag = {
  pointer: number;
  mover: Mover;
  startX: number;
  startY: number;
  fromX: number;
  fromY: number;
  lastX: number;
  lastTime: number;
  speed: number;
  /** Chetidan oshirib surilgan masofa, piksel */
  beyond: number;
};

type Ease = (t: number) => number;
type Tween = {
  owner: object;
  key: string;
  from: number | null;
  to: number;
  start: number;
  duration: number;
  ease: Ease;
  done: () => void;
};

const ASSETS = '/tour/v1/';

const SCENE_WIDTH = 2160;
const SCENE_HEIGHT = 1400;
const SCENE_FOCAL = 1750;
const SCENE_RIDGE = 510;
// Chuqurlikdan masofaga o'tish: z = 1 / (DEPTH_SCALE * d + DEPTH_OFFSET)
const DEPTH_SCALE = 1.4;
const DEPTH_OFFSET = 0.125;
// Kamera shu nuqta (bino) atrofida aylanadi
const PIVOT: Vec3 = [0, (1000 - SCENE_HEIGHT / 2) / SCENE_FOCAL, 1.1];
const FLIGHT_ZOOM = 3.4;

const clamp = (min: number, max: number, value: number) => Math.min(max, Math.max(min, value));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export const smoothstep = (from: number, to: number, value: number) => {
  const t = clamp(0, 1, (value - from) / (to - from));
  return t * t * (3 - 2 * t);
};

const linear: Ease = (t) => t;
const easeOut: Ease = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut: Ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// 3x3 matritsa, qatorlar bo'yicha
const rotation = (yaw: number, pitch: number) => {
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  const [d, e] = [Math.cos(pitch), Math.sin(pitch)];
  return [c, 0, -s, e * s, d, e * c, d * s, -e, d * c];
};
const columns = (m: number[]) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
const multiply = (m: number[], [x, y, z]: Vec3): Vec3 => [
  m[0] * x + m[1] * y + m[2] * z,
  m[3] * x + m[4] * y + m[5] * z,
  m[6] * x + m[7] * y + m[8] * z,
];

export function createEngine(stage: HTMLElement, canvas: HTMLCanvasElement, hooks: EngineHooks) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' });
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;
  const listeners = new AbortController();

  let gpu: Awaited<ReturnType<typeof loadScene>> | null = null;
  let attempt = 0;

  let layout: Layout = { width: 1, height: 1, stacked: false, introHeight: 0, placeHeight: 0 };
  let frame = { scale: 1, x: SCENE_WIDTH / 2, top: 0, left: 0, right: 0 };
  let pixelRatio = Math.min(window.devicePixelRatio || 1, small ? 2 : 1.75);

  let season = 0;
  let current: { id: PlaceId; index: number } | null = null;
  let opening: PlaceId | null = null; // surati hali yuklanayotgan joy
  let ticket = 0; // har bosishda oshadi: eskirgan yuklash o'zini to'xtatadi
  let layers: Layer[] = []; // pastkisi avval, ustkisi oxirida

  let tweens: Tween[] = [];
  let drag: Drag | null = null;
  let dirty = true; // keyingi kadrda qayta chizish kerak
  let time = 0;

  const camera = {
    x: 0,
    y: 0,
    targetX: 0,
    targetY: 0,
    speed: 0,
    hoverX: 0,
    hoverY: 0,
    hoverTargetX: 0,
    hoverTargetY: 0,
    flight: 0, // 0 = umumiy manzara, 1 = goal nuqtasi oldida
    goalU: 0,
    goalV: 0,
  };

  // ---------- Teksturalar ----------

  const photos = new Map<string, Photo>();

  // Joy suratlari kerak bo'lganda yuklanadi, eng eskisi xotiradan chiqadi
  function getPhoto({ file, width }: Shot): Photo {
    const cached = photos.get(file);
    if (cached) {
      photos.delete(file);
      photos.set(file, cached);
      return cached;
    }

    const photo: Photo = { ready: Promise.resolve(), color: null, depth: null };
    photos.set(file, photo);
    if (gl) {
      // Katta suratlarning telefon uchun yengil "-m" nusxasi bor
      const size = small && width > 1280 ? '-m' : '';
      photo.ready = Promise.all([
        loadTexture(gl, `${ASSETS}${file}${size}.webp`, 'color'),
        loadTexture(gl, `${ASSETS}${file}-depth.webp`, 'depth'),
      ]).then(
        ([color, depth]) => {
          Object.assign(photo, { color, depth });
          dirty = true;
        },
        (error) => {
          photos.delete(file); // keyingi safar qayta uriniladi
          console.error(error);
        }
      );
    }

    for (const [name, old] of photos) {
      if (photos.size <= (small ? 6 : 10)) break;
      if (!old.color || layers.some((layer) => layer.photo === old)) continue;
      gl?.deleteTexture(old.color);
      gl?.deleteTexture(old.depth);
      photos.delete(name);
    }
    return photo;
  }

  async function loadScene(context: WebGL2RenderingContext) {
    const detail = small ? 0.75 : 1;
    const parts = {
      surface: createProgram(context, SURFACE_VERTEX, SURFACE_FRAGMENT),
      snow: createProgram(context, SNOW_VERTEX, SNOW_FRAGMENT),
      sceneMesh: createGrid(context, Math.round(270 * detail), Math.round(175 * detail)),
      photoMesh: createGrid(context, Math.round(220 * detail), Math.round(150 * detail)),
      flakes: createSnow(context, 620),
    };
    const size = small ? '-m' : '';
    const [depth, ...colors] = await Promise.all([
      loadTexture(context, `${ASSETS}scene-depth.png`, 'depth'),
      ...['back-summer', 'back-winter', 'front-summer', 'front-winter'].map((file) =>
        loadTexture(context, `${ASSETS}${file}${size}.webp`, 'color')
      ),
    ]);
    return { ...parts, depth, back: colors.slice(0, 2), front: colors.slice(2) };
  }

  async function connect() {
    const mine = ++attempt;
    if (!gl || gl.isContextLost()) {
      hooks.onMode('plain');
      return;
    }
    try {
      const loaded = await loadScene(gl);
      if (current) await getPhoto(shots[current.id][current.index]).ready;
      if (mine !== attempt || gl.isContextLost()) return;
      gpu = loaded;
      if (current) {
        // Joy oddiy rejimda ochilgan edi: o'sha surat bilan davom etamiz
        layers = [{ ...createLayer(shots[current.id][current.index]), opacity: 1 }];
        [camera.goalU, camera.goalV] = anchors[flightAnchor(current.id)];
        camera.flight = 1;
      }
      dirty = true;
      hooks.onMode('scene');
    } catch (error) {
      if (mine !== attempt) return;
      console.error(error);
      hooks.onMode('plain');
    }
  }

  canvas.addEventListener(
    'webglcontextlost',
    (event) => {
      event.preventDefault();
      attempt++;
      ticket++;
      gpu = null;
      photos.clear();
      layers = [];
      tweens = [];
      camera.flight = 0;
      if (opening) current = { id: opening, index: 0 };
      opening = null;
      hooks.onMode('plain');
      report();
    },
    { signal: listeners.signal }
  );
  canvas.addEventListener('webglcontextrestored', connect, { signal: listeners.signal });

  // ---------- Kamera ----------

  function resize(next: Layout): Geometry {
    layout = next;
    const { width, height, stacked } = layout;

    if (stacked) {
      const free = height - layout.introHeight;
      const scale = Math.max(width / 1560, free / 1235);
      const half = width / scale / 2;
      frame = {
        ...frame,
        scale,
        x: clamp(half + 16, SCENE_WIDTH - 16 - half, 1320),
        top: Math.max(0, 1235 - free / scale),
      };
    } else {
      const scale = Math.max(width / 1960, height / 1190);
      const bottom = lerp(1352, 1288, smoothstep(1.6, 1.85, width / height));
      frame = {
        ...frame,
        scale,
        x: SCENE_WIDTH / 2,
        top: clamp(0, SCENE_HEIGHT - height / scale, bottom - height / scale),
      };
    }
    const half = width / frame.scale / 2;
    frame.left = Math.max(0, frame.x - half - 16);
    frame.right = Math.max(0, SCENE_WIDTH - 16 - frame.x - half);

    const project = projector(restingCamera());
    return {
      poster: { x: width / 2 - frame.x * frame.scale, y: -frame.top * frame.scale, scale: frame.scale },
      points: Object.fromEntries(anchorIds.map((id) => [id, project(...anchors[id])])) as Geometry['points'],
      ridge: (SCENE_RIDGE - frame.top) * frame.scale,
    };
  }

  /** O'lcham o'zgargach darhol qayta chizish: canvas bir kadrga ham bo'sh qolmasin */
  function refresh() {
    sizeCanvas();
    if (gpu) draw();
    else hooks.onProject(projector(restingCamera()));
  }

  function sizeCanvas() {
    const width = Math.round(layout.width * pixelRatio);
    const height = Math.round(layout.height * pixelRatio);
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
  }

  function restingCamera(): Camera {
    return {
      m: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      position: [0, 0, 0],
      focal: SCENE_FOCAL * frame.scale,
      shiftX: -(frame.x - SCENE_WIDTH / 2) * frame.scale,
      shiftY: -(frame.top + layout.height / frame.scale / 2 - SCENE_HEIGHT / 2) * frame.scale,
    };
  }

  function movingCamera(): Camera {
    const { height, stacked } = layout;
    const x = clamp(-1.15, 1.15, camera.x + camera.hoverX);
    const y = clamp(-1, 1, camera.y + camera.hoverY);
    const m = rotation(-x * 0.08, y * 0.03);

    // Kamera binoga qarab turgan holda uning atrofida aylanadi
    const turned = multiply(columns(m), PIVOT);
    const position: Vec3 = [PIVOT[0] - turned[0], PIVOT[1] - turned[1], PIVOT[2] - turned[2]];

    let scale = frame.scale;
    let u = frame.x + (x > 0 ? x * frame.right : x * frame.left) * (stacked ? 1 : 0.9);
    let v = frame.top + height / frame.scale / 2;

    const { flight, goalU, goalV } = camera;
    if (flight > 0) {
      const offsetX = (goalU - u) * frame.scale;
      const offsetY = (goalV - v) * frame.scale;
      scale = frame.scale * Math.pow(FLIGHT_ZOOM, flight);
      u = goalU - (offsetX * (1 - flight)) / scale;
      v = goalV - (offsetY * (1 - flight)) / scale;
      position[2] += 0.16 * flight;
    }

    return {
      m,
      position,
      focal: SCENE_FOCAL * scale,
      shiftX: -(u - SCENE_WIDTH / 2) * scale,
      shiftY: -(v - SCENE_HEIGHT / 2) * scale,
    };
  }

  function projector(view: Camera): Project {
    return (u, v, depth) => {
      const z = 1 / (DEPTH_SCALE * depth + DEPTH_OFFSET);
      const [x, y, distance] = multiply(view.m, [
        ((u - SCENE_WIDTH / 2) / SCENE_FOCAL) * z - view.position[0],
        ((v - SCENE_HEIGHT / 2) / SCENE_FOCAL) * z - view.position[1],
        z - view.position[2],
      ]);
      return [
        layout.width / 2 + (view.focal * x) / distance + view.shiftX,
        layout.height / 2 + (view.focal * y) / distance + view.shiftY,
      ];
    };
  }

  // Joy surati uchun masshtab va cheti ochilib qolmaydigan eng katta burilish
  function fitPhoto({ shot, zoom }: Layer) {
    const focal = shot.width / 2 / Math.tan((shot.fov * Math.PI) / 360);
    const free = layout.stacked ? layout.height - layout.placeHeight + 70 : layout.height;
    const screenFocal = focal * Math.max(layout.width / shot.width, free / shot.height) * zoom;
    const tanX = layout.width / 2 / screenFocal;
    const tanY = free / 2 / screenFocal;

    const covers = (yaw: number) =>
      [-1, 1].every((side) => {
        const distance = Math.cos(yaw) - Math.sin(yaw) * side * tanX;
        const x = ((Math.sin(yaw) + Math.cos(yaw) * side * tanX) / distance) * focal;
        const y = (tanY / distance) * focal;
        return Math.abs(x) <= shot.width * 0.53 && Math.abs(y) <= shot.height * 0.54;
      });
    let maxYaw = 0;
    let limit = 0.9;
    for (let i = 0; i < 14; i++) {
      const middle = (maxYaw + limit) / 2;
      if (covers(middle)) maxYaw = middle;
      else limit = middle;
    }
    return { focal, screenFocal, free, maxYaw, distance: 1 / ((1 - 1 / shot.range) * shot.mid + 1 / shot.range) };
  }

  // ---------- Chizish ----------

  function bindTexture(slot: number, texture: WebGLTexture | null) {
    gl!.activeTexture(gl!.TEXTURE0 + slot);
    gl!.bindTexture(gl!.TEXTURE_2D, texture);
  }

  function draw() {
    if (!gl || !gpu) return;
    const { surface, snow, sceneMesh, photoMesh, flakes } = gpu;
    const { width, height, stacked } = layout;
    const u = surface.uniforms;

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.063, 0.149, 0.114, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.useProgram(surface.program);
    gl.uniform1i(u.uSummer, 0);
    gl.uniform1i(u.uWinter, 1);
    gl.uniform1i(u.uDepth, 2);

    const covered = layers.some((layer) => layer.opacity >= 1 && layer.photo.color);
    if (!covered) {
      const view = movingCamera();
      gl.uniform1i(u.uPhoto, 0);
      gl.uniform1f(u.uSeason, season);
      gl.uniform1f(u.uMargin, 0.03);
      gl.uniform1f(u.uFocal, SCENE_FOCAL);
      gl.uniform2f(u.uSize, SCENE_WIDTH, SCENE_HEIGHT);
      gl.uniform2f(u.uRange, DEPTH_SCALE, DEPTH_OFFSET);
      gl.uniformMatrix3fv(u.uRotation, false, columns(view.m));
      gl.uniform3f(u.uCamera, ...view.position);
      gl.uniform4f(
        u.uView,
        (2 * view.focal) / width,
        (2 * view.focal) / height,
        (2 * view.shiftX) / width,
        (-2 * view.shiftY) / height
      );
      gl.bindVertexArray(sceneMesh.vao);

      // Chuqurlik xaritasining qizil kanali orqa qatlamniki, yashili oldingisiniki
      const planes: [WebGLTexture[], Vec4][] = [
        [gpu.back, [1, 0, 0, 0]],
        [gpu.front, [0, 1, 0, 0]],
      ];
      for (const [[summer, winter], channel] of planes) {
        gl.clear(gl.DEPTH_BUFFER_BIT);
        bindTexture(0, summer);
        bindTexture(1, winter);
        bindTexture(2, gpu.depth);
        gl.uniform4f(u.uChannel, ...channel);
        gl.drawElements(gl.TRIANGLES, sceneMesh.count, gl.UNSIGNED_INT, 0);
      }

      if (season > 0.3) {
        gl.useProgram(snow.program);
        gl.disable(gl.DEPTH_TEST);
        gl.uniform1f(snow.uniforms.uTime, calm ? 7 : time / 1000);
        gl.uniform1f(snow.uniforms.uSeason, season * (1 - camera.flight));
        gl.uniform1f(snow.uniforms.uPan, -(camera.x + camera.hoverX));
        gl.uniform1f(snow.uniforms.uPixelRatio, pixelRatio * (stacked ? 0.85 : 1));
        gl.bindVertexArray(flakes.vao);
        gl.drawArrays(gl.POINTS, 0, stacked ? 260 : flakes.count);
        gl.enable(gl.DEPTH_TEST);
        gl.useProgram(surface.program);
      }
      hooks.onProject(projector(view));
    }

    gl.bindVertexArray(photoMesh.vao);
    for (const layer of layers) {
      if (!layer.photo.color || layer.opacity <= 0) continue;
      const { shot } = layer;
      const fit = fitPhoto(layer);
      const x = clamp(-1.05, 1.05, layer.x + camera.hoverX * 0.35);
      const y = layer.y + camera.hoverY;
      const sway = calm ? 0 : Math.sin(time / 2600) * 0.12;

      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniform1i(u.uPhoto, 1);
      gl.uniform1f(u.uOpacity, layer.opacity);
      gl.uniform1f(u.uMargin, 0.07);
      gl.uniform1f(u.uFocal, fit.focal);
      gl.uniform2f(u.uSize, shot.width, shot.height);
      gl.uniform2f(u.uRange, 1 - 1 / shot.range, 1 / shot.range);
      gl.uniformMatrix3fv(u.uRotation, false, columns(rotation(x * fit.maxYaw + layer.turn, y * 0.025)));
      gl.uniform3f(
        u.uCamera,
        (x + sway) * 0.055 * fit.distance,
        y * 0.03 * fit.distance,
        layer.dolly * fit.distance
      );
      gl.uniform4f(
        u.uView,
        (2 * fit.screenFocal) / width,
        (2 * fit.screenFocal) / height,
        0,
        1 - fit.free / height
      );
      gl.uniform4f(u.uChannel, 1, 0, 0, 0);
      bindTexture(0, layer.photo.color);
      bindTexture(1, layer.photo.color);
      bindTexture(2, layer.photo.depth);
      gl.drawElements(gl.TRIANGLES, photoMesh.count, gl.UNSIGNED_INT, 0);
    }
  }

  // ---------- Harakat ----------

  function animate<Key extends string>(
    owner: Record<Key, number>,
    key: Key,
    to: number,
    duration: number,
    ease = easeInOut,
    delay = 0
  ) {
    return new Promise<void>((done) => {
      tweens = tweens.filter((tween) => {
        const replaced = tween.owner === owner && tween.key === key;
        if (replaced) tween.done();
        return !replaced;
      });
      const start = performance.now() + (calm ? 0 : delay);
      tweens.push({ owner, key, from: null, to, start, duration: calm ? 0 : duration, ease, done });
      dirty = true;
    });
  }

  // Odam o'zi boshqara boshlasa, shu harakat jimgina to'xtaydi
  function drop(owner: object, key: string) {
    tweens = tweens.filter((tween) => tween.owner !== owner || tween.key !== key);
  }

  function runTweens(now: number) {
    for (const tween of [...tweens]) {
      if (now < tween.start || !tweens.includes(tween)) continue;
      const owner = tween.owner as Record<string, number>;
      tween.from ??= owner[tween.key];
      const progress = tween.duration ? clamp(0, 1, (now - tween.start) / tween.duration) : 1;
      owner[tween.key] = lerp(tween.from, tween.to, tween.ease(progress));
      if (progress >= 1) {
        tweens = tweens.filter((other) => other !== tween);
        tween.done();
      }
    }
  }

  function moveCamera(elapsed: number) {
    const ease = 1 - Math.exp(-elapsed / 110);
    for (const mover of [camera, ...layers.slice(-1)]) {
      if (!drag && Math.abs(mover.speed) > 1e-4) {
        mover.targetX = clamp(-1, 1, mover.targetX + mover.speed * elapsed);
        mover.speed *= Math.exp(-elapsed / 260);
        dirty = true;
      }
      if (Math.abs(mover.targetX - mover.x) + Math.abs(mover.targetY - mover.y) > 4e-4) {
        mover.x += (mover.targetX - mover.x) * ease;
        mover.y += (mover.targetY - mover.y) * ease;
        dirty = true;
      }
    }
    if (Math.abs(camera.hoverTargetX - camera.hoverX) + Math.abs(camera.hoverTargetY - camera.hoverY) > 5e-4) {
      camera.hoverX += (camera.hoverTargetX - camera.hoverX) * ease * 0.5;
      camera.hoverY += (camera.hoverTargetY - camera.hoverY) * ease * 0.5;
      dirty = true;
    }
  }

  // Qurilma ulgurmasa, aniqlikni pasaytirib silliqlikni saqlaymiz
  const pace = { frames: 0, total: 0 };
  function keepPace(elapsed: number) {
    if (elapsed > 500) return;
    pace.frames++;
    pace.total += elapsed;
    if (pace.frames < 40) return;
    if (pace.total / pace.frames > 32 && pixelRatio > 1) {
      pixelRatio = Math.max(1, pixelRatio * 0.75);
      refresh();
    }
    pace.frames = pace.total = 0;
  }

  let request = 0;
  let drewLast = false;

  function tick(now: number) {
    request = requestAnimationFrame(tick);
    const elapsed = now - time;
    time = now;
    if (tweens.length) {
      runTweens(now);
      dirty = true;
    }
    moveCamera(Math.min(50, elapsed));

    const alive = !calm && (current !== null || season > 0.3);
    const drawing = gpu !== null && (dirty || alive);
    if (drawing) {
      dirty = false;
      draw();
      if (drewLast) keepPace(elapsed);
    }
    drewLast = drawing;
  }

  /** Birinchi ekran ko'rinmay qolsa, chizish to'xtaydi */
  function setVisible(visible: boolean) {
    cancelAnimationFrame(request);
    request = 0;
    if (!visible) return;
    time = performance.now();
    dirty = true;
    request = requestAnimationFrame(tick);
  }

  // ---------- Fasl ----------

  function setSeason(value: number) {
    season = clamp(0, 1, value);
    dirty = true;
    hooks.onSeason(season);
  }

  const seasonTrack = {
    get value() {
      return season;
    },
    set value(value: number) {
      setSeason(value);
    },
  };

  /** Kirish: qarama-qarshi fasl ko'rinadi, keyin qor yog'adi yoki eriydi, kamera bir aylanib qaytadi */
  function playIntro(to: number, delay: number) {
    animate(seasonTrack, 'value', to, 3800, easeInOut, delay + 400);
    animate(camera, 'targetX', -0.75, 2400, easeInOut, delay).then(() => {
      animate(camera, 'targetX', 0, 2700);
    });
  }

  function chooseSeason(value: number) {
    drop(seasonTrack, 'value');
    setSeason(value);
  }

  // ---------- Joyga kirish, varaqlash, chiqish ----------

  function report(moving = false) {
    const place = current?.id ?? null;
    hooks.onView({ selected: opening ?? place, place, index: current?.index ?? 0, moving });
  }

  function createLayer(shot: Shot): Layer {
    return {
      shot,
      photo: getPhoto(shot),
      opacity: 0,
      zoom: layout.stacked ? 1.14 : 1.27,
      x: shot.start,
      y: 0,
      targetX: shot.start,
      targetY: 0,
      speed: 0,
      turn: 0,
      dolly: 0,
    };
  }

  function crossfade(layer: Layer, duration: number, entering = false) {
    const below = layers.at(-1);
    if (below && !entering) {
      drop(below, 'opacity');
      below.opacity = 1;
    }
    layers = below ? [below, layer] : [layer];
    animate(layer, 'opacity', 1, duration, linear).then(() => {
      if (layers.at(-1) === layer) layers = [layer];
    });
  }

  async function open(id: PlaceId) {
    if ((opening ?? current?.id) === id) return;
    const mine = ++ticket;

    if (!gpu || current?.id === id) {
      opening = null;
      if (current?.id !== id) current = { id, index: 0 };
      report();
      return;
    }

    opening = id;
    const entering = current === null;
    const [goalU, goalV] = anchors[flightAnchor(id)];
    if (entering) {
      const redirect = camera.flight > 0.03 ? 600 : 0;
      animate(camera, 'goalU', goalU, redirect);
      animate(camera, 'goalV', goalV, redirect);
      animate(camera, 'flight', 1, 1150);
    }
    report(entering);

    const layer = createLayer(shots[id][0]);
    layer.dolly = entering ? -0.2 : -0.1;
    layer.x -= entering ? 0.35 : 0.2;
    await Promise.all([layer.photo.ready, wait(entering && !calm ? 520 : 0)]);
    if (mine !== ticket) return;

    opening = null;
    current = { id, index: 0 };
    if (!entering) Object.assign(camera, { goalU, goalV });
    report(entering);
    crossfade(layer, entering ? 480 : 420, entering);
    animate(layer, 'dolly', 0, 1300, easeOut);
    shots[id].slice(1).forEach(getPhoto);
    if (entering) {
      await wait(calm ? 0 : 300);
      if (mine === ticket) report();
    }
  }

  async function turn(direction: number) {
    if (!current) return;
    const mine = ++ticket;
    const list = shots[current.id];
    opening = null;
    current = { ...current, index: (current.index + direction + list.length) % list.length };
    report();
    if (!gpu) return;

    const layer = createLayer(list[current.index]);
    layer.turn = 0.16 * direction;
    await layer.photo.ready;
    if (mine !== ticket) return;

    const previous = layers.at(-1);
    if (previous) animate(previous, 'turn', -0.16 * direction, 560, easeOut);
    crossfade(layer, 420);
    animate(layer, 'turn', 0, 720, easeOut);
  }

  async function close() {
    if (!current && !opening) return; // yopiq yoki allaqachon yopilyapti
    const mine = ++ticket;
    const leaving = current;
    opening = current = null;

    if (!gpu) {
      report();
      return;
    }

    // Kamera qaytib kelguncha joy yozuvi o'rnida turadi (ko'rinmaydi)
    hooks.onView({ selected: null, place: leaving?.id ?? null, index: leaving?.index ?? 0, moving: true });
    layers = layers.slice(-1);
    for (const layer of layers) {
      animate(layer, 'dolly', -0.2, 700);
      animate(layer, 'opacity', 0, 430, linear, 140);
    }
    await animate(camera, 'flight', 0, leaving ? 1050 : 600 * camera.flight, easeInOut, leaving ? 140 : 0);
    if (mine !== ticket) return;
    layers = [];
    report();
  }

  /** Ustiga sichqoncha kelganda birinchi surat oldindan yuklanadi */
  function preload(id: PlaceId) {
    if (gpu) getPhoto(shots[id][0]);
  }

  // ---------- Surish ----------

  const dragWidth = (mover: Mover, toRight: boolean) => {
    if (mover === camera) return Math.max((toRight ? frame.right : frame.left) * frame.scale, layout.width * 0.26);
    const fit = fitPhoto(mover as Layer);
    return Math.max(60, fit.maxYaw * fit.screenFocal);
  };

  function onPointerDown(event: PointerEvent) {
    if (!gpu || event.button || (event.target as Element).closest('a')) return;
    const mover = current ? layers.at(-1) : camera;
    if (!mover) return;
    drag = {
      pointer: event.pointerId,
      mover,
      startX: event.clientX,
      startY: event.clientY,
      fromX: mover.targetX,
      fromY: mover.targetY,
      lastX: event.clientX,
      lastTime: event.timeStamp,
      speed: 0,
      beyond: 0,
    };
    mover.speed = 0;
    drop(mover, 'targetX');
    stage.setPointerCapture(event.pointerId);
    stage.dataset.dragging = '';
  }

  function onPointerMove(event: PointerEvent) {
    if (event.pointerType === 'mouse' && !drag) {
      const box = stage.getBoundingClientRect();
      camera.hoverTargetX = ((event.clientX - box.left) / box.width - 0.5) * 0.34;
      camera.hoverTargetY = ((event.clientY - box.top) / box.height - 0.5) * 0.6;
    }
    if (!drag || event.pointerId !== drag.pointer) return;

    const { mover } = drag;
    const width = dragWidth(mover, event.clientX < drag.startX);
    const wanted = drag.fromX - (event.clientX - drag.startX) / width;
    mover.targetX = clamp(-1, 1, wanted);
    if (!layout.stacked) {
      mover.targetY = clamp(-1, 1, drag.fromY - (event.clientY - drag.startY) / (layout.height * 0.4));
    }
    drag.beyond = (wanted - mover.targetX) * width;

    const elapsed = event.timeStamp - drag.lastTime;
    if (elapsed > 0) {
      drag.speed = lerp(drag.speed, -(event.clientX - drag.lastX) / width / elapsed, 0.5);
      drag.lastX = event.clientX;
      drag.lastTime = event.timeStamp;
    }
  }

  function onPointerEnd(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const { mover, speed, beyond } = drag;
    drag = null;
    delete stage.dataset.dragging;
    mover.speed = clamp(-0.004, 0.004, speed);
    // Suratni chetidan oshirib surish keyingisiga o'tkazadi
    if (current && event.type === 'pointerup' && Math.abs(beyond) > 56) {
      mover.speed = 0;
      turn(Math.sign(beyond));
    }
  }

  const options = { signal: listeners.signal };
  stage.addEventListener('pointerdown', onPointerDown, options);
  stage.addEventListener('pointermove', onPointerMove, options);
  stage.addEventListener('pointerup', onPointerEnd, options);
  stage.addEventListener('pointercancel', onPointerEnd, options);
  stage.addEventListener(
    'pointerleave',
    () => {
      if (!drag) camera.hoverTargetX = camera.hoverTargetY = 0;
    },
    options
  );

  /** Klaviatura: umumiy manzarada kamerani suradi */
  function nudge(direction: number) {
    drop(camera, 'targetX');
    camera.targetX = clamp(-1, 1, camera.targetX + direction * 0.35);
  }

  function destroy() {
    attempt++;
    ticket++;
    cancelAnimationFrame(request);
    listeners.abort();
    tweens = [];
    for (const photo of photos.values()) {
      gl?.deleteTexture(photo.color);
      gl?.deleteTexture(photo.depth);
    }
    photos.clear();
    if (gl && gpu) {
      [gpu.depth, ...gpu.back, ...gpu.front].forEach((texture) => gl.deleteTexture(texture));
      gl.deleteProgram(gpu.surface.program);
      gl.deleteProgram(gpu.snow.program);
    }
    gpu = null;
  }

  return {
    calm,
    connect,
    resize,
    refresh,
    setVisible,
    setSeason: chooseSeason,
    playIntro,
    open,
    turn,
    close,
    preload,
    nudge,
    destroy,
  };
}
