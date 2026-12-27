# Dog Play Pant v2 – verified audio and baseline (2026-12-27)

Source: Cuaya et al. (2026), [Zenodo v2](https://doi.org/10.5281/zenodo.23806945), CC BY 4.0; original published dataset includes caregiver consent for recording reuse. This is an offline reference, not production data. The earlier annotation-only import remains valid; this report supersedes its unverified-audio status.

- Downloaded original 376.7 MB audio ZIP; MD5 matches official `655f4ea80ebdc1c2cd5ac0c7eee4b5d3`. SHA-256 is in the result JSON.
- 30 WAV recordings from 17 dogs, 7,481.926 seconds (2 h 4 m 41.9 s), 48 kHz, 27 mono and 3 stereo. All 2,636 expert-reviewed interval bounds match the original recordings.
- Offline SQLite contains all 30 recording manifests and all 2,636 intervals, 1,514 rows of 72 acoustic features. SQLite integrity_check returned ok. No raw media or personal recording data committed.
- Five target classes: Bark/yelp, Growl, Grunt, Pant, Whine. Excluded other labels from evaluation; discarded overlapping different labels, and segments below 50 ms. Unannotated gaps are **not** negative examples.
- Fixed, leave-one-dog-out test across 17 dogs; scaler and classifier fit solely within each training fold. Balanced logistic regression vs majority baseline: accuracy 80.38% vs 73.58%; macro F1 0.527 vs 0.170; balanced accuracy 53.35% vs 20%. Bark/yelp recall 50%, growl 70.7%, grunt 42.7%, pant 89.0%, whine 14.3% (only 7 eligible examples, from five dogs).
- The results use oracle expert segment boundaries and only play recordings; they do not establish continuous sound detection, recognition in other settings, or literal canine-language translation. Whines are especially underrepresented; no production weights saved or deployed.
- Reproduce with Python 3, numpy 2.3.5, scipy 1.17.0, scikit-learn 1.8.0:
  `python scripts/benchmark-dog-play-pant.py /path/to/03.zip /path/to/04.zip /local/output-prefix`.
  Outputs are local SQLite and JSON; retain source attribution and group splits, never include test subjects in tuning or training.