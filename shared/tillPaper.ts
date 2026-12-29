/** Many receipt printers have sheets of one length (297 mm, 210 mm…) whatever is asked of them. A till app from before 1.0.6
    asks for a page as long as what is on it, and a page shorter than the sheet comes out in its middle: a blank at the top,
    and its end is lost. One longer than the sheet starts at its top. (The newer app knows its printer's sheets:
    pos-electron/sheets.js.) */
export const longerThanASheet = (paper: string) => paper.replace("</head>", "<style>body{min-height:250mm}</style></head>");
