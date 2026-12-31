import { memo, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type Key, type ReactElement, type RefObject } from "react";
import { flushSync } from "react-dom";

/**
 * Long lists on a page, drawn where they are looked at. The orders, the accounts, the products, the activity log and the
 * cards of a category were drawn whole, and each row is tens of elements: with a thousand of them the page held for seconds
 * when it opened, and so did every press on it. Here a row is drawn when the screen comes near it. Until then its place is
 * kept empty, as tall as it is, so the page is as long as it was and the scroll bar stands where it stood.
 *
 * RowsInSight: rows under each other, a table's or cards in one column. What is far again makes way, unless it was touched.
 * CellsInSight: cards beside each other. (The till's invoices, in a box of their own: components/pos/LongList.tsx.)
 */

/** Drawn this far before the screen comes to it (a card farther: its photo is to be there by then), and how far the page
    moves before the rows are looked at again (in pixels). */
const AROUND = 900;
const AROUND_CARDS = 1400;
const STEP = 250;

/** `look` is called before the page is painted, and when anything on it is scrolled or the page or the window changes its size.
    It answers with the change that is due, or with nothing when all is drawn as it should be. */
function useLook(look: () => (() => void) | null) {
  // (Of what stands in the page: one that is still being worked out is not looked at with.)
  const latest = useRef(look), turns = useRef(0);
  const now = () => {
    const change = latest.current();
    if (!change) turns.current = 0;
    // A drawing that alters its own measures could go back and forth for ever: it is left as it is until the screen is moved.
    else if (turns.current++ < 8) change();
  };
  useLayoutEffect(() => { latest.current = look; now(); });
  useLayoutEffect(() => {
    let asked = 0;
    const again = () => { asked ||= requestAnimationFrame(() => { asked = 0; now(); }); };
    const moved = () => { turns.current = 0; again(); };
    const size = new ResizeObserver(again);
    size.observe(document.body);
    // (Heard on its way down: a box that scrolls inside the page tells nobody above it.)
    document.addEventListener("scroll", moved, { capture: true, passive: true });
    window.addEventListener("resize", moved);
    return () => {
      cancelAnimationFrame(asked);
      size.disconnect();
      document.removeEventListener("scroll", moved, { capture: true });
      window.removeEventListener("resize", moved);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/**
 * What is drawn wherever it is. A row that was pressed or typed in: it is found as it was left. And every one of them for
 * what goes by the page as it stands (the printer, the browser's own search and its "select all"), until the page is pressed.
 * `keyAt` tells which row stands so many places after the list's hidden mark.
 */
function useStaying(mark: RefObject<HTMLElement>, keyAt: (after: number) => Key | undefined) {
  const [whole, setWhole] = useState(false);
  const touched = useRef(new Set<Key>()), latest = useRef(keyAt);
  useLayoutEffect(() => { latest.current = keyAt; });
  useEffect(() => {
    const list = mark.current!.parentElement!;
    const touch = (e: Event) => {
      const cells = Array.from(list.children), at = cells.findIndex((el) => el.contains(e.target as Node));
      const key = at < 0 ? undefined : latest.current(at - cells.indexOf(mark.current!));
      if (key !== undefined) touched.current.add(key);
    };
    const all = () => flushSync(() => setWhole(true)), again = () => setWhole(false);
    const keys = (e: KeyboardEvent) => {
      const writing = !!(e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]");
      if (e.key === "F3" || ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === "KeyF" || (e.code === "KeyA" && !writing)))) all();
    };
    const heard = [[list, "pointerdown", touch], [list, "focusin", touch], [window, "beforeprint", all], [window, "afterprint", again], [window, "keydown", keys], [window, "pointerdown", again]] as [EventTarget, string, EventListener][];
    heard.forEach(([from, what, then]) => from.addEventListener(what, then, true));
    return () => heard.forEach(([from, what, then]) => from.removeEventListener(what, then, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { whole, touched: touched.current };
}

/** How many pixels of the screen one of the page's is: a page can be drawn smaller, and a window grows as it opens.
    (To the hundredth: the list's own height is told in whole pixels.) */
const scaleOf = (list: HTMLElement) => Math.round((list.getBoundingClientRect().height / list.offsetHeight) * 100) / 100 || 1;

/** One row, drawn again only when it, or how it is drawn, has changed: not whenever others come and go. */
const One = memo(function One({ row, index, draw }: { row: any; index: number; draw: (row: any, index: number) => ReactElement }) {
  return draw(row, index);
});

/**
 * The rows with the widest words of each kind, or one for each when there are few of them. They are drawn wherever they
 * are: a table's columns are as wide as its rows need, so with these in it nothing moves sideways while it is scrolled.
 */
function widest<T>(rows: readonly T[], words: readonly ((row: T) => unknown)[]): Set<T> {
  const found = new Set<T>(), pen = document.createElement("canvas").getContext("2d"), letters = new Map<string, number>();
  if (pen) pen.font = `14px ${getComputedStyle(document.body).fontFamily}`;
  const ink = (w: string) => pen?.measureText(w).width ?? w.length;
  /** Its letters one by one: near enough to tell which few are worth measuring. */
  const about = (w: string) => { let n = 0; for (const one of w) { let its = letters.get(one); if (its === undefined) letters.set(one, (its = ink(one))); n += its; } return n; };
  for (const word of words) {
    /** All that is said, and its single words: a cell that breaks its line is never narrower than the widest of them. */
    const said = new Map<string, T>(), parts = new Map<string, T>();
    for (const row of rows) { const w = String(word(row) ?? ""); if (!said.has(w)) said.set(w, row); }
    if (said.size <= 8) { said.forEach((row) => found.add(row)); continue; }
    said.forEach((row, w) => w.split(/\s+/).forEach((part) => { if (!parts.has(part)) parts.set(part, row); }));
    for (const some of [said, parts]) Array.from(some, ([w, row]) => ({ w, row, n: about(w) })).sort((a, b) => b.n - a.n).slice(0, 60)
      .map(({ w, row }) => ({ row, n: ink(w) })).sort((a, b) => b.n - a.n).slice(0, 3).forEach(({ row }) => found.add(row));
  }
  return found;
}

/** The day of a moment as the tables write it, for the width of its column. (By hand: there are thousands of them.) */
export const dayWord = (at?: string | Date | null) => {
  if (!at) return "";
  const day = new Date(at), two = (n: number) => String(n).padStart(2, "0");
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
};

/** Brings a row to the middle of the screen, once it is drawn. Those it passes take their true height on the way, so when it has stopped it is looked at once more. */
export function bringToSight(id: string) {
  let tries = 0;
  const go = () => {
    const el = document.getElementById(id);
    if (!el) return void (tries++ < 30 && requestAnimationFrame(go));
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => {
      const now = document.getElementById(id), place = now?.getBoundingClientRect();
      if (place && (place.top < 0 || place.bottom > window.innerHeight)) now!.scrollIntoView({ block: "center" });
    }, 1200);
  };
  requestAnimationFrame(go);
}

export function RowsInSight<T>({ rows, keyOf, guess, columns, words, stay, children }: {
  rows: readonly T[];
  keyOf: (row: T) => Key;
  /** How tall a row is taken to be until one is drawn (in pixels). */
  guess: number;
  /** In a table's body: how many columns it has. */
  columns?: number;
  /** In a table: what its columns' widths depend on. */
  words?: readonly ((row: T) => unknown)[];
  /** A row that is drawn wherever it is, because it is looked for. */
  stay?: Key | null;
  /** One row: a single element. */
  children: (row: T, index: number) => ReactElement;
}) {
  const mark = useRef<any>(null);
  /** How tall each row turned out, with what is between it and the next. */
  const tall = useRef(new Map<Key, number>());
  const usual = useRef(guess), between = useRef(0), width = useRef(0);
  /** How much taller an empty place turns out than it was asked to be (a table's line). */
  const extra = useRef(0);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  /** Where the screen is on the list, and how much of it it holds. (Plain numbers: a new object with the same two in it
      would count as a change, and draw the list again without end.) */
  const [top, setTop] = useState(0), [height, setHeight] = useState(() => window.innerHeight);
  /** (The same rows in a new array, from a filter that is worked out at every press, are the same list.) */
  const same = useRef(rows);
  if (same.current !== rows && (same.current.length !== rows.length || rows.some((row, i) => row !== same.current[i]))) same.current = rows;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const wide = useMemo(() => (words ? widest(same.current, words) : null), [same.current]);

  const drawn: ReactElement[] = [];
  /** What stands in the page, in its order: a row, or an empty place and the height it was given. */
  const order: ({ row: T } | { empty: number })[] = [];
  const { whole, touched } = useStaying(mark, (after) => { const one = order[after - 1]; return one && "row" in one ? keyOf(one.row) : undefined; });
  let above = 0, empty = 0;
  const leave = (key: Key) => {
    if (!empty) return;
    const place = Math.max(0, empty - between.current - extra.current);
    // (With the line of the table's other rows: the one after it is as tall as it is anywhere else.)
    drawn.push(columns ? <tr key={`empty-${key}`} aria-hidden="true" className="border-b"><td colSpan={columns} style={{ height: place, padding: 0 }} /></tr> : <div key={`empty-${key}`} aria-hidden="true" style={{ height: place }} />);
    order.push({ empty: place });
    empty = 0;
  };
  rows.forEach((row, i) => {
    const key = keyOf(row), its = tall.current.get(key) ?? usual.current;
    const near = above + its > top - AROUND && above < top + STEP + height + AROUND;
    if (near || whole || (height > 0 && (wide?.has(row) || key === stay || touched.has(key)))) {
      leave(key);
      drawn.push(<One key={key} row={row} index={i} draw={children} />);
      order.push({ row });
    } else empty += its;
    above += its;
  });
  leave("end");

  useLook(() => {
    const list: HTMLElement | null = mark.current?.parentElement ?? null;
    if (!list || order.length === 0) return null;
    // Not on this screen (a phone's cards on a computer): nothing of it is drawn.
    if (list.offsetHeight === 0 && list.getClientRects().length === 0) return height === 0 ? null : () => { setTop(-1e9); setHeight(0); };
    const scale = scaleOf(list), places: DOMRect[] = [];
    for (let el = mark.current.nextElementSibling as Element | null; el && places.length < order.length; el = el.nextElementSibling) places.push(el.getBoundingClientRect());
    if (places.length < order.length) return null;
    if (list.offsetWidth !== width.current) {
      width.current = list.offsetWidth;
      tall.current.clear();
    }
    const first = tall.current.size === 0;
    const after = order.findIndex((one, n) => n > 0 && "row" in order[n - 1]);
    if (after > 0) between.current = Math.max(0, (places[after].top - places[after - 1].bottom) / scale);
    let sum = 0, count = 0;
    order.forEach((one, n) => {
      const its = places[n].height / scale;
      if ("empty" in one) return void (extra.current = its - one.empty);
      tall.current.set(keyOf(one.row), its + between.current);
      sum += its + between.current;
      count++;
    });
    const measured = first && count > 0;
    if (measured) usual.current = sum / count;
    const nowTop = Math.floor(-places[0].top / scale / STEP) * STEP, nowHeight = Math.ceil(window.innerHeight / scale / STEP) * STEP;
    if (!measured && nowTop === top && nowHeight === height) return null;
    return () => { setTop(nowTop); setHeight(nowHeight); if (measured) redraw(); };
  });

  return (
    <>
      {columns ? <tr ref={mark} hidden /> : <div ref={mark} hidden />}
      {drawn}
    </>
  );
}

export function CellsInSight<T>({ rows, keyOf, guess, first = 0, always, keep = false, memory, empty, children }: {
  rows: readonly T[];
  keyOf: (row: T) => Key;
  /** How tall a card is taken to be until one is drawn (in pixels). */
  guess: number;
  /** So many from the beginning are drawn at once. */
  first?: number;
  /** Drawn wherever it is (a heading between the cards). */
  always?: (row: T) => boolean;
  /** What was drawn stays: a card that was touched is as it was left. */
  keep?: boolean;
  /** What is drawn, when it is kept by the page (a state). */
  memory?: [Key[], (drawn: Key[]) => void, ...unknown[]];
  /** The empty place of a card. */
  empty: (row: T, style: CSSProperties) => ReactElement;
  /** One card: a single element. */
  children: (row: T, index: number) => ReactElement;
}) {
  const mark = useRef<HTMLDivElement>(null);
  const tall = useRef(new Map<Key, number>());
  const usual = useRef(guess), width = useRef(0);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const own = useState<Key[]>([]);
  const [drawn, setDrawn] = memory ?? own;
  const there = useMemo(() => new Set(drawn), [drawn]);
  const { whole, touched } = useStaying(mark, (after) => { const row = rows[rows.length + after]; return row && keyOf(row); });
  const isDrawn = (row: T, i: number) => i < first || whole || there.has(keyOf(row)) || touched.has(keyOf(row)) || !!always?.(row);

  useLook(() => {
    const end = mark.current, list = end?.parentElement;
    if (!end || !list || rows.length === 0 || list.getClientRects().length === 0) return null;
    const cells = Array.from(list.children), begin = cells.indexOf(end) - rows.length, scale = scaleOf(list);
    if (list.offsetWidth !== width.current) {
      width.current = list.offsetWidth;
      tall.current.clear();
    }
    const fresh = tall.current.size === 0, now: Key[] = keep ? drawn.slice() : [], heights: number[] = [];
    rows.forEach((row, i) => {
      const place = cells[begin + i].getBoundingClientRect(), key = keyOf(row);
      if (isDrawn(row, i) && !always?.(row)) {
        tall.current.set(key, place.height / scale);
        heights.push(place.height / scale);
      }
      if (place.bottom > -AROUND_CARDS && place.top < window.innerHeight + AROUND_CARDS && !(keep && there.has(key))) now.push(key);
    });
    const measured = fresh && heights.length > 0, others = now.length !== drawn.length || now.some((key) => !there.has(key));
    if (measured) usual.current = heights.sort((a, b) => a - b)[Math.floor(heights.length / 2)];
    return measured || others ? () => { if (others) setDrawn(now); if (measured) redraw(); } : null;
  });

  return (
    <>
      {rows.map((row, i) => {
        const key = keyOf(row);
        return isDrawn(row, i) ? <One key={key} row={row} index={i} draw={children} /> : <Empty key={key} row={row} height={tall.current.get(key) ?? usual.current} draw={empty} />;
      })}
      <div ref={mark} hidden />
    </>
  );
}

const Empty = memo(function Empty({ row, height, draw }: { row: any; height: number; draw: (row: any, style: CSSProperties) => ReactElement }) {
  return draw(row, { height });
});
