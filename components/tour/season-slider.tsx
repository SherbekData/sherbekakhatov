'use client';

import { useImperativeHandle, useRef, type Ref } from 'react';
import { ridge } from './content';
import styles from './tour.module.css';

const WIDTH = 300;
const HEIGHT = 40;

const ridgeY = (value: number) => 3 + value * 24;
const LINE = `M${ridge
  .map((value, i) => `${((i / (ridge.length - 1)) * WIDTH).toFixed(1)} ${ridgeY(value).toFixed(1)}`)
  .join('L')}`;
const LAND = `${LINE}L${WIDTH} ${HEIGHT}L0 ${HEIGHT}Z`;

/** Tizmaning t (0..1) nuqtasidagi balandligi, piksel */
function heightAt(t: number) {
  const position = t * (ridge.length - 1);
  const i = Math.min(Math.floor(position), ridge.length - 2);
  return ridgeY(ridge[i] + (ridge[i + 1] - ridge[i]) * (position - i));
}

export type SeasonSliderHandle = { show: (season: number) => void };

type SeasonSliderProps = {
  ref: Ref<SeasonSliderHandle>;
  label: string;
  summer: string;
  winter: string;
  onChange: (season: number) => void;
};

// Qiymat kirish animatsiyasida har kadr o'zgaradi, shuning uchun React holatisiz, to'g'ridan-to'g'ri yoziladi
export function SeasonSlider({ ref, label, summer, winter, onChange }: SeasonSliderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const snowRef = useRef<SVGRectElement>(null);
  const knobRef = useRef<HTMLElement>(null);

  useImperativeHandle(
    ref,
    () => ({
      show(season) {
        const input = inputRef.current;
        if (!input || !knobRef.current) return;
        const value = String(Math.round(season * 100));
        if (input.value !== value) input.value = value;
        input.setAttribute('aria-valuetext', season < 0.5 ? summer : winter);
        snowRef.current?.setAttribute('width', String(season * WIDTH));
        knobRef.current.style.left = `${season * 100}%`;
        knobRef.current.style.top = `${6 + heightAt(season)}px`;
      },
    }),
    [summer, winter]
  );

  return (
    <div className={styles.season}>
      <span>{summer}</span>
      <div className={styles.track}>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="tour-land" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#f5f0e8" stopOpacity="0.3" />
              <stop offset="1" stopColor="#f5f0e8" stopOpacity="0.02" />
            </linearGradient>
            <linearGradient id="tour-snow" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#fff" stopOpacity="0.72" />
              <stop offset="1" stopColor="#fff" stopOpacity="0.04" />
            </linearGradient>
            <clipPath id="tour-snowed">
              <rect ref={snowRef} width="0" height="60" y="-10" />
            </clipPath>
          </defs>
          <path d={LAND} fill="url(#tour-land)" />
          <path d={LINE} fill="none" stroke="#f5f0e8" strokeOpacity="0.6" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          <g clipPath="url(#tour-snowed)">
            <path d={LAND} fill="url(#tour-snow)" />
            <path d={LINE} fill="none" stroke="#fff" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
          </g>
        </svg>
        <input
          ref={inputRef}
          type="range"
          min="0"
          max="100"
          defaultValue="0"
          aria-label={label}
          aria-valuetext={summer}
          onInput={(event) => onChange(Number(event.currentTarget.value) / 100)}
        />
        <i ref={knobRef} className={styles.knob} />
      </div>
      <span>{winter}</span>
    </div>
  );
}
