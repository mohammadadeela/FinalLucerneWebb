import { X } from "lucide-react";
import { create } from "zustand";

/* The two floating buttons (Instagram and the chat) can be dragged onto an X that
   appears at the bottom-centre of the screen, which hides them.

   Hiding lives in memory only on purpose: a refresh brings both buttons back. */

export type FloatingWidget = "instagram" | "chat";

interface FloatingState {
  dragging: boolean;
  hot: boolean;
  hidden: Record<FloatingWidget, boolean>;
  setDragging: (dragging: boolean) => void;
  setHot: (hot: boolean) => void;
  hide: (widget: FloatingWidget) => void;
}

export const useFloatingWidgets = create<FloatingState>((set) => ({
  dragging: false,
  hot: false,
  hidden: { instagram: false, chat: false },
  setDragging: (dragging) => set(dragging ? { dragging } : { dragging, hot: false }),
  setHot: (hot) => set((s) => (s.hot === hot ? s : { hot })),
  hide: (widget) => set((s) => ({ dragging: false, hot: false, hidden: { ...s.hidden, [widget]: true } })),
}));

/* The fixed, never-animated box that marks where the X sits. Pointer positions are
   compared with its on-screen rectangle, so page zoom needs no special handling. */
let slot: HTMLDivElement | null = null;

/** True when a point (in the same pixels as pointer clientX/clientY) is over the X. */
export function overDismissTarget(x: number, y: number): boolean {
  if (!slot) return false;
  const r = slot.getBoundingClientRect();
  if (!r.width) return false;
  return Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)) <= r.width * 0.95;
}

/** Call from a widget's drag handler with the centre of the button being dragged. */
export function trackDismissHover(centreX: number, centreY: number) {
  useFloatingWidgets.getState().setHot(overDismissTarget(centreX, centreY));
}

/** Call when the drag ends. Hides the widget and returns true when it was dropped on the X. */
export function finishDismissDrag(widget: FloatingWidget): boolean {
  const { hot, setDragging, hide } = useFloatingWidgets.getState();
  if (hot) {
    hide(widget);
    return true;
  }
  setDragging(false);
  return false;
}

export default function DismissTarget() {
  const dragging = useFloatingWidgets((s) => s.dragging);
  const hot = useFloatingWidgets((s) => s.hot);

  return (
    <div
      aria-hidden="true"
      data-testid="dismiss-target"
      className="pointer-events-none fixed left-1/2 z-[58] -translate-x-1/2"
      style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 28px)" }}
    >
      <div ref={(el) => { slot = el; }} className="flex h-16 w-16 items-center justify-center">
        <div
          className={`flex h-14 w-14 items-center justify-center rounded-full text-white shadow-lg transition-all duration-200 ease-out ${
            hot ? "scale-[1.35] bg-red-600 ring-4 ring-red-600/30" : "scale-100 bg-black/70 backdrop-blur-sm"
          } ${dragging ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"}`}
        >
          <X className="h-6 w-6" strokeWidth={2.4} />
        </div>
      </div>
    </div>
  );
}
