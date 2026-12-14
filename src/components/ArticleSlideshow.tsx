import React, { useCallback, useEffect, useRef, useState } from 'react';

const SLIDESHOW_INTERVAL_MS = 3000;

interface ArticleSlideshowProps {
  /** Resolved, deduplicated image URLs. 1 image renders as a plain photo. */
  images: string[];
  alt: string;
}

/**
 * The article photo slot. Shows up to 3 photos in the SAME slot and
 * auto-advances every 3 seconds. Pauses while hovered, focused or when the
 * visitor prefers reduced motion; arrows and dots allow manual browsing.
 */
export const ArticleSlideshow: React.FC<ArticleSlideshowProps> = ({ images, alt }) => {
  const slides = images.length > 0 ? images.slice(0, 3) : [];
  const [index, setIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const prefersReducedMotion = useRef(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      prefersReducedMotion.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
  }, []);

  const total = slides.length;
  const goTo = useCallback(
    (next: number) => setIndex(((next % total) + total) % total),
    [total]
  );

  useEffect(() => {
    if (total <= 1 || isPaused || prefersReducedMotion.current) return;
    const timer = window.setInterval(() => {
      setIndex(current => (current + 1) % total);
    }, SLIDESHOW_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [total, isPaused]);

  // Reset to the first photo whenever the article changes.
  useEffect(() => {
    setIndex(0);
  }, [slides.join('|')]);

  if (total === 0) {
    return (
      <div className="aspect-[16/9] w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-200 dark:bg-slate-800" />
    );
  }

  return (
    <figure
      className="relative aspect-[16/9] w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-200 dark:bg-slate-800 group/slide"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
      aria-roledescription="carousel"
      aria-label={`${alt} — photo ${index + 1} of ${total}`}
    >
      {slides.map((src, slideIndex) => (
        <img
          key={`${src}-${slideIndex}`}
          src={src}
          alt={slideIndex === index ? alt : ''}
          referrerPolicy="no-referrer"
          loading={slideIndex === 0 ? 'eager' : 'lazy'}
          aria-hidden={slideIndex !== index}
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${
            slideIndex === index ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        />
      ))}

      {total > 1 && (
        <>
          <button
            type="button"
            onClick={() => goTo(index - 1)}
            aria-label="Previous photo"
            className="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-9 h-9 flex items-center justify-center rounded-full bg-slate-950/45 hover:bg-slate-950/70 text-white opacity-0 group-hover/slide:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="w-4.5 h-4.5" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => goTo(index + 1)}
            aria-label="Next photo"
            className="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-9 h-9 flex items-center justify-center rounded-full bg-slate-950/45 hover:bg-slate-950/70 text-white opacity-0 group-hover/slide:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="w-4.5 h-4.5" aria-hidden="true">
              <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          <div className="absolute top-3 right-3 z-10 px-2 py-0.5 rounded-full bg-slate-950/55 text-white text-[10px] font-semibold tabular-nums">
            {index + 1} / {total}
          </div>

          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5">
            {slides.map((src, dotIndex) => (
              <button
                key={`dot-${src}-${dotIndex}`}
                type="button"
                onClick={() => goTo(dotIndex)}
                aria-label={`Go to photo ${dotIndex + 1}`}
                aria-current={dotIndex === index}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  dotIndex === index
                    ? 'w-5 bg-white'
                    : 'w-1.5 bg-white/55 hover:bg-white/80'
                }`}
              />
            ))}
          </div>
        </>
      )}
    </figure>
  );
};
