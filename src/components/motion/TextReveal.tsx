import { Fragment } from "react";
import { motion } from "framer-motion";
import { EASE_SOFT, viewportOnce } from "@/lib/motion";

type TextRevealProps = {
  /** Plain text; it is split on whitespace and revealed word by word. */
  text: string;
  className?: string;
  /** Gap between words, in seconds. Capped so the whole reveal still
      finishes within MAX_WINDOW however many words there are. */
  stagger?: number;
  delay?: number;
};

/** The longest the whole reveal may take, however long the text is. */
const MAX_WINDOW = 0.42;
/** How long one word takes to rise into place. */
const WORD_DURATION = 0.62;

/**
 * Lifts a block of copy into place one word at a time, each word rising out
 * of its own clipping mask. Used sparingly — one statement per page.
 *
 * The stagger is per word, so a fixed gap makes a long statement take
 * proportionally longer: at 0.018s a 38-word paragraph spent about a second
 * and a half partly written, which reads as missing text rather than as an
 * animation. The studio reported it as the website cutting their copy off.
 *
 * So the gap is whatever fits the whole reveal into MAX_WINDOW. Short copy
 * keeps the unhurried cadence it was tuned for; long copy tightens up
 * instead of dragging, and the statement is whole in about a second no
 * matter how much of it there is.
 */
export function TextReveal({
  text,
  className,
  stagger,
  delay = 0,
}: TextRevealProps) {
  const words = text.split(/\s+/).filter(Boolean);
  const gaps = Math.max(1, words.length - 1);
  const step = Math.min(stagger ?? 0.018, MAX_WINDOW / gaps);

  return (
    <motion.p
      className={className}
      initial="hidden"
      whileInView="show"
      viewport={viewportOnce}
      variants={{
        hidden: {},
        show: { transition: { staggerChildren: step, delayChildren: delay } },
      }}
    >
      {words.map((word, index) => (
        <Fragment key={`${word}-${index}`}>
          <span className="word-mask">
            <motion.span
              className="word-mask__inner"
              variants={{
                hidden: { y: "105%" },
                show: {
                  y: "0%",
                  transition: { duration: WORD_DURATION, ease: EASE_SOFT },
                },
              }}
            >
              {word}
            </motion.span>
          </span>
          {index < words.length - 1 ? " " : null}
        </Fragment>
      ))}
    </motion.p>
  );
}
