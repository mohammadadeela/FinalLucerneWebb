import type { KeyboardEvent, RefObject } from "react";

/** Enter in a small field: what is in it is entered. The cursor leaves it, and the till's keyboard with it, or `then` is done. */
export const enters = (then?: () => void) => (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
  e.preventDefault();
  if (then) then();
  else e.currentTarget.blur();
};

/** Enter goes on to the next field. (On the till's keyboard it only leaves this one: a finger chooses what comes next.) */
export const entersInto = (next: RefObject<HTMLElement>) => (e: KeyboardEvent<HTMLInputElement>) =>
  enters(e.nativeEvent.isTrusted ? () => next.current?.focus() : undefined)(e);
