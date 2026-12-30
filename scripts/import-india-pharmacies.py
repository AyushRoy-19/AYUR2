"""Build AYUR's pharmacy directory from a complete OpenStreetMap Overpass export."""

import argparse
import gzip
import io
import json
from pathlib import Path


def build_directory(source, output):
    data = json.loads(source.read_text(encoding="utf-8"))
    if data.get("remark"):
        raise ValueError(f"Overpass did not return a complete extract: {data['remark']}")
    pharmacies = []
    seen = set()
    for element in data["elements"]:
        tags = element.get("tags", {})
        if tags.get("amenity") != "pharmacy" and tags.get("healthcare") != "pharmacy":
            continue
        if any(tags.get(key, "").lower() in {"yes", "true"} for key in ("disused", "abandoned", "demolished")):
            continue
        if tags.get("access") in {"private", "no"}:
            continue
        name = (tags.get("name:en") or tags.get("name", "")).strip() or None
        point = element.get("center", element)
        latitude, longitude = point.get("lat"), point.get("lon")
        if latitude is None or longitude is None:
            continue
        street = " ".join(filter(None, (tags.get("addr:housenumber"), tags.get("addr:street"))))
        address = tags.get("addr:full") or ", ".join(filter(None, (
            street, tags.get("addr:suburb"), tags.get("addr:city") or tags.get("addr:town"), tags.get("addr:postcode"),
        )))
        key = ((name or "").casefold(), round(latitude, 5), round(longitude, 5))
        if key in seen:
            continue
        seen.add(key)
        pharmacies.append([
            f"{element['type']}/{element['id']}", name, latitude, longitude, address,
        ])
    if not pharmacies:
        raise ValueError("The extract contained no pharmacies")
    timestamp = data["osm3s"]["timestamp_osm_base"]
    output.parent.mkdir(parents=True, exist_ok=True)
    with gzip.GzipFile(output, "wb", mtime=0) as compressed, \
            io.TextIOWrapper(compressed, encoding="utf-8", newline="\n") as target:
        json.dump({"timestamp": timestamp, "pharmacies": pharmacies}, target, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(pharmacies):,} mapped pharmacy locations as of {timestamp}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Complete JSON output of the India Overpass query")
    parser.add_argument("--output", type=Path, default=Path("public/pharmacies/india.json.gz"))
    args = parser.parse_args()
    build_directory(args.source, args.output)
