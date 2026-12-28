"""Offline ESC-10 training. Run from repository root with the ESC-50 directory."""
import csv
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read
from scipy.signal import resample_poly
from sklearn.metrics import confusion_matrix, roc_auc_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.neural_network import MLPClassifier
from sklearn.preprocessing import StandardScaler

root = Path(sys.argv[1])
credits = (root / "LICENSE").read_text().splitlines()
rows = []
counts = {}
with (root / "meta/esc50.csv").open() as meta:
    for row in csv.DictReader(meta):
        if row["esc10"] != "True":
            continue
        key = (row["fold"], row["category"])
        counts[key] = counts.get(key, 0) + 1
        if row["category"] != "dog" and counts[key] > 2:
            continue
        name = row["filename"]
        label = name.rsplit("-", 1)[0] + ".ogg"
        credit = next(line for line in credits if f"[{label}]" in line)
        if not credit.endswith(("[CC0]", "[CC-BY]")):
            raise ValueError(credit)
        rows.append((name, row["category"], credit))

if len(rows) != 130:
    raise ValueError("Check ESC version")
with tempfile.TemporaryDirectory() as temp:
    for name, _, _ in rows:
        rate, samples = read(root / "audio" / name)
        if rate != 44100 or samples.shape != (220500,) or samples.dtype != np.int16:
            raise ValueError(name)
        pcm = resample_poly(samples.astype(float) / 32768, 160, 441)
        pcm.astype("<f4").tofile(Path(temp) / name)
    raw = subprocess.check_output(["node", "scripts/dog-esc-features.mjs", temp], text=True)
clips = {c["name"]: c["windows"] for c in map(json.loads, raw.splitlines())}
groups = [credit.rsplit(" by ", 1)[1].split(" [")[0] for _, _, credit in rows]
y = np.array([int(category == "dog") for _, category, _ in rows])
features, indices = [], []
for i, (name, _, _) in enumerate(rows):
    windows = clips[name]
    for w in windows:
        if w["energy"] >= max(v["energy"] for v in windows) * 0.2:
            features.append(w["spectrum"])
            indices.append(i)
X, owner = np.array(features), np.array(indices)


def fit(train):
    mask = np.isin(owner, train)
    scaler = StandardScaler().fit(X[mask])
    model = MLPClassifier(hidden_layer_sizes=(16,), activation="tanh",
                          solver="lbfgs", alpha=2, random_state=42, max_iter=500)
    model.fit(scaler.transform(X[mask]), y[owner[mask]])
    return scaler, model


out = np.zeros(len(y))
split = StratifiedGroupKFold(5, shuffle=True, random_state=21)
for train, test in split.split(y, y, groups):
    scaler, model = fit(train)
    for i in test:
        frames = clips[rows[i][0]]
        if frames:
            inputs = scaler.transform([w["spectrum"] for w in frames])
            out[i] = model.predict_proba(inputs)[:, 1].max()
print("ROC AUC", roc_auc_score(y, out), "counts", confusion_matrix(y, out >= .95))
scaler, model = fit(np.arange(len(y)))
weights = dict(mean=scaler.mean_, scale=scaler.scale_, hidden=model.coefs_[0].T.flatten(),
               bias=model.intercepts_[0], output=model.coefs_[1].flatten(),
               intercept=model.intercepts_[1])
with Path(sys.argv[2]).open("x") as target:
    print("// Generated from ESC-10. See docs/dog-communication/esc10.md for credits and evaluation.", file=target)
    for name, vector in weights.items():
        print(f"export const {name} = {json.dumps(vector.round(7).tolist())};", file=target)
