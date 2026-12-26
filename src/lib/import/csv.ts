/** Reads CSV as spreadsheets and Jira write it: quoted fields may hold separators, line breaks and doubled quotes. */
export function parseCsv(content: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let at = 0;
  while (at < content.length) {
    let field = "";
    if (content[at] === '"') {
      let from = at + 1;
      for (;;) {
        const quote = content.indexOf('"', from);
        if (quote < 0) {
          field += content.slice(from);
          at = content.length;
          break;
        }
        field += content.slice(from, quote);
        at = quote + 1;
        if (content[at] !== '"') break;
        field += '"';
        from = at + 1;
      }
    }
    const start = at;
    while (at < content.length && content[at] !== separator && content[at] !== "\n" && content[at] !== "\r") at++;
    row.push(field + content.slice(start, at));
    if (content[at] === separator) {
      at++;
      // A separator at the very end still has an empty field after it.
      if (at < content.length) continue;
      row.push("");
    } else if (content[at] === "\r" && content[at + 1] === "\n") at += 2;
    else at++;
    if (row.length > 1 || row[0]) rows.push(row);
    row = [];
  }
  return rows;
}
