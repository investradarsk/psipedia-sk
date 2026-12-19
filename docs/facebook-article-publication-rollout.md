# Schedule a draft article before Facebook publication

The article chooser uses existing rubrics and the manual “Už na FB” marker (not a delivery status). Choose **Koncepty**, open the private editor, choose a Bratislava time, and explicitly confirm both destinations. The web slot is five real minutes before the Facebook slot. The existing per-post approval, global STOP, and attempt ledger remain authoritative. No new publisher or Meta schedule is created. If the public article is unavailable at the Facebook time, the existing sweep checks again without a Meta attempt.

## Deployment and verification

1. Merge the filters first, rebase this stacked PR on current main, and validate both branches. Test the publisher with fake Meta and a local D1 copy, not a production post.
2. After review, verify migration `0194_facebook_article_publication_dependency.sql` against a fresh D1 and a copy with existing linked and ordinary posts. Apply only that exact additive migration to production via the approved backup/production D1 procedure. Do **not** run the whole backlog. Until the migration is present, the new combined schedule endpoint does not schedule either item. Existing calendar operations keep their previous behavior.
3. For the coordinated rollout, record the starting publisher switch. If temporarily STOPping dispatch, restore only the original switch state when the new code and D1 schema are confirmed and any linked due rows have been reviewed. Do not send a live test post.
4. Via public GET, verify one already-published **managed** article at its canonical path returns 200 with the article identity on the main element; verify a private draft is not publicly accessible. Confirm existing drafts/approvals and the manual marker remain unchanged. Smoke-test the authorized chooser without saving a real article or post.
5. On the first explicitly approved normal scheduled article, observe the web status and the Facebook attempt ledger without resend. A non-200, redirect, wrong article identity, deleted link, or publisher STOP must not create a Meta attempt. Existing uncertain Meta deliveries are not retried blindly.

Rollback: the dependency column is additive; leave it in place. If code needs to be reverted while any newly linked posts are pending, keep the existing publisher STOPped until the pending posts are reviewed. The older binary does not verify the public page or recognize an orphaned dependency.
