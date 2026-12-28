'use client';

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLanguage } from '@/lib/language-context';
import { cn } from '@/lib/utils';
import {
  anchorIds,
  anchorPlace,
  anchors,
  isPlace,
  isRoom,
  menuAnchor,
  roomIds,
  shots,
  tourCopy,
  type AnchorId,
  type PlaceId,
} from './content';
import { createEngine, smoothstep, type Engine, type Point, type Project, type View } from './engine';
import { SeasonSlider, type SeasonSliderHandle } from './season-slider';
import styles from './tour.module.css';

const HASH = '#tour-';
const INK = [19, 35, 27];
const CREAM = [245, 240, 232];
// LoadingScreen shuncha vaqt ekranni yopib turadi: kirish harakati undan keyin boshlanadi
const LOADING_SCREEN_MS = 2100;

const byAnchor = <T,>(value: (id: AnchorId) => T) =>
  Object.fromEntries(anchorIds.map((id) => [id, value(id)])) as Record<AnchorId, T>;

const placeFromHash = () => {
  const id = window.location.hash.startsWith(HASH) ? window.location.hash.slice(HASH.length) : '';
  return isPlace(id) ? id : null;
};

// Dekabr–fevralda qishki, qolgan oylarda yozgi manzara bilan ochiladi
const currentSeason = () => ([11, 0, 1].includes(new Date().getMonth()) ? 1 : 0);

const openBooking = () => window.dispatchEvent(new Event('miraki:open-booking'));

