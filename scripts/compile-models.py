#!/usr/bin/env python3
"""Compile a unified model catalog from models-snapshot.json."""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path


def main() -> int:
    snapshot_path = Path(__file__).resolve().parent.parent / "models-snapshot.json"
    with snapshot_path.open(encoding="utf-8") as fh:
        snapshot = json.load(fh)

    model_info: dict[str, dict[str, object]] = defaultdict(
        lambda: {"sources": []}
    )
    for source in snapshot.get("sources", []):
        if not isinstance(source, dict):
            continue
        source_id = source.get("id")
        if not isinstance(source_id, str) or not source_id:
            continue
        for model in source.get("models", []):
            if not isinstance(model, str) or not model:
                continue
            if source_id not in model_info[model]["sources"]:  # type: ignore[arg-type]
                model_info[model]["sources"].append(source_id)  # type: ignore[union-attr]

    compiled = {
        model: {"sources": sources["sources"]}
        for model, sources in sorted(model_info.items())
    }
    print(json.dumps(compiled, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
