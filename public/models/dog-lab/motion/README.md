# Psí hlas – pohyb a interakcie / beta

The two gzip-encoded JSON forests were trained by Psipedia using derived distances, relative positions and trajectories from PRS Group 28 skeletons and annotations by the dataset contributors.
Source https://huggingface.co/datasets/melodyyyyy123/PRS-Group28-data
Attribution and reuse under CC BY 4.0 https://creativecommons.org/licenses/by/4.0/
Training https://github.com/investradarsk/psipedia-sk/actions/runs/52387764966
No source video or audio is included. Pose Landmarker Lite v1 is a separate Google MediaPipe model fetched during build.

The browser samples continuous single-dog segments at 2 Hz. This differs from the native training frame rates. Thresholds for showing candidate labels are exploratory. Class scores do not estimate emotion, intent or safety. Time-aligned estimates can add context to subtitles. A play caption requires additional visual evidence.
