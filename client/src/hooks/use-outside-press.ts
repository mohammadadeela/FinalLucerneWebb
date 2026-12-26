import { useRef, type MouseEvent, type PointerEvent } from "react";

/**
 * A press outside a window closes it, when it began there too. A window rises above the till's keyboard the moment a
 * field in it is pressed, so the finger can lift outside of it: that is no wish to close it.
 */
export function useOutsidePress(close: () => void) {
  const began = useRef(false);
  return {
    onPointerDown: (e: PointerEvent) => {
      began.current = e.target === e.currentTarget;
    },
    onClick: (e: MouseEvent) => {
      const outside = began.current && e.target === e.currentTarget;
      began.current = false;
      if (outside) close();
    },
  };
}
