"""Offline comparison on public DogSpeak audio and ESC-10. No raw data exported."""
import csv
import io
import json
import math
import re
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen

import numpy as np
from scipy.io.wavfile import read
from scipy.signal import resample_poly
from sklearn.neural_network import MLPClassifier
from sklearn.preprocessing import StandardScaler

HF = "https://huggingface.co/datasets/ArlingtonCL2/DogSpeak_Dataset"
ESC = "https://raw.githubusercontent.com/karolpiczak/ESC-50/33c8ce9eb2cf0b1c2f8bcf322eb349b6be34dbb6/"


def fetch(url, limit=12_000_000):
    for attempt in range(3):
        try:
            with urlopen(url, timeout=20) as stream:
                data = stream.read(limit + 1)
            if len(data) > limit:
                raise ValueError("File exceeds size limit")
            return data
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def dogs():
    raw = fetch(HF + "/resolve/main/metadata.csv").decode("utf-8-sig")
    by_dog = {}
    for row in csv.DictReader(io.StringIO(raw)):
        name = row["filename"].split("/")[-1]
        match = re.search(r"dog_(\d+)[ab]?\.wav$", name, re.I)
        if not match or not re.fullmatch(r"[a-zA-Z0-9_ .-]+", name):
            continue
        dog = int(match[1])
        if dog == 7:
            continue  # split folder, exclude both halves together
        by_dog.setdefault(dog, []).append(name)
    if len(by_dog) < 60:
        raise ValueError(f"Only {len(by_dog)} dogs parsed")
    result = []
    for i, dog in enumerate(sorted(by_dog)):
        name = sorted(by_dog[dog])[0]
        url = f"{HF}/resolve/main/dogspeak_released/dog_{dog}/{name.replace(' ', '%20')}"
        result.append((f"dog_{dog}", url, 1, "test" if i % 3 == 0 else "train"))
    return result


def controls():
    raw = fetch(ESC + "meta/esc50.csv").decode()
    credits = fetch(ESC + "LICENSE").decode().splitlines()
    authors = {line.split("]:")[0][3:]: line.rsplit(" by ", 1)[-1].split(" [")[0]
               for line in credits if line.startswith("- [")}
    counts, train, candidates = {}, [], []
    for row in csv.DictReader(io.StringIO(raw)):
        if row["esc10"] != "True":
            continue
        name = row["filename"]
        if not re.fullmatch(r"[0-9A-Za-z-]+\.wav", name):
            raise ValueError("Invalid ESC name")
        key = (row["fold"], row["category"])
        counts[key] = counts.get(key, 0) + 1
        author = authors[name.rsplit("-", 1)[0] + ".ogg"]
        entry = (name, ESC + "audio/" + name, int(row["category"] == "dog"))
        if row["category"] == "dog" or counts[key] <= 2:
            train.append((entry, author))
        else:
            candidates.append((entry, author))
    used = {author for _, author in train}
    output = [(*entry, "train") for entry, _ in train]
    for entry, author in candidates:
        if author not in used:
            used.add(author)
            output.append((*entry, "test"))
    return output


def decode(item, folder):
    name, url, _, _ = item
    try:
        rate, samples = read(io.BytesIO(fetch(url)))
        if not 8000 <= rate <= 96000 or len(samples) > 30 * rate:
            return False
        x = samples[:5 * rate].astype(float)
        if samples.dtype.kind == "i":
            x /= 2 ** (samples.dtype.itemsize * 8 - 1)
        elif samples.dtype.kind != "f":
            return False
        if x.ndim == 2:
            x = x.mean(axis=1)
        divisor = math.gcd(rate, 16000)
        resample_poly(x, 16000 // divisor, rate // divisor).astype("<f4").tofile(folder / name)
        return True
    except (OSError, ValueError):
        return False


def compare(rows, clips, balanced=False):
    features, labels = [], []
    for name, _, label, split in rows:
        if split != "train":
            continue
        windows = clips[name]
        for w in windows:
            if w["energy"] >= max(v["energy"] for v in windows) * .2:
                features.append(w["spectrum"])
                labels.append(label)
    scale = StandardScaler().fit(features)
    model = MLPClassifier(hidden_layer_sizes=(16,), activation="tanh", solver="lbfgs",
                          alpha=2, random_state=42, max_iter=500)
    # Match the original prior even when adding many dog-only recordings.
    weights = None
    if balanced:
        positive = sum(labels)
        negative = len(labels) - positive
        weights = np.where(np.array(labels) == 1, (4 / 9) * negative / positive, 1.)
    model.fit(scale.transform(features), labels, sample_weight=weights)
    for label in (1, 0):
        scores = []
        for name, _, y, split in rows:
            if split == "test" and y == label:
                vectors = [w["spectrum"] for w in clips[name]]
                scores.append(model.predict_proba(scale.transform(vectors))[:, 1].max()
                              if vectors else 0)
        print("dogs" if label else "controls", len(scores),
              "detections at 0.95", sum(p >= .95 for p in scores), flush=True)


if __name__ == "__main__":
    items = controls() + dogs()
    with tempfile.TemporaryDirectory() as temp:
        with ThreadPoolExecutor(4) as pool:
            ok = list(pool.map(lambda item: decode(item, Path(temp)), items))
        available = [row for row, success in zip(items, ok) if success]
        print("Downloaded", len(available), "of", len(items), flush=True)
        if len(available) != len(items):
            raise RuntimeError("Incomplete benchmark, refusing to compare different cohorts")
        output = subprocess.check_output(["node", "scripts/dog-esc-features.mjs", temp], text=True)
    windows = {c["name"]: c["windows"] for c in map(json.loads, output.splitlines())}
    print("ESC-10 baseline")
    compare([r for r in items if r[3] == "test" or not r[0].startswith("dog_")], windows)
    print("ESC-10 plus DogSpeak")
    compare(items, windows)
    print("ESC-10 plus DogSpeak with adjusted class weights")
    compare(items, windows, balanced=True)
