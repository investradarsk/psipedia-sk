# PRS Group 28: whole-body motion and interaction reference

Source: [PRS Group 28 dataset](https://huggingface.co/datasets/melodyyyyy123/PRS-Group28-data), revision 658daa4f09902fddaf5db3a66b48898f680acd34, dataset authors melodyyyyy123 and Zhaojyy. Source card expressly licenses annotations, manifests, skeletons and hand-labelled points CC BY 4.0; raw third-party video, image files and APT-derived materials were **not** fetched. The source is a student project, not a veterinary or clinical reference. The data are useful for offline research, not a production-ready model.

Fetch the pinned HF tree using the official API and run the downloader from a private workspace, then import:

```sh
curl -fL 'https://huggingface.co/api/datasets/melodyyyyy123/PRS-Group28-data/tree/658daa4f09902fddaf5db3a66b48898f680acd34/data?recursive=true&expand=false' -o hf-tree.json
python fetch-prs-dog-motion.py
python import-prs-dog-motion.py prs-source hf-tree.json prs-motion-reference.sqlite prs-motion-summary.json
python benchmark-prs-dog-motion.py prs-motion-reference.sqlite prs-motion-benchmark.json
```

All 386 source files validated against publisher Git blob hashes or LFS SHA256: 2 CSV manifests, 348 skeletons, 36 LabelMe files. SQLite integrity and foreign keys pass. 202 dog-behavior clips (66 dog IDs, 68 video IDs, 196 source-valid), 147 human–dog interaction clips (70 dog IDs, 82 videos, 71 people, 144 valid). The ID namespaces are independent and cannot be summed as unique dogs. 27,244 clip-frame rows, 463,148 possible dog point slots, 335,515 source confidence >=0.5. Generated coordinates are not annotated ground truth. 36 independently corrected annotation files contain 547 human-corrected landmarks across 28 dog IDs; 26 exact clip identities link to the dog manifest, ten remain unlinked. Evaluation frames are not part of the classifier inputs.

A fivefold grouped offline posture benchmark uses connected components of dog and source-video IDs, 163 source-valid usable clips, five stable labels, no ambiguous playing-alone, no APT. Logistic regression over body-axis-normalised geometry/movement: accuracy 67.48%, macro-F1 0.6762, balanced accuracy 68.13%; majority baseline 26.99%, macro-F1 0.0850. Per-class recall eating/drinking 14/22; lying/sleeping 26/44; sitting 26/34; standing 22/35; walking/running 22/28. Seven clips excluded due to insufficient visible neck/tail-root points. This test assumes presegmented clips and source-model skeletons, not raw mobile media. No model weights deployed; no intent or emotion translation claim. To measure real deployment, test new dogs, different viewpoints, multi-dog clips, and noisy/off-screen poses.

Dependencies: Python 3, numpy, scikit-learn for benchmark. No paid inference or external user uploads. Source files and database must be kept separate from production D1. No raw image or video was accessed.
