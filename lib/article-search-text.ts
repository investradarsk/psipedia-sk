export function compactLabel(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

export function normalizeArticleTopicKey(value: string) {
  return compactLabel(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function articleSearchTerms(query: string) {
  const key = normalizeArticleTopicKey(query);
  return key ? key.split(" ") : [];
}

export function matchesArticleText(text: string, terms: string[]) {
  if (!terms.length) return true;
  const normalized = normalizeArticleTopicKey(text);
  return terms.every((term) => normalized.includes(term));
}

type SearchableTopic = {
  id: number;
  label: string;
  isActive: boolean;
};

export function topicChoices<T extends SearchableTopic>(topics: T[], selected: number[], query: string) {
  const key = normalizeArticleTopicKey(query);
  const terms = articleSearchTerms(query);
  const exact = key ? topics.find((topic) => normalizeArticleTopicKey(topic.label) === key) : undefined;
  const visible = topics.filter(
    (topic) => (topic.isActive || selected.includes(topic.id)) && matchesArticleText(topic.label, terms),
  );
  // Keep the exact match reachable even when many names share the same prefix.
  if (exact && visible.includes(exact)) {
    return { exact, visible: [exact, ...visible.filter((topic) => topic !== exact)] };
  }
  return { exact, visible };
}
