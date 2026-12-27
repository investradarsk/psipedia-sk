"""Private offline replay of already-detected events. No files are sent or saved."""

import argparse
import hashlib
import importlib.util
import json
from math import gcd
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly


def module(name):
    spec = importlib.util.spec_from_file_location(
        name, Path(__file__).with_name(name + ".py")
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def sound_check(root, db):
    benchmark = module("benchmark-dog-play-pant")
    trainer = module("train-dog-specialists")
    x, y, _ = trainer.features("sound", db.resolve(strict=True))
    forest = trainer.models("sound")["forest"].fit(x, y)
    manifest = (
        Path(__file__).resolve().parents[1]
        / "tests/fixtures/dog-voice-lab/locked-evaluation.json"
    )
    classes = {
        "Bark/yelp": "bark",
        "Whine": "whimper",
        "Growl": "growl",
        "Grunt": "grunt",
        "Pant": "pant",
    }
    rows = []
    for item in json.loads(manifest.read_text())["items"]:
        if item["dir"] != "quiet-audio":
            continue
        wav = root / item["file"]
        if hashlib.sha256(wav.read_bytes()).hexdigest() != item["sha256"]:
            raise ValueError("Wrong audio fixture")
        events = json.loads(wav.with_suffix(".wav.json").read_text())["events"]
        old = new = "none"
        if events:
            e = events[0]
            old = e["vocal"]
            rate, audio = wavfile.read(wav)
            chunk = audio[round(rate * e["start"]) : round(rate * e["end"])].reshape(
                -1, 1
            )
            if np.issubdtype(chunk.dtype, np.signedinteger):
                chunk = chunk.astype(np.float32) / float(
                    2 ** (audio.dtype.itemsize * 8 - 1)
                )
            elif not np.issubdtype(chunk.dtype, np.floating):
                raise ValueError("Unsupported WAV encoding")
            div = gcd(rate, 16000)
            v = benchmark.get_features(
                resample_poly(chunk, 16000 // div, rate // div, axis=0), 16000
            )
            new = classes[forest.predict([v])[0]]
        rows.append([item["file"], item["expected"], old, new])
    return rows


def motion_check(frames, width, height, db):
    trainer = module("train-dog-specialists")
    benchmark = module("benchmark-prs-dog-motion")
    x, y, _ = trainer.features("motion", db.resolve(strict=True), True)
    model = trainer.models("motion")["reference"].fit(x, y)
    tracks = {}
    for frame in frames:
        for dog in frame["dogs"]:
            key = dog.get("trackId")
            if not key:
                continue
            row = np.zeros((17, 3))
            for p in (dog.get("anatomy") or {}).get("points", []):
                if not (
                    0 <= p["id"] < 17
                    and 0 <= p["x"] <= 1
                    and 0 <= p["y"] <= 1
                    and 0 <= p["score"] <= 1
                ):
                    raise ValueError("Invalid landmark")
                row[p["id"]] = [p["x"] * width, p["y"] * height, p["score"]]
            tracks.setdefault(key, []).append(row)
    result = []
    for track in tracks.values():
        seq = np.array(track)
        f = benchmark.clip_features(seq, True)
        limbs = (seq[:, [7, 10, 13, 16], 2] >= 0.5).any(axis=1)
        axis = (seq[:, [3, 4], 2] >= 0.5).all(axis=1)
        label = None
        if f is not None and (axis & limbs).sum() >= 3:
            label = str(model.predict([f])[0])
        result.append(
            {
                "samples": len(track),
                "axis_and_paw": int((axis & limbs).sum()),
                "experimental_label": label,
            }
        )
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("task", choices=["sound", "motion"])
    parser.add_argument("db", type=Path)
    parser.add_argument("input", type=Path)
    parser.add_argument("--size", type=int, nargs=2)
    args = parser.parse_args()
    if args.task == "sound":
        print(json.dumps(sound_check(args.input, args.db), indent=2))
    else:
        if not args.size or min(args.size) < 1:
            parser.error("Provide displayed --size WIDTH HEIGHT")
        print(
            motion_check(
                json.loads(args.input.read_text())["frames"], *args.size, args.db
            )
        )
