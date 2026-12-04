#!/usr/bin/env python3
"""Build standalone Porchlight design prototypes.

Reads design/prototypes/*.src.html, inlines the stylesheets referenced with
data-inline, expands {{ring:...}}, {{match:...}}, {{icon:...}}, {{room:...}},
{{logo}}, {{arc}}, {{t:key}}, {{ta:key}} and {{i18n_data}} macros, fills empty
elements that carry data-i18n="key" with the English string, and writes
self-contained files to design/dist/.

Translations live in design/i18n/<locale>.json. The build fails if a key used
in a prototype is missing, or if the locale files do not have identical keys.

Usage: python3 design/scripts/build_preview.py
"""
from __future__ import annotations

import html as htmllib
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "prototypes"
DIST = ROOT / "dist"
I18N = ROOT / "i18n"
LOCALES = ("en", "tr")
DEFAULT_LOCALE = "en"


def load_messages() -> dict[str, dict[str, str]]:
    messages = {loc: json.loads((I18N / f"{loc}.json").read_text()) for loc in LOCALES}
    base = set(messages[DEFAULT_LOCALE])
    for loc in LOCALES:
        keys = set(messages[loc])
        missing, extra = base - keys, keys - base
        if missing or extra:
            sys.exit(f"i18n: {loc}.json key mismatch. missing={sorted(missing)} extra={sorted(extra)}")
    return messages


MESSAGES = load_messages()
USED_KEYS: set[str] = set()


def msg(key: str) -> str:
    if key not in MESSAGES[DEFAULT_LOCALE]:
        sys.exit(f"i18n: unknown key '{key}'")
    USED_KEYS.add(key)
    return MESSAGES[DEFAULT_LOCALE][key]

# ---------------------------------------------------------------- ring
BANDS = {
    "4": ("Strong match", 4),
    "3": ("Good match", 3),
    "2": ("Moderate match", 2),
    "1": ("Limited match", 1),
    "0": ("Not enough information", 0),
}


def _arc(cx: float, cy: float, r: float, a0: float, a1: float) -> str:
    def pt(a: float) -> tuple[float, float]:
        rad = math.radians(a - 90)
        return cx + r * math.cos(rad), cy + r * math.sin(rad)

    x0, y0 = pt(a0)
    x1, y1 = pt(a1)
    large = 1 if (a1 - a0) > 180 else 0
    return f"M{x0:.2f} {y0:.2f} A{r:.2f} {r:.2f} 0 {large} 1 {x1:.2f} {y1:.2f}"


def ring(level: str, size: str = "48") -> str:
    """Four-segment ring. The number of filled segments is the band; no percentage."""
    label, filled = BANDS[level]
    s = int(size)
    stroke = max(4, round(s * 0.12))
    r = s / 2 - stroke / 2 - 1
    gap = 28 if s >= 44 else 32  # degrees between arches; wide enough to count at a glance
    paths = []
    for i in range(4):
        a0 = i * 90 + gap / 2
        a1 = (i + 1) * 90 - gap / 2
        if level == "0":
            cls = "seg-unknown"
        else:
            cls = "seg-on" if i < filled else "seg-off"
        paths.append(
            f'<path class="{cls}" d="{_arc(s / 2, s / 2, r, a0, a1)}" fill="none" '
            f'stroke-width="{stroke}" stroke-linecap="round"/>'
        )
    return (
        f'<svg class="ring" width="{s}" height="{s}" viewBox="0 0 {s} {s}" aria-hidden="true" '
        f'focusable="false">{"".join(paths)}</svg>'
    )


def match(level: str, size: str = "48", sub_key: str = "") -> str:
    """Ring plus a translatable band label and sub-label."""
    band_key = f"band.{level}"
    sub_key = sub_key or f"band.levels.{level}"
    return (
        f'<span class="match">{ring(level, size)}<span class="match-label">'
        f'<strong data-i18n="{band_key}">{msg(band_key)}</strong>'
        f'<small data-i18n="{sub_key}">{msg(sub_key)}</small></span></span>'
    )


# ---------------------------------------------------------------- icons
ICONS = {
    "check": '<path d="M5 12.5l4.2 4.2L19 7" />',
    "shield": '<path d="M12 3l7 3v5.5c0 4.3-3 7.9-7 9.5-4-1.6-7-5.2-7-9.5V6z"/><path d="M8.8 12.2l2.2 2.2 4.3-4.4"/>',
    "info": '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    "alert": '<path d="M12 4l9 16H3z"/><path d="M12 10v4.5M12 17.5v.5"/>',
    "diff": '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
    "question": '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 114.2 1.8c-.9.7-1.8 1.2-1.8 2.6M12 16.8v.4"/>',
    "heart": '<path d="M12 20s-7.5-4.6-7.5-10.1A4.3 4.3 0 0112 7.3a4.3 4.3 0 017.5 2.6C19.5 15.4 12 20 12 20z"/>',
    "clock": '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    "pin": '<path d="M12 21s6.5-6.2 6.5-11a6.5 6.5 0 10-13 0c0 4.8 6.5 11 6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    "x": '<path d="M6 6l12 12M18 6L6 18"/>',
    "mail": '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M4 7l8 6 8-6"/>',
}


def icon(name: str) -> str:
    return (
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
        f"{ICONS[name]}</svg>"
    )


# ---------------------------------------------------------------- room placeholder art
ROOMS = {
    "sun": ("#E9D8C2", "#C98B4A", "#7E9C8E"),
    "sage": ("#D9E4DC", "#6E8F7F", "#C98B4A"),
    "dusk": ("#D7DAE6", "#4E5A82", "#E2A55C"),
}


