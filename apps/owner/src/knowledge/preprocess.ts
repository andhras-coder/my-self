// Preserve verbatim source slices for the existing owner approval flow.
export const entryLimit = 3000;
export const isTable = (line: string) => line.includes("\t");
export const heading = (line: string) => {
  const s = line.trim();
  return (
    !!s &&
    !isTable(line) &&
    s.length <= 100 &&
    (/^#{1,6}\s|[:：]$/u.test(s) ||
      /^\p{Lu}[\p{Lu}\p{N} &/()-]{2,}$/u.test(s) ||
      /^(?:education(?:al qualifications)?|technical skills|experience|work experience|summary|professional summary|projects|skills|certifications|hobbies|objective|references|introduction|conclusion)$/iu.test(
        s,
      ))
  );
};
const listItem = (line: string) => /^\s*(?:[-*•▪]|\d+[.)])\s/u.test(line);
export function normalize(text: string) {
  const lines = text
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/\u00ad/g, "")
    .split("\n");
  const output: string[] = [];
  let prev = "";
  for (const raw of lines) {
    const line = raw
      .split("\t")
      .map((s) => s.replace(/[^\S\t\n]+/gu, " ").trim())
      .join("\t");
    if (!line.trim()) {
      prev = "";
      continue;
    }
    const grid = isTable(line);
    const join =
      prev &&
      !grid &&
      !isTable(prev) &&
      !heading(prev) &&
      !heading(line) &&
      !listItem(line) &&
      !listItem(prev) &&
      !/[.!?।:;]$/u.test(prev) &&
      (/^\p{Ll}/u.test(line) || prev.length >= 48);
    if (join) output[output.length - 1] += " " + line;
    else {
      if (output.length && (!prev || heading(line) || grid !== isTable(prev)))
        output.push("");
      output.push(line);
    }
    prev = line;
  }
  return output.join("\n");
}
function cut(s: string, limit: number) {
  let end = Math.max(
    s.lastIndexOf(" ", limit - 1),
    s.lastIndexOf("\n", limit - 1),
  );
  if (end < limit / 2) end = limit;
  if (/[\uD800-\uDBFF]/.test(s[end - 1])) end--;
  return end;
}
export function excerptsFor(text: string) {
  const groups: string[] = [];
  let current = "";
  for (const line of text.split("\n")) {
    const last = current.slice(current.lastIndexOf("\n") + 1);
    if (
      current &&
      (!line.trim() ||
        heading(line) ||
        isTable(line) !== isTable(last) ||
        current.length + line.length >= entryLimit)
    ) {
      groups.push(current);
      current = "";
    }
    if (!line.trim()) continue;
    let tail = line;
    while (tail.length > entryLimit) {
      const n = cut(tail, entryLimit);
      groups.push(tail.slice(0, n));
      tail = tail.slice(n);
    }
    current += (current ? "\n" : "") + tail;
  }
  if (current) groups.push(current);
  return groups;
}
export function documentPlan(sections: { text: string; source: string }[]) {
  const result: { page: number; reference: string; text: string }[] = [];
  for (const [page, section] of sections.entries()) {
    let batch = "",
      part = 0,
      sectionTitle = "";
    const flush = () => {
      if (batch.trim())
        result.push({
          page,
          reference: section.source + " · Part " + ++part,
          text: batch,
        });
      batch = "";
    };
    const makeRoom = (length: number) => {
      if (!batch || batch.length + length + 2 <= entryLimit) return;
      const carry =
        sectionTitle &&
        batch.endsWith("\n\n" + sectionTitle) &&
        sectionTitle.length + length + 2 <= entryLimit
          ? sectionTitle
          : "";
      if (carry) batch = batch.slice(0, -carry.length - 2);
      flush();
      batch = carry;
    };
    for (const block of normalize(section.text).split("\n\n")) {
      if (!block.trim()) continue;
      const first = block.split("\n")[0];
      if (heading(first)) sectionTitle = first;
      if (isTable(first)) {
        const rows = block.split("\n");
        // Repeat headers only inside this table, never across pages or permissions.
        let fragment = first;
        for (const row of rows.slice(1)) {
          if (fragment.length + 1 + row.length > entryLimit) {
            if (
              fragment === first ||
              first.length + row.length + 1 > entryLimit
            )
              throw Error("A table row is too long. Select a smaller excerpt.");
            makeRoom(fragment.length);
            batch = batch ? batch + "\n\n" + fragment : fragment;
            flush();
            fragment = first;
          }
          fragment += "\n" + row;
        }
        if (fragment.length > entryLimit)
          throw Error("A table row is too long. Select a smaller excerpt.");
        makeRoom(fragment.length);
        batch = batch ? batch + "\n\n" + fragment : fragment;
        continue;
      }
      for (const excerpt of excerptsFor(block)) {
        makeRoom(excerpt.length);
        batch = batch ? batch + "\n\n" + excerpt : excerpt;
      }
    }
    flush();
  }
  return result;
}
