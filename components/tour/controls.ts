import { places, SUMMER_VIEW, viewpoints, WINTER_VIEW, type PlaceId } from './content';
import { clamp, distance, lerp } from './math';
import { eyeOf, isSavingData, type Scene, type View } from './scene';

// Kamerani boshqarish: surish, ikki barmoq bilan yaqinlashtirish, joyga uchish va odam
// tegmaguncha o'zi aylanib chiqish. Kamera har doim haqiqiy surat olingan joyda to'xtaydi.

export type Layout = {
  width: number;
  height: number;
  /** Tepa menyu ostidagi chiziq */
  top: number;
  /** Pastdagi tugmalar egallagan balandlik */
  controls: number;
  /** Ochiq joy varag'i chapda bo'lsa o'ng cheti, pastda bo'lsa tepa cheti */
  panel: { side: 'left' | 'bottom'; edge: number };
};

export type Controls = ReturnType<typeof createControls>;

type Options = {
  layout: Layout;
  place: PlaceId | null;
  /** Qish oylari: manzara qishki suratdan boshlanadi */
  isWinter: boolean;
  onChange: (state: { viewpoint: number; isWinter: boolean }) => void;
  onTouch: () => void;
};

type Pointer = { x: number; y: number };

const DEGREE = Math.PI / 180;
// Orqa tomondan surat yo'q: aylanish suratga olingan tomonlar bilan cheklanadi
const MIN_AZIMUTH = -240 * DEGREE;
const MAX_AZIMUTH = -92 * DEGREE;
const AUTO_ROUTE = [SUMMER_VIEW, 3, 4];

const nearestTurn = (angle: number, to: number) => angle + Math.round((to - angle) / (2 * Math.PI)) * 2 * Math.PI;
/** Gorizontal kenglikdan (gradus) vertikal burchak (radian) */
const verticalFov = (angle: number, aspect: number) =>
  Math.min(80 * DEGREE, 2 * Math.atan(Math.tan((angle * DEGREE) / 2) / aspect));

