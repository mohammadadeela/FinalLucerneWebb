import { useLayoutEffect, useRef, useState, type Key, type ReactElement } from "react";

/**
 * A list of any length, scrolled in its own box, that draws only the rows in sight and some around them. The others are an
 * empty space as tall as they are, so the scroll bar stands and moves as if every row were there.
 *
 * The till's invoices are shown in it. Each is over forty elements, in two lists beside each other: with every invoice of
 * the shop drawn, opening the statistics held the page for seconds, more with each day's sales, and so did every press after it.
 */

/** Drawn above and below what is in sight, and how far it is scrolled before that is looked at again (in pixels). */
const AROUND = 900;
const STEP = 300;

export function LongList<T>({ rows, keyOf, className, children }: {
  rows: readonly T[];
  keyOf: (row: T, index: number) => Key;
  className?: string;
  /** One row: a single element, with the same key. */
  children: (row: T, index: number) => ReactElement;
}) {
  const box = useRef<HTMLDivElement>(null);
  const heights = useRef(new Map<Key, number>());
  /** How tall a row is taken to be until it is drawn: as the first ones turn out to be on this screen. */
  const usual = useRef(80);
  const [scrolled, setScrolled] = useState(0);

  const tall = rows.map((row, i) => heights.current.get(keyOf(row, i)) ?? usual.current);
  const all = tall.reduce((sum, h) => sum + h, 0);
  // (A list that became shorter, by a filter or a search, is seen from its end until the box says where it stands.)
  const top = Math.max(0, Math.min(scrolled, all - STEP));
  let from = 0, above = 0;
  while (from < rows.length && above + tall[from] <= top - AROUND) above += tall[from++];
  let to = from, drawn = 0;
  while (to < rows.length && above + drawn < top + STEP + window.innerHeight + AROUND) drawn += tall[to++];
  const below = all - above - drawn;

  // What was drawn is measured, so nothing moves when it makes way for the space.
  useLayoutEffect(() => {
    const measured = heights.current, first = measured.size === 0;
    for (let i = from; i < to; i++) measured.set(keyOf(rows[i], i), box.current!.children[i - from + 1].getBoundingClientRect().height);
    if (first && measured.size > 0) usual.current = Array.from(measured.values()).reduce((sum, h) => sum + h, 0) / measured.size;
  });

  return (
    <div ref={box} className={className} onScroll={(e) => setScrolled(Math.floor(e.currentTarget.scrollTop / STEP) * STEP)}>
      <div hidden={from === 0} style={{ height: above }} />
      {rows.slice(from, to).map((row, i) => children(row, from + i))}
      <div hidden={to === rows.length} style={{ height: below }} />
    </div>
  );
}
