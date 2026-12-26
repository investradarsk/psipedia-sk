# Psí hlas — neverejný experiment

Protected entry point: Admin → Nástroje → Psí hlas. The production route is not public, and no new API, storage table, upload endpoint, background job, or paid model service is introduced.

## Use
1. Select an MP4/MOV/WebM clip with a browser-supported codec, maximum 30 seconds and 40 MB.
2. Describe the observed situation in Slovak or choose the category manually. Simple conservative keyword matching suggests a single unambiguous context; contradictory/negated or unfamiliar descriptions remain unknown. The note stays in the browser and is not embedded in exported video.
3. Optionally click on the muzzle in a paused frame to initialize the approximately tracked region, then select “Spustiť analýzu”.
4. Review the observed audio windows, dog bounding box and tracked image crop. The sound score is from the actual YAMNet classifier; percentages of image frames are coverage, not confidence about meaning. Editable context affects the humane interpretation and creative timed captions, not the acoustic detector.
5. Export the SRT or a locally generated vertical video with original audio and graphic overlay using a supported MediaRecorder implementation.

## Boundaries
- YAMNet identifies environmental sound classes, trained on AudioSet; EfficientDet-Lite0 identifies a dog, not canine lip landmarks. The manually selected patch tracks local image changes approximately; camera movement, occlusion and rapid changes can lose the region. There is no fabricated anatomical mesh or semantic confidence.
- The interpretation is not a literal translation, diagnosis, or validated dog language decoder. The LREC 2024 study (74 dogs) is background reading only; no restricted/noncommercial sample data or derivative weights are used for production.
- Inference happens locally on the browser using pinned MediaPipe 0.10.35 and the checked Apache-2.0 weights. The protected document specifies a same-origin-only connect policy. No video or audio is uploaded. The isolated browser test explicitly checks for external requests.
- Safari/iPhone MOV and export support depend on codecs and device resources. The tested implementation uses Chromium, genuine labelled barking footage and no mocked ML responses. If audio decoding fails, the UI reports that and continues with visual analysis instead of generating fictitious events.
- See `public/models/dog-lab/README.md` and `tests/fixtures/dog-voice-lab/README.md` for provenance and licenses.
