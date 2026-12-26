# Psí hlas — beta dostupná cez odkaz

Protected operator entry: Admin → Nástroje → Psí hlas. The shareable beta is /autorizacia/psi-hlas; it is unlisted, noindex/no-store and requires no account. Anyone with the URL can use it. It is not a confidential access link. The analysis and media export remain local; there is no paid model service or media upload endpoint.

## Use

1. Select an MP4/MOV/WebM clip with a browser-supported codec, up to 500 MB. For longer media, select a bounded analysis window up to 30 seconds. Audio for source files over 40 MiB or selected excerpts is collected through local playback without reading the whole source into an ArrayBuffer. Playback, tracking, timed captions, exports and feedback are relative to the selected window.
2. Describe the observed situation in Slovak or choose the category manually. Simple conservative keyword matching suggests a single unambiguous context; contradictory/negated or unfamiliar descriptions remain unknown. The note stays in the browser and is not embedded in exported video.
3. Optionally click on the muzzle in a paused frame to initialize the approximately tracked region, then select “Spustiť analýzu”.
4. Review the observed audio windows, dog bounding box and tracked image crop. The sound score is from the actual YAMNet classifier; percentages of image frames are coverage, not confidence about meaning. Editable context affects the humane interpretation and creative timed captions, not the acoustic detector.
5. Export the SRT or a locally generated vertical video with original audio and graphic overlay using a supported MediaRecorder implementation.
6. All profile and context fields (breed, age, temperament, role, before/after, rating and correction) are optional. A local JSON export includes notes; no network request takes place unless the visitor explicitly elects to submit fixed labels. The visitor can skip contribution entirely.

## Boundaries

- YAMNet identifies environmental sound classes, trained on AudioSet; EfficientDet-Lite0 identifies a dog, not canine lip landmarks. The manually selected patch tracks local image changes approximately; camera movement, occlusion and rapid changes can lose the region. There is no fabricated anatomical mesh or semantic confidence.
- The interpretation is not a literal translation, diagnosis, or validated dog language decoder. The LREC 2024 study (74 dogs) is background reading only; no restricted/noncommercial sample data or derivative weights are used for production.
- Inference happens locally on the browser using pinned MediaPipe 0.10.35 and the checked Apache-2.0 weights. The admin and beta documents specify a same-origin-only connect policy. No video or audio is uploaded. The isolated browser test explicitly checks for external requests.
- Safari/iPhone MOV and export support depend on codecs and device resources. If a browser cannot provide WebGL texture upload, dog classification is explicitly unavailable; local audio recognition, manual 2D motion tracking, video export and voluntary feedback continue independently. Feedback records whether dog classification was available, so zero detection is not confused with an unavailable detector. The tested implementation uses Chromium, genuine labelled barking footage and no mocked ML responses. If the movie container is rejected by decodeAudioData (especially MOV/MP4 on Apple mobile), local native media playback provides PCM for the same classifier. Playback is silent, time-bounded and can be retried by an explicit click if the browser blocks it. If both attempts fail, the UI reports the error and continues with visual analysis instead of generating fictitious events.
- See `public/models/dog-lab/README.md` and `tests/fixtures/dog-voice-lab/README.md` for provenance and licenses.

## Optional review dataset

The public feedback request accepts only fixed labels, a verified published breed ID (or mixed), model-derived event timings/scores and frame counts. It reconstructs a bounded allowlisted payload server-side. No free text, filename, media, coordinates, frames, or identity are stored. Age, temperament, role, rating and corrected context may be absent. Roles, contexts and ratings are self-reported, not expert-verified.

Explicit opt-in is required for submission only. A durable random deletion code is returned once; only its hash is stored. Submission and deletion are bounded and first-party; abuse is restricted through the existing keyed rate limiter. The operator can inspect aggregates and paginated JSON using authenticated admin routes. There is no automatic training, upload of original videos, or claim that agreement is ground truth. Training on original recordings requires a separate data collection/review design and informed permission.

0196 is an isolated additive SQL migration. Merge does not authorize applying it. The protected manual workflow pins the exact SQL, audits the physical schema and ledger, requires owner dispatch, checks a recovery bookmark before applying only the new table/index, and performs postflight verification. If the table is absent, feedback fails closed; local analysis and exports still work.

### Reč tela – prvá kontrolovaná etapa

- JPG/PNG/WebP do 20 MiB; video do 500 MiB, vybraných najviac 30 s, 2 snímky/s; lokálne rozpoznávanie až 5 psov na snímku. Detekované rámiky a skóre objektového detektora, nie emocionálna pravdepodobnosť. Žiadny automatický záver o hre či konflikte.
- Nepovinné manuálne pozorovania, opatrná interpretácia kombinácie signálov. Pri opise sa navrhne samostatná kontextová kategória z kľúčových slov; nič sa automaticky nepripíše k viditeľným signálom. Pri rozpore alebo napätí nevyvodzovať bezpečnosť. Bez uchovávania fotiek alebo videí na serveri.
- Samostatný model anatomických bodov a validácia na nezávislých dátach sú podmienkou automatického posudzovania postoja; existujúce DogFLW/DogFACS zdroje nemožno bez vhodnej licencie použiť na trénovanie/produkciu. Zdroje správania: https://www.rspca.org.uk/en/adviceandwelfare/pets/dogs/behaviour/understanding a https://pmc.ncbi.nlm.nih.gov/articles/PMC5199004/ .

## Shared video, body-language and viewing

- Voice analysis offers an automatic motion-region suggestion inside a detected dog only when local movement is distinguishable. It is not a muzzle/face landmark detector; motion from other body parts or camera movement can be mistaken for it. Automatic suggestions are not recorded as confirmed muzzle annotations. A manual click after analysis automatically recalculates the visual track, retaining audio.
- Expand the player to the screen (native fullscreen when supported, viewport fallback otherwise); controls and labels remain available. On a shared video, the body panel uses the same local file and analysis window, without a second upload.
- The body analysis combines detected dog count and camera-relative scene geometry with optional described context. A separate result states the possible communication and supporting observations, plus optional human-marked cues. No autonomous anatomical posture, emotion or literal speech classification is asserted.

## Audio only

The same local decoder supports audio recordings (e.g. WAV, MP3, M4A if supported by the browser), with the same 500 MB file limit and bounded 30-second analysis window. The audio-only flow does not load dog/pose detection or produce a video export; its feedback has zero image frames and unknown visual availability. Timed text and local JSON remain available, and no raw audio is uploaded.

## Quiet calls
The classifier uses overlapping 0.975 s analysis windows with a half-window hop. It runs a bounded, DC-corrected gain pass only for quiet non-silent PCM (up to 64× without clipping). A weak subtype requires independent canine-class evidence; unknown/unsupported sounds remain unknown. The displayed score belongs to the audio model and is not confidence in what the dog intends.

Reproducible browser fixtures include actual barking, two scientific growl stimuli, a domestic-dog whine/squeak stimulus, and matched brown noise, plus copies attenuated by 35 dB. The small test suite is not a population-wide validation. The combined result uses detected sounds, supplied situation and explicitly marked body cues; animal detection alone is not body-language inference.