export function createControls(scene: Scene, stage: HTMLElement, options: Options) {
  const listeners = new AbortController();
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const route = options.isWinter ? [WINTER_VIEW, ...AUTO_ROUTE] : AUTO_ROUTE;
  const { goal, camera } = scene;

  let { layout, place, isWinter } = options;
  let viewpoint = isWinter ? WINTER_VIEW : SUMMER_VIEW;
  let base = overview(viewpoint); // shu ko'rinishning to'liq holati, yaqinlashtirish shunga nisbatan
  let canTour = !place && !calm && !isSavingData(); // o'zi aylanib chiqadi
  let isTouched = false;
  let waited = 0; // shu ko'rinishda turgan vaqt, soniya
  let isNextRequested = false;

  // ---------- Kamera qayerda turadi ----------

  function overview(index: number): View {
    const { width, height, controls } = layout;
    const aspect = width / height;
    const { station, narrow, wide, range } = viewpoints[index];
    const part = clamp(0, 1, (aspect - 0.6) / 0.9);
    const [u, v, angle] = narrow.map((value, i) => lerp(value, wide[i], part));
    const view = scene.viewFrom(station, u, v, range);
    while (view.azimuth > -60 * DEGREE) view.azimuth -= 2 * Math.PI;
    const fov = verticalFov(angle, aspect);
    // Tik ekranda suratning pastki cheti tugmalar ortiga to'g'rilanadi: bino ochiq joyda, tepada osmon
    const { focal, aspect: photoAspect } = scene.stations[station];
    const photoBottom = ((1 - v) * photoAspect) / focal / Math.tan(fov / 2);
    const covered = Math.max(0.035, ((1 - part) * 0.78 * controls) / height);
    const shiftY = clamp((part - 1) * 0.4, 0.4, 1 - 2 * covered - photoBottom);
    return { ...view, fov, shiftX: 0, shiftY };
  }

  /** Nishon varaqdan ochiq qolgan joyning o'rtasiga tushadi */
  function placeView(id: PlaceId): View {
    const { width, height, top, panel } = layout;
    const { station, u, v, angle, range } = places[id].shot;
    const isLeft = panel.side === 'left';
    const covered = isLeft ? panel.edge / width : 0;
    const middle = isLeft ? (top + height) / 2 : (top + panel.edge) / 2;
    return {
      ...scene.viewFrom(station, u, v, range),
      fov: verticalFov(angle / (1 - covered), width / height),
      shiftX: -covered,
      shiftY: (2 * middle) / height - 1,
    };
  }

  function travel(to: View, seconds?: number) {
    to.azimuth = nearestTurn(to.azimuth, camera.azimuth);
    base = { ...to, target: [...to.target] };
    const far = Math.sqrt(distance(eyeOf(camera), eyeOf(to)));
    const duration = 0.75 + far * 0.2 + Math.abs(to.azimuth - camera.azimuth) * 0.45;
    scene.fly(to, seconds ?? clamp(0.8, 3.4, duration));
  }
  const settle = (seconds?: number) => travel(place ? placeView(place) : overview(viewpoint), seconds);

  // ---------- Ko'rinish, fasl, joy ----------

  const report = () => options.onChange({ viewpoint, isWinter });

  const loadOverview = (index: number) => scene.load(viewpoints[index].station, overview(index).fov);

  function goTo(index: number, winter: boolean, seconds?: number) {
    viewpoint = index;
    isWinter = winter;
    waited = 0;
    isNextRequested = false;
    scene.setWinter(winter);
    if (winter) scene.loadWinter().catch(() => {});
    loadOverview(index)
      .then(() => {
        // Odam yana aylantirishi mumkin: ikki yon tomonning yengil suratlari tayyor tursin
        if (!isTouched || viewpoint !== index) return;
        for (const next of [neighbour(-1), neighbour(1)]) {
          if (next !== undefined) scene.loadSurface(viewpoints[next].station).catch(() => {});
        }
      })
      .catch(() => {});
    settle(seconds);
    report();
  }

  function setSeason(winter: boolean) {
    touch();
    if (winter && viewpoint !== WINTER_VIEW) return goTo(WINTER_VIEW, true);
    isWinter = winter;
    scene.setWinter(winter);
    if (winter) scene.loadWinter().catch(() => {});
    if (scene.goal.fov !== base.fov) settle();
    report();
  }

  function show(id: PlaceId | null, next: Layout) {
    layout = next;
    if (place === id) return;
    place = id;
    if (!id) return goTo(viewpoint, isWinter);
    touch();
    scene.load(places[id].shot.station, placeView(id).fov).catch(() => {});
    settle();
  }

  /** Yonma-yon turgan ko'rinishlar azimut tartibida */
  function neighbour(direction: number) {
    const order = viewpoints.map((_, i) => i).sort((a, b) => overview(a).azimuth - overview(b).azimuth);
    return order[order.indexOf(viewpoint) + direction];
  }
  function step(direction: number) {
    const next = neighbour(direction);
    if (place || next === undefined) return;
    touch();
    goTo(next, false);
  }

  function touch() {
    if (isTouched) return;
    isTouched = true;
    options.onTouch();
  }

  // ---------- Odam tegmaguncha o'zi uchadi ----------

  function tick(seconds: number) {
    if (!canTour || isTouched || pointers.size || scene.isFlying()) return;
    waited += seconds;
    const next = route[(route.indexOf(viewpoint) + 1) % route.length];
    const { station } = viewpoints[next];
    if (!isNextRequested) {
      isNextRequested = true;
      loadOverview(next).catch(() => {});
    }
    if (waited < (isWinter ? 5.5 : 3.6) || !scene.hasPhoto(station)) return;
    if (isWinter) {
      // Avval qor eriydi, keyin kamera uchadi
      isWinter = false;
      waited = 1;
      scene.setWinter(false);
      report();
      return;
    }
    goTo(next, options.isWinter && next === WINTER_VIEW, 5.2);
    if (next === route[0]) canTour = false; // bir marta to'liq aylanib, boshlagan joyida to'xtaydi
  }

  // ---------- Barmoq va sichqoncha ----------

  const pointers = new Map<number, Pointer>();
  let start: Pointer = { x: 0, y: 0 };
  let startAzimuth = 0;
  let isDragging = false;
  let gap = 0; // ikki barmoq orasi

  const isZoomed = () => goal.fov < base.fov * 0.86;

  /** Yaqinlashtirilgan holatda kamera joyidan jilmay buriladi, surat aniq qoladi */
  function look(dx: number, dy: number) {
    const eye = eyeOf(goal);
    const perPixel = goal.fov / layout.height;
    const room = Math.max(0, base.fov - goal.fov) / 2;
    const roomX = (room * layout.width) / layout.height + 0.02;
    const roomY = room + 0.02;
    const azimuth = goal.azimuth + (dx * perPixel) / Math.cos(goal.elevation);
    goal.azimuth = clamp(base.azimuth - roomX, base.azimuth + roomX, azimuth);
    goal.elevation = clamp(base.elevation - roomY, base.elevation + roomY, goal.elevation - dy * perPixel);
    const ahead = eyeOf({ ...goal, target: [0, 0, 0] });
    goal.target = [eye[0] - ahead[0], eye[1] - ahead[1], eye[2] - ahead[2]];
  }

  /** at: ekranda joyidan siljimaydigan nuqta (barmoqlar orasi yoki sichqoncha) */
  function zoom(factor: number, at?: Pointer) {
    const station = place ? places[place].shot.station : viewpoints[viewpoint].station;
    const screenPixels = layout.height * Math.min(3, scene.screenRatio);
    // Suratning o'z aniqligidan 1.7 baravar kattalashtirish mumkin
    const { focal } = scene.stations[station];
    const closest = 2 * Math.atan(screenPixels / (2 * focal * scene.sourceWidth(station) * 1.7));
    scene.stop();
    scene.setPull(10);
    const before = goal.fov;
    goal.fov = clamp(Math.min(base.fov * 0.6, closest), base.fov, before * factor);
    const half = layout.height / 2;
    const angle = (offset: number, fov: number) => Math.atan((offset * Math.tan(fov / 2)) / half);
    const drift = (offset: number) => ((angle(offset, goal.fov) - angle(offset, before)) * layout.height) / goal.fov;
    const box = stage.getBoundingClientRect();
    look(
      at ? drift(at.x - box.left - (layout.width / 2) * (1 - goal.shiftX)) : 0,
      at ? drift(at.y - box.top - half * (1 + goal.shiftY)) : 0
    );
    if (goal.fov > base.fov * 0.98) {
      Object.assign(goal, { azimuth: base.azimuth, elevation: base.elevation, target: [...base.target] });
    }
  }

  function turn(dx: number, dy: number) {
    scene.stop();
    scene.setPull(11);
    const [min, max] = place ? [base.azimuth - 0.5, base.azimuth + 0.5] : [MIN_AZIMUTH, MAX_AZIMUTH];
    goal.azimuth = clamp(min, max, goal.azimuth - dx * Math.min(0.0062, 2.6 / layout.width));
    goal.elevation = clamp(
      Math.min(0.05, base.elevation),
      Math.max(0.62, base.elevation),
      goal.elevation + dy * 0.0034
    );
    goal.distance = base.distance;
  }

  function onPointerDown(event: PointerEvent) {
    if (event.button) return;
    if (!pointers.size) {
      start = { x: event.clientX, y: event.clientY };
      startAzimuth = camera.azimuth;
      isDragging = false;
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    gap = 0;
  }

  function onPointerMove(event: PointerEvent) {
    const pointer = pointers.get(event.pointerId);
    if (!pointer) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;

    if (!isDragging && pointers.size === 1) {
      const [x, y] = [Math.abs(event.clientX - start.x), Math.abs(event.clientY - start.y)];
      // Barmoq tik yursa sahifa suriladi, manzara emas
      const isMeant = event.pointerType === 'touch' ? x > 8 && x > y : x + y > 6;
      if (!isMeant) return;
    }
    if (!isDragging) {
      isDragging = true;
      stage.setPointerCapture(event.pointerId);
      stage.dataset.dragging = '';
      touch();
    }
    pointer.x = event.clientX;
    pointer.y = event.clientY;

    if (pointers.size > 1) {
      const [a, b] = [...pointers.values()];
      const between = Math.hypot(a.x - b.x, a.y - b.y);
      if (gap) zoom(gap / Math.max(20, between), { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      gap = between;
      if (isZoomed()) look(dx / 2, dy / 2);
    } else if (isZoomed()) {
      look(dx, dy);
      scene.setPull(16);
    } else {
      turn(dx, dy);
    }
  }

  function onPointerEnd(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return;
    gap = 0;
    if (pointers.size) return;
    delete stage.dataset.dragging;
    if (!isDragging) return;
    isDragging = false;
    if (isZoomed()) return;
    if (place) return settle(1.1);

    // Qo'yib yuborilganda eng yaqin haqiqiy suratga borib to'xtaydi
    const turned = goal.azimuth - startAzimuth;
    const offsets = viewpoints.map((_, i) => Math.abs(overview(i).azimuth - goal.azimuth));
    let nearest = offsets.indexOf(Math.min(...offsets));
    if (nearest === viewpoint && Math.abs(turned) > 0.12) nearest = neighbour(Math.sign(turned)) ?? nearest;
    goTo(nearest, isWinter && nearest === WINTER_VIEW);
  }

  const { signal } = listeners;
  stage.addEventListener('pointerdown', onPointerDown, { signal });
  stage.addEventListener('pointermove', onPointerMove, { signal });
  window.addEventListener('pointerup', onPointerEnd, { signal });
  window.addEventListener('pointercancel', onPointerEnd, { signal });
  // Ikki barmoqda sahifa emas, surat kattalashadi
  const keepPage = (event: TouchEvent) => {
    if (event.touches.length > 1 && event.cancelable) event.preventDefault();
  };
  stage.addEventListener('touchstart', keepPage, { signal, passive: false });
  stage.addEventListener('touchmove', keepPage, { signal, passive: false });
  // G'ildirak sahifani aylantiradi; Ctrl bilan yoki sensorli panelda ikki barmoq bilan surat yaqinlashadi
  stage.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      touch();
      zoom(Math.exp(clamp(-60, 60, event.deltaY) * 0.0088), { x: event.clientX, y: event.clientY });
    },
    { signal, passive: false }
  );

  // Birinchi kadr: varaq havola bilan ochilgan bo'lsa ham umumiy ko'rinishdan uchib boradi
  scene.setWinter(isWinter);
  scene.fly(base, 0);
  if (place) settle();
  report();

  return {
    tick,
    show,
    /** Birinchi ko'rinishning to'liq surati */
    loadFirst: () => loadOverview(viewpoint),
    goTo: (index: number) => {
      touch();
      goTo(index, isWinter && index === WINTER_VIEW);
    },
    setSeason,
    step,
    zoom: (factor: number) => {
      touch();
      zoom(factor);
    },
    isHeld: () => pointers.size > 0,
    resize(next: Layout) {
      layout = next;
      settle(0);
    },
    destroy: () => listeners.abort(),
  };
}
