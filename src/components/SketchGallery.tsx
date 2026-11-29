import { useEffect, useRef, useState } from "react";
import { Reveal } from "./motion";
import { useReducedMotion } from "framer-motion";
import type { Sketch } from "@/lib/content";

/**
 * One sketch in the strip.
 *
 * Every card opens. The first rule here was that only a card with extra
 * views became a button, to avoid promising a gallery that was not there
 * — but the strip crops each sketch to 4:3 and shows it small, so even
 * on its own the drawing is worth opening at full size. Gating it meant
 * the whole feature looked broken until someone had filled in the
 * images, which is the wrong way round.
 *
 * The count badge is still conditional: it appears only when there is
 * genuinely more than the one picture to see.
 */
function Card({
  item,
  repeat,
  onOpen,
  onPause,
}: {
  item: Sketch;
  repeat: boolean;
  onOpen: (sketch: Sketch) => void;
  onPause: (paused: boolean) => void;
}) {
  const views = (item.gallery ?? []).filter(Boolean).length;

  const figure = (
    <figure>
      <img
        src={item.image_url}
        alt={repeat ? "" : item.image_alt || item.title}
        /* All lazy: this band sits about 12,500px down, so nothing here
           is ever the first thing painted. */
        loading="lazy"
        decoding="async"
        draggable={false}
      />
      {item.title || item.caption ? (
        <figcaption>
          {item.title ? <strong>{item.title}</strong> : null}
          {item.caption ? <span>{item.caption}</span> : null}
        </figcaption>
      ) : null}
    </figure>
  );

  /* The duplicate half of the strip is hidden from assistive tech, so it
     must not offer a second set of buttons to tab through either. */
  if (repeat) return figure;

  return (
    <button
      type="button"
      className="sketches__open"
      /* The strip drifts; it has to hold still while a card has focus,
         or the keyboard target moves out from under the visitor. */
      onFocus={() => onPause(true)}
      onBlur={() => onPause(false)}
      onClick={() => onOpen(item)}
      aria-label={
        views > 0
          ? `${item.title}: see ${views + 1} views`
          : `${item.title}: see it full size`
      }
    >
      {figure}
      {views > 0 ? (
        <span className="sketches__more" aria-hidden="true">
          {views + 1} views
        </span>
      ) : null}
    </button>
  );
}

/** Pixels per second the strip drifts when left alone. */
const SPEED = 26;

/**
 * A strip of sketch views that drifts sideways on its own.
 *
 * Built on real overflow scrolling rather than a transform, so a phone
 * swipes it, a trackpad scrolls it and a keyboard reaches it — the drift
 * is only an animation laid over a strip you could already use. The list
 * is rendered twice and the scroll position wraps at the halfway mark, so
 * the loop has no seam and no end to arrive at.
 */
export function SketchGallery({
  items,
  label,
  heading,
  onOpen,
}: {
  items: Sketch[];
  label: string;
  heading: string;
  /** Opens the room's other views. */
  onOpen: (sketch: Sketch) => void;
}) {
  const trackRef = useRef<HTMLUListElement>(null);
  const reduceMotion = useReducedMotion();
  const [paused, setPaused] = useState(false);
  /* Held in a ref as well: the animation loop reads it every frame and
     must not be restarted each time it changes. */
  const pausedRef = useRef(false);
  pausedRef.current = paused || Boolean(reduceMotion);

  const visible = items.filter((item) => item.is_published && item.image_url);
  /* Twice through, so there is always more strip arriving. One copy is
     hidden from assistive tech: it is the same gallery read again. */
  const loop = visible.length > 1;

  useEffect(() => {
    const track = trackRef.current;
    if (!track || !loop || reduceMotion) return;

    let frame = 0;
    let last = performance.now();
    /* The position is kept here as a float and written out whole each
       frame. Adding a fraction to scrollLeft directly does nothing: the
       browser hands back a rounded value, so a 0.4px step per frame reads
       as no step at all and the strip never moves. */
    let pos = track.scrollLeft;
    let applied = pos;

    const tick = (now: number) => {
      const elapsed = now - last;
      last = now;

      // A swipe or a trackpad moves it out from under us; follow along.
      if (Math.abs(track.scrollLeft - applied) > 2) pos = track.scrollLeft;

      if (!pausedRef.current) {
        const half = track.scrollWidth / 2;
        pos += (SPEED * elapsed) / 1000;
        // Wrap before painting, so the jump is never on screen.
        if (half > 0 && pos >= half) pos -= half;
        track.scrollLeft = pos;
        applied = track.scrollLeft;
      }

      frame = window.requestAnimationFrame(tick);
    };

    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [loop, reduceMotion]);

  if (visible.length === 0) return null;

  const strip = loop ? [...visible, ...visible] : visible;

  return (
    <div className="sketches">
      <div className="page-shell">
        {/* The same heading block every other band uses, so this one is
            not the odd section with a smaller title. */}
        <Reveal className="section-heading sketches__head">
          <div>
            <p className="section-label">{label}</p>
            <h2>{heading}</h2>
          </div>
        </Reveal>
      </div>

      <div
        className="sketches__viewport"
        onPointerEnter={() => setPaused(true)}
        onPointerLeave={() => setPaused(false)}
        onFocusCapture={() => setPaused(true)}
        onBlurCapture={() => setPaused(false)}
      >
        <ul className="sketches__track" ref={trackRef}>
          {strip.map((item, index) => {
            const repeat = index >= visible.length;
            return (
              <li
                className="sketches__item"
                key={`${item.id}-${index}`}
                aria-hidden={repeat ? true : undefined}
              >
                <Card
                  item={item}
                  repeat={repeat}
                  onOpen={onOpen}
                  onPause={setPaused}
                />
              </li>
            );
          })}
        </ul>
      </div>

      {loop && !reduceMotion ? (
        <div className="page-shell sketches__controls">
          {/* Moving content needs a way to stop it that does not depend on
              hovering, which a touch screen cannot do. */}
          <button
            type="button"
            className="sketches__toggle"
            onClick={() => setPaused((on) => !on)}
            aria-pressed={paused}
          >
            {paused ? "Play" : "Pause"}
            <span className="visually-hidden"> the sketch gallery</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