def room(variant: str) -> str:
    wall, accent, detail = ROOMS[variant]
    key = f"room.{variant}.alt"
    alt = htmllib.escape(msg(key), quote=True)
    return f"""<svg viewBox="0 0 400 300" role="img" aria-label="{alt}" data-i18n-attr="aria-label:{key}" preserveAspectRatio="xMidYMid slice">
<rect width="400" height="300" fill="{wall}"/>
<rect y="210" width="400" height="90" fill="{accent}" opacity=".35"/>
<rect x="232" y="46" width="120" height="118" rx="4" fill="#F7F3EA"/>
<path d="M232 105h120M292 46v118" stroke="{wall}" stroke-width="6"/>
<rect x="232" y="46" width="120" height="118" rx="4" fill="none" stroke="{accent}" stroke-width="5"/>
<rect x="40" y="168" width="170" height="64" rx="10" fill="#FBF8F2"/>
<rect x="40" y="150" width="56" height="34" rx="8" fill="{detail}" opacity=".85"/>
<rect x="40" y="226" width="170" height="14" rx="3" fill="{accent}"/>
<circle cx="330" cy="200" r="16" fill="{detail}"/>
<rect x="326" y="214" width="8" height="40" fill="{accent}"/>
</svg>"""


LOGO = """<svg class="logo-mark" viewBox="6 10 52 48" width="34" height="32" aria-hidden="true" focusable="false">
<circle cx="22" cy="37" r="9.5" fill="#F4A94E"/>
<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
<path d="M14 53V29a18 18 0 0 1 36 0v24" stroke-width="5"/><path d="M8 55h48" stroke-width="5"/>
<path d="M14 30.5c2.5-3 5.5-4 8-3.2V31" stroke-width="2.6"/><path d="M18 31.8h8" stroke-width="2.6"/>
<path d="M18.9 33.6h6.2l-1.2 6.4h-3.8z" stroke-width="2.2"/></g>
<circle cx="22" cy="41.6" r="1.3" fill="currentColor"/>
<path d="M33 54V40.5a6 6 0 0 1 12 0V54z" fill="currentColor"/>
<circle cx="41.6" cy="46.5" r="1.4" fill="var(--color-surface)"/>
</svg>"""

ARC_DIVIDER = """<svg class="arc-divider" viewBox="0 0 1200 28" preserveAspectRatio="none" aria-hidden="true" focusable="false">
<path d="M0 2h1200" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/>
<path d="M60 28C300 4 900 4 1140 28" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/>
</svg>"""


MACRO = re.compile(r"\{\{(\w+)(?::([^}]*))?\}\}")


def expand(text: str) -> str:
    def sub(m: re.Match[str]) -> str:
        name, args = m.group(1), (m.group(2) or "").split(":") if m.group(2) else []
        if name == "ring":
            return ring(*args)
        if name == "match":
            return match(*args)
        if name == "icon":
            return icon(args[0])
        if name == "room":
            return room(args[0])
        if name == "logo":
            return LOGO
        if name == "arc":
            return ARC_DIVIDER
        if name == "t":
            return f'<span data-i18n="{args[0]}">{msg(args[0])}</span>'
        if name == "ta":
            return htmllib.escape(msg(args[0]), quote=True)
        if name == "i18n_data":
            return json.dumps(MESSAGES, ensure_ascii=False).replace("</", "<\\/")
        raise ValueError(f"Unknown macro {name}")

    return MACRO.sub(sub, text)


EMPTY_I18N = re.compile(r'(<(\w+)\b[^>]*\sdata-i18n="([^"]+)"[^>]*>)(</\2>)')
ATTR_I18N = re.compile(r'data-i18n-attr="([^"]+)"')


SCRIPT_BLOCK = re.compile(r"<script>(.*?)</script>", re.S)
SCRIPT_KEY = re.compile(r"""['"]([a-z]\w*(?:\.\w+)+)['"]""")
NAME_KEY = re.compile(r'data-name-key="([^"]+)"')


def fill_i18n(text: str) -> str:
    """Insert the default-locale string into empty elements marked data-i18n,
    and validate keys referenced from inline scripts and data-name-key."""
    for block in SCRIPT_BLOCK.findall(text):
        for key in SCRIPT_KEY.findall(block):
            msg(key)
    for key in NAME_KEY.findall(text):
        msg(key)
    text = EMPTY_I18N.sub(lambda m: m.group(1) + msg(m.group(3)) + m.group(4), text)
    for m in ATTR_I18N.finditer(text):
        for pair in m.group(1).split(";"):
            msg(pair.split(":", 1)[1])
    return text


LINK = re.compile(r'<link rel="stylesheet" href="([^"]+)" data-inline>')


def inline_css(text: str, base: Path) -> str:
    return LINK.sub(lambda m: "<style>\n" + (base / m.group(1)).read_text() + "\n</style>", text)


def main() -> None:
    DIST.mkdir(exist_ok=True)
    for src in sorted(SRC.glob("*.src.html")):
        out = DIST / src.name.replace(".src.html", ".html")
        html = inline_css(fill_i18n(expand(src.read_text())), src.parent)
        leftover = re.findall(r'data-i18n="[^"]+"></', html)
        if leftover:
            sys.exit(f"i18n: unfilled elements remain: {leftover[:3]}")
        out.write_text(html)
        print(f"built {out.relative_to(ROOT.parent)}")
    unused = sorted(set(MESSAGES[DEFAULT_LOCALE]) - USED_KEYS)
    print(f"i18n: {len(USED_KEYS)} keys used, {len(MESSAGES[DEFAULT_LOCALE])} defined"
          + (f", unused: {unused}" if unused else ""))


if __name__ == "__main__":
    main()
