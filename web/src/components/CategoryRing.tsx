import { categoryColour } from "../lib/categoryStyle";
import { shareText } from "../lib/money";
import { CATEGORY_EMOJI } from "../lib/types";

const SIZE = 220;
const MID = SIZE / 2;
const R = 84;
/** Half the space between two slices, as a share of the circle. */
const GAP = 0.007;

/** A point on a circle: `t` goes from 0 at the top, clockwise, to 1. */
const at = (r: number, t: number) => `${(MID + r * Math.sin(t * 2 * Math.PI)).toFixed(2)} ${(MID - r * Math.cos(t * 2 * Math.PI)).toFixed(2)}`;
const arc = (from: number, to: number) => `M${at(R, from)} A${R} ${R} 0 ${to - from > 0.5 ? 1 : 0} 1 ${at(R, to)}`;
/** The whole circle, in two halves: an arc that ends where it starts draws nothing. */
const CIRCLE = `M${at(R, 0)} A${R} ${R} 0 0 1 ${at(R, 0.5)} A${R} ${R} 0 0 1 ${at(R, 1)}`;

type Props = {
  /** Category and its share of the total (0–1), biggest first. */
  slices: { category: string; share: number }[];
  selected: string | null;
  onSelect: (category: string | null) => void;
  /** One mark outside the ring per day, the first `done` of them lit. */
  days: { done: number; total: number };
  children: React.ReactNode;
};

/** Where the money went. The cards below say the same in words, so screen readers skip the drawing. */
export function CategoryRing({ slices, selected, onSelect, days, children }: Props) {
  const starts = slices.map((_, i) => slices.slice(0, i).reduce((sum, s) => sum + s.share, 0));
  return (
    <div className="relative mx-auto max-w-68">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden className="block w-full" onClick={() => onSelect(null)}>
        {Array.from({ length: days.total }, (_, i) => {
          const t = (i + 0.5) / days.total;
          return (
            <path
              key={i}
              d={`M${at(101, t)} L${at(106, t)}`}
              strokeWidth={2.5}
              strokeLinecap="round"
              className={i < days.done ? "stroke-ink-faint" : "stroke-line"}
            />
          );
        })}
        {slices.map(({ category, share }, i) => {
          const from = starts[i];
          const to = from + share;
          const whole = share > 0.999;
          // However small, there's always a sliver to see.
          const shape = whole ? CIRCLE : arc(from + GAP, Math.max(from + GAP + 0.003, to - GAP));
          const on = selected === null || selected === category;
          return (
            <g
              key={category}
              data-category={category}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(selected === category ? null : category);
              }}
              className={`cursor-pointer transition-opacity duration-200 motion-reduce:transition-none ${on ? "" : "opacity-25"}`}
            >
              {/* A wider, unseen band, so a slice is easier to hit. */}
              <path d={whole ? CIRCLE : arc(from, to)} fill="none" stroke="transparent" strokeWidth={40} />
              <path d={shape} fill="none" stroke={categoryColour(category)} strokeWidth={selected === category ? 24 : 20} />
              {/* Colours can look alike, so a slice with room also shows its emoji. */}
              {share > 0.07 && (
                <text
                  x={MID + R * Math.sin((from + to) * Math.PI)}
                  y={MID - R * Math.cos((from + to) * Math.PI) + 4.6}
                  textAnchor="middle"
                  fontSize={13}
                  className="pointer-events-none"
                >
                  {CATEGORY_EMOJI[category] ?? "📦"}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div aria-live="polite" className="pointer-events-none absolute inset-1/4 flex flex-col items-center justify-center text-center">
        {children}
      </div>
    </div>
  );
}

/** A card's own small ring: its share of the total. */
export function ShareRing({ category, share }: { category: string; share: number }) {
  const percent = Math.round(share * 100);
  return (
    <svg viewBox="0 0 40 40" className="size-10 shrink-0" role="img" aria-label={`${shareText(share)} of the total`}>
      <circle cx="20" cy="20" r="16" fill="none" strokeWidth="4" className="stroke-line" />
      {percent > 0 && (
        <circle
          cx="20"
          cy="20"
          r="16"
          fill="none"
          stroke={categoryColour(category)}
          strokeWidth="4"
          pathLength={100}
          strokeDasharray={`${percent} 100`}
          transform="rotate(-90 20 20)"
        />
      )}
      <text x="20" y="23.6" textAnchor="middle" fontSize="10" fontWeight="700" className="fill-ink">
        {shareText(share)}
      </text>
    </svg>
  );
}
