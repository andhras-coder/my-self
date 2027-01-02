export type RecordInfo = {
  id: string;
  version: string;
  revision: number;
  stamp: string | null;
  title: string;
  category: string;
  classification: string;
  origin?: string;
  reference?: string;
  source?: string;
  sourceRevision?: number;
  reusable?: boolean;
  updated: number;
  indexed?: number;
  count: number;
  bytes: number;
  state: string;
  locked: boolean;
};
export type Part = {
  start: number;
  end: number;
  tokens: number;
  vector: string;
  prefix: string;
  kind: string;
  overlap: number;
};
export type Content = {
  text: string;
  parts: Part[];
  stamp?: string;
  reuse?: Pick<Part, "prefix" | "start" | "end" | "vector">[];
};
export type Hit = {
  item: RecordInfo;
  index: number;
  kind: string;
  start: number;
  end: number;
  text: string;
  tokens: number;
  keyword: number;
  semantic: number;
  bmRank?: number;
  vectorRank?: number;
  fusion: number;
};
export type Mode = "Hybrid" | "Keyword" | "Semantic";
const ignored = new Set(
  "a and an are can do did does for i in is it me my of on tell the to what where which with you your na naa enti నా ఏమిటి".split(
    " ",
  ),
);
export function terms(s: string) {
  return (
    s
      .normalize("NFKC")
      .toLowerCase()
      .match(/\p{N}+[.]\p{N}+|[\p{L}\p{N}][\p{L}\p{N}\p{M}+#]*/gu) || []
  ).filter((t) => !ignored.has(t));
}
function cosine(query: Float32Array, encoded: string) {
  const view = new DataView(
    Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)).buffer,
  );
  let score = 0;
  if (view.byteLength !== query.byteLength)
    throw Error("Embedding size changed. Reindex this item.");
  for (let i = 0; i < query.length; i++)
    score += query[i] * view.getFloat32(i * 4, true);
  return score;
}
export const modes: Mode[] = ["Hybrid", "Semantic", "Keyword"];
export function rank(
  data: { item: RecordInfo; content: Content }[],
  query: string,
  vector?: Float32Array,
) {
  const words = [...new Set(terms(query))];
  const counts = new Map<string, number>();
  const docs = data.flatMap(({ item, content }) =>
    content.parts.map((p, index) => {
      const text = p.prefix + content.text.slice(p.start, p.end),
        tokens = terms(item.title + " " + text);
      const freq = new Map<string, number>();
      for (const token of tokens) freq.set(token, 1 + (freq.get(token) || 0));
      for (const word of words)
        if (freq.has(word)) counts.set(word, 1 + (counts.get(word) || 0));
      const hit: Hit = {
        item,
        index,
        kind: p.kind,
        start: p.start,
        end: p.end,
        text,
        tokens: p.tokens,
        keyword: 0,
        semantic: vector ? cosine(vector, p.vector) : 0,
        fusion: 0,
      };
      return { freq, length: tokens.length, hit };
    }),
  );
  const n = docs.length,
    avg = docs.reduce((a, d) => a + d.length, 0) / n || 1;
  const hits = docs.map(({ freq, length, hit }) => {
    for (const word of words) {
      const f = freq.get(word) || 0,
        df = counts.get(word) || 0;
      if (f)
        hit.keyword +=
          (Math.log(1 + (n - df + 0.5) / (df + 0.5)) * f * 2.2) /
          (f + 1.2 * (0.25 + (0.75 * length) / avg));
    }
    return hit;
  });
  // Never substitute a semantically similar year or decimal for a requested number.
  const numbers = words.filter((w) => /^\p{N}+(?:\.\p{N}+)?$/u.test(w));
  const candidates = numbers.length
    ? hits.filter((h) => {
        const inText = new Set(terms(h.text));
        return numbers.every((n) => inText.has(n));
      })
    : hits;
  const phrase = words.join(" ");
  for (const h of candidates) {
    if (!h.keyword) continue;
    const body = " " + terms(h.text).join(" ") + " ";
    if (words.length > 1 && body.includes(" " + phrase + " ")) h.keyword *= 1.5;
    if (!words.some((word) => body.includes(" " + word + " ")))
      h.keyword *= 0.35;
  }
  // Similarity is not a probability.
  const keyword = candidates
    .filter((h) => h.keyword > 0)
    .sort((a, b) => b.keyword - a.keyword)
    .slice(0, 15);
  // A weaker cross-language hit is evidence for manual review only.
  const best = candidates.reduce((score, h) => Math.max(score, h.semantic), 0);
  const floor = /\p{Script=Telugu}/u.test(query) ? 0.78 : 0.8;
  const semantic = candidates
    .filter((h) => h.semantic >= Math.max(floor, best - 0.065))
    .sort((a, b) => b.semantic - a.semantic)
    .slice(0, 15);
  keyword.forEach((h, i) => {
    h.bmRank = i + 1;
    h.fusion += 1 / (61 + i);
  });
  semantic.forEach((h, i) => {
    h.vectorRank = i + 1;
    h.fusion += 1 / (61 + i);
  });
  function unique(list: Hit[]) {
    const seen = new Set<string>();
    return list
      .filter((h) => {
        const key = h.text
          .normalize("NFKC")
          .toLowerCase()
          .replace(/\s+/g, " ")
          .trim();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 5);
  }
  return {
    Keyword: unique(keyword),
    Semantic: unique(semantic),
    Hybrid: unique(
      candidates
        .filter((h) => h.fusion > 0)
        .sort((a, b) => b.fusion - a.fusion || b.semantic - a.semantic),
    ),
  };
}
