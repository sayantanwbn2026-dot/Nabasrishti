import { useId } from "react";
import { Modal } from "./Modal";
import { usePageMeta } from "@/lib/usePageMeta";
import type { Sketch } from "@/lib/content";

type SketchModalProps = {
  sketch: Sketch | null;
  onClose: () => void;
};

/**
 * The other views of a room, opened from its card in the drifting strip.
 *
 * Pictures only. A project page argues for the work with narrative, scope
 * and a call to action; this is the drawings themselves, and anything
 * written over them would be the studio talking during a viewing. The
 * heading is there for the dialog to be announced and for the visitor to
 * know which room they opened, not as copy.
 *
 * The cover image leads, because the visitor clicked it and expects to
 * land on it rather than on something they have not seen.
 */
export function SketchModal({ sketch, onClose }: SketchModalProps) {
  const headingId = useId();

  usePageMeta(
    sketch
      ? {
          title: sketch.title,
          description: sketch.caption || undefined,
          image: sketch.image_url || undefined,
        }
      : null,
  );

  const views = sketch
    ? [sketch.image_url, ...(sketch.gallery ?? [])].filter(Boolean)
    : [];

  return (
    <Modal
      open={Boolean(sketch)}
      onClose={onClose}
      labelledBy={headingId}
      panelClassName="modal__panel-dark project-detail"
      fullscreen
      closeLabel="Close sketches"
    >
      {sketch ? (
        <article className="project-detail__inner sketch-detail">
          <header className="project-detail__head sketch-detail__head">
            <p className="section-label">3D sketches</p>
            <h2 id={headingId}>{sketch.title}</h2>
            {sketch.caption ? (
              <p className="sketch-detail__caption">{sketch.caption}</p>
            ) : null}
          </header>

          <div className="sketch-detail__grid">
            {views.map((url, index) => (
              <figure className="sketch-detail__frame" key={`${url}-${index}`}>
                <img
                  src={url}
                  /* Nothing here carries a caption, so the alt has to say
                     where the visitor is on its own. */
                  alt={
                    index === 0
                      ? sketch.image_alt || `${sketch.title} — cover view`
                      : `${sketch.title} — view ${index + 1} of ${views.length}`
                  }
                  loading={index < 2 ? "eager" : "lazy"}
                  decoding="async"
                  draggable={false}
                />
              </figure>
            ))}
          </div>
        </article>
      ) : null}
    </Modal>
  );
}
