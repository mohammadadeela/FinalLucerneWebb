import { useCallback, useEffect, useRef } from "react";
import type React from "react";
import {
  dismissTargetCentre,
  overDismissTarget,
  useFloatingWidgets,
  type FloatingWidget,
} from "@/components/ui/DismissTarget";

/* One drag engine for both floating buttons (Instagram and the chat).

   The button never re-computes where it "should" be from the finger: it moves by exactly
   how far the finger has moved since the touch began, from the corner it rests in. So it
   cannot drift away from the finger, whatever the page scale, scroll position or browser
   toolbars do in between.

   A touch (or pen) drag also shows the X at the bottom-centre: the button is pulled into
   it with a small glide, buzzes on phones that support it, and shrinks into the X when
   dropped there. A mouse drag only moves the button, as it always did. */

const DRAG_THRESHOLD = 6; // px of real movement before a press becomes a drag
const EDGE = 6; // px kept free at the screen edges
const LIFTED_Z = "61"; // above the X while dragging
const REST_TRANSITION = "bottom 220ms ease"; // the chat slides down when the Instagram button is gone
const GLIDE_TRANSITION = "transform 160ms cubic-bezier(.2,.8,.2,1)";

/* Reads the CSS zoom applied to <html> on some wide desktop pages. Pointer positions are
   in screen pixels while the translate below is in CSS pixels, so it has to convert. */
function pageZoom(): number {
  const z = parseFloat(getComputedStyle(document.documentElement).zoom || "1");
  return Number.isFinite(z) && z > 0 ? z : 1;
}

interface Gesture {
  id: number;
  startX: number;
  startY: number;
  startOffset: { x: number; y: number }; // CSS px
  baseLeft: number; // screen px: where the button rests with no translate
  baseTop: number;
  zoom: number;
  canDismiss: boolean;
  dragging: boolean;
  stop: () => void; // removes this gesture's window listeners
}

