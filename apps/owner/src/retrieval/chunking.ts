import { heading, isTable } from "../knowledge/preprocess";
type Count = (s: string) => number;
type Span = {
  start: number;
  end: number;
  tokens: number;
  kind: string;
  prefix: string;
  overlap: number;
};
export function chunks(text: string, count: Count) {
  const parts: Span[] = [];
  const lines = Array.from(text.matchAll(/[^\n]*\n|[^\n]+$/g), (m) => ({
    start: m.index!,
    text: m[0].trimEnd(),
    raw: m[0],
  }));
  const groups: { start: number; table: boolean; title: string }[] = [];
  let title = "";
  for (const line of lines) {
    if (!line.text.trim()) continue;
    const table = isTable(line.raw);
    const section = !table && heading(line.text);
    if (section) title = line.text;
    const prev = groups.at(-1);
    if (
      table &&
      prev &&
      !prev.table &&
      prev.title &&
      text.slice(prev.start, line.start).trim() === prev.title
    ) {
      prev.table = true;
      continue;
    }
    if (
      !prev ||
      table !== prev.table ||
      section ||
      (table && text.slice(0, line.start).endsWith("\n\n"))
    )
      groups.push({ start: groups.length ? line.start : 0, table, title });
  }
  const size = (a: number, b: number) => count(text.slice(a, b));
  for (const [index, group] of groups.entries()) {
    const stop = groups[index + 1]?.start ?? text.length;
    const source = text.slice(group.start, stop);
    const firstRow = source.split("\n").find(isTable);
    const header =
      group.table && firstRow
        ? source.slice(0, source.indexOf(firstRow) + firstRow.length)
        : group.title;
    let start = group.start,
      covered = start;
    while (covered < stop) {
      const prefix =
        header &&
        start > group.start &&
        !text.slice(start, stop).startsWith(header)
          ? header + "\n"
          : "";
      if (group.table && prefix && count(prefix) >= 450)
        throw Error("Chunk quality: shorten the table header before indexing.");
      const length = (end: number) => count(prefix + text.slice(start, end));
      let end = stop;
      if (length(end) > 450) {
        let low = covered,
          high = stop;
        while (low < high) {
          const mid = Math.ceil((low + high) / 2);
          if (length(mid) <= 300) low = mid;
          else high = mid - 1;
        }
        end = low;
        const sample = text.slice(covered, end);
        if (group.table) {
          const last = sample.lastIndexOf("\n");
          if (
            last < 0 ||
            (covered === group.start && last < header.length + 1)
          ) {
            const row = text.indexOf(
              "\n",
              covered === group.start ? covered + header.length + 1 : covered,
            );
            if (row < 0 || row >= stop || length(row + 1) > 450)
              throw Error(
                "Chunk quality: a table row exceeds the token limit. Shorten the row before indexing.",
              );
            end = row + 1;
          } else end = covered + last + 1;
        } else {
          for (const boundary of [/\n\n/g, /\n/g, /[.!?।]\s+/gu, /\s+/gu]) {
            const last = Array.from(sample.matchAll(boundary)).at(-1);
            if (last && last.index! >= sample.length * 0.55) {
              end = covered + last.index! + last[0].length;
              break;
            }
          }
          if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
        }
      }
      const tokens = length(end),
        overlap = start === covered ? 0 : size(start, covered);
      if (
        !tokens ||
        tokens > 450 ||
        overlap > 50 ||
        end <= covered ||
        !text.slice(covered, end).trim() ||
        parts.length >= 48
      )
        throw Error(
          "Chunk quality: invalid or oversized section. Review the source text.",
        );
      parts.push({
        start,
        end,
        tokens,
        kind: group.table ? "Table" : group.title ? "Section" : "Paragraph",
        prefix,
        overlap,
      });
      covered = end;
      start = end;
      if (!group.table && covered < stop) {
        // Context stays within this heading. No overlapping table rows.
        const from = Math.max(group.start, end - 400);
        for (const m of text.slice(from, end).matchAll(/\s+/gu)) {
          const pos = from + m.index! + m[0].length;
          if (pos > parts.at(-1)!.start && size(pos, end) <= 50) {
            start = pos;
            break;
          }
        }
      }
    }
  }
  if (
    !parts.length ||
    parts[0].start !== 0 ||
    parts.at(-1)!.end !== text.length
  )
    throw Error("Chunk quality: incomplete source coverage.");
  return parts;
}