export function Tour() {
  const { language, t } = useLanguage();
  const copy = tourCopy[language];

  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const introRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const placeRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const sliderRef = useRef<SeasonSliderHandle>(null);
  const gradientRef = useRef<SVGLinearGradientElement>(null);
  const labels = useRef(byAnchor<HTMLAnchorElement | null>(() => null));
  const dots = useRef(byAnchor<HTMLAnchorElement | null>(() => null));
  const lines = useRef(byAnchor<SVGGElement | null>(() => null));
  const engineRef = useRef<Engine | null>(null);
  const seasonRef = useRef(0);
  const hasChosenSeason = useRef(false);

  const [mode, setMode] = useState<'plain' | 'scene'>('plain');
  const [view, setView] = useState<View>({ selected: null, place: null, index: 0, moving: false });
  const [shown, setShown] = useState<{ place: PlaceId; index: number } | null>(null);
  const [hovered, setHovered] = useState<AnchorId | null>(null);
  const [needsWinterPoster, setNeedsWinterPoster] = useState(false);
  const [isSummerSky, setIsSummerSky] = useState(true);

  useEffect(() => {
    const section = sectionRef.current;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const intro = introRef.current;
    const title = titleRef.current;
    const place = placeRef.current;
    const nav = navRef.current;
    if (!section || !stage || !canvas || !intro || !title || !place || !nav) return;

    const mountedAt = performance.now();
    const target = currentSeason();
    const lineStarts = byAnchor<Point>(() => [0, 0]);
    let started = false;

    const showSeason = (season: number) => {
      seasonRef.current = season;
      const dusk = smoothstep(0.12, 0.42, season);
      const text = INK.map((channel, i) => Math.round(channel + (CREAM[i] - channel) * dusk));
      section.style.setProperty('--winter', season.toFixed(3));
      section.style.setProperty('--dusk', dusk.toFixed(3));
      section.style.setProperty('--sky-text', `rgb(${text.join(' ')})`);
      sliderRef.current?.show(season);
      setIsSummerSky(dusk < 0.5);
    };

    // Nuqtalar va nomlardan tushgan chiziqlar kamera bilan birga yuradi
    const drawLines = (project: Project) => {
      for (const id of anchorIds) {
        const [x, y] = project(...anchors[id]);
        const [startX, startY] = lineStarts[id];
        const length = Math.hypot(x - startX, y - startY) || 1;
        const dot = dots.current[id];
        if (dot) dot.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        for (const line of lines.current[id]?.children ?? []) {
          line.setAttribute('x1', startX.toFixed(1));
          line.setAttribute('y1', startY.toFixed(1));
          line.setAttribute('x2', (x - ((x - startX) / length) * 10).toFixed(1));
          line.setAttribute('y2', (y - ((y - startY) / length) * 10).toFixed(1));
        }
      }
    };

    const engine = createEngine(stage, canvas, {
      onProject: drawLines,
      onSeason: showSeason,
      onView: (next) => {
        setView(next);
        if (next.place) setShown({ place: next.place, index: next.index });
      },
      onMode: (next) => {
        setMode(next);
        if (next === 'plain') setNeedsWinterPoster(true);
        if (started || hasChosenSeason.current) return;
        started = true;
        const isQuiet = next === 'plain' || engine.calm || placeFromHash() !== null || window.scrollY > 0;
        if (isQuiet) engine.setSeason(target);
        else engine.playIntro(target, Math.max(300, LOADING_SCREEN_MS - (performance.now() - mountedAt)));
      },
    });
    engineRef.current = engine;

    const measure = () => {
      const box = section.getBoundingClientRect();
      const stacked = getComputedStyle(section).getPropertyValue('--stacked').trim() === '1';
      const { poster, points, ridge } = engine.resize({
        width: section.clientWidth,
        height: section.clientHeight,
        stacked,
        introHeight: intro.offsetHeight,
        placeHeight: place.offsetHeight,
      });
      stage.style.setProperty('--poster', `translate(${poster.x}px, ${poster.y}px) scale(${poster.scale * 2})`);
      stage.style.setProperty('--panel', `${intro.offsetHeight}px`);

      if (!stacked) {
        // Har bir nom o'z nuqtasi ustida turadi, tor joyda bir-birini suradi
        const half = anchorIds.map((id) => (labels.current[id]?.offsetWidth ?? 0) / 2 + 10);
        const titleText = document.createRange();
        titleText.selectNodeContents(title);
        const isTitleBeside = title.offsetTop < box.height / 2;
        const left = isTitleBeside ? titleText.getBoundingClientRect().right - box.left + 20 : 20;
        const right = box.width - 20;
        const x = anchorIds.map((id) => points[id][0]);
        for (let i = 0; i < x.length; i++) {
          x[i] = Math.max(x[i], i ? x[i - 1] + half[i - 1] + half[i] : left + half[i]);
        }
        for (let i = x.length - 1; i >= 0; i--) {
          x[i] = Math.min(x[i], i < x.length - 1 ? x[i + 1] - half[i + 1] - half[i] : right - half[i]);
        }
        anchorIds.forEach((id, i) => labels.current[id]?.style.setProperty('left', `${x[i]}px`));
        anchorIds.forEach((id, i) => (lineStarts[id][0] = x[i]));
      }
      for (const id of anchorIds) {
        const label = labels.current[id];
        if (!label) continue;
        if (stacked) lineStarts[id][0] = label.offsetLeft + label.offsetWidth / 2;
        lineStarts[id][1] = nav.offsetTop + label.offsetTop + label.offsetHeight - 5;
      }
      gradientRef.current?.setAttribute('y1', String(lineStarts.restaurant[1]));
      gradientRef.current?.setAttribute('y2', String(Math.max(lineStarts.restaurant[1] + 20, ridge)));
      engine.refresh();
    };

    const sizes = new ResizeObserver(measure);
    [section, intro, place, ...Object.values(labels.current)].forEach((element) => element && sizes.observe(element));

    const visibility = new IntersectionObserver(([entry]) => engine.setVisible(entry.isIntersecting));
    visibility.observe(section);

    // Brauzer yoki telefonning "orqaga" tugmasi joyni yopadi
    const syncWithAddress = () => {
      const id = placeFromHash();
      if (id) engine.open(id);
      else engine.close();
    };
    // Logotip va "Bosh sahifa" ham umumiy manzaraga qaytaradi
    const closeFromMenu = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('a[href="/#home"]')) engine.close();
    };
    window.addEventListener('popstate', syncWithAddress);
    document.addEventListener('click', closeFromMenu);

    const isQuietStart = engine.calm || placeFromHash() !== null;
    engine.setSeason(isQuietStart ? target : 1 - target);
    setNeedsWinterPoster(seasonRef.current > 0);
    measure();
    syncWithAddress();
    engine.connect();

    return () => {
      window.removeEventListener('popstate', syncWithAddress);
      document.removeEventListener('click', closeFromMenu);
      sizes.disconnect();
      visibility.disconnect();
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // Slayderdagi "Yoz/Qish" izohi tanlangan tilda o'qilsin
  useEffect(() => {
    sliderRef.current?.show(seasonRef.current);
  }, [language]);

  // Tepa menyu osmonga qarab to'q yoki och yozuvga o'tadi (header.tsx)
  const isSkyLight = isSummerSky && !view.place;
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('miraki:sky', { detail: isSkyLight }));
    return () => {
      window.dispatchEvent(new CustomEvent('miraki:sky', { detail: false }));
    };
  }, [isSkyLight]);

  // Joy ochiqligida tarixda bitta yozuv turadi: "orqaga" doim umumiy manzaraga olib boradi
  const go = (id: PlaceId | null) => {
    const isInside = placeFromHash() !== null;
    if (id) {
      if (isInside) window.history.replaceState({ tour: window.history.state?.tour }, '', HASH + id);
      else window.history.pushState({ tour: true }, '', HASH + id);
      engineRef.current?.open(id);
    } else if (isInside && window.history.state?.tour) {
      window.history.back();
    } else {
      if (isInside) window.history.replaceState(null, '', window.location.pathname + window.location.search);
      engineRef.current?.close();
    }
  };

  const linkTo = (id: PlaceId | null) => ({
    href: id ? HASH + id : '#home',
    onClick: (event: MouseEvent) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      go(id);
    },
  });

  const anchorLink = (id: AnchorId) => ({
    ...linkTo(anchorPlace(id)),
    'data-hot': hovered === id || undefined,
    onPointerEnter: () => {
      setHovered(id);
      engineRef.current?.preload(anchorPlace(id));
    },
    onPointerLeave: () => setHovered(null),
  });

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const { target } = event;
      const isHere = target === document.body || sectionRef.current?.contains(target as Node);
      if (!isHere || target instanceof HTMLInputElement || window.scrollY > window.innerHeight / 2) return;
      const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (direction && view.place) engineRef.current?.turn(direction);
      else if (direction) engineRef.current?.nudge(direction);
      else if (event.key === 'Escape' && view.selected) go(null);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [view]);

  const active = view.selected && menuAnchor(view.selected);
  const placeName = shown && (isRoom(shown.place) ? copy.rooms[shown.place] : copy.menu[shown.place]);
  const placeText =
    shown &&
    (shown.place === 'standard' || shown.place === 'suite'
      ? t.rooms.types[shown.place].description
      : copy.text[shown.place]);

  return (
    <section
      ref={sectionRef}
      id="home"
      className={styles.tour}
      data-view={view.place ? 'place' : 'overview'}
      data-mode={mode}
      data-moving={view.moving || undefined}
    >
      <div ref={stageRef} className={styles.stage}>
        <img
          className={styles.poster}
          src="/tour/v1/poster-summer.webp"
          width={1080}
          height={700}
          alt=""
          fetchPriority="high"
          draggable={false}
        />
        {needsWinterPoster && (
          <img
            className={cn(styles.poster, styles.posterWinter)}
            src="/tour/v1/poster-winter.webp"
            width={1080}
            height={700}
            alt=""
            draggable={false}
          />
        )}
        <canvas
          ref={canvasRef}
          className={styles.canvas}
          role="img"
          aria-label={(view.place && placeName) || copy.scene}
        />
        {mode === 'plain' && view.place && (
          <img
            className={styles.photo}
            src={`/tour/v1/${shots[view.place][view.index].file}.webp`}
            alt={placeName ?? ''}
            draggable={false}
          />
        )}
        <div className={cn(styles.haze, styles.hazeSummer)} />
        <div className={cn(styles.haze, styles.hazeWinter)} />
        <div className={styles.floor} />
        <div className={styles.shade} />

        <svg className={styles.lines} aria-hidden="true">
          <defs>
            <linearGradient ref={gradientRef} id="tour-line" gradientUnits="userSpaceOnUse" x1="0" x2="0">
              <stop offset="0" stopColor="var(--sky)" />
              <stop offset="0.62" stopColor="var(--sky)" />
              <stop offset="1" stopColor="#f5f0e8" />
            </linearGradient>
          </defs>
          {anchorIds.map((id) => (
            <g
              key={id}
              ref={(element) => {
                lines.current[id] = element;
              }}
            >
              <line stroke="#0c1c14" strokeOpacity="0.14" strokeWidth="3" />
              <line stroke="url(#tour-line)" strokeOpacity="0.95" strokeWidth="1.2" />
            </g>
          ))}
        </svg>
        {anchorIds.map((id) => (
          <a
            key={id}
            ref={(element) => {
              dots.current[id] = element;
            }}
            className={styles.dot}
            data-cursor="EXPLORE"
            aria-hidden="true"
            tabIndex={-1}
            {...anchorLink(id)}
          />
        ))}
      </div>

      <nav ref={navRef} className={styles.labels} aria-label={copy.placesLabel}>
        {anchorIds.map((id) => (
          <a
            key={id}
            ref={(element) => {
              labels.current[id] = element;
            }}
            data-cursor="EXPLORE"
            aria-current={active === id || undefined}
            {...anchorLink(id)}
          >
            <span className={styles.wide}>{copy.menu[id]}</span>
            <span className={styles.narrow}>{copy.menuShort[id] ?? copy.menu[id]}</span>
          </a>
        ))}
      </nav>

      <div ref={introRef} className={styles.intro}>
        <h1 ref={titleRef} className={styles.title}>
          <span className="sr-only">Miraki Gardens. </span>
          {copy.title}
        </h1>
        <div className={styles.row}>
          <p className={styles.lead}>
            <span>{copy.lead}</span> {copy.hint}
          </p>
          <SeasonSlider
            ref={sliderRef}
            label={copy.season}
            summer={copy.summer}
            winter={copy.winter}
            onChange={(season) => {
              hasChosenSeason.current = true;
              setNeedsWinterPoster(true);
              engineRef.current?.setSeason(season);
            }}
          />
        </div>
      </div>

      <div ref={placeRef} className={styles.place}>
        {shown && (
          <>
            <div className={styles.card} aria-live="polite">
              <a className={styles.back} data-cursor="EXPLORE" {...linkTo(null)}>
                <ChevronLeft aria-hidden="true" />
                <span className={styles.wide}>{copy.overview}</span>
                <span className={styles.narrow}>{copy.back}</span>
              </a>
              {isRoom(shown.place) && (
                <div className={styles.tabs} role="group" aria-label={copy.menu.rooms}>
                  {roomIds.map((id) => (
                    <a key={id} data-cursor="VIEW" aria-current={shown.place === id || undefined} {...linkTo(id)}>
                      {copy.rooms[id]}
                    </a>
                  ))}
                </div>
              )}
              <h2 className={styles.name}>{placeName}</h2>
              {isRoom(shown.place) && <p className={styles.size}>{copy.size[shown.place]}</p>}
              <p className={styles.text}>{placeText}</p>
              {isRoom(shown.place) && (
                <button type="button" className={styles.book} data-cursor="BOOK" onClick={openBooking}>
                  {t.nav.bookNow}
                </button>
              )}
              {shown.place === 'underground' && (
                <a className={styles.more} data-cursor="VIEW" {...linkTo('president')}>
                  {copy.seePresident}
                </a>
              )}
            </div>
            <div className={styles.pager}>
              <button type="button" aria-label={copy.previous} onClick={() => engineRef.current?.turn(-1)}>
                <ChevronLeft aria-hidden="true" />
              </button>
              <ol aria-hidden="true">
                {shots[shown.place].map((shot, i) => (
                  <li key={shot.file} data-active={i === shown.index || undefined} />
                ))}
              </ol>
              <button type="button" aria-label={copy.next} onClick={() => engineRef.current?.turn(1)}>
                <ChevronRight aria-hidden="true" />
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
