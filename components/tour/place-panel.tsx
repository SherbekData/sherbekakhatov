'use client';

import { Fragment, useRef, type MouseEvent, type PointerEvent, type Ref } from 'react';
import { ChevronLeft } from 'lucide-react';
import { useLanguage } from '@/lib/language-context';
import { placeIds, places, tourCopy, type PlaceId } from './content';
import styles from './tour.module.css';

type LinkProps = { href: string; onClick: (event: MouseEvent) => void };

type PlacePanelProps = {
  ref: Ref<HTMLElement>;
  place: PlaceId | null;
  isOpen: boolean;
  linkTo: (id: PlaceId | null) => LinkProps;
  onClose: () => void;
  onPhoto: (index: number) => void;
};

const openBooking = () => window.dispatchEvent(new Event('miraki:open-booking'));

/** Ochilgan joy: suratlari, yozuvi, xonalari va qo'shni joylar. Telefonda pastdan, kompyuterda chapdan chiqadi */
export function PlacePanel({ ref, place, isOpen, linkTo, onClose, onPhoto }: PlacePanelProps) {
  const { language, t } = useLanguage();
  const copy = tourCopy[language];
  const dragStart = useRef<number | null>(null);

  // Telefonda varaqni tepasidan ushlab pastga surish yopadi
  const pullTo = (event: PointerEvent<HTMLElement>, distance: number) => {
    event.currentTarget.parentElement!.style.translate = distance ? `0 ${distance}px` : '';
  };
  const handlePointerEnd = (event: PointerEvent<HTMLElement>) => {
    if (dragStart.current === null) return;
    const distance = event.clientY - dragStart.current;
    dragStart.current = null;
    pullTo(event, 0);
    if (distance > 60) onClose();
  };

  const index = place ? placeIds.indexOf(place) : 0;
  const neighbours = [placeIds.at(index - 1)!, placeIds[(index + 1) % placeIds.length]];

  return (
    <aside ref={ref} className={styles.panel} inert={!isOpen} aria-live="polite">
      <a className={styles.back} data-cursor="EXPLORE" {...linkTo(null)}>
        <ChevronLeft aria-hidden="true" />
        {copy.overview}
      </a>
      <div
        className={styles.handle}
        onPointerDown={(event) => {
          dragStart.current = event.clientY;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (dragStart.current !== null) pullTo(event, Math.max(0, event.clientY - dragStart.current));
        }}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      />
      {place && (
        <Fragment key={place}>
          <div className={styles.photos}>
            {places[place].photos.map((file, i) => (
              <button
                key={file}
                type="button"
                data-cursor="VIEW"
                aria-label={`${copy.places[place].photos[i]}, ${copy.enlarge}`}
                onClick={() => onPhoto(i)}
              >
                <img
                  src={`/tour/v3/photos/${file}-1280.webp`}
                  srcSet={`/tour/v3/photos/${file}-1280.webp 1280w, /tour/v3/photos/${file}-2200.webp 2200w`}
                  sizes="(min-width: 900px) 420px, 84vw"
                  alt=""
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                />
              </button>
            ))}
          </div>
          <div className={styles.about}>
            <h2 className={styles.name}>{copy.places[place].name}</h2>
            <p>{copy.places[place].text}</p>
            {copy.places[place].rooms && (
              <ul className={styles.rooms}>
                {copy.places[place].rooms.map(({ name, size }) => (
                  <li key={size}>
                    <p>
                      {name && <b>{name}</b>}
                      {size}
                    </p>
                    <button
                      type="button"
                      className={styles.book}
                      data-cursor="BOOK"
                      aria-label={`${t.nav.bookNow}: ${name ?? copy.places[place].name}`}
                      onClick={openBooking}
                    >
                      {t.nav.bookNow}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <nav className={styles.neighbours} aria-label={copy.placesLabel}>
              {neighbours.map((id) => (
                <a key={id} data-cursor="EXPLORE" {...linkTo(id)}>
                  {copy.places[id].name}
                </a>
              ))}
            </nav>
          </div>
        </Fragment>
      )}
    </aside>
  );
}
