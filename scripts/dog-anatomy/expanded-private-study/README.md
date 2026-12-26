# Private canine model research — 26 Dec 2026
Not a deployable public model. No user photographs, video, audio or raw training
images are included. Keep this experiment outside public static assets until
upstream media reuse permissions are confirmed.

## Pose
DogPoseCV (https://huggingface.co/datasets/stockeh/dog-pose-cv, revision
5c57f03beba003aa658e7d17891470e0ee5b8c8d; labels Apache 2.0) is built on
Stanford Dogs/ImageNet images. Stanford Dogs original bounding box annotations:
https://vision.stanford.edu/aditya86/ImageNetDogs/main.html. This study sampled
2,400 images, balanced across stand/sit/lie/unknown; 1,680 train, 360 development,
360 held-out, split by breed. DINOv2 backbone and crop matched the current
anatomy stack. Independent held-out balanced accuracy 85.56%; development-gated
214 correct of 230 displayed estimates across the three visible posture
classes (93.04%, 63.89% of all held-out images covered; sit 68/78, lie 64/67,
stand 82/85). The head is a compact Float32 linear classifier, experimental.
It does not predict emotion. Gates are scores, not calibrated truth probabilities.
Source photo rights and overlap checks need review before public reuse.
Training code expects labels.tar.gz, annotation.tar and the pinned DINOv2
backbone in the corresponding temporary directories. Do not copy raw data to git.

## Bark context
Yin and McCowan (2004), Animal Behaviour 68:343–355, research recordings:
https://archive.org/details/dog_barks; mirrored dogs subset
https://huggingface.co/datasets/cgeorgiaw/animal-sounds. Sampled 107 recordings;
90 contained sufficient actual dog-sound detector support. Nested leave-one-dog-out
cross-validation over 9 dogs gave 50.27% balanced accuracy for the three source
situation labels. Reject this classifier for production; does not establish
emotion or intent. The archive's 'aggression' label refers to a disturbance
situation, not a diagnosis of aggression. More independent context-labelled
recordings are needed. Do not use this experiment's predictions as subtitles.

## Recommended next data
Dog play pant: Cuaya et al. (2026), 30 sessions, 17 dogs, timed sound labels.
https://doi.org/10.5281/zenodo.23806945 (DataCite confirmed CC BY 4.0).
Files could not be fetched (host returned 403), so not used in training.
StanfordExtra https://github.com/benjiebob/StanfordExtra provides 24-point
annotations, MIT; original photo terms need review. DogFLW 46-point face model
https://huggingface.co/hugocornellier/dog-face-landmarks was evaluated locally as
a non-commercial private research comparison only; its weights are not included.
