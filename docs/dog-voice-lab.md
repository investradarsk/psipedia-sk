# Psí hlas — beta dostupná cez odkaz

Protected operator entry: Admin → Nástroje → Psí hlas. The shareable beta is /autorizacia/psi-hlas; it is unlisted, noindex/no-store and requires no account. Anyone with the URL can use it. It is not a confidential access link. The analysis and media export remain local; there is no paid model service or media upload endpoint.

## Use

1. Select an MP4/MOV/WebM clip with a browser-supported codec, up to 500 MB. For longer media, select a bounded analysis window up to 30 seconds. Audio for source files over 40 MiB or selected excerpts is collected through local playback without reading the whole source into an ArrayBuffer. Playback, tracking, timed captions, exports and feedback are relative to the selected window.
2. Context is optional and may be added after analysis: describe what happened about 10 seconds before the sound, including who/what the dog reacted to, and choose a category or provide an unambiguous Slovak description. Simple conservative keyword matching suggests a single context; contradictory/negated or unfamiliar descriptions remain unknown and the result does not assert intent. The note stays in the browser and is not embedded in exported video.
3. Optionally click on the muzzle in a paused frame to initialize the approximately tracked region, then select “Spustiť analýzu”.
4. Review two separate outputs: (1) what the dog probably means, as a first-person intent caption with evidence, low/medium confidence and an alternative; and (2) what body language says, separately per manually numbered dog. The sound score is from the actual YAMNet classifier; percentages of image frames are coverage, not confidence about meaning. Editable context affects interpretation and captions, not the acoustic detector. With several dogs the system does not identify the speaker from audio: the user assigns each timed event to Pes 1–5 or leaves it unknown, and that assignment is carried into SRT/video export.
5. Export the SRT or a locally generated vertical video with original audio and graphic overlay using a supported MediaRecorder implementation.
6. Breed is used locally for morphology cautions (short muzzle breathing, curled/high tail, floppy ears, naturally high small-dog or low large-dog voice, sighthound anatomy); other profile fields (age, temperament, role, after, rating and correction) remain optional. A local JSON export includes notes; no network request takes place unless the visitor explicitly elects to submit fixed labels. The visitor can skip contribution entirely.

## Boundaries

- YAMNet identifies environmental sound classes, trained on AudioSet; EfficientDet-Lite0 identifies a dog, not canine lip landmarks. The manually selected patch tracks local image changes approximately; camera movement, occlusion and rapid changes can lose the region. There is no fabricated anatomical mesh or semantic confidence.
- The interpretation is not a literal translation, diagnosis, or validated dog language decoder. Local PCM descriptors (dominant spectral component, centroid, tonality, roughness/flatness, zero crossings, crest factor), event duration and inter-event gaps are supporting evidence only. Yin & McCowan (2004, Animal Behaviour 68:343–355; 4,672 barks) found disturbance barks tended to be harsher, lower, longer and more rapidly repeated, while isolation/play barks were more tonal/modulated; Morton (1977) motivational-structural rules distinguish low/harsh from high/tonal signals. Pitch is compared with the median of the same clip, never as a universal threshold or proof of intent. The LREC 2024 study (74 dogs) is background reading only; no restricted/noncommercial sample data or derivative weights are used for production.
- Inference happens locally on the browser using pinned MediaPipe 0.10.35 and the checked Apache-2.0 weights. The admin and beta documents specify a same-origin-only connect policy. No video or audio is uploaded. The isolated browser test explicitly checks for external requests.
- Safari/iPhone MOV and export support depend on codecs and device resources. If a browser cannot provide WebGL texture upload, dog classification is explicitly unavailable; local audio recognition, manual 2D motion tracking, video export and voluntary feedback continue independently. Feedback records whether dog classification was available, so zero detection is not confused with an unavailable detector. The tested implementation uses Chromium, genuine labelled barking footage and no mocked ML responses. If the movie container is rejected by decodeAudioData (especially MOV/MP4 on Apple mobile), local native media playback provides PCM for the same classifier. Playback is silent, time-bounded and can be retried by an explicit click if the browser blocks it. If both attempts fail, the UI reports the error and continues with visual analysis instead of generating fictitious events.
- See `public/models/dog-lab/README.md` and `tests/fixtures/dog-voice-lab/README.md` for provenance and licenses.

## Optional review dataset

The public feedback request accepts only fixed labels, a verified published breed ID (or mixed), model-derived event timings/scores and frame counts. It reconstructs a bounded allowlisted payload server-side. No free text, filename, media, coordinates, frames, or identity are stored. Age, temperament, role, rating and corrected context may be absent. Roles, contexts and ratings are self-reported, not expert-verified.

