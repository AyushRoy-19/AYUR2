"""Build AYUR's product-name index from the A-Z Medicine Dataset of India."""

import argparse
import csv
import gzip
import io
import json
import re
import unicodedata
import zipfile
from collections import defaultdict
from pathlib import Path


def search_name(name):
    unaccented = "".join(
        char for char in unicodedata.normalize("NFKD", name)
        if unicodedata.category(char) != "Mn"
    ).lower()
    return re.sub("[^a-z0-9]+", " ", unaccented).strip()


def build_index(source, output):
    shards = defaultdict(list)
    seen = set()
    with zipfile.ZipFile(source) as archive, archive.open("A_Z_medicines_dataset_of_India.csv") as raw:
        for row in csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8-sig", newline="")):
            if row["Is_discontinued"].strip().casefold() != "false":
                continue
            name, manufacturer, pack = (
                " ".join(row[column].split())
                for column in ("name", "manufacturer_name", "pack_size_label")
            )
            normalized = search_name(name)
            key = (name.casefold(), manufacturer.casefold(), pack.casefold())
            if not normalized or key in seen:
                continue
            seen.add(key)
            shards[normalized[0]].append([row["id"], name, manufacturer, pack, normalized])

    output.mkdir(parents=True, exist_ok=True)
    for initial in "abcdefghijklmnopqrstuvwxyz0123456789":
        with gzip.GzipFile(output / f"{initial}.json.gz", "wb", mtime=0) as compressed, \
                io.TextIOWrapper(compressed, encoding="utf-8", newline="\n") as target:
            json.dump(shards[initial], target, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(seen):,} products indexed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Kaggle dataset version 1 ZIP archive")
    parser.add_argument("--output", type=Path, default=Path("public/medicines/india"))
    args = parser.parse_args()
    build_index(args.source, args.output)
