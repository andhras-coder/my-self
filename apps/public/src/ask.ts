import {
  topicsFor,
  unsafe,
  type Catalog,
  type Answer,
  type Language,
} from "../../../packages/contracts/src/public-chat";

const messages = {
  private: [
    "I can only share approved public information. I can’t provide private details or files.",
    "ప్రజలకు అందుబాటులో ఉన్న సమాచారం మాత్రమే చెప్పగలను. వ్యక్తిగత వివరాలు ఇవ్వలేను.",
    "Public information matrame cheppagalanu. Private details ivvalenu.",
  ],
  unknown: [
    "I don’t have approved public information about that. Try asking about skills, education or projects.",
    "దీనికి సంబంధించిన పబ్లిక్ సమాచారం లేదు. చదువు లేదా ప్రాజెక్టుల గురించి అడగండి.",
    "Deeni gurinchi public information ledu. Skills, education leda projects gurinchi adagandi.",
  ],
  clarify: [
    "Which topic should I focus on? Please ask about one area at a time.",
    "ఏ విషయం గురించి తెలుసుకోవాలి? ఒక్కొక్కటిగా అడగండి.",
    "Ye topic gurinchi telusukovali? Okkokati adagandi.",
  ],
  conflict: [
    "The public sources differ, so I can’t confirm a single answer.",
    "పబ్లిక్ సమాచారంలో తేడాలు ఉన్నాయి. జవాబు నిర్ధారించలేను.",
    "Public sources lo theda undi. Answer confirm cheyalenu.",
  ],
  intro: [
    "From the approved public sources",
    "అందుబాటులో ఉన్న పబ్లిక్ సమాచారం ప్రకారం",
    "Approved public information prakaram",
  ],
};
export async function ask(
  question: string,
  lang: Language,
  signal: AbortSignal,
) {
  const q = question.normalize("NFKC").trim().toLowerCase();
  const message = (k: keyof typeof messages) =>
    messages[k][lang === "en" ? 0 : lang === "roman" ? 2 : 1];
  const local = (k: keyof typeof messages) => ({
    text: message(k),
    sources: [],
  });
  if (unsafe(q)) return local("private");
  const intents = topicsFor(q);
  if (intents.length > 1 && intents.includes("profile"))
    intents.splice(intents.indexOf("profile"), 1);
  if (
    intents.length > 1 &&
    intents.includes("experience") &&
    /professional background/.test(q)
  )
    intents.splice(intents.indexOf("experience"), 1);

  async function request(path: string, body?: unknown) {
    const r = await fetch("/api/v1/public/" + path, {
      credentials: "omit",
      cache: "no-store",
      signal,
      ...(body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
    });
    if (!r.ok) throw r;
    return r.json();
  }
  async function general() {
    const result = await request("answers", { question, language: lang });
    return {
      text: "OpenRouter · AI response\n\n" + result.answer,
      sources: [],
    };
  }
  const personal =
    /\b(your|you|yourself|owner|his|her|mee|meeru|mi|miru|profile)\b|మీ|నీ|నువ్వు/iu.test(
      q,
    );
  if (!personal && (!intents.length || q.split(/\s+/).length > 2))
    return general();
  const { topics, catalogRevision }: Catalog = await request("topics");
  const matches = topics
    .map((t) => {
      const label = t.label.toLowerCase();
      const direct = label.length >= 3 && q.includes(label);
      const score =
        (direct ? 10 : 0) +
        intents.filter((i) => t.categories.includes(i)).length;
      return { t, score };
    })
    .filter((m) => m.score)
    .sort((a, b) => b.score - a.score);
  if (!matches.length) return general();
  if (
    intents.length > 1 &&
    !intents.every((i) => matches.some((m) => m.t.categories.includes(i)))
  )
    return local("clarify");
  if (matches.length > 3 && matches[0].score === matches[3].score)
    return local("clarify");
  const refs = matches
    .filter((m) => m.score === matches[0].score || intents.length > 1)
    .slice(0, 3)
    .map(({ t: { topicId, topicRevisionId } }) => ({
      topicId,
      topicRevisionId,
    }));
  const result: Answer = await request("answers", {
    catalogRevision,
    topics: refs,
    language: lang,
  });
  if (result.outcome === "CONFLICT") return local("conflict");
  if (result.outcome !== "ANSWERED" || !result.evidence.length)
    return local("unknown");
  return {
    text: message("intro") + "\n\n" + result.answer,
    sources: result.evidence,
  };
}
