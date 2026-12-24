import test from "node:test";
import assert from "node:assert/strict";
import {
  SHOP_LAUNCH_NOTICE_ACTIVE,
  SHOP_LAUNCH_NOTICE_NOTE,
  SHOP_LAUNCH_NOTICE_RULES,
  SHOP_LAUNCH_SOCIAL_DRAFTS,
  evaluateLaunchNoticeDraft,
  isValidLaunchNoticeEmail,
} from "../lib/shop-launch-notice.ts";

test("launch notice is inactive and collects nothing", () => {
  assert.equal(SHOP_LAUNCH_NOTICE_ACTIVE, false);
  assert.match(SHOP_LAUNCH_NOTICE_NOTE, /nič neodosiela ani neukladá/);
  const result = evaluateLaunchNoticeDraft({
    email: "jana@example.sk",
    interest: "oblečenie",
    consent: true,
  });
  assert.equal(result.ok, true);
  assert.equal(result.active, false);
  assert.match(result.message, /neuložili ani neodoslali/);
});

test("draft form validates email, interest and consent", () => {
  assert.equal(isValidLaunchNoticeEmail("jana@example.sk"), true);
  assert.equal(isValidLaunchNoticeEmail("jana@"), false);
  assert.equal(isValidLaunchNoticeEmail(""), false);
  const result = evaluateLaunchNoticeDraft({ email: "zly", interest: "všetko", consent: false });
  assert.equal(result.ok, false);
  assert.equal(result.errors.length, 2);
});

test("rules require consent, double confirmation and deletion", () => {
  const rules = SHOP_LAUNCH_NOTICE_RULES.join(" ");
  assert.match(rules, /súhlas/);
  assert.match(rules, /dvojité potvrdenie/);
  assert.match(rules, /odhlásenie/);
  assert.match(rules, /vymaže/);
});

test("social drafts promise no date, price or discount", () => {
  assert.ok(SHOP_LAUNCH_SOCIAL_DRAFTS.length >= 3);
  for (const draft of SHOP_LAUNCH_SOCIAL_DRAFTS) {
    assert.doesNotMatch(draft.text, /\d+[.,]\d{2}\s*€/);
    assert.doesNotMatch(draft.text, /\d+\s*%/);
    assert.doesNotMatch(draft.text, /zľav/i);
  }
  assert.ok(SHOP_LAUNCH_SOCIAL_DRAFTS.some((draft) => draft.channel === "Facebook"));
  assert.ok(SHOP_LAUNCH_SOCIAL_DRAFTS.some((draft) => draft.channel === "Instagram"));
});
