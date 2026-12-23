/* Holds the page still while a panel is open over it (the phone menu, the cart, the chat).

   The page scrolls on <html> (it carries `overflow-x: hidden`), so `overflow: hidden` on <body>
   alone does not stop it. On an iPhone that matters: the page keeps scrolling behind the panel,
   Safari's bars slide in and out as it does, and a panel pinned to the screen is left with an
   empty band along the bottom until the next layout. Locking <html> keeps the bars where they
   are, so the panel reaches the bottom of the screen and stays there.

   Several panels can ask at once; the page is released when the last one lets go. */
let holds = 0;

export function lockPage(): () => void {
  if (typeof document === "undefined") return () => {};
  holds += 1;
  document.documentElement.classList.add("page-locked");
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds = Math.max(0, holds - 1);
    if (holds === 0) document.documentElement.classList.remove("page-locked");
  };
}
