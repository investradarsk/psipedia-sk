# Dog communication lab — model provenance
- YAMNet (MediaPipe AudioClassifier), Apache-2.0, Google / LiteRT Community. https://huggingface.co/litert-community/MediaPipe-AudioClassifier-YAMNet
  SHA256: 4d8b4a53282dc83ef04e3e7dbc4fbc98082e34e44ed798e16c3a0cdd4c584faf
- EfficientDet-Lite0 INT8 (MediaPipe ObjectDetector), Apache-2.0, Google / LiteRT Community. https://huggingface.co/litert-community/MediaPipe-ObjectDetector-EfficientDet-Lite0
  SHA256: 0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb
- The original weights are unmodified. The accompanying LICENSE is Apache-2.0.
- MediaPipe Tasks Audio and Vision 0.10.35 (Google MediaPipe Authors, Apache-2.0) runtime is produced from the locked npm packages at build time. This release has no separate NOTICE file in the npm packages; the Apache license is included here.
- The canine context research linked in the UI is background reading only. No noncommercial dataset, audio or derivative model is redistributed.
- Fallback without WebGL: COCO-SSD Lite MobileNet V2 from https://github.com/tensorflow/tfjs-models/tree/master/coco-ssd (Apache-2.0), model hosted by Google at https://storage.googleapis.com/tfjs-models/savedmodel/ssdlite_mobilenet_v2/. The build downloads and SHA256-checks every original shard and the model manifest, then serves them from Psipedia; runtime requests never go to Google. TensorFlow.js CPU/WASM 4.22.0 and COCO-SSD 2.2.3 are locked in package-lock.json. The fallback identifies dogs, not their anatomical posture or intentions.
