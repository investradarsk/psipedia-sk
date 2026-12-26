#!/usr/bin/env python3
"""Build a reference-only manifest from the published Dog Play Pant expert labels.
No recordings, user media, training weights, or network access are required.
Citation: Cuaya et al. (2026), Zenodo 23806945, CC BY 4.0.
"""
import argparse
import collections
import csv
import hashlib
import io
import json
import math
import re
import zipfile
from pathlib import Path

DOI = "10.5281/zenodo.23806945"
SOURCE = "https://zenodo.org/records/23806945"
ARCHIVE_MD5 = "d6905fd9a6db21afa96b91a3d58a311d"
ARCHIVE_SHA256 = "01ba1940480263c3ebf11c692e59e68cbfa63c7b0f5469a0e616e51b7067cdb5"
SESSION = re.compile(r"^P-(\d{2})-([SG])-P_(\d+)\.Table$")
CALLS = {"Pant", "Other", "Growl", "Grunt", "Bark/yelp", "Moan",
         "Sneeze", "Whine", "Cough/woof", "Shake", "Howl"}
NOISE = {"Human"}

def read_annotations(archive):
    blob = Path(archive).read_bytes()
    if (len(blob) > 2_000_000 or hashlib.sha256(blob).hexdigest() != ARCHIVE_SHA256
            or hashlib.md5(blob).hexdigest() != ARCHIVE_MD5):
        raise ValueError("Unexpected archive: verify the exact published v2 annotations")
    records, sessions = [], set()
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        for member in sorted(z.infolist(), key=lambda item: item.filename):
            parts = member.filename.split("/")
            if len(parts) != 3 or parts[:2] != ["04 Annotations", "SecondLayer"]:
                continue
            match = SESSION.fullmatch(parts[-1])
            if not match:
                continue
            if member.file_size > 1_000_000:
                raise ValueError("Unexpected table size")
            participant, microphone, number = match.groups()
            session = parts[-1].removesuffix(".Table")
            if session in sessions:
                raise ValueError("Duplicate session")
            sessions.add(session)
            dog = "P-" + participant
            reader = csv.DictReader(io.StringIO(z.read(member).decode("utf-8-sig")), delimiter="\t")
            if reader.fieldnames != ["tmin", "tier", "text", "tmax"]:
                raise ValueError("Unexpected column schema")
            for line, row in enumerate(reader, 2):
                start, end = float(row["tmin"]), float(row["tmax"])
                tier, label = row["tier"].strip(), row["text"].strip()
                if not (math.isfinite(start) and math.isfinite(end) and 0 <= start < end):
                    raise ValueError(f"{session}:{line}: invalid interval")
                if not ((tier == "calls" and label in CALLS) or (tier == "noise" and label in NOISE)):
                    raise ValueError(f"{session}:{line}: unknown category {tier}/{label}")
                records.append({
                    "schema": "psipedia.external-sound-reference/1",
                    "source_doi": DOI, "source_url": SOURCE, "source_license": "CC-BY-4.0",
                    "annotation_layer": "expert-reviewed-second-layer",
                    "participant": dog, "recording": session + ".wav",
                    "context": "dog-human-social-play", "microphone": microphone,
                    "session_number": int(number), "start_s": start, "end_s": end,
                    "tier": tier, "label": label,
                    "group": "play-pant:" + dog, "status": "reference",
                })
    if len(sessions) != 30 or len({r["participant"] for r in records}) != 17 or len(records) != 2636:
        raise ValueError("Unexpected v2 coverage")
    return records, hashlib.sha256(blob).hexdigest()

def summarize(records, digest):
    counts = collections.Counter()
    participants = collections.defaultdict(set)
    for r in records:
        counts[r["tier"] + "/" + r["label"]] += 1
        participants[r["tier"] + "/" + r["label"]].add(r["participant"])
    return {
        "source_doi": DOI, "archive_sha256": digest, "license": "CC-BY-4.0",
        "sessions": len({r["recording"] for r in records}),
        "dogs": len({r["participant"] for r in records}), "intervals": len(records),
        "categories": {k: {"intervals": n, "dogs": len(participants[k])} for k, n in sorted(counts.items())},
        "audio_verified": False, "training_performed": False,
        "evaluation": "grouped by participant; do not treat intervals as independent dogs or unannotated gaps as silence",
        "limitations": "Recorded social play only; sound type labels, not emotions or literal meanings. Bark/yelp and Cough/woof remain ambiguous.",
    }

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive")
    parser.add_argument("output_prefix", help="Write local .jsonl and .summary.json")
    args = parser.parse_args()
    records, digest = read_annotations(args.archive)
    prefix = Path(args.output_prefix)
    with Path(str(prefix) + ".jsonl").open("x", encoding="utf-8") as file:
        for r in records:
            file.write(json.dumps(r, ensure_ascii=False) + "\n")
    summary = summarize(records, digest)
    with Path(str(prefix) + ".summary.json").open("x", encoding="utf-8") as file:
        json.dump(summary, file, ensure_ascii=False, indent=2)
        file.write("\n")
    print(json.dumps(summary, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
