"""Build AYUR's India place index from GeoNames country and admin-code files."""

import argparse
import collections
import gzip
import io
import json
import re
import unicodedata
import zipfile
from pathlib import Path


def search_name(value):
    unaccented = "".join(
        char for char in unicodedata.normalize("NFKD", value)
        if unicodedata.category(char) != "Mn"
    ).lower()
    return re.sub("[^a-z0-9]+", " ", unaccented).strip()


def admin_names(path):
    with path.open(encoding="utf-8") as source:
        return {
            code: name for code, name, *_ in
            (line.rstrip("\n").split("\t") for line in source if line.startswith("IN."))
        }


def build_index(source, output):
    states = admin_names(source / "admin1CodesASCII.txt")
    districts = admin_names(source / "admin2Codes.txt")
    shards = collections.defaultdict(list)
    place_count = 0
    with zipfile.ZipFile(source / "IN.zip") as archive, archive.open("IN.txt") as places:
        for line in places:
            fields = line.decode("utf-8").rstrip("\r\n").split("\t")
            identifier, name, ascii_name, aliases, lat, lng, feature_class, feature_code = fields[:8]
            if feature_class != "P" or feature_code in {"PPLH", "PPLQ", "PPLW"}:
                continue
            names = list(dict.fromkeys(filter(None, map(search_name, [name, ascii_name, *aliases.split(",")]))))
            if not names:
                continue
            state_key = f"IN.{fields[10]}"
            state = states.get(state_key, "")
            district = districts.get(f"{state_key}.{fields[11]}", "")
            if district == name or district == state:
                district = ""
            record = [int(identifier), name, state, district, float(lat), float(lng), names]
            rank = (int(fields[14] or "0"), feature_code == "PPLC", feature_code.startswith("PPLA"))
            for initial in set(alias[0] for alias in names):
                shards[initial].append((rank, record))
            place_count += 1

    output.mkdir(parents=True, exist_ok=True)
    for initial in "abcdefghijklmnopqrstuvwxyz0123456789":
        entries = sorted(shards[initial], key=lambda entry: entry[0], reverse=True)
        with gzip.GzipFile(output / f"{initial}.json.gz", "wb", mtime=0) as compressed, \
                io.TextIOWrapper(compressed, encoding="utf-8", newline="\n") as target:
            target.write("[\n")
            for index, (_, record) in enumerate(entries):
                if index:
                    target.write(",\n")
                json.dump(record, target, ensure_ascii=False, separators=(",", ":"))
            target.write("\n]\n")
    print(f"{place_count:,} places in {len(shards)} search shards")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Folder with IN.zip and both admin-code files")
    parser.add_argument("--output", type=Path, default=Path("public/places/india"))
    args = parser.parse_args()
    build_index(args.source, args.output)
