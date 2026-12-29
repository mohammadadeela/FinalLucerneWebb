const LONG = "<style>body{min-height:250mm}</style>";

/** Many receipt printers have sheets of one length (297 mm, 210 mm…) whatever is asked of them. A till app from before 1.0.6
    asks for a page as long as what is on it, and a page shorter than the sheet comes out in its middle: a blank at the top,
    and its end is lost. One longer than the sheet starts at its top, and what goes past the sheet's end is lost: so a paper
    that would end after `room` millimetres is drawn smaller. (The newer app knows its printer's sheets:
    pos-electron/sheets.js.) */
export const longerThanASheet = (paper: string, room = 280) =>
  paper.includes(LONG)
    ? paper
    : paper
        .replace("</head>", `${LONG}</head>`)
        .replace("</body>", `<script>{const b=document.body,k=${room}/(Math.max(...Array.from(b.children,(e)=>e.getBoundingClientRect().bottom))/96*25.4);if(k<1){b.style.maxWidth="none";b.style.zoom=k}}</script></body>`);
