"""Offline context experiment on ArlingtonCL2 Barkopedia activity labels."""
import hashlib
import math
from pathlib import Path
from zipfile import ZipFile
import csv
import io
import json
import time
from collections import Counter
from urllib.request import urlopen

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly
from sklearn.ensemble import ExtraTreesClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, confusion_matrix, f1_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.preprocessing import StandardScaler

ROOT = "https://huggingface.co/datasets/ArlingtonCL2/Barkopedia_Dog_Act_Env/resolve/main/train/"


def fetch(name, limit=5000000):
    for attempt in range(4):
        try:
            with urlopen(ROOT + name, timeout=100) as stream:
                data = stream.read(limit + 1)
            if len(data) > limit:
                raise ValueError("Exceeded size limit")
            return data
        except OSError:
            if attempt == 3:
                raise
            time.sleep(2**attempt)


def labels():
    data = fetch("train_label.csv").decode("utf-8-sig")
    return list(csv.DictReader(io.StringIO(data)))


TARGET = {
    "playing with human": "play",
    "playing with toy": "play",
    "playing with other animals": "play",
    "alerting to sounds": "alert",
    "seeking attention": "attention",
    "rest": "rest",
}
BANDS = np.geomspace(80, 7600, 29)
BINS = np.rint(BANDS / 16000 * 512).astype(int)
WINDOW = np.hanning(512).astype("float32")


def extract(audio, rate):
    if not 8000 <= rate <= 96000 or len(audio) < rate * .05 or not np.isfinite(audio).all():
        return None
    x = audio[:rate * 6].mean(axis=1)
    if rate != 16000:
        divisor = math.gcd(rate, 16000)
        x = resample_poly(x, 16000 // divisor, rate // divisor)
    x -= x.mean()
    peak = np.max(np.abs(x))
    if peak < 1e-5:
        return None
    x /= peak
    # Group gain-normalized duplicates, including reversed polarity.
    if x[np.argmax(np.abs(x))] < 0:
        x *= -1
    group = hashlib.sha256(np.rint(x * 2047).astype("<i2").tobytes()).hexdigest()
    frames = np.lib.stride_tricks.sliding_window_view(x, 512)[::160]
    power = np.abs(np.fft.rfft(frames * WINDOW)) ** 2
    bands = np.add.reduceat(power, BINS, axis=1)[:, :-1]
    strength = bands.sum(axis=1)
    active = strength > strength.max() * .01
    if active.sum() < 2:
        return None
    shape = np.log(1e-6 + bands[active] / strength[active, None])
    envelope = strength / strength.max()
    features = np.concatenate([
        shape.mean(axis=0), shape.std(axis=0), np.abs(np.diff(shape, axis=0)).mean(axis=0),
        [active.mean(), envelope.mean(), envelope.std(), np.abs(np.diff(envelope)).mean()],
    ])
    return group, features


def dataset():
    rows = labels()
    print("REPORT labels", Counter(r["activity"] for r in rows))
    lookup = {r["audio_id"]: r for r in rows}
    if len(lookup) != len(rows):
        raise ValueError("Repeated label IDs")
    seen, records = set(), []
    for name in ("split1.zip", "split2.zip"):
        data = fetch(name, 400_000_000)
        print("REPORT archive", name, hashlib.sha256(data).hexdigest())
        with ZipFile(io.BytesIO(data)) as archive:
            print("REPORT paths", repr(archive.namelist()[:3])[:180])
            for member in archive.infolist():
                key = Path(member.filename).stem
                if key not in lookup or member.file_size > 5_000_000 or member.is_dir():
                    continue
                if key in seen:
                    raise ValueError("Duplicate archive key")
                seen.add(key)
                with sf.SoundFile(io.BytesIO(archive.read(member))) as sound:
                    rate = sound.samplerate
                    sample = extract(sound.read(rate * 6, dtype="float32", always_2d=True), rate)
                if sample is not None:
                    group, features = sample
                    row = lookup[key]
                    activity = TARGET.get(row["activity"].lower().strip(), "other")
                    records.append((features, activity, group, row["environement"]))
        del data
    print("REPORT matched, usable", len(seen), len(records))
    if len(seen) != len(lookup) or len(records) < .95 * len(rows):
        raise ValueError("Incomplete audio set")
    return map(np.asarray, zip(*records))


def evaluate(x, y, groups, env):
    # One untouched fold, one selection fold, four training folds.
    folds = [test for _, test in StratifiedGroupKFold(
        6, shuffle=True, random_state=42).split(x, y, groups)]
    test, val = folds[:2]
    train = np.concatenate(folds[2:])
    if set(groups[train]) & set(groups[test]) or set(groups[val]) & set(groups[test]):
        raise ValueError("Duplicate leakage")
    print("REPORT unique groups", len(set(groups)), "train/val/test", len(train), len(val), len(test))
    scaler = StandardScaler().fit(x[train])
    z = scaler.transform(x)
    models = {
        "linear": LogisticRegression(max_iter=1000, class_weight="balanced", C=.1),
        "trees": ExtraTreesClassifier(n_estimators=180, min_samples_leaf=3,
                                      class_weight="balanced", random_state=42, n_jobs=2),
    }
    scores = {}
    for name, model in models.items():
        model.fit(z[train], y[train])
        scores[name] = f1_score(y[val], model.predict(z[val]), average="macro")
    best = max(scores, key=scores.get)
    model = models[best]
    print("REPORT validation macro F1", scores, "selected", best)
    predicted = model.predict(z[test])
    metrics = classification_report(y[test], predicted, output_dict=True, zero_division=0)
    for label, result in metrics.items():
        print("METRIC", label, result)
    majority = Counter(y[train]).most_common(1)[0][0]
    baseline = np.full_like(y[test], majority)
    print("REPORT majority", majority, (baseline == y[test]).mean(),
          f1_score(y[test], baseline, average="macro"))
    report = dict(metrics=metrics, validation=scores, selected=best, labels=model.classes_.tolist(),
                  confusion=confusion_matrix(y[test], predicted, labels=model.classes_).tolist(),
                  split_sizes=[len(train), len(val), len(test)], unique_groups=len(set(groups)),
                  by_environment={str(e): int(sum(env[test] == e)) for e in set(env[test])})
    Path("context-metrics.json").write_text(json.dumps(report, indent=2))
    # Keep research weights out of the web bundle. Export plain numbers only.
    payload = dict(classes=model.classes_.tolist(), kind=best, mean=scaler.mean_.tolist(),
                   scale=scaler.scale_.tolist())
    if best == "linear":
        payload.update(weights=model.coef_.tolist(), bias=model.intercept_.tolist())
    else:
        payload["trees"] = [
            {key: getattr(tree.tree_, key).tolist() for key in
             ("children_left", "children_right", "feature", "threshold", "value")}
            for tree in model.estimators_]
    import gzip
    with gzip.open("context-candidate.json.gz", "wt") as target:
        json.dump(payload, target, separators=(",", ":"), allow_nan=False)


if __name__ == "__main__":
    evaluate(*dataset())
