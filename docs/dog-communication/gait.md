# AV11 · Alternating paws

We used the original Labrador BVH data from [Han et al., Lifelike Agility and Play in Quadrupedal Robots Using Reinforcement Learning and Generative Pre-trained Models](https://github.com/Tencent-RoboticsX/lifelike-agility-and-play#motion-capture-data). No motion files or trained weights are distributed here.

Run with Python, NumPy, SciPy, Node 24 and a local checkout of the source dataset. Set D to the upstream data/raw_mocap_data directory and use Bash.

```bash
python scripts/check-dog-gait.py "$D"/dog_{idle,fast_run,quad_run,quad_walk,star_walk,zig_walk}_*.bvh | node scripts/check-dog-gait.mjs
python scripts/check-dog-gait.py "$D"/dog_{quad_walkrun,back,play}_*.bvh | node scripts/check-dog-gait.mjs
```

The check samples at 10 Hz. Two orthographic projections follow the torso center. It substitutes a head marker for the nose and uses finger and toe joints for paws. It bypasses the image detector, assumes visible joints, supplies one identity and fixes the posture field to standing. Only the pace result is evaluated.

Each non-overlapping group of seven samples covers 0.6 seconds. A travel window needs net motion along the projected horizontal axis above 0.9 median torso lengths and transverse displacement below 0.5. A still window requires horizontal displacement from the start under 0.12 lengths throughout and all paw displacements below 0.15 in 3D. Other windows are excluded. The score counts whether the center instant is covered by a detected alternating-paw interval.

| Group | Files | Travel windows flagged | Still windows flagged |
| --- | ---: | ---: | ---: |
| Initial | 17 | 385 / 449 | 0 / 72 |
| Additional | 8 | 53 / 65 | 1 / 44 |

These are proxy labels, with two correlated views per sequence and one dog. Some travel may involve simultaneous limb movement. Some windows include transitions. A filename such as idle does not imply continuous stillness. These results do not estimate accuracy on uploaded videos, identify a specific gait or measure emotion.
