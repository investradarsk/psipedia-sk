# External facial movement reference (Appels et al., Mendeley V5)

Source: Appels, Jiao-Ling; Martvel, George; Zamansky, Anna; Riemer, Stefanie (2026), *Classifying Dog Emotions from Facial Expressions: Automated Facial Landmark Analysis vs. Manual Coding*, Mendeley Data, V5, [DOI 10.17632/swk97wxzzg.5](https://doi.org/10.17632/swk97wxzzg.5), [official record](https://data.mendeley.com/datasets/swk97wxzzg/5). Licence CC BY 4.0, published 1 November 2026.

Downloaded all 36.9 MB from the official V5 record. All three input files pinned by SHA-256. The importer creates a standalone, offline SQLite reference database; **never a D1 production migration**. Reproduce:

```sh
python3 -m pip install openpyxl
python3 scripts/import-dog-face-reference.py '/path/mendeley-v5.zip' /tmp/appels-v5.sqlite --summary /tmp/appels-v5-summary.json
```

Actual import and SQLite integrity check completed successfully. 86 recordings from 43 dogs (each with control and fireworks condition), 293,273 source rows, 292,163 distinct recording/frame indices. Of the rows, 110,118 have the expected 46 coordinate pairs (43,299 with source confidence >= 0.5); 182,928 are marked missing, 227 have an unsupported shape and are not interpreted as 46 points. 1,102 frame indices contain multiple rows; rows are preserved as potentially distinct detections, not counted as independent frames or dogs. Confidence is the source model detection confidence, **not emotion confidence**.

The independent manual ethogram sheet contains 72 recording-level aggregated labels for 36 dogs, with 70 matching landmark sessions. The remaining 2 are one participant without a matching landmark file; they remain standalone manual references, not invented visual records. Do not copy a session-level behavior rate or fireworks condition onto every frame as an emotional label. Code and reference summary only in the repository; no external media or raw derivative data committed.

For an offline benchmark, group by dog (both conditions in the same partition). Use this as a reference for feature extraction, data coverage, facial landmark reliability and aggregate agreement. Coordinate predictions are not verified anatomical ground truth; raw videos are not part of this archive. There is no trained or deployed model change.
