export function normalizeSearch(text: string) {
  return text
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[آأإ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/[\s\u200c\u064b-\u065f]/g, "");
}
