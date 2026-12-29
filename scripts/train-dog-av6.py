"""AV6. Fetch only credited ESC-10 clips, retain no raw audio. Run from project root."""
import csv
import json
import subprocess
import time
from urllib.request import urlopen
from concurrent.futures import ThreadPoolExecutor
import tempfile
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read
from scipy.signal import resample_poly
from sklearn.metrics import confusion_matrix, roc_auc_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.neural_network import MLPClassifier
from sklearn.preprocessing import StandardScaler

base = "https://raw.githubusercontent.com/karolpiczak/ESC-50/33c8ce9eb2cf0b1c2f8bcf322eb349b6be34dbb6/"
scratch = tempfile.TemporaryDirectory()
root = Path(scratch.name)
(root / "meta").mkdir()
(root / "audio").mkdir()

def get(path):
    if ".." in path or path.startswith("/"):
        raise ValueError(path)
    for attempt in range(4):
        try:
            with urlopen(base+path, timeout=30) as f:
                data = f.read(2000001)
            if len(data)>2000000:
                raise ValueError(path)
            (root/path).write_bytes(data)
            return
        except OSError:
            if attempt==3: raise
            time.sleep(2**attempt)

get("LICENSE")
get("meta/esc50.csv")
credits = (root / "LICENSE").read_text().splitlines()
rows, extra = [], []
counts = {}
with (root / "meta/esc50.csv").open() as meta:
    for row in csv.DictReader(meta):
        if row["esc10"] != "True":
            continue
        key = (row["fold"], row["category"])
        counts[key] = counts.get(key, 0) + 1
        additional = row["category"] != "dog" and counts[key] > 2
        name = row["filename"]
        label = name.rsplit("-", 1)[0] + ".ogg"
        credit = next(line for line in credits if f"[{label}]" in line)
        if not credit.endswith(("[CC0]", "[CC-BY]")):
            if additional: continue
            raise ValueError(credit)
        (extra if additional else rows).append((name, row["category"], credit))

if len(rows) != 130:
    raise ValueError("Check ESC version")
rows.extend(extra)
with ThreadPoolExecutor(6) as pool:
    list(pool.map(get, ["audio/"+name for name,_,_ in rows]))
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


def fit(train, seed, balance=False):
    mask = np.isin(owner, train)
    scaler = StandardScaler().fit(X[mask])
    model = MLPClassifier(hidden_layer_sizes=(16,), activation="tanh",
                          solver="lbfgs", alpha=2, random_state=seed, max_iter=500)
    labels=y[owner[mask]]
    if balance:
        weight=np.where(labels==1, (len(train)-sum(y[train]))/sum(y[train])*40/90, 1.)
        model.fit(scaler.transform(X[mask]), labels, sample_weight=weight)
    else:
        model.fit(scaler.transform(X[mask]), labels)
    return scaler, model


out = np.zeros((130,2))
split = StratifiedGroupKFold(5, shuffle=True, random_state=21)
for train, test in split.split(y[:130], y[:130], groups[:130]):
    excluded = set(np.array(groups)[test])
    extended = np.array([*train, *(i for i in range(130,len(y)) if groups[i] not in excluded)])
    assert set(np.array(groups)[extended]).isdisjoint(excluded)
    models = [fit(train,42),fit(extended,42,True)]
    for i in test:
        frames = clips[rows[i][0]]
        if frames:
            features = [w["spectrum"] for w in frames]
            out[i]=[net.predict_proba(s.transform(features))[:,1].max() for s,net in models]

for i in range(2):
    print("AV6_RESULT",i,len(rows),roc_auc_score(y[:130],out[:,i]),confusion_matrix(y[:130],out[:,i]>=.95).tolist())
scaler,model = fit(np.arange(len(y)),42,True)
weights = dict(mean=scaler.mean_, scale=scaler.scale_, hidden=model.coefs_[0].T.flatten(),
               bias=model.intercepts_[0], output=model.coefs_[1].flatten(),intercept=model.intercepts_[1])
for name, vector in weights.items():
    for i in range(0,len(vector),80):
        print("AV6_PARAM",name,i,json.dumps(vector[i:i+80].round(7).tolist()))
for _,_,credit in extra:
    print("AV6_CREDIT",credit)
scratch.cleanup()
