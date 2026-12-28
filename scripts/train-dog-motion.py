"""Research on derived pose data, PRS Group 28 CC BY 4.0.
https://huggingface.co/datasets/melodyyyyy123/PRS-Group28-data
"""
import csv
import io
import json
import re
import runpy
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from sklearn.metrics import confusion_matrix, f1_score
from sklearn.model_selection import StratifiedGroupKFold

old = runpy.run_path(str(Path(__file__).with_name("train-dog-paired.py")))


def motion(data, interaction):
    base = old["pose"](data, interaction)
    if base is None:
        return None
    with np.load(io.BytesIO(data), allow_pickle=False) as archive:
        dog = archive["skeletons"][1].astype(float)
        hands = archive["skeletons"][0][:, [9, 10]].astype(float)
        box = archive["boxes"][1].astype(float)
        fps = float(archive["fps"].item())
    wh = box[:, 2:4] - box[:, :2]
    scale = np.maximum(wh.max(axis=1), 1)
    ok = (wh.min(axis=1) > 5) & (box[:, 4] > 0)
    out = []

    def pool(x):
        x = x[np.isfinite(x)]
        out.extend(np.percentile(x, [10, 50, 90]) if len(x) >= 3 else [0.] * 3)
        out.append(np.std(x) if len(x) >= 3 else 0.)

    def trajectory(delta):
        pool(delta[:, 1])
        pool(np.linalg.norm(delta, axis=1))
        for duration in (.2, .6):
            k = max(1, round(duration * fps))
            pool(np.linalg.norm(delta[k:] - delta[:-k], axis=1))

    for p in (dog, hands):
        p[(p[:, :, 2] < .35) | ~ok[:, None]] = np.nan
    center = (box[:, :2] + box[:, 2:4]) / 2
    center[~ok] = np.nan
    for duration in (.2, .6, 1.):
        k = max(1, round(duration * fps))
        pool(np.linalg.norm(center[k:] - center[:-k], axis=1) / scale[k:])
    for a, b in [(2, 4), (2, 3), (3, 4), (7, 13), (10, 16), (7, 10), (13, 16)]:
        trajectory((dog[:, a, :2] - dog[:, b, :2]) / scale[:, None])
    if interaction:
        # Keep a single wrist throughout each trajectory to avoid switching hands.
        dist = np.linalg.norm(hands[:, :, None, :2] - dog[:, None, 2:5, :2], axis=-1)
        dist = np.nan_to_num(dist / scale[:, None, None], nan=np.inf)
        wrist = np.argmin(np.minimum(dist.min(axis=2), 1.).mean(axis=0))
        for joint in (2, 3, 4):
            delta = (hands[:, wrist, :2] - dog[:, joint, :2]) / scale[:, None]
            trajectory(delta)
            d = np.linalg.norm(delta, axis=1)
            visible = np.isfinite(d)
            for radius in (.12, .25, .45):
                out.append(np.mean(d[visible] < radius) if visible.any() else 0.)
        for a, b in [(0, 1), (0, 2), (1, 2)]:
            x = dist[:, wrist, a]
            y = dist[:, wrist, b]
            valid = np.isfinite(x) & np.isfinite(y)
            pool(x[valid] - y[valid])
    return np.r_[base, out]


def run(task, path):
    inter = task == "interaction"
    rows = csv.DictReader(io.StringIO(old["fetch"](path).decode("utf-8-sig")))
    rows = [r for r in rows if r["valid"].strip() == "1"]

    def load(row):
        key = row["clip_id"]
        assert re.fullmatch(r"d\d+_(?:p\d+_)?v\d+_c\d+", key)
        prefix = "interaction" if inter else "dog"
        data = old["fetch"](f"skeletons_generated/{prefix}_{key}.npz")
        return row["dog_id"], row["interaction" if inter else "behavior_label"], motion(data, inter)

    with ThreadPoolExecutor(5) as pool:
        groups, y, x = map(np.array, zip(*(r for r in pool.map(load, rows) if r[2] is not None)))
    assert np.isfinite(x).all()
    np.savez_compressed(task+"-features.npz", groups=groups, y=y, x=x)
    results = {}
    for name, features in [("base", x[:, :174 if inter else 156]), ("motion", x)]:
        pred = np.empty_like(y)
        for train, test in StratifiedGroupKFold(5, shuffle=True, random_state=42).split(x, y, groups):
            assert not set(groups[train]).intersection(groups[test])
            pred[test] = old["forest"]().fit(features[train], y[train]).predict(features[test])
        results[name] = dict(correct=int((pred == y).sum()), f1=f1_score(y, pred, average="macro"),
                             matrix=confusion_matrix(y, pred).tolist(), classes=np.unique(y).tolist())
        print(task, name, results[name])
    old["save_model"](old["forest"]().fit(x, y), task+"-motion")
    return results


if __name__ == "__main__":
    report = {"interaction": run("interaction", "interaction/clips.csv"),
              "behavior": run("behavior", "dog_behavior/dog_behavior_clips.csv")}
    Path("motion-metrics.json").write_text(json.dumps(report, indent=2))
