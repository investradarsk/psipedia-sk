# Exploratory paired recording benchmark

Source: Appels, Martvel, Zamansky and Riemer (2026), [Mendeley V5](https://doi.org/10.17632/swk97wxzzg.5), CC BY 4.0. Reproduce from the previously imported offline SQLite:

```sh
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python scripts/benchmark-appels-face.py /local/appels-v5.sqlite /local/appels-face-benchmark.json
```

Per recording, select the highest-confidence valid 46-point row per frame, using the fixed 0.5 detection confidence threshold. Require 20 usable distinct frames in each condition; 23 of 43 paired dogs qualify (46 recordings). Compute scale-normalized pairwise landmark distances, median and IQR. Hold out both recordings of an individual dog together; standardize and train only on the remaining dogs. Fixed regularization, no selection on held-out examples. This is exploratory validation on one small research source.

Geometry classifier: 34/46 correct (73.9% accuracy/balanced accuracy, macro-F1 0.739). Control recall 16/23, fireworks 18/23. Majority 23/46 and coverage-only 26/46. Forced matched-pair decision 17/23, requires both recordings. Detection coverage is low (median usable distinct-frame fractions 4.7% control and 8.3% fireworks), and differing visibility, lighting, pose, selection and source detector bias could affect performance. 20 dogs excluded. Results are not a validated fear classifier, not reliable for unknown contexts or isolated frames, and not a dog-to-human translation. No deployed weights or emotion probability. A larger independent group-disjoint evaluation on new recordings and viewpoints is necessary.
