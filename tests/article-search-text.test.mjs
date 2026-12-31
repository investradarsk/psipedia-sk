import assert from "node:assert/strict";
import test from "node:test";
import {
  articleSearchTerms,
  matchesArticleText,
  normalizeArticleTopicKey,
  topicChoices,
} from "../lib/article-search-text.ts";

test("magazine matches Slovak words across fields in either order", () => {
  const text = "Šteniatka a prvé povely Výcvik";
  assert.ok(matchesArticleText(text, articleSearchTerms("  VYCVIK   steniatka ")));
  assert.ok(matchesArticleText(text, articleSearchTerms("S\u030cteniatka")));
  assert.ok(matchesArticleText(text, articleSearchTerms("   ")));
  assert.equal(matchesArticleText(text, articleSearchTerms("vycvik zdravie")), false);
});

test("topic identity preserves word order, punctuation and the stored database key", () => {
  assert.equal(normalizeArticleTopicKey("  ŽIVOT  so psom "), "zivot so psom");
  assert.notEqual(normalizeArticleTopicKey("A-B"), normalizeArticleTopicKey("A B"));
  const topics = [{ id: 1, label: "Výcvik psa", isActive: true }];
  assert.equal(topicChoices(topics, [], "vycvik  PSA").exact, topics[0]);
  const reversed = topicChoices(topics, [], "psa vycvik");
  assert.equal(reversed.exact, undefined);
  assert.deepEqual(reversed.visible, topics);
});

test("late exact matches are promoted without duplicates or changing source order", () => {
  const topics = Array.from({ length: 50 }, (_, id) => ({ id, label: "Pes " + id, isActive: true }));
  const exact = { id: 50, label: "Pes", isActive: true };
  topics.push(exact);
  const { visible } = topicChoices(topics, [], "pes");
  assert.equal(visible[0], exact);
  assert.equal(visible.length, 51);
  assert.equal(topics[0].id, 0);
});

test("inactive topics block duplicate creation and stay removable if already selected", () => {
  const hidden = { id: 8, label: "Výživa", isActive: false };
  assert.deepEqual(topicChoices([hidden], [], "vyziva"), { exact: hidden, visible: [] });
  assert.deepEqual(topicChoices([hidden], [8], "vyziva").visible, [hidden]);
});
