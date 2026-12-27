# Dog communication lab — model provenance
- YAMNet (MediaPipe AudioClassifier), Apache-2.0, Google / LiteRT Community. https://huggingface.co/litert-community/MediaPipe-AudioClassifier-YAMNet
  SHA256: 4d8b4a53282dc83ef04e3e7dbc4fbc98082e34e44ed798e16c3a0cdd4c584faf
- EfficientDet-Lite0 INT8 (MediaPipe ObjectDetector), Apache-2.0, Google / LiteRT Community. https://huggingface.co/litert-community/MediaPipe-ObjectDetector-EfficientDet-Lite0
  SHA256: 0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb
- The original weights are unmodified. The accompanying LICENSE is Apache-2.0.
- MediaPipe Tasks Audio and Vision 0.10.35 (Google MediaPipe Authors, Apache-2.0) runtime is produced from the locked npm packages at build time. This release has no separate NOTICE file in the npm packages; the Apache license is included here.
- The canine context research linked in the UI is background reading only. No noncommercial dataset, audio or derivative model is redistributed.
- Fallback without WebGL: COCO-SSD Lite MobileNet V2 from https://github.com/tensorflow/tfjs-models/tree/master/coco-ssd (Apache-2.0), model hosted by Google at https://storage.googleapis.com/tfjs-models/savedmodel/ssdlite_mobilenet_v2/. The build downloads and SHA256-checks every original shard and the model manifest, then serves them from Psipedia; runtime requests never go to Google. TensorFlow.js CPU/WASM 4.22.0 and COCO-SSD 2.2.3 are locked in package-lock.json. The fallback identifies dogs, not their anatomical posture or intentions.
- DINOv2-S/14, Meta AI, Apache-2.0: https://github.com/facebookresearch/dinov2 and https://huggingface.co/facebook/dinov2-small. Quantized ONNX conversion by Xenova, immutable revision c2bb04a51fab207c420665f1946016107bffc701; SHA256 3afdc8bc63b50558d6e5770f5b799bb82455c2311183a2de43803f343a29d917. Downloaded and integrity-checked at build time.
- New anatomy and posture heads trained in-house on dog annotations from AP-10K (Yu et al., NeurIPS 2021, https://github.com/AlexTheBad/AP-10K, CC BY 4.0); dog-only converted archive revision f0e6c82c249602b81f72cb95d0bfbe0c16fcd3b5. No user photographs or recordings in training. Source annotations, training code and evaluation are documented in scripts/dog-anatomy; no dataset photos are distributed. Derived heads are credited to the AP-10K authors and Psipedia and available under CC BY 4.0.
- ONNX Runtime Web 1.23.2 (MIT) runs entirely on device. The backbone and trained heads estimate visible body geometry; neither predicts canine intent or a literal message.

## Face landmarks (partner beta)
Two-stage DogFLW localizer and 46-point landmark estimates by Hugo Cornellier,
revision `ffe69649279e0c226e7061f917550ca8608abbfe`:
https://huggingface.co/hugocornellier/dog-face-landmarks.
Original paper: Martvel et al., *Dog facial landmarks detection and its applications for facial analysis* (2025), https://doi.org/10.1038/s41598-025-07040-3.
Upstream weights: CC BY-NC 4.0, https://creativecommons.org/licenses/by-nc/4.0/.
Project owner confirmed permission for use in the Psipedia partner beta; this is not a blanket commercial license or a claim of author endorsement. Do not extend beyond the confirmed scope without checking permission.
Runtime: LiteRT.js 2.6.0 (Apache 2.0), https://github.com/google-ai-edge/LiteRT.
No external inference: pinned downloads occur at build time only. Face points are
uncalibrated coordinate estimates filtered by body detection and mirror consistency,
not verified individual visibility or a literal interpretation of canine language.
