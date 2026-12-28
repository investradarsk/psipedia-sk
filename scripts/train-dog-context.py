"""Offline context experiment on ArlingtonCL2 Barkopedia activity labels."""
import csv
import io
import json
import time
from collections import Counter
from urllib.request import urlopen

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


if __name__ == "__main__":
    rows = labels()
    print("Schema", list(rows[0]), len(rows))
    print("Activities", Counter(r.get("act_category") for r in rows))
    print("Example", repr(rows[:3])[:500])
    print("Cardinality", {k: len({r[k] for r in rows}) for k in rows[0]})
    for i in [51, 701, 6151]:
        print("Example", repr(rows[i])[:250])
