"""Offline classifiers. Input is a segmented feature vector, never a raw detection."""

import argparse
import importlib.util
import json
import sqlite3
from pathlib import Path

import numpy as np
from sklearn import __version__
from sklearn.ensemble import ExtraTreesClassifier, VotingClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score, confusion_matrix, f1_score
from sklearn.model_selection import LeaveOneGroupOut, StratifiedGroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC


def features(task, path, gravity=False):
    if task == "sound":
        with sqlite3.connect(path.as_uri() + "?mode=ro", uri=True) as db:
            rows = db.execute(
                "SELECT features,label,dog FROM intervals WHERE features IS NOT NULL AND reason IS NULL AND overlap=0 ORDER BY id"
            ).fetchall()
        return (
            np.array([json.loads(r[0]) for r in rows]),
            np.array([r[1] for r in rows]),
            np.array([r[2] for r in rows]),
        )
    source = {"motion": "prs-dog-motion", "face": "appels-face"}[task]
    spec = importlib.util.spec_from_file_location(
        "benchmark", Path(__file__).with_name(f"benchmark-{source}.py")
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return (
        mod.load_features(path, gravity=True) if gravity else mod.load_features(path)
    )[:3]


def models(task):
    def scaled(model):
        return make_pipeline(
            SimpleImputer(strategy="median", keep_empty_features=True),
            StandardScaler(),
            model,
        )

    pool = {
        "reference": scaled(
            LogisticRegression(
                C={"motion": 0.2, "sound": 1.0, "face": 0.05}[task],
                class_weight="balanced",
                max_iter=2000,
            )
        ),
        "rbf": scaled(SVC(C=3, class_weight="balanced")),
        "forest": make_pipeline(
            SimpleImputer(strategy="median", keep_empty_features=True),
            ExtraTreesClassifier(
                n_estimators=160,
                min_samples_leaf=2,
                class_weight="balanced",
                random_state=28,
            ),
        ),
    }
    if task == "sound":
        pool["blend"] = VotingClassifier(
            [("linear", pool["reference"]), ("trees", pool["forest"])], voting="soft"
        )
    return pool


def scores(y, pred):
    cm = confusion_matrix(y, pred)
    return {
        "accuracy": float(np.mean(y == pred)),
        "balanced_accuracy": float(balanced_accuracy_score(y, pred)),
        "macro_f1": float(f1_score(y, pred, average="macro")),
        "confusion": cm.tolist(),
    }


def export_numeric(model, path, data):
    """Numeric arrays only. Verify label parity after serialization."""
    params = {"fill": model[0].statistics_, "labels": model.classes_}
    clf = model[-1]
    if isinstance(clf, LogisticRegression):
        params.update(
            center=model[1].mean_,
            scale=model[1].scale_,
            weight=clf.coef_,
            bias=clf.intercept_,
        )
    else:
        trees = [est.tree_ for est in clf.estimators_]
        params["roots"] = np.cumsum([0] + [t.node_count for t in trees[:-1]])
        for key in ["children_left", "children_right", "feature", "threshold", "value"]:
            params[key] = np.concatenate([getattr(t, key) for t in trees])
    with path.open("xb") as f:
        np.savez_compressed(f, **params)
    with np.load(path, allow_pickle=False) as archive:
        p = dict(archive)
    x = np.where(np.isnan(data), p["fill"], data)
    if "weight" in p:
        scores = ((x - p["center"]) / p["scale"]) @ p["weight"].T + p["bias"]
        if scores.shape[1] == 1:
            scores = np.column_stack([np.zeros(len(x)), scores])
    else:
        x = x.astype(np.float32)
        scores = np.zeros((len(data), len(p["labels"])))
        for root in p["roots"]:
            rows = np.arange(len(data))
            nodes = np.full(len(data), root)
            while len(rows):
                leaf = p["children_left"][nodes] < 0
                scores[rows[leaf]] += p["value"][nodes[leaf], 0, :]
                rows, nodes = rows[~leaf], nodes[~leaf]
                left = x[rows, p["feature"][nodes]] <= p["threshold"][nodes]
                nodes = root + np.where(
                    left, p["children_left"][nodes], p["children_right"][nodes]
                )
    if not np.array_equal(p["labels"][scores.argmax(axis=1)], model.predict(data)):
        raise ValueError("Numeric model round-trip failed")


def grouped_delta(y, reference, candidate, groups):
    # Paired resampling by dog or connected dog/video group. Descriptive only.
    delta = (candidate == y).astype(int) - (reference == y).astype(int)
    ids, index = np.unique(groups, return_inverse=True)
    total = np.bincount(index, weights=delta)
    size = np.bincount(index)
    sample = np.random.default_rng(2026).integers(len(ids), size=(5000, len(ids)))
    values = total[sample].sum(axis=1) / size[sample].sum(axis=1)
    return np.quantile(values, [0.025, 0.975]).tolist()


def evaluate(task, x, y, groups, vertical=None, export=None):
    expected = {"motion": (163, 306), "sound": (1514, 72), "face": (46, 2070)}
    if (
        x.shape != expected[task]
        or np.isinf(x).any()
        or (task != "motion" and np.isnan(x).any())
    ):
        raise ValueError(f"Unexpected {task} input {x.shape}")
    cv = (
        StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=28)
        if task == "motion"
        else LeaveOneGroupOut()
    )
    output = {
        "classes": np.unique(y).tolist(),
        "groups": len(set(groups)),
        "shape": list(x.shape),
        "models": {},
    }
    candidates = models(task)
    if vertical is not None:
        z, labels, ids = vertical
        if not np.array_equal(labels, y) or not np.array_equal(ids, groups):
            raise ValueError("Clip alignment")
        candidates["vertical"] = models(task)["reference"]
    reference = None
    for name, clf in candidates.items():
        data = z if name == "vertical" else x
        pred = np.empty_like(y)
        seen = np.zeros(len(y), dtype=int)
        for train, test in cv.split(x, y, groups):
            if set(groups[train]) & set(groups[test]) or set(y[train]) != set(y):
                raise ValueError("Invalid split")
            clf.fit(data[train], y[train])
            pred[test] = clf.predict(data[test])
            seen[test] += 1
        if not (seen == 1).all():
            raise ValueError("Incomplete coverage")
        output["models"][name] = scores(y, pred)
        if name == "reference":
            reference = pred.copy()
        else:
            output["models"][name]["paired_accuracy_delta_95"] = grouped_delta(
                y, reference, pred, groups
            )
        if export is not None and (task, name) in {
            ("motion", "vertical"),
            ("sound", "forest"),
            ("face", "reference"),
        }:
            export_numeric(clf.fit(data, y), export / f"{task}-{name}.npz", data)
        print(task, name, output["models"][name], flush=True)
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("sound", "motion", "face", "report"):
        parser.add_argument(key, type=Path)
    parser.add_argument(
        "--export", type=Path, help="New empty private directory for offline fits"
    )
    args = parser.parse_args()
    if args.export:
        args.export.mkdir(mode=0o700, exist_ok=False)
    report = {"sklearn": __version__}
    for key in ("sound", "motion", "face"):
        path = getattr(args, key).resolve(strict=True)
        report[key] = evaluate(
            key,
            *features(key, path),
            vertical=features(key, path, True) if key == "motion" else None,
            export=args.export,
        )
    args.report.write_text(json.dumps(report, indent=2) + "\n")
