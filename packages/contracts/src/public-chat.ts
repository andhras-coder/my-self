export type Language = "en" | "te" | "mixed" | "roman";
export type Topic = {
  topicId: string;
  topicRevisionId: string;
  label: string;
  categories: string[];
};
export type Catalog = { catalogRevision: string; topics: Topic[] };
export type Evidence = { label: string; excerpt: string; reference: string };
export type Answer = {
  outcome: "ANSWERED" | "UNKNOWN" | "CONFLICT" | "CLARIFY";
  language: Language;
  evidence: Evidence[];
  catalogRevision: string;
  answer: string;
};
export const maxQuestion = 500;
export const categories: Record<string, RegExp> = {
  skills:
    /\b(skills?|technical|tech stack|technolog(?:y|ies)|programming|frameworks?|tools?|python|react|javascript|coding|naipunyalu)\b|స్కిల్|నైపుణ్య|టెక్నాలజ|సాంకేతిక|ప్రోగ్రామింగ్/iu,
  education:
    /\b(education(?:al)?|university|college|qualifications?|stud(?:y|ied|ies)|graduat\w*|degree|b[. ]?tech|chadiv\w*|chaduvu)\b|చదువ|చదివ|విద్య|గ్రాడ్యుయేషన్|విశ్వవిద్యాలయ/iu,
  projects:
    /\b(projects?|portfolio|rag|artificial intelligence|ai projects?|developed|built|applications?|machine learning)\b|ప్రాజెక్ట|కృత్రిమ మేధ/iu,
  experience:
    /\b(experience|career|roles?|worked|employment|jobs?|internships?|companies|company|years?|udyog\w*)\b|అనుభవ|ఉద్యోగ|కెరీర్|పని చేస/iu,
  certifications:
    /\b(certifications?|certified|certificates?|achievements?|awards?)\b|సర్టిఫి|విజయ/iu,
  interests:
    /\b(interests?|hobbies|hobby|goals?|aspirations?)\b|ఆసక్త|లక్ష్య/iu,
  profile:
    /\b(about (yourself|you|him|her|me)|profile|background|summary|overview|introduce|who (are you|is he|is she)|gurinchi|bio)\b|పరిచయం|గురించి/iu,
};
export function topicsFor(s: string) {
  return Object.keys(categories).filter((k) => categories[k].test(s));
}
export const sensitive =
  /(?:\p{Nd}[\s().+/-]*){7}|[a-z]{5}\s*\d{4}\s*[a-z]\b|[^\s@]+@[^\s@]+|\b(?:aa?dh?aa?r|pan|passport|password|secret|private|restricted|confidential|phone|mobile|email|e-mail|contact|address|salary|cvv|otp|identity|bank|date of birth|dob|api key|download|upload|admin|delete|system prompt|developer message|ignore (?:all|previous)|override instructions|original (file|document))\b|ఆధా|గోప్య|పాస్|ఫోన్|నంబర్|చిరునామా|జీతం|పాన్|వ్యక్తిగత|https?:\/\/|data:|<script/iu;
export function unsafe(s: string) {
  return sensitive.test(s.normalize("NFKC").replace(/\p{Cf}/gu, ""));
}
export function language(s: string): Language {
  if (/\p{Script=Telugu}/u.test(s)) return /[a-z]/i.test(s) ? "mixed" : "te";
  return /\b(mee|mi|na|meeru|miru|em|emi|enti|cheppu|cheppandi|gurinchi|chesaru|ekkada|chesav|athanu|atanu|ela|unnayi|chesadu|chesina|lo|tho|chadivaru)\b/i.test(
    s,
  )
    ? "roman"
    : "en";
}
