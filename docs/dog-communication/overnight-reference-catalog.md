# Psipedia: offline dog communication research sources

Six independent published/project datasets were downloaded, verified, and imported into offline SQLite on December 27, 2026. Amounts below are distinct **within a source**; dog IDs across sources are not linked and counts must not be added as unique dogs.

| Source / version | Observations imported | Provenance / use |
| --- | --- | --- |
| [Dog Play Pant v2](https://doi.org/10.5281/zenodo.23806945) | 30 WAV recordings, 17 dogs, 7,481.926 s, 2,636 expert-reviewed interval annotations; 1,514 nonoverlapping samples and 72 acoustic features for benchmark | CC BY 4.0, caregiver consent for research reuse. Play context only. |
| [Appels V5](https://doi.org/10.17632/swk97wxzzg.5) | 86 sessions, 43 dogs, 293,273 source rows, 110,118 valid 46-point machine landmark rows, 72 session-level manual annotations | CC BY 4.0, machine observations distinct from manual behavior. |
| [Sexton DogFACS V2](https://doi.org/10.17632/br92x9768y.2) | 103 dog sheets, 412 trials, 42 codes, 15,268 source cells; 4,301 explicitly numeric, 10,966 blank retained as null | CC BY 4.0, objective action counts, no frame-level supervision; ID conflicts quarantined. |
| [Philippe et al. puppy whine](https://doi.org/10.5281/zenodo.19050512) | 35 puppies, 140 sessions, 5,444 recorded numeric acoustic cells, 69,851 reported whines (aggregate count, NOT recordings) | CC BY 4.0, session data only, no audio. |
| [Völter 3D exploration V1.2](https://doi.org/10.5281/zenodo.7229918) | 37 dogs, 148 sessions, 432,861 recording/frame pairs, 3,059,813 3D point rows, 1,331 manual intervals | Other (Open), research-only local quarantine pending license scope. |
| [PRS Group28](https://huggingface.co/datasets/melodyyyyy123/PRS-Group28-data) | 349 clip annotations, 348 skeletons, 27,244 frames, 547 corrected anatomical points | CC BY 4.0 for annotations/skeletons, no imported images/videos or APT. Student annotation quality. |

All sources have pinned checks or hash-verified input files, import steps and summary files in the accompanying PR. The SQLite databases are not production D1. No user media, raw survey data, or model weights committed. Source licences remain attached to each dataset; do not combine unlike labels or use restricted data for production training. Affected source IDs and repeated frames are retained or quarantined, not invented ground truth.

## Offline benchmarks

* Sound types: 80.4% accuracy on pre-segmented events; balanced accuracy 53.4%, macro-F1 0.527. Weak whine recall (1/7), growl 70.7%, bark/yelp 50%. No real-time event detection validation.
* Body posture/activity: 67.5% accuracy on 163 labelled skeleton clip sequences, dog/video group-disjoint. Macro-F1 0.676.
* Face: exploratory fireworks vs control comparison 73.9% accuracy on 46 recordings of 23 dogs. 20 dogs excluded for insufficient detection coverage; no emotional interpretation implied.

These demonstrate offline feasibility and failure modes, not literal meaning or validated end-to-end mobile video performance. No deployed weights; no change to beta deployment. Next step: controlled independent end-to-end tests, improving visible face/whole-body coverage and especially quiet vocalization recall.