export function useDraggableWidget(widget: FloatingWidget, size: number) {
  const node = useRef<HTMLDivElement | null>(null);
  const offset = useRef({ x: 0, y: 0 }); // CSS px away from the resting corner
  // Where she left it. The button may be pushed in to stay on a smaller screen, and goes back
  // here when the screen grows again. (0, 0) is its own corner, which needs no pushing.
  const placed = useRef({ x: 0, y: 0 });
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);

  const paint = useCallback((o: { x: number; y: number }, scale = 1) => {
    const el = node.current;
    if (el) el.style.transform = `translate3d(${o.x}px, ${o.y}px, 0) scale(${scale})`;
  }, []);

  /* Callback ref: the button can mount again (the chat button does when the panel closes)
     and must come back where it was left. */
  const setRef = useCallback(
    (el: HTMLDivElement | null) => {
      node.current = el;
      if (el) {
        el.style.transition = REST_TRANSITION;
        paint(offset.current);
      }
    },
    [paint],
  );

  const clamp = (g: { baseLeft: number; baseTop: number }, zoom: number, x: number, y: number) => {
    const s = size * zoom;
    const minX = EDGE - g.baseLeft;
    const maxX = Math.max(minX, window.innerWidth - s - EDGE - g.baseLeft);
    const minY = EDGE - g.baseTop;
    const maxY = Math.max(minY, window.innerHeight - s - EDGE - g.baseTop);
    return { x: Math.min(Math.max(x, minX), maxX), y: Math.min(Math.max(y, minY), maxY) };
  };

  /* Dropped on the other floating button: it settles just above it, or below it when there is
     no room above, so one never covers the other. */
  const clearOfOther = (g: Gesture) => {
    const other = document.querySelector<HTMLElement>(`[data-floating]:not([data-floating="${widget}"])`);
    if (!other) return;
    const r = other.getBoundingClientRect();
    if (!r.width) return;
    const s = size * g.zoom;
    const gap = 12;
    const x = offset.current.x * g.zoom;
    const y = offset.current.y * g.zoom;
    const left = g.baseLeft + x;
    const top = g.baseTop + y;
    if (left >= r.right + 4 || left + s <= r.left - 4 || top >= r.bottom + 4 || top + s <= r.top - 4) return;
    const above = r.top - gap - s;
    const next = clamp(g, g.zoom, x, (above >= EDGE ? above : r.bottom + gap) - g.baseTop);
    offset.current = { x: next.x / g.zoom, y: next.y / g.zoom };
  };

  /* Where the button has to sit (CSS px offset) for its centre to be on the X. */
  const snapOffset = (g: Gesture) => {
    const c = dismissTargetCentre();
    if (!c) return null;
    const s = size * g.zoom;
    return { x: (c.x - s / 2 - g.baseLeft) / g.zoom, y: (c.y - s / 2 - g.baseTop) / g.zoom };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-no-drag]")) return;
    const el = node.current;
    if (!el) return;
    gesture.current?.stop(); // a press that never got its release
    const zoom = pageZoom();
    const rect = el.getBoundingClientRect();
    // Listening on the window (not on the button) means a fast flick that leaves the
    // button, or a finger that slips off it, is still followed.
    const move = (ev: PointerEvent) => onPointerMove(ev);
    const up = (ev: PointerEvent) => end(ev, false);
    const cancel = (ev: PointerEvent) => end(ev, true);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      gesture.current = null;
    };
    gesture.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startOffset: { ...offset.current },
      baseLeft: rect.left - offset.current.x * zoom,
      baseTop: rect.top - offset.current.y * zoom,
      zoom,
      canDismiss: e.pointerType !== "mouse",
      dragging: false,
      stop,
    };
  };

  const onPointerMove = (e: PointerEvent) => {
    const g = gesture.current;
    const el = node.current;
    if (!g || !el || e.pointerId !== g.id) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (!g.dragging) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      g.dragging = true;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* the pointer is already gone */
      }
      el.style.zIndex = LIFTED_Z;
      el.style.transition = "none";
      if (g.canDismiss) useFloatingWidgets.getState().setDragging(true);
    }

    const next = clamp(g, g.zoom, g.startOffset.x * g.zoom + dx, g.startOffset.y * g.zoom + dy);
    offset.current = { x: next.x / g.zoom, y: next.y / g.zoom };

    if (!g.canDismiss) {
      paint(offset.current, 1);
      return;
    }

    // Is the finger-held button over the X?
    const s = size * g.zoom;
    const store = useFloatingWidgets.getState();
    const wasHot = store.hot;
    const hot = overDismissTarget(g.baseLeft + next.x + s / 2, g.baseTop + next.y + s / 2, wasHot);
    if (hot !== wasHot) {
      store.setHot(hot);
      if (hot) {
        try {
          navigator.vibrate?.(12);
        } catch {
          /* not supported */
        }
      }
      // a short glide into / out of the X, then straight back to following the finger
      el.style.transition = GLIDE_TRANSITION;
      window.setTimeout(() => {
        if (gesture.current?.dragging && node.current) node.current.style.transition = "none";
      }, 170);
    }
    const snap = hot ? snapOffset(g) : null;
    if (snap) paint(snap, 0.85);
    else paint(offset.current, 1.08);
  };

  const end = (e: PointerEvent, cancelled: boolean) => {
    const g = gesture.current;
    if (!g || e.pointerId !== g.id) return;
    g.stop();
    const el = node.current;
    try {
      el?.releasePointerCapture(g.id);
    } catch {
      /* already released */
    }
    if (!g.dragging || !el) return; // a plain tap: the click goes through as usual

    // A drag must not also count as a tap on the link / button underneath.
    suppressClick.current = true;
    window.setTimeout(() => (suppressClick.current = false), 80);

    const store = useFloatingWidgets.getState();
    if (!cancelled && g.canDismiss && store.hot) {
      // Dropped on the X: shrink into it, then hide.
      const snap = snapOffset(g);
      el.style.transition = "transform 170ms ease-in, opacity 170ms ease-in";
      paint(snap ?? offset.current, 0.2);
      el.style.opacity = "0";
      window.setTimeout(() => useFloatingWidgets.getState().hide(widget), 175);
      return;
    }
    store.setDragging(false);
    clearOfOther(g);
    placed.current = { ...offset.current };
    el.style.zIndex = "";
    el.style.transition = REST_TRANSITION;
    paint(offset.current, 1);
  };

  /* Keep the button on screen when the window or phone orientation changes. */
  useEffect(() => {
    const onResize = () => {
      const el = node.current;
      if (!el || gesture.current) return;
      // In its own corner it is always on screen. Pushing it there by the window's height put it
      // over the button above it when a phone's keyboard or bars made the window shorter.
      if (placed.current.x === 0 && placed.current.y === 0) {
        offset.current = { x: 0, y: 0 };
        paint(offset.current);
        return;
      }
      const zoom = pageZoom();
      const rect = el.getBoundingClientRect();
      const base = { baseLeft: rect.left - offset.current.x * zoom, baseTop: rect.top - offset.current.y * zoom };
      const c = clamp(base, zoom, placed.current.x * zoom, placed.current.y * zoom);
      offset.current = { x: c.x / zoom, y: c.y / zoom };
      paint(offset.current);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    setRef,
    node,
    handlers: {
      onPointerDown,
      onClickCapture: (e: React.MouseEvent<HTMLDivElement>) => {
        if (suppressClick.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      onDragStart: (e: React.DragEvent<HTMLDivElement>) => e.preventDefault(),
    },
  };
}
