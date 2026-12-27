# External sound reference: Dog Play Pant (v2, 2026)

Source: Cuaya, L. V., Pérez-Fraga, P., Hernández-Pérez, R., Pillwax, L., Waldecker, I., Reisinger, C., Faragó, T., Winkler, S., Huber, L., & Lamm, C. (2026), *Dog play pant: An annotated dataset of dog vocalizations during dog-human social play*, Zenodo, [DOI 10.5281/zenodo.23806945](https://doi.org/10.5281/zenodo.23806945), [record](https://zenodo.org/records/23806945). CC BY 4.0. Published October 30, 2026. Data descriptor: [Scientific Data](https://doi.org/10.1038/s41597-026-09095-x).

We verified the published 123.2 kB annotation ZIP and readme against the record's checksums, and parsed all **30** expert-reviewed second-layer Praat tables from **17** participants. See the [verified summary](play-pant-reference-summary.json). The first annotation layer is not counted again. Nonbreaking whitespace in one label was normalized, but original label identities and timestamps are preserved.

Reproduce from the official record: download **04 Annotations.zip** (not the 43.4 GB raw footage). Run:

```sh
python3 scripts/import-dog-play-pant.py '/path/04 Annotations.zip' /tmp/play-pant-reference
```

This writes a reference manifest of 2,636 intervals with attribution, recording basename, participant grouping, context, tier, exact start/end and label, and a summary. It never writes to the app database, learns from user media, or contacts a service. Do not mix it with unverified user feedback. The input archive is pinned by published MD5 and independently computed SHA-256. The script refuses changed or malformed archives. Locally validated: repeatable byte-identical output, all intervals positive, all 17 leave-one-dog-out test folds disjoint; altered archive rejected without output.

## Next step: audio, not translation

The published 376.7 MB **03 Play session recordings.zip** contains the associated WAV files; the browser download did not complete during the first research pass. No audio, features, scores, training or model weights were verified. Before using this manifest, verify the WAV archive against published MD5 655f4ea80ebdc1c2cd5ac0c7eee4b5d3, check participant/session mapping and recording durations, and evaluate YAMNet plus candidate models on aligned intervals. Keep the 17-fold split grouped by participant and preserve overlapping labels. Unknown gaps are not ground-truth silence. Include false-positive checks on human vocals and use independent datasets for other environments.

Important: the recordings are all dog-human social play. They do not prove that a sound type maps to an emotion, intent or human sentence. Some categories have very low coverage (e.g. bark/yelp: 48 intervals from 5 dogs; whine: 13 from 6); do not claim class-wise performance for new dogs without sufficient independent coverage. Cough/woof and bark/yelp are ambiguous paired labels and must not be forced into individual sound classes. Full raw audio/video is intentionally absent from the repository.
