"""Research only. PRS Group 28 data, annotations and skeletons CC BY 4.0.
https://huggingface.co/datasets/melodyyyyy123/PRS-Group28-data
No source media is stored or exported.
"""
import csv
import io
import json
import re
import runpy
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen
import time

import av
import numpy as np
from sklearn.ensemble import ExtraTreesClassifier
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score
from sklearn.model_selection import StratifiedGroupKFold

extract = runpy.run_path(str(Path(__file__).with_name("train-dog-context.py")))["extract"]
ROOT = "https://huggingface.co/datasets/melodyyyyy123/PRS-Group28-data/resolve/main/data/"


def fetch(path):
    for attempt in range(4):
        try:
            with urlopen(ROOT + path, timeout=40) as response:
                data = response.read(40_000_001)
            if len(data) > 40_000_000:
                raise ValueError("File too large")
            return data
        except OSError:
            if attempt == 3:
                raise
            time.sleep(2**attempt)


def audio(data):
    with av.open(io.BytesIO(data), format="mp4") as clip:
        if not clip.streams.audio:
            return None
        converter = av.AudioResampler(format="fltp", layout="mono", rate=16000)
        chunks = []
        for frame in clip.decode(audio=0):
            chunks.extend(f.to_ndarray().ravel() for f in converter.resample(frame))
        if not chunks:
            return None
        chunks.extend(f.to_ndarray().ravel() for f in converter.resample(None))
        result = extract(np.concatenate(chunks)[:, None], 16000)
        return None if result is None else result[1]


def pose(data):
    with np.load(io.BytesIO(data), allow_pickle=False) as archive:
        points = archive["skeletons"][1].astype(float)
        boxes = archive["boxes"][1].astype(float)
    width = boxes[:, 2] - boxes[:, 0]
    height = boxes[:, 3] - boxes[:, 1]
    ok = (width > 5) & (height > 5) & (boxes[:, 4] > 0)
    if ok.sum() < 5:
        return None
    scale = np.maximum(1, np.maximum(width, height))
    center = (boxes[:, :2] + boxes[:, 2:4]) / 2
    xy = (points[:, :, :2] - center[:, None, :]) / scale[:, None, None]
    xy[~ok] = np.nan
    xy[points[:, :, 2] < .35] = np.nan
    features = []

    def pool(values):
        valid = values[np.isfinite(values)]
        features.extend(np.percentile(valid, [20, 50, 80]) if len(valid) >= 3 else [0.] * 3)

    pool(width[ok] / height[ok])
    velocity = np.linalg.norm(np.diff(center, axis=0), axis=1) / scale[1:]
    pool(velocity[ok[:-1] & ok[1:]])
    for joint in range(17):
        pool(xy[:, joint, 1])
        pool(np.linalg.norm(np.diff(xy[:, joint], axis=0), axis=1))
    for a, b in [(2, 3), (3, 4), (7, 13), (10, 16), (3, 7), (4, 13), (2, 7), (2, 13)]:
        delta = xy[:, a] - xy[:, b]
        pool(delta[:, 1])
        pool(np.linalg.norm(delta, axis=1))
    return np.asarray(features)


def load(row):
    key = row["clip_id"]
    if not re.fullmatch(r"d\d+_v\d+_c\d+", key):
        raise ValueError("Unexpected clip id")
    body = pose(fetch("skeletons_generated/dog_" + key + ".npz"))
    sound = audio(fetch("dog_behavior/" + key + ".mp4"))
    return row["dog_id"], row["behavior_label"], body, sound


def benchmark(rows, paired):
    dogs, labels, bodies, sounds = zip(*rows)
    y = np.array(labels)
    groups = np.array(dogs)
    classes = sorted(set(y))
    features = {"body": np.array(bodies)}
    if paired:
        features.update(audio=np.array(sounds), combined=np.column_stack([bodies, sounds]))
    predictions = {name: np.empty_like(y) for name in [*features, "majority"]}
    for train, test in StratifiedGroupKFold(5, shuffle=True, random_state=42).split(bodies, y, groups):
        assert not set(groups[train]).intersection(groups[test])
        predictions["majority"][test] = Counter(y[train]).most_common(1)[0][0]
        for name, x in features.items():
            model = ExtraTreesClassifier(n_estimators=250, random_state=42, class_weight="balanced",
                                         min_samples_leaf=2, n_jobs=2)
            model.fit(x[train], y[train])
            predictions[name][test] = model.predict(x[test])
    results = dict(dogs=len(set(dogs)), clips=len(rows), classes=classes)
    for name, pred in predictions.items():
        results[name] = dict(accuracy=accuracy_score(y, pred), macro_f1=f1_score(y, pred, average="macro"),
                             matrix=confusion_matrix(y, pred, labels=classes).tolist())
    print("REPORT", results)
    return results


if __name__ == "__main__":
    manifest = fetch("dog_behavior/dog_behavior_clips.csv").decode("utf-8-sig")
    valid = [r for r in csv.DictReader(io.StringIO(manifest)) if r["valid"].strip() == "1"]
    print("REPORT valid", len(valid))
    with ThreadPoolExecutor(4) as pool:
        records = list(pool.map(load, valid))
    usable = [r for r in records if r[2] is not None]
    pairs = [r for r in usable if r[3] is not None]
    print("REPORT body / paired", len(usable), len(pairs), Counter(r[1] for r in pairs))
    report = {"all_body": benchmark(usable, False), "pairs": len(pairs)}
    if len(pairs) >= 30 and len(set(r[0] for r in pairs)) >= 10:
        report["paired"] = benchmark(pairs, True)
    Path("paired-metrics.json").write_text(json.dumps(report, indent=2))
