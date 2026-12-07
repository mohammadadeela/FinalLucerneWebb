import { X } from "lucide-react";
import { create } from "zustand";

/* The two floating buttons (Instagram and the chat) can be dragged onto an X that
   appears at the bottom-centre of the screen, which hides them. That drag-to-hide is for
   touch screens; with a mouse the buttons only move, and the Instagram button keeps its
   own small X that shows on hover.

   Dropping a button on the X is remembered in memory only, so a refresh brings both
   buttons back. The small hover X on the Instagram button stays as it always was and is
   remembered for the browser session. */

export type FloatingWidget = "instagram" | "chat";

const IG_SESSION_KEY = "ig_dismissed";

function instagramClosedThisSession(): boolean {
  try {
    return sessionStorage.getItem(IG_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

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
  hidden: { instagram: instagramClosedThisSession(), chat: false },
  setDragging: (dragging) => set(dragging ? { dragging } : { dragging, hot: false }),
  setHot: (hot) => set((s) => (s.hot === hot ? s : { hot })),
  hide: (widget) => set((s) => ({ dragging: false, hot: false, hidden: { ...s.hidden, [widget]: true } })),
}));

/** The small X on the Instagram button: closes it for the rest of the browser session. */
export function closeInstagramForSession() {
  try {
    sessionStorage.setItem(IG_SESSION_KEY, "1");
  } catch {
    /* private mode: it is still closed until the page reloads */
  }
  useFloatingWidgets.getState().hide("instagram");
}

/* The fixed, never-animated box that marks where the X sits. Pointer positions are
   compared with its on-screen rectangle, so page zoom needs no special handling. */
let slot: HTMLDivElement | null = null;

/** Centre of the X in the same pixels as pointer clientX/clientY, or null before it mounts. */
export function dismissTargetCentre(): { x: number; y: number } | null {
  if (!slot) return null;
  const r = slot.getBoundingClientRect();
  if (!r.width) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** True when a point is over the X. Once a button is on it, it takes a bit more to pull it off. */
export function overDismissTarget(x: number, y: number, alreadyOver = false): boolean {
  if (!slot) return false;
  const r = slot.getBoundingClientRect();
  const c = dismissTargetCentre();
  if (!c) return false;
  return Math.hypot(x - c.x, y - c.y) <= r.width * (alreadyOver ? 1.4 : 1.1);
}

export default function DismissTarget() {
  const dragging = useFloatingWidgets((s) => s.dragging);
  const hot = useFloatingWidgets((s) => s.hot);

  return (
    <>
      {/* a soft shade at the bottom so the X reads clearly on any page */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-x-0 bottom-0 z-[57] h-44 bg-gradient-to-t from-black/30 to-transparent transition-opacity duration-200 ${
          dragging ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        aria-hidden="true"
        data-testid="dismiss-target"
        className="pointer-events-none fixed left-1/2 z-[58] -translate-x-1/2"
        style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 28px)" }}
      >
        <div ref={(el) => { slot = el; }} className="flex h-16 w-16 items-center justify-center">
          <div
            className={`flex h-14 w-14 items-center justify-center rounded-full text-white shadow-lg transition-all duration-200 ease-out ${
              hot ? "scale-[1.3] bg-red-600 ring-4 ring-red-600/30" : "scale-100 bg-black/70 backdrop-blur-sm"
            } ${dragging ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"}`}
          >
            <X className="h-6 w-6" strokeWidth={2.4} />
          </div>
        </div>
      </div>
    </>
  );
}
