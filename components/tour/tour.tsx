'use client';

import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { Snowflake, Sun } from 'lucide-react';
import { useLanguage } from '@/lib/language-context';
import {
  isPlace,
  placeIds,
  places,
  SUMMER_VIEW,
  tourCopy,
  viewpoints,
  WINTER_VIEW,
  type PlaceId,
} from './content';
import type { Controls, Layout } from './controls';
import { PhotoViewer, type PhotoViewerHandle } from './photo-viewer';
import { PlacePanel } from './place-panel';
import type { Scene } from './scene';
import styles from './tour.module.css';

const HASH = '#tour-';
const HEADER_HEIGHT = 96;

const placeFromHash = () => {
  const id = window.location.hash.startsWith(HASH) ? window.location.hash.slice(HASH.length) : '';
  return isPlace(id) ? id : null;
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type Box = { left: number; top: number; right: number; bottom: number };
const isTouching = (a: Box, b: Box) =>
  a.left < b.right + 5 && a.right > b.left - 5 && a.top < b.bottom + 3 && a.bottom > b.top - 3;

/**
 * Birinchi ekran: mehmonxonaning 3D ko'rinishi. Avval surat va tugmalar chiqadi, 3D orqada
 * tayyorlanib, xuddi shu ko'rinishdan davom etadi. 3D ishlamasa, joylar suratlarda ochilaveradi.
 */
export function Tour({ isWinterSeason }: { isWinterSeason: boolean }) {
  const { language } = useLanguage();
  const copy = tourCopy[language];

  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const posterRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const introRef = useRef<HTMLDivElement>(null);
  const dotsRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLParagraphElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const viewerRef = useRef<PhotoViewerHandle>(null);
  const tagRefs = useRef<Partial<Record<PlaceId, HTMLAnchorElement | null>>>({});
  const chipRefs = useRef<Partial<Record<PlaceId, HTMLAnchorElement | null>>>({});
  const controlsRef = useRef<Controls | null>(null);
  const measureRef = useRef<() => Layout>(null);

  // loading: poster turibdi, ready: 3D tayyor, scene: 3D ko'rinib turibdi, plain: 3D ishlamadi
  const [mode, setMode] = useState<'loading' | 'ready' | 'scene' | 'plain'>('loading');
  const [place, setPlace] = useState<PlaceId | null>(null);
  const [lastPlace, setLastPlace] = useState<PlaceId | null>(null);
  const [isTouched, setIsTouched] = useState(false);
  const [{ viewpoint, isWinter }, setScene] = useState({
    viewpoint: isWinterSeason ? WINTER_VIEW : SUMMER_VIEW,
    isWinter: isWinterSeason,
  });
  const placeRef = useRef(place);

  useEffect(() => {
    const section = sectionRef.current!;
    const stage = stageRef.current!;
    const canvas = canvasRef.current!;

    let scene: Scene | null = null;
    let controls: Controls | null = null;
    let attempt = new AbortController();
    let isVisible = false;
    let onceVisible = () => {};
    let layout: Layout;
    let areas: { intro: Box; bottom: number; labels: Map<PlaceId, number> };

    const measure = (): Layout => {
      const box = section.getBoundingClientRect();
      const panel = panelRef.current!;
      const isLeft = getComputedStyle(section).getPropertyValue('--panel').trim() === 'left';
      layout = {
        width: section.clientWidth,
        height: section.clientHeight,
        top: HEADER_HEIGHT,
        controls: box.bottom - dotsRef.current!.getBoundingClientRect().top,
        panel: isLeft
          ? { side: 'left', edge: panel.offsetLeft + panel.offsetWidth }
          : { side: 'bottom', edge: panel.offsetTop },
      };
      // Belgilar sarlavha va pastki tugmalar ustiga chiqmasin
      const intro = introRef.current!.getBoundingClientRect();
      const hint = hintRef.current!;
      const upper = hint.dataset.gone === undefined ? hint : dotsRef.current!;
      areas = {
        intro: {
          left: intro.left - box.left,
          top: 0,
          right: intro.right - box.left,
          bottom: intro.bottom - box.top,
        },
        bottom: upper.getBoundingClientRect().top - box.top,
        labels: new Map(placeIds.map((id) => [id, tagRefs.current[id]?.offsetWidth ?? 0])),
      };
      return layout;
    };
    measureRef.current = measure;

    const placeTags = () => {
      if (!scene || placeRef.current) return;
      const eye = scene.eye();
      const taken: Box[] = [areas.intro];
      for (const id of placeIds) {
        const tag = tagRefs.current[id];
        if (!tag) continue;
        const { at, facing } = places[id];
        const { x, y, depth } = scene.project(at);
        const [dx, dy] = [eye[0] - at[0], eye[1] - at[1]];
        const away = Math.hypot(dx, dy);
        const isTurnedAway =
          facing && (dx * facing[0] + dy * facing[1]) / away < facing[2] && (eye[2] - at[2]) / away < 0.75;
        const dot = { left: x - 12, top: y - 12, right: x + 12, bottom: y + 12 };
        const isHidden =
          depth <= 0 ||
          x < 14 ||
          x > layout.width - 14 ||
          y < HEADER_HEIGHT + 8 ||
          y > areas.bottom - 14 ||
          isTurnedAway ||
          isTouching(dot, areas.intro);
        tag.toggleAttribute('data-hidden', isHidden);
        if (isHidden) continue;

        // Nom nuqtaning o'ng yoki chap tomoniga, qayerga sig'sa o'sha yerga qo'yiladi
        const label = areas.labels.get(id)!;
        const onRight = { left: x - 12, top: y - 17, right: x + label - 16, bottom: y + 17 };
        const onLeft = { left: x - label + 16, top: y - 17, right: x + 12, bottom: y + 17 };
        const fits = (area: Box) =>
          area.left > 4 && area.right < layout.width - 4 && !taken.some((other) => isTouching(area, other));
        const wasLeft = tag.dataset.side === 'left';
        const side = wasLeft && fits(onLeft) ? 'left' : fits(onRight) ? 'right' : fits(onLeft) ? 'left' : 'none';
        tag.dataset.side = side;
        tag.style.transform = `translate3d(${(side === 'left' ? x - label + 44 : x).toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        taken.push(side === 'left' ? onLeft : side === 'right' ? onRight : dot);
      }
    };

    const reveal = () => {
      if (!scene || canvas.dataset.shown !== undefined) return;
      canvas.dataset.shown = '';
      scene.drawNow();
      if (isVisible) scene.start();
      setMode('scene');
    };

    const connect = async () => {
      attempt.abort();
      attempt = new AbortController();
      const { signal } = attempt;
      try {
        // Og'ir fayllar faqat birinchi ekran ko'rinib turganda va poster chiqib bo'lgach so'raladi.
        // "/#rooms" kabi havolada brauzer avval o'sha bo'limga tushib oladi
        const { hash } = window.location;
        if (hash && hash !== '#home' && !placeFromHash()) await wait(1500);
        if (!isVisible) await new Promise<void>((resolve) => (onceVisible = resolve));
        await posterRef.current?.decode().catch(() => {});
        const [{ createScene }, { createControls }] = await Promise.all([import('./scene'), import('./controls')]);
        if (signal.aborted) return;
        const first = viewpoints[isWinterSeason ? WINTER_VIEW : SUMMER_VIEW].station;
        const created = await createScene(canvas, {
          first,
          signal,
          onProgress: (part) => hintRef.current?.style.setProperty('--progress', part.toFixed(3)),
          onTick: (seconds) => controls?.tick(seconds),
          onDraw: placeTags,
          isHeld: () => controls?.isHeld() ?? false,
        });
        await Promise.all([created.loadSurface(first), isWinterSeason && created.loadWinter().catch(() => {})]);
        if (signal.aborted) {
          created.destroy();
          return;
        }
        scene = created;
        controls = createControls(scene, stage, {
          layout: measure(),
          place: placeRef.current,
          isWinter: isWinterSeason,
          onChange: setScene,
          onTouch: () => {
            setIsTouched(true);
            reveal();
          },
        });
        controlsRef.current = controls;
        setMode('ready');
        // To'liq surat kelguncha poster turadi: hira kadr ko'rinmaydi
        const photo = controls.loadFirst().catch(() => {});
        if (!isWinterSeason) await photo;
        if (!signal.aborted) reveal();
      } catch (error) {
        if (signal.aborted) return;
        console.error(error);
        setMode('plain');
      }
    };

    const disconnect = () => {
      attempt.abort();
      controls?.destroy();
      scene?.destroy();
      scene = controls = controlsRef.current = null;
      delete canvas.dataset.shown;
    };

    // Telefon videoxotirani olib qo'ysa: poster qaytadi, xotira bo'shagach 3D qayta yuklanadi
    const handleLost = (event: Event) => {
      event.preventDefault();
      disconnect();
      setMode('plain');
    };
    const handleRestored = () => void connect();
    canvas.addEventListener('webglcontextlost', handleLost);
    canvas.addEventListener('webglcontextrestored', handleRestored);

    // Birinchi ekran ko'rinmay qolsa, chizish to'xtaydi
    const visibility = new IntersectionObserver(
      ([entry]) => {
        isVisible = entry.intersectionRatio > 0.05;
        if (!isVisible) return scene?.pause();
        onceVisible();
        if (canvas.dataset.shown !== undefined) scene?.start();
      },
      { threshold: [0, 0.06] }
    );
    visibility.observe(section);

    const sizes = new ResizeObserver(() => {
      const next = measure();
      controls?.resize(next);
      if (canvas.dataset.shown !== undefined) scene?.drawNow();
    });
    sizes.observe(section);
    // Til almashsa yoki maslahat ketsa, faqat belgilar uchun joy qayta o'lchanadi
    const labels = new ResizeObserver(() => {
      measure();
      scene?.wake();
    });
    [introRef.current!, hintRef.current!, ...Object.values(tagRefs.current)].forEach((item) => item && labels.observe(item));

    void connect();
    return () => {
      canvas.removeEventListener('webglcontextlost', handleLost);
      canvas.removeEventListener('webglcontextrestored', handleRestored);
      visibility.disconnect();
      sizes.disconnect();
      labels.disconnect();
      disconnect();
    };
  }, [isWinterSeason]);

  if (place && place !== lastPlace) setLastPlace(place); // varaq yopilayotganda yozuvi o'chib qolmasin
  useEffect(() => {
    placeRef.current = place;
    const layout = measureRef.current?.();
    if (layout) controlsRef.current?.show(place, layout);
  }, [place]);
  useEffect(() => {
    measureRef.current?.();
  }, [isTouched]);

  // Telefonda ochiq varaq ustini "Aloqa" tugmasi yopmasin (FloatingContact.tsx)
  useEffect(() => {
    const section = sectionRef.current;
    const announce = (isOpen: boolean) => window.dispatchEvent(new CustomEvent('miraki:panel', { detail: isOpen }));
    if (!section || !place) return;
    const visibility = new IntersectionObserver(([entry]) => announce(entry.intersectionRatio > 0.5), { threshold: 0.5 });
    visibility.observe(section);
    return () => {
      visibility.disconnect();
      announce(false);
    };
  }, [place]);

  // Tepa menyu osmonga qarab to'q yoki och yozuvga o'tadi (header.tsx)
  const isSkyLight = !place && !isWinter && viewpoints[viewpoint].isSkyLight;
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('miraki:sky', { detail: isSkyLight }));
    return () => {
      window.dispatchEvent(new CustomEvent('miraki:sky', { detail: false }));
    };
  }, [isSkyLight]);

  // Joy ochiqligida tarixda bitta yozuv turadi: "orqaga" doim umumiy ko'rinishga olib boradi
  const isGoingBack = useRef(false);
  const nextPlace = useRef<PlaceId | null>(null);
  const go = useCallback((id: PlaceId | null) => {
    if (isGoingBack.current) {
      nextPlace.current = id; // brauzer orqaga qaytib bo'lgach ochiladi
      return;
    }
    const isInside = placeFromHash() !== null;
    if (id) {
      if (isInside) window.history.replaceState({ tour: window.history.state?.tour }, '', HASH + id);
      else window.history.pushState({ tour: true }, '', HASH + id);
    } else if (isInside && window.history.state?.tour) {
      isGoingBack.current = true;
      window.history.back();
      return;
    } else if (isInside) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    setPlace(id);
  }, []);

  // Brauzer yoki telefonning "orqaga" tugmasi joyni yopadi, logotip va "Bosh sahifa" ham
  useEffect(() => {
    const syncWithAddress = () => {
      const next = nextPlace.current;
      isGoingBack.current = false;
      nextPlace.current = null;
      if (next) go(next);
      else setPlace(placeFromHash());
    };
    const closeFromMenu = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('a[href="/#home"]')) setPlace(null);
    };
    syncWithAddress();
    window.addEventListener('popstate', syncWithAddress);
    document.addEventListener('click', closeFromMenu);
    return () => {
      window.removeEventListener('popstate', syncWithAddress);
      document.removeEventListener('click', closeFromMenu);
    };
  }, [go]);

  const linkTo = useCallback(
    (id: PlaceId | null) => ({
      href: id ? HASH + id : '#home',
      onClick: (event: MouseEvent) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        const previous = placeRef.current;
        go(id);
        // Klaviaturadan ochilsa yoki yopilsa, tanlov ham birga ko'chadi
        if (event.detail) return;
        window.setTimeout(() => {
          const next = id ? panelRef.current?.querySelector('a') : previous && chipRefs.current[previous];
          next?.focus({ preventScroll: true });
        }, 60);
      },
    }),
    [go]
  );

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const { target } = event;
      const isHere = target === document.body || sectionRef.current?.contains(target as Node);
      if (!isHere || window.scrollY > window.innerHeight / 2 || viewerRef.current?.isOpen()) return;
      const controls = controlsRef.current;
      if (event.key === 'Escape' && place) go(null);
      else if (event.key === 'ArrowRight') controls?.step(1);
      else if (event.key === 'ArrowLeft') controls?.step(-1);
      else if (target === canvasRef.current && '+=-'.includes(event.key)) controls?.zoom(event.key === '-' ? 1.25 : 0.8);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [place, go]);

  const poster = `/tour/v3/poster-${isWinterSeason ? 'winter' : 'summer'}`;

  return (
    <section
      ref={sectionRef}
      id="home"
      className={styles.tour}
      data-view={place ? 'place' : 'overview'}
      data-mode={mode}
      data-sky={isSkyLight ? 'light' : 'dark'}
    >
      <div ref={stageRef} className={styles.stage}>
        <picture>
          <source media="(max-aspect-ratio: 4/5)" srcSet={`${poster}-tall.webp 780w, ${poster}-tall-3x.webp 1170w`} sizes="100vw" />
          <img ref={posterRef} className={styles.poster} src={`${poster}.webp`} alt="" fetchPriority="high" draggable={false} />
        </picture>
        <canvas
          ref={canvasRef}
          className={styles.canvas}
          tabIndex={0}
          role="application"
          aria-label={copy.scene}
          data-cursor="EXPLORE"
        />
        <div className={styles.haze} />
        <div className={styles.tags} aria-hidden="true">
          {placeIds.map((id) => (
            <a
              key={id}
              ref={(element) => {
                tagRefs.current[id] = element;
              }}
              className={styles.tag}
              data-hidden=""
              data-cursor="EXPLORE"
              tabIndex={-1}
              draggable={false}
              {...linkTo(id)}
            >
              <i />
              <span>{copy.places[id].name}</span>
            </a>
          ))}
        </div>
      </div>

      <div ref={introRef} className={styles.intro}>
        <h1 className={styles.title}>
          <span className="sr-only">Miraki Gardens. </span>
          {copy.title}
        </h1>
        <p className={styles.lead}>{copy.lead}</p>
      </div>

      <div className={styles.controls}>
        <p ref={hintRef} className={styles.hint} role="status" data-gone={isTouched || undefined}>
          {mode === 'plain' ? copy.noScene : mode === 'loading' ? copy.loading : copy.hint}
        </p>
        <div className={styles.views}>
          <div ref={dotsRef} className={styles.dots} role="group" aria-label={copy.viewpointsLabel}>
            {copy.viewpoints.map((name, i) => (
              <button
                key={i}
                type="button"
                data-cursor="VIEW"
                aria-label={name}
                aria-current={i === viewpoint || undefined}
                onClick={() => controlsRef.current?.goTo(i)}
              />
            ))}
          </div>
          <div className={styles.season} role="group" aria-label={copy.season}>
            <button
              type="button"
              data-cursor="VIEW"
              aria-pressed={!isWinter}
              onClick={() => controlsRef.current?.setSeason(false)}
            >
              <Sun aria-hidden="true" />
              {copy.summer}
            </button>
            <button
              type="button"
              data-cursor="VIEW"
              aria-pressed={isWinter}
              onClick={() => controlsRef.current?.setSeason(true)}
            >
              <Snowflake aria-hidden="true" />
              {copy.winter}
            </button>
          </div>
        </div>
        <nav className={styles.chips} aria-label={copy.placesLabel}>
          {placeIds.map((id) => (
            <a
              key={id}
              ref={(element) => {
                chipRefs.current[id] = element;
              }}
              data-cursor="EXPLORE"
              {...linkTo(id)}
            >
              {copy.places[id].name}
            </a>
          ))}
        </nav>
      </div>

      <PlacePanel
        ref={panelRef}
        place={lastPlace}
        isOpen={place !== null}
        linkTo={linkTo}
        onClose={() => go(null)}
        onPhoto={(index) => viewerRef.current?.open(index)}
      />
      <PhotoViewer ref={viewerRef} place={lastPlace} />
    </section>
  );
}
