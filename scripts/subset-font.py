"""Regenerate a bundled WOFF2 face and its tiny picker preview from a licensed source."""

import argparse
from pathlib import Path
import re

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont


SRC = Path(__file__).resolve().parents[1] / "src"
SAMPLE = set(map(ord, "山海云风光字示例 Aa0123456789"))


def interface_chars():
    extra = (
        "·—…→←↗↖↑↓✕×✓●◀▶©®℅℃∞²³°±αβγ￥€£⏱•–"
        "清華臺灣香港澳門新加坡馬來西亞韓國聖何塞洛杉磯東京節點請求連線網絡日誌設置軟體系統預設時間資訊檔案賬號"
    )
    chars = SAMPLE | set(map(ord, extra))
    for start, end in [(32, 127), (160, 256), (0x2000, 0x206F), (0x3000, 0x3040), (0xFF01, 0xFF60)]:
        chars.update(range(start, end))
    # GB 2312 levels 1 and 2 plus any additional Han characters used in the app.
    for lead in range(0xB0, 0xF8):
        for trail in range(0xA1, 0xFF):
            chars.update(map(ord, bytes([lead, trail]).decode("gb2312", errors="ignore")))
    for path in SRC.rglob("*"):
        if path.suffix in {".ts", ".tsx", ".jsx"}:
            chars.update(ord(c) for c in path.read_text(encoding="utf-8") if 0x4E00 <= ord(c) <= 0x9FFF)
    return chars


def build(source, output, key, chars):
    font = TTFont(source, recalcTimestamp=False)
    options = subset.Options()
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 13, 14]
    options.hinting = False
    options.layout_features = ["kern", "locl", "mark", "mkmk", "tnum"]
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=chars)
    subsetter.subset(font)
    if "fvar" in font:
        instantiateVariableFont(font, {"wght": 400}, inplace=True)

    # Preserve copyright, license and designer records, and rename both derivatives.
    family = "Lscla " + key.capitalize()
    postscript = family.replace(" ", "") + "-Regular"
    names = font["name"]
    names.names = [r for r in names.names if r.nameID in (0, 5, 7, 8, 9, 13, 14)]
    for index, value in [(1, family), (2, "Regular"), (3, postscript + ";Lscla"),
                         (4, family + " Regular"), (6, postscript)]:
        names.setName(value, index, 3, 1, 0x409)
    if "CFF " in font:
        cff = font["CFF "].cff
        cff.fontNames = [postscript]
        cff.topDictIndex[0].FamilyName = family
        cff.topDictIndex[0].FullName = family + " Regular"
    font.flavor = "woff2"
    font.save(output / (key + ".woff2"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("key", help="typeface key in src/theme/fonts.ts")
    parser.add_argument("source", type=Path, help="regular TTF or OTF source")
    parser.add_argument("--output", type=Path, default=SRC / "assets" / "fonts")
    args = parser.parse_args()
    if not re.fullmatch("[a-z]+", args.key) or args.key == "system":
        parser.error("expected a lowercase embedded typeface key")
    args.output.mkdir(parents=True, exist_ok=True)
    build(args.source, args.output, args.key + "-sample", SAMPLE)
    build(args.source, args.output, args.key, interface_chars())
