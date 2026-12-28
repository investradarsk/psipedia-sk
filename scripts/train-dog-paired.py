"""Research only. PRS Group 28 data, annotations and skeletons CC BY 4.0.
https://huggingface.co/datasets/melodyyyyy123/PRS-Group28-data
No source media is stored or exported.
"""
import gzip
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
from sklearn.model_selection import LeaveOneGroupOut, StratifiedGroupKFold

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
        return None if result is None else (result[1], min(6., sum(map(len, chunks)) / 16000))


def pose(data, interaction=False, seconds=None):
    with np.load(io.BytesIO(data), allow_pickle=False) as archive:
        points = archive["skeletons"][1].astype(float)
        boxes = archive["boxes"][1].astype(float)
        hands = archive["skeletons"][0, :, [9, 10]].astype(float).transpose(1, 0, 2)
        if seconds is not None:
            stop = int(float(archive["fps"].item()) * seconds)
            points, boxes, hands = points[:stop], boxes[:stop], hands[:stop]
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
    if interaction:
        # Distances between the nearest visible wrist and head, neck or trunk.
        for joint in (2, 3, 4):
            delta = hands[:, :, :2] - points[:, None, joint, :2]
            distance = np.linalg.norm(delta, axis=2) / scale[:, None]
            distance[hands[:, :, 2] < .35] = np.inf
            closest = distance.min(axis=1)
            closest[(points[:, joint, 2] < .35) | ~ok] = np.nan
            closest[~np.isfinite(closest)] = np.nan
            pool(closest)
            pool(np.abs(np.diff(closest)))
    return np.asarray(features)


def load(row):
    key = row["clip_id"]
    if not re.fullmatch(r"d\d+_(?:p\d+_)?v\d+_c\d+", key):
        raise ValueError("Unexpected clip id")
    interaction = "interaction" in row
    prefix = "interaction" if interaction else "dog"
    folder = "interaction" if interaction else "dog_behavior"
    data = fetch(f"skeletons_generated/{prefix}_{key}.npz")
    body = pose(data, interaction)
    sound = audio(fetch(f"{folder}/{key}.mp4"))
    paired_pose = None if sound is None else pose(data, interaction, sound[1])
    label = row["interaction" if interaction else "behavior_label"]
    return row["dog_id"], label, body, sound[0] if sound is not None else None, paired_pose


def forest():
    return ExtraTreesClassifier(n_estimators=250, random_state=42, class_weight="balanced",
                                min_samples_leaf=2, n_jobs=2)


def save_model(model, name):
    payload = dict(labels=model.classes_.tolist(), features=model.n_features_in_, trees=[
        {key: getattr(tree.tree_, key).tolist() for key in
         ("children_left", "children_right", "feature", "threshold", "value")}
        for tree in model.estimators_])
    with gzip.open(name + "-research.json.gz", "wt") as target:
        json.dump(payload, target, allow_nan=False, separators=(",", ":"))


def benchmark(rows, paired, task):
    dogs, labels, bodies, sounds = zip(*rows)
    y = np.array(labels)
    groups = np.array(dogs)
    classes = sorted(set(y))
    features = {"body": np.array(bodies)}
    if task == "interaction":
        features["dog_only"] = features["body"][:, :-18]
    if paired:
        features.update(audio=np.array(sounds), combined=np.column_stack([bodies, sounds]))
    predictions = {name: np.empty_like(y) for name in [*features, "majority"]}
    split = LeaveOneGroupOut() if paired else StratifiedGroupKFold(5, shuffle=True, random_state=42)
    for train, test in split.split(bodies, y, groups):
        assert not set(groups[train]).intersection(groups[test])
        predictions["majority"][test] = Counter(y[train]).most_common(1)[0][0]
        for name, x in features.items():
            model = forest()
            model.fit(x[train], y[train])
            predictions[name][test] = model.predict(x[test])
    results = dict(dogs=len(set(dogs)), clips=len(rows), classes=classes)
    for name, pred in predictions.items():
        results[name] = dict(accuracy=accuracy_score(y, pred), macro_f1=f1_score(y, pred, average="macro"),
                             matrix=confusion_matrix(y, pred, labels=classes).tolist())
    if paired:
        save_model(forest().fit(features["combined"], y), task + "-paired")
    else:
        save_model(forest().fit(features["body"], y), task)
    print("REPORT", results)
    return results


def run(task, path):
    manifest = fetch(path).decode("utf-8-sig")
    valid = [r for r in csv.DictReader(io.StringIO(manifest)) if r["valid"].strip() == "1"]
    print("REPORT valid", len(valid))
    with ThreadPoolExecutor(4) as pool:
        records = list(pool.map(load, valid))
    usable = [r[:4] for r in records if r[2] is not None]
    pairs = [(r[0], r[1], r[4], r[3]) for r in records if r[4] is not None]
    print("REPORT body / paired", len(usable), len(pairs), Counter(r[1] for r in pairs))
    report = {"all_body": benchmark(usable, False, task), "pairs": len(pairs)}
    # Exploratory paired test. Every class must remain trainable with one dog held out.
    labels = set(r[1] for r in pairs)
    if len(labels) >= 2 and all(len({r[0] for r in pairs if r[1] == c}) > 1 for c in labels):
        report["paired"] = benchmark(pairs, True, task)
    return report


if __name__ == "__main__":
    report = {"interaction": run("interaction", "interaction/clips.csv"),
              "behavior": run("behavior", "dog_behavior/dog_behavior_clips.csv")}
    Path("paired-metrics.json").write_text(json.dumps(report, indent=2))
