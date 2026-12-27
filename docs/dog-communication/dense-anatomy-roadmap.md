# Psipedia: detail anatomy and facial signals

## Actual change
- 17 actual current full-body landmark channels, now reported separately; missing
  points abstain rather than being imputed. Original image aspect is retained.
- 16 possible projected measurements from genuinely co-visible landmark sets:
  four joint angles, four limb endpoint distances, head/trunk angle, head length,
  eye spacing, nose-to-eye distance, front/rear paw spacing, shoulder/hip spacing.
  Each reports count, median and range, with normalized relative lengths.
  Perspective, occlusion and camera movement still affect these estimates.
- Separate 25-entry facial signal reference. DogFACS describes observable muscular
  movements, not emotional states. Never assert a facial action merely because
  the dog is detected. No new automatic eye-lid, tongue, ear, or jaw inference in
  this change.

## Research basis

* [DogFACS](https://animalfacs.github.io/DogFACS/) and [face landmarks (46)](https://doi.org/10.1038/s41598-025-07040-3):
  separate landmarks, action detection, and behavioral inference.
* [Bremhorst et al. 2019](https://doi.org/10.1038/s41598-019-55714-6), comparison
  of reward anticipation and frustration: some ear and mouth actions differed.
* [Bremhorst et al. 2022](https://doi.org/10.1007/s10071-021-01532-1), cross-context
  accuracy: not all candidate signals discriminated conditions; Labrador-only
  study population limits generalization.
* [Pedretti et al. 2023](https://doi.org/10.1007/s10071-023-01742-9), displacement
  behavior in neutral and threatening human approach: some actions accompanied
  non-reactive behavior, but were not exclusive to conflict.
* [Palagi et al. 2015](https://doi.org/10.1098/rsos.150505), relaxed open-mouth and
  play-bow mimicry in dog play.
* [Audience effect study](https://doi.org/10.1038/s41598-022-13566-7), facial and
  ear action interpretation requires attention to facial morphology.

## 46-point offline prototype, not public deployment

Research-only comparison with the pinned
[hugocornellier 2-stage TFLite face model](https://huggingface.co/hugocornellier/dog-face-landmarks/tree/ffe69649279e0c226e7061f917550ca8608abbfe).
The localizer and landmark heads are ~27 MB together. Their weights and DogFLW
annotations are CC BY-NC 4.0, not included or loaded by the public beta. Confirm
permission for the exact weights and public/commercial use before any release.

Private visual audit of twelve sampled frames from an authorized difficult
portrait clip with dog, horse and background: unguarded model emitted 46 points
on all twelve, including background after the dog left. A corroborated dog
detection dependency (strong full-frame score or two overlapping crop detections) plus cropped face inference returned four candidate frames
with visually plausible dog head boxes, eight abstentions, no obvious background
candidate. This is a feasibility observation, not an accuracy or recall benchmark; a second local audit of the repository's existing frontal Labrador fixture found 15 candidate frames out of 17 (all 15 visually plausible head regions; no per-point annotation). The original strict two-crop gate found only 1/17 on that fixture.
No per-point visibility/confidence was output by the landmark model. No user
media or derived coordinates included in this repository; no training on it.
Reproducible local runner: `scripts/dog-anatomy/eval_face.py` with
`numpy Pillow ai-edge-litert mediapipe` and locally provided authorized model
files and frames. Optional overlays are local only.

## Roadmap and acceptance gates

1. **46 face points**: approved test weights or retrain on appropriately licensed
   underlying annotated images, face crop + independently corroborated dog
   identity, per-point visibility and confidence calibration against manually
   annotated test photos, side-facing, black fur, small, moving, obstructed,
   floppy and erect ears. Negative clips of ground, humans and other animals.
2. **24–80 full-body points**: add ear tips and bases, tail segments and tip,
   mouth corners and jaw, front/rear paws/toes, shoulders, withers and hips.
   Separate exact geometric keypoints from interpolated surfaces; do not duplicate
   face points in totals. Benchmark each region on dog-disjoint holdout data.
3. **Facial action sequences**: track the lid/muzzle/ear/cheek geometry with
   adequate native resolution and sampling (brief blinking/licking can be missed
   at 2 fps). Segment tongue, visible teeth, sclera and eyelids with explicit
   unknown state. Compare before/during/after and synchronize with actual sound.
   Train action detectors against expert coded events, not assumed emotions.
4. **~100–300 and eventually ~1000 dense surface samples**: fit anatomically
   consistent deformable face/body mesh only if validated with multiview/3D animal
   data and per-region quality. Distinguish observed anchors, inferred surface,
   occluded/unobserved vertices. A mesh vertex count is not landmark accuracy.
5. **Communication inference**: combine calibrated action evidence, real audio
   metrics, body and multi-agent scene. Report competing explanations, abstain
   when not discriminating. No literal translation confidence. Benchmark with
   experts and clips of different dogs, not just frame-level random splits.

Never require user-entered context; optional feedback stays post-analysis.

Private prototype binary hashes for reproducible comparison (SHA-256):
- dog detector `0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb`
- face localizer `bf13f179335cec6046f5f158e218d4f5ef577f04af2896dbe8afbddc1e814b9d`
- 46-point face head `4036cd3d332f75be99e267b414ab74e08d4c3a2d4e123d5df7db543b995dcaca`
