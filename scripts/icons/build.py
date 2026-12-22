#!/usr/bin/env python3
"""Regenerate the application icon subsets without installing npm packages.

Run python3 scripts/icons/build.py or provide --cache DIR to reuse the official
icons.json files downloaded there by this script. The full sets aren't shipped.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
from pathlib import Path
import re
import tarfile
import xml.etree.ElementTree as ET
from urllib.request import urlopen

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / "src" / "icons"
SOURCES = json.loads((HERE / "sources.json").read_text())
STYLES = {
    "tabler": ("tabler", "{}"),
    "feather": ("feather", "{}"),
    "hero": ("heroicons", "{}"),
    "hero-mini": ("heroicons", "{}-20-solid"),
    "ion-line": ("ion", "{}-outline"),
    "ion": ("ion", "{}"),
    "ion-sharp": ("ion", "{}-sharp"),
    "fluent": ("fluent", "{}-24-regular"),
    "fluent-fill": ("fluent", "{}-24-filled"),
    "material-round": ("ic", "round-{}"),
    "material-duo": ("ic", "twotone-{}"),
    "symbols": ("material-symbols", "{}-outline"),
    "symbols-sharp": ("material-symbols", "{}-sharp"),
    "mdi": ("mdi", "{}"),
    "awesome": ("fa6-solid", "{}"),
}
FAMILIES = ["tabler", "feather", "heroicons", "ion", "fluent", "ic", "mdi", "fa6-solid"]
ALIASES = {"CheckCircle2": "CircleCheck", "Home": "House"}
for alias in ["Check", "ChevronDown", "ChevronRight", "ChevronUp", "Circle", "X"]:
    ALIASES[alias + "Icon"] = alias
SAMPLES = ("House", "Waypoints", "FileSliders", "Settings2", "LayoutGrid", "GitBranch", "FileText", "Activity")
ATTRS = {
    "d", "x", "y", "width", "height", "x1", "x2", "y1", "y2", "cx", "cy",
    "r", "rx", "ry", "points", "pathLength", "opacity", "fill", "fill-rule",
    "fill-opacity", "clip-rule", "stroke", "stroke-width", "stroke-linecap",
    "stroke-linejoin", "stroke-miterlimit", "stroke-opacity", "transform",
}


def read_source(family, cache):
    spec = SOURCES[family]
    path = cache / (family + ".json") if cache else None
    if path and path.exists():
        data = path.read_bytes()
    else:
        url = f"https://registry.npmjs.org/@iconify-json/{family}/-/{family}-{spec['version']}.tgz"
        with urlopen(url, timeout=60) as response:
            payload = response.read()
        actual = base64.b64encode(hashlib.sha512(payload).digest()).decode()
        if "sha512-" + actual != spec["integrity"]:
            raise ValueError(f"{family} archive hash mismatch")
        with tarfile.open(fileobj=io.BytesIO(payload), mode="r:gz") as tgz:
            data = tgz.extractfile("package/icons.json").read()
        if path:
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_bytes(data)
    if hashlib.sha256(data).hexdigest() != spec["sha256"]:
        raise ValueError(f"{family} source hash mismatch")
    return json.loads(data)


def geometry(node):
    if node.tag not in {"g", "circle", "path", "rect", "ellipse", "line", "polyline", "polygon"}:
        raise ValueError(node.tag)
    props = {}
    for attr, value in node.attrib.items():
        if attr not in ATTRS or re.search(r"url|:|[<>]", value, re.I):
            raise ValueError((attr, value))
        props[re.sub("-([a-z])", lambda m: m[1].upper(), attr)] = value
    return [node.tag, props, *map(geometry, node)]


def icon(data, family, style, source, name):
    if family == "material-symbols":
        # Original Material Icons names differ from today's Material Symbols.
        source = {
            "ChevronDown": "keyboard-arrow-down",
            "ChevronUp": "keyboard-arrow-up",
            "Smartphone": source.replace("smartphone", "mobile-2"),
            "Sparkles": "wand-stars-outline" if style == "symbols" else "wand-stars",
        }.get(name, source)
    transforms = []
    if source in data.get("aliases", {}):
        alias = data["aliases"][source]
        if alias.keys() != {"parent"}:
            raise ValueError((source, alias))
        source = alias["parent"]
    item = data["icons"][source]
    if any(item.get(key) for key in ("hFlip", "vFlip", "rotate", "left", "top", "hidden")):
        raise ValueError((source, "unexpected transform"))
    width, height = (item.get(k, data.get(k, 16)) for k in ("width", "height"))
    svg = ET.fromstring("<svg>" + item["body"] + "</svg>")
    if style == "ion" and name == "Smartphone":
        # This one glyph references the same local path twice. Inline it once.
        path = svg.find("defs/path")
        reference = "#" + path.attrib.pop("id")
        if not all(node.attrib == {"href":reference} for node in svg.findall("use")):
            raise ValueError("unexpected local reference")
        svg = [path, *svg.findall("path")]
    nodes = list(map(geometry, svg))
    if style == "feather" and name == "ChevronsUpDown":
        # Separate the two official outline chevrons to fit the same view box.
        nodes = []
        for direction, offset in [("up", -4), ("down", 4)]:
            shape = data["icons"]["chevron-" + direction]["body"]
            children = map(geometry, ET.fromstring("<svg>" + shape + "</svg>"))
            nodes.append(["g", {"transform":f"translate(0 {offset})"}, *children])
    if family == "fa6-solid":
        rotation = {"ArrowDownLeft":45, "ArrowUpRight":45, "ArrowDownUp":90, "ArrowUpDown":90}.get(name)
        if rotation:
            transforms.append(f"rotate({rotation} {width/2:g} {height/2:g})")
    if family == "fluent" and name == "ArrowDownUp":
        transforms.append(f"rotate(90 {width/2:g} {height/2:g})")
    if family == "feather" and name in ["ArrowDownUp", "ArrowUpDown"]:
        transforms.append("rotate(90 12 12)")
    if name == "PinOff" and family in {"heroicons","feather","ion","ic","material-symbols"}:
        nodes.append(["line", {"x1":width*.1,"y1":height*.1,"x2":width*.9,"y2":height*.9,
                               "stroke":"currentColor","strokeWidth":width*.085,"strokeLinecap":"round"}])
    if transforms:
        nodes = [["g", {"transform":" ".join(transforms)}, *nodes]]
    if not nodes:
        raise ValueError(name)
    return [width, height, *nodes]


def save(path, data):
    # One glyph per line keeps generated diffs reviewable.
    rows = (json.dumps(k) + ":" + json.dumps(v, separators=(",", ":")) for k,v in data.items())
    path.write_text("{\n" + ",\n".join(rows) + "\n}\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path)
    args = parser.parse_args()
    names = {}
    for row in (HERE / "semantics.txt").read_text().splitlines():
        if not row or row.startswith("#"):
            continue
        name, *items = row.split()
        if name in names or len(items) != len(FAMILIES) or not re.fullmatch("[A-Za-z0-9]+", name):
            raise ValueError(row)
        names[name] = dict(zip(FAMILIES, items))
    directory = OUT / "packs"
    directory.mkdir(parents=True, exist_ok=True)
    previews = {}
    for family in SOURCES:
        key = "ic" if family == "material-symbols" else family
        data = read_source(family, args.cache)
        for style, (source, template) in STYLES.items():
            if family != source:
                continue
            pack = {name:icon(data, family, style, template.format(row[key]), name)
                    for name, row in names.items()}
            save(directory / (style + ".json"), pack)
            previews[style] = {k:pack[k] for k in SAMPLES}
    save(OUT / "previews.json", previews)
    with (OUT / "index.ts").open("w") as f:
        print('// Generated by scripts/icons/build.py. See THIRD_PARTY_NOTICES.txt.', file=f)
        print('import * as line from "lucide-react"', file=f)
        print('import { themed } from "./render"', file=f)
        print('export type { LucideIcon, LucideProps } from "lucide-react"', file=f)
        for name in names:
            print(f'export const {name} = themed("{name}", line.{name})', file=f)
        for alias, name in ALIASES.items():
            print(f'export const {alias} = {name}', file=f)
    print(f"{len(previews)} styles, {len(names)} symbols and {len(ALIASES)} aliases")


if __name__ == "__main__":
    main()