Explicit opt-in is required for submission only. A durable random deletion code is returned once; only its hash is stored. Submission and deletion are bounded and first-party; abuse is restricted through the existing keyed rate limiter. The operator can inspect aggregates and paginated JSON using authenticated admin routes. There is no automatic training, upload of original videos, or claim that agreement is ground truth. Training on original recordings requires a separate data collection/review design and informed permission.

0196 is an isolated additive SQL migration. Merge does not authorize applying it. The protected manual workflow pins the exact SQL, audits the physical schema and ledger, requires owner dispatch, checks a recovery bookmark before applying only the new table/index, and performs postflight verification. If the table is absent, feedback fails closed; local analysis and exports still work.

### Reč tela – prvá kontrolovaná etapa

- JPG/PNG/WebP do 20 MiB; video do 500 MiB, vybraných najviac 30 s, 2 snímky/s; lokálne rozpoznávanie až 5 psov na snímku. Detekované rámiky a skóre objektového detektora, nie emocionálna pravdepodobnosť. Žiadny automatický záver o hre či konflikte.
- Voliteľný kontext pred alebo po analýze. Manuálne pozorovania sa označujú pre každého z až piatich psov zvlášť; výsledok uvádza istotu, dôkazy a alternatívu. Pri opise sa navrhne samostatná kontextová kategória z kľúčových slov; nič sa automaticky nepripíše k viditeľným signálom. Vrtieci chvost pri tuhom tele, naježení a tvrdom pohľade sa neinterpretuje ako priateľskosť. Pri rozpore alebo napätí nevyvodzovať bezpečnosť. Bez uchovávania fotiek alebo videí na serveri.
- Samostatný model anatomických bodov využíva DINOv2 a AP-10K; zobrazuje iba dostatočne lokalizované body a opatrný odhad sedu, stoja alebo ľahu. Výsledky a licencie sú v scripts/dog-anatomy; nejde o posudzovanie emócie alebo bezpečnosti. existujúce DogFLW/DogFACS zdroje nemožno bez vhodnej licencie použiť na trénovanie/produkciu. Zdroje správania: https://www.rspca.org.uk/en/adviceandwelfare/pets/dogs/behaviour/understanding a https://pmc.ncbi.nlm.nih.gov/articles/PMC5199004/ .

## Shared video, body-language and viewing

- Voice analysis offers an automatic motion-region suggestion inside a detected dog only when local movement is distinguishable. It is not a muzzle/face landmark detector; motion from other body parts or camera movement can be mistaken for it. Automatic suggestions are not recorded as confirmed muzzle annotations. A manual click after analysis automatically recalculates the visual track, retaining audio.
- Expand the player to the screen (native fullscreen when supported, viewport fallback otherwise); controls and labels remain available. On a shared video, the body panel uses the same local file and analysis window, without a second upload.
- The body analysis combines detected dog count, multi-dog frame timestamps and camera-relative scene geometry with optional described context. A separate result states possible communication, supporting observations, confidence and an alternative, plus human-marked cues per dog. Sources informing cue wording include Beerda et al. (1998) stress signals, Quaranta et al. (2007) tail-wag asymmetry (not measured automatically), play-bow research and RSPCA guidance. The separate local anatomical model tracks 17 possible body points and tentatively estimates visible posture (sit/stand/lie); it does not identify emotions, speaker identity or literal speech.

## Audio only

The same local decoder supports audio recordings (e.g. WAV, MP3, M4A if supported by the browser), with the same 500 MB file limit and bounded 30-second analysis window. The audio-only flow does not load dog/pose detection or produce a video export; its feedback has zero image frames and unknown visual availability. Timed text and local JSON remain available, and no raw audio is uploaded.

## Quiet calls

The classifier uses overlapping 0.975 s analysis windows with a half-window hop. It runs a bounded, DC-corrected gain pass only for quiet non-silent PCM (up to 64× without clipping). A weak subtype requires independent canine-class evidence; unknown/unsupported sounds remain unknown. The displayed score belongs to the audio model and is not confidence in what the dog intends.

Reproducible browser fixtures include actual barking, two scientific growl stimuli, a domestic-dog whine/squeak stimulus, and matched brown noise, plus copies attenuated by 35 dB. The small test suite is not a population-wide validation. The combined result uses detected sounds, supplied situation and explicitly marked body cues; animal detection alone is not body-language inference.

