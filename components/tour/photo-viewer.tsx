'use client';

import { useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { X } from 'lucide-react';
import { useLanguage } from '@/lib/language-context';
import { places, tourCopy, type PlaceId } from './content';
import styles from './tour.module.css';

export type PhotoViewerHandle = { open: (index: number) => void; isOpen: () => boolean };

/** Suratlarni butun ekranda ko'rish: yonga surib varaqlanadi */
export function PhotoViewer({ ref, place }: { ref: Ref<PhotoViewerHandle>; place: PlaceId | null }) {
  const { language } = useLanguage();
  const copy = tourCopy[language];
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const [wasOpened, setWasOpened] = useState(false);

  useImperativeHandle(ref, () => ({
    open(index) {
      setWasOpened(true);
      dialogRef.current?.showModal();
      requestAnimationFrame(() => {
        const strip = stripRef.current;
        strip?.scrollTo({ left: strip.clientWidth * index, behavior: 'instant' });
      });
    },
    isOpen: () => dialogRef.current?.open ?? false,
  }));

  const handleKeyDown = (event: KeyboardEvent) => {
    const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    const strip = stripRef.current;
    if (!direction || !strip) return;
    event.preventDefault();
    strip.scrollBy({ left: direction * strip.clientWidth });
  };

  return (
    <dialog ref={dialogRef} className={styles.viewer} aria-label={copy.photosLabel} onKeyDown={handleKeyDown}>
      <button
        type="button"
        className={styles.viewerClose}
        aria-label={copy.close}
        onClick={() => dialogRef.current?.close()}
      >
        <X aria-hidden="true" />
      </button>
      <div ref={stripRef} className={styles.strip}>
        {wasOpened &&
          place &&
          places[place].photos.map((file, i) => (
            <img
              key={file}
              src={`/tour/v3/photos/${file}-1280.webp`}
              srcSet={`/tour/v3/photos/${file}-1280.webp 1280w, /tour/v3/photos/${file}-2200.webp 2200w`}
              sizes="100vw"
              alt={copy.places[place].photos[i]}
              decoding="async"
              draggable={false}
            />
          ))}
      </div>
    </dialog>
  );
}
