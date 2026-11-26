#!/usr/bin/env python3
"""Build the compact precipitation inventory from NASA's published v2.0 MD5 index."""

import argparse
from collections import defaultdict
import json
from pathlib import Path
import re
from urllib.request import urlopen

INDEX_URL = "https://nex-gddp-cmip6.s3.us-west-2.amazonaws.com/index_v2.0_md5.txt"
OUTPUT = Path(__file__).resolve().parents[1] / "lib/data/cmip6-archive-catalogue.json"
FILE_PATTERN = re.compile(r"(pr_day_[A-Za-z0-9_.-]+)_(\d{4})_v2\.0\.nc")


def build_catalogue(index):
    files_by_member = defaultdict(dict)
    for line in index.splitlines():
        if not line.strip():
            continue
        _, key = line.split(maxsplit=1)
        parts = key.split("/")
        if len(parts) != 6 or parts[0] != "NEX-GDDP-CMIP6" or parts[4] != "pr":
            continue
        _, folder, scenario, member, _, name = parts
        match = FILE_PATTERN.fullmatch(name)
        if not match or f"_{scenario}_{member}_" not in match[1]:
            raise ValueError(f"Unexpected NASA precipitation filename: {key}")
        year = int(match[2])
        years = files_by_member[folder, scenario, member]
        if year in years and years[year] != match[1]:
            raise ValueError(f"Multiple NASA precipitation files for the same year: {key}")
        years[year] = match[1]

    catalogue = {}
    for (folder, scenario, member), years in sorted(files_by_member.items()):
        first, last = min(years), max(years)
        stems = set(years.values())
        if len(stems) != 1 or len(years) != last - first + 1:
            raise ValueError(f"Non-contiguous or mixed-grid NASA series: {folder}/{scenario}/{member}")
        catalogue.setdefault(folder, {}).setdefault(scenario, {})[member] = {
            "firstYear": first,
            "lastYear": last,
            "filenameStem": stems.pop(),
        }
    if not catalogue:
        raise ValueError("The NASA index contained no v2.0 precipitation files")
    return catalogue


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("index", nargs="?", type=Path, help="Optional local copy of NASA's published index")
    args = parser.parse_args()
    if args.index:
        index = args.index.read_text(encoding="utf-8")
    else:
        with urlopen(INDEX_URL, timeout=45) as response:
            index = response.read().decode("utf-8")
    catalogue = build_catalogue(index)
    OUTPUT.write_text(json.dumps(catalogue, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