## Graphics-context fallback and result selection

If MediaPipe cannot initialise or read a frame (including a missing/lost WebGL context), both voice and body analysis switch to the same locally executed COCO-SSD Lite MobileNet V2 detector with TensorFlow.js WASM, or its CPU backend if WASM cannot initialise. Inference uses bounded 512-pixel frames and never sends the recording to a server. The original model and shards are downloaded at build time with fixed SHA-256 integrity checks and served locally. The model detects dogs and approximate bounds, not gestures, anatomy or intent. Only the time of the first actual recognized vocal event is selected after a completed sound analysis; if no event was found, playback remains at the start. The user can still scrub and correct the marked region manually.

Regression coverage uses the real local recording in a browser where all WebGL context creation is deliberately disabled, plus the production CSP. Separate body tests cover a photo, two dogs, video and shared video, without WebGL. The normal MediaPipe route and audio-only route remain supported.

The WebKit regression runs an iPhone 12 viewport/user-agent profile with real AAC M4A and MOV media and a JPEG image, no WebGL, the local models and the same CSP. This tests browser engine compatibility, not the physical iPhone itself. When context is unknown, the result names the detected vocal class and multiple plausible meanings at low confidence rather than suggesting an unverified sentence or displaying a generic empty-looking caption.

## Public sources added 2026-12-26 (evidence layer)

- **Pose keypoints:** `lib/dog-voice-evidence.ts` interprets the 17-point
  quadruped schema popularised by AP-10K (Yu et al., NeurIPS 2021 Datasets
  and Benchmarks; https://github.com/AlexTheBad/AP-10K/blob/main/README.md).
  Upstream licence statements conflict (repository README says CC BY 4.0;
  downstream MMPose documentation notes non-commercial use), so no AP-10K
  images, annotations or derivative weights are bundled or redistributed.
  The interpreter is ready for a future separately licensed pose model and
  refuses to guess from fewer than 8 usable points.
- **Bark sequences:** whole-sequence pattern (rate, regularity, harsh vs
  tonal share) after Yin & McCowan (2004) and Morton (1977). DogSpeak and
  similar canine vocalisation datasets are CC BY-NC-SA 4.0, so they are used
  as background reading only, never for production training or redistribution.
  YAMNet weights remain Apache-2.0; AudioSet labels/ontology are CC BY 4.0 /
  CC BY-SA 4.0 and are not redistributed beyond existing class names.
- **Confidence calibration:** detector scores are shrunk towards 0.5 and
  capped; displayed confidence stays low/medium. Voluntary feedback is
  aggregated with a Wilson interval and only suggests calibration from 30
  rated records; user agreement is self-reported, not ground truth.

## Further public sources assessed 2026-12-26

- **Growl/whine/howl/yip repertoire:** evidence wording follows Faragó et
  al. (2010; 2017 Royal Society Open Science, open access CC BY 4.0,
  https://pubmed.ncbi.nlm.nih.gov/28573021/) on play vs agonistic growls,
  plus Cohen & Fox (1976) / Yeon (2007) repertoire reviews and Lehoczky et
  al. (2023) on howling as long-distance contact. No audio data bundled.
- **Displacement/appeasement cluster:** lip/nose licking, blinking, head
  turning, paw lifting and yawning are scored only as a cluster, after
  Animal Cognition 2023 (CC BY 4.0,
  https://pmc.ncbi.nlm.nih.gov/articles/PMC10066101/) and the 2026
  attachment-framework stress study (CC BY 4.0,
  https://pmc.ncbi.nlm.nih.gov/articles/PMC13501743/): these behaviours
  are not linear stress indicators.
- **Candidate datasets/models (registry in `lib/dog-voice-evidence.ts`):**
  FSD50K (dataset CC BY 4.0, https://zenodo.org/record/4060432) with
  per-clip CC0/CC BY filtering; used 2026-12-26 for the offline validation
  and threshold calibration in docs/dog-voice-validation.md
  (scripts/dog-voice-validation.mjs), media cached outside the repo; Oxford-IIIT Pet (CC BY-SA 4.0,
  https://www.robots.ox.ac.uk/~vgg/data/pets/) for segmentation/breed
  validation with attribution/ShareAlike; rtmlib code Apache-2.0
  (https://github.com/Tau-J/rtmlib) only after separate weight-licence
  verification. Excluded from production: SuperAnimal-Quadruped-80K
  (academic non-commercial) and ESC-50 (CC BY-NC 3.0). Nothing new is
  bundled or redistributed.
