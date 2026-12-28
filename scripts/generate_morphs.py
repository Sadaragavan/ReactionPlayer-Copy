#!/usr/bin/env python3
"""Generate prerendered Manim symbol-to-text morph data for TopBar controls.

Reads exact Lucide icon geometry from node_modules/@lucide/svelte and the bundled
Archivo variable font from src/assets/fonts/archivo-latin-wdth.woff2, matches
icon subpaths to text glyphs left-to-right, runs Manim's Transform alignment
between each pair, and writes compact vector morph data to
src/lib/assets/topbarMorphs.json (rendered in <svg> with currentColor).

Run with:
  .venv-manim/bin/python scripts/generate_morphs.py
"""
from __future__ import annotations

import argparse
import json
import math
import re
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

import cairo
import manim as m
import manimpango
import numpy as np
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "node_modules/@lucide/svelte/dist/icons"
FONT_WOFF2 = ROOT / "src/assets/fonts/archivo-latin-wdth.woff2"
OUT_JSON = ROOT / "src/lib/assets/topbarMorphs.json"

# (morph_id, lucide_icon_file_stem, label_text)
SPECS: list[tuple[str, str, str]] = [
    ("lock-closed", "lock", "Locked"),
    ("lock-open", "lock-open", "Unlocked"),
    ("layers", "panel-right", "Layers"),
    ("save", "save", "Save"),
    ("save-ok", "check", "Save"),
    ("save-failed", "triangle-exclamation-point", "Save"),
    ("onTop", "pin", "On top"),
    ("onTop-active", "pin-off", "On top"),
    ("shortcuts", "keyboard", "Shortcuts"),
    ("theater", "rectangle-horizontal", "Theater"),
    ("fullscreen", "maximize", "Fullscreen"),
    ("fullscreen-exit", "minimize", "Fullscreen"),
]

# Design dimensions in CSS pixels (matching IconButton md in TopBar).
ICON_VIEWBOX = 24.0
ICON_PX = 18.0
ICON_STROKE_PX = 1.75 * ICON_PX / ICON_VIEWBOX  # 1.3125 px
TEXT_EM_PX = 12.5
BUTTON_H_PX = 40.0
REST_SLOT_PX = 48.0
LIFT_PX = 2.0  # upward lift arc during morph (0 at both endpoints)
PRECISION = 1  # 0.1 px precision is sub-pixel sharp and keeps payload compact


def prepare_archivo_font(tmp_dir: Path) -> str:
    """Decompress and instantiate bundled Archivo woff2 at weight 400, width 100."""
    font = TTFont(str(FONT_WOFF2))
    inst = instantiateVariableFont(font, {"wght": 400, "wdth": 100}, inplace=False)
    unique_family = "ArchivoMorph"
    for record in inst["name"].names:
        if record.nameID in (1, 4, 6, 16):
            record.string = unique_family
    ttf_path = tmp_dir / "archivo_morph.ttf"
    inst.flavor = None
    inst.save(str(ttf_path))
    if not manimpango.register_font(str(ttf_path)):
        raise RuntimeError("Failed to register bundled Archivo font with manimpango")
    return unique_family


def measure_font_scale(family: str) -> float:
    """Compute Manim units-to-px scale from Archivo's cap height so text matches 12.5px."""
    probe = m.Text("H", font=family, font_size=96.0)
    font = TTFont(str(FONT_WOFF2))
    cap_ratio = font["OS/2"].sCapHeight / font["head"].unitsPerEm
    return (TEXT_EM_PX * cap_ratio) / probe.height


def collect_leaves(mob: m.VMobject) -> list[m.VMobject]:
    """Flatten to leaf VMobjects that carry Bezier control points."""
    leaves: list[m.VMobject] = []
    if mob.has_points():
        leaves.append(mob)
    for sub in mob.submobjects:
        if isinstance(sub, m.VMobject):
            leaves.extend(collect_leaves(sub))
    return leaves


def fmt_num(v: float) -> str:
    if abs(v) < 0.05:
        return "0"
    s = f"{v:.{PRECISION}f}"
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return "0" if s == "-0" else s


def points_to_svg_d(mob: m.VMobject) -> str:
    """Serialize a Manim VMobject's cubic Bezier subpaths to SVG path data (y flipped to SVG)."""
    parts: list[str] = []
    for subpath in mob.get_subpaths():
        if len(subpath) < 4:
            continue
        x0, y0 = float(subpath[0][0]), float(-subpath[0][1])
        segs = [f"M{fmt_num(x0)} {fmt_num(y0)}"]
        closed = np.linalg.norm(subpath[0][:2] - subpath[-1][:2]) < 1e-3
        for i in range(0, len(subpath) - 3, 4):
            h0, h1, a1 = subpath[i + 1], subpath[i + 2], subpath[i + 3]
            segs.append(
                f"C{fmt_num(float(h0[0]))} {fmt_num(float(-h0[1]))} "
                f"{fmt_num(float(h1[0]))} {fmt_num(float(-h1[1]))} "
                f"{fmt_num(float(a1[0]))} {fmt_num(float(-a1[1]))}"
            )
        if closed:
            segs.append("Z")
        parts.append("".join(segs))
    return "".join(parts)


def load_icon_centered_px(icon_stem: str, tmp_dir: Path) -> list[m.VMobject]:
    """Load a Lucide icon with a 24x24 viewBox reference so optical alignment matches Lucide."""
    svg_path = tmp_dir / f"{icon_stem}.svg"
    src = (ICONS_DIR / f"{icon_stem}.svelte").read_text(encoding="utf-8")
    match = re.search(r"export const __iconData = (\{.*?\});", src, re.S)
    if not match:
        raise RuntimeError(f"Could not find __iconData in {icon_stem}.svelte")
    data = json.loads(match.group(1))
    svg = ET.Element(
        "svg",
        {
            "xmlns": "http://www.w3.org/2000/svg",
            "width": str(ICON_VIEWBOX),
            "height": str(ICON_VIEWBOX),
            "viewBox": f"0 0 {ICON_VIEWBOX:g} {ICON_VIEWBOX:g}",
            "fill": "none",
            "stroke": "#FFFFFF",
            "stroke-width": "1.75",
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
        },
    )
    ET.SubElement(
        svg,
        "rect",
        {"x": "0", "y": "0", "width": str(ICON_VIEWBOX), "height": str(ICON_VIEWBOX), "stroke": "none"},
    )
    for tag, attrs in data["node"]:
        ET.SubElement(svg, tag, {k: str(v) for k, v in attrs.items()})
    ET.ElementTree(svg).write(svg_path, encoding="unicode")

    mob = m.SVGMobject(str(svg_path), height=ICON_PX, should_center=True)
    ref_center = mob.submobjects[0].get_center().copy()
    leaves = [leaf for sub in mob.submobjects[1:] for leaf in collect_leaves(sub)]
    for leaf in leaves:
        leaf.shift(-ref_center)
        leaf.set_fill(opacity=0.0)
        leaf.set_stroke(color=m.WHITE, width=ICON_STROKE_PX, opacity=1.0)
    return leaves


def build_text_leaves(label: str, family: str, text_scale: float) -> tuple[list[m.VMobject], float]:
    """Create the exact Archivo label centered at (0, 0) in CSS px coordinates."""
    txt = m.Text(label, font=family, font_size=96.0, fill_opacity=1.0, stroke_width=0.0)
    txt.scale(text_scale)
    center = txt.get_center().copy()
    txt.shift(-center)
    width = float(txt.width)
    leaves = collect_leaves(txt)
    for leaf in leaves:
        leaf.set_fill(color=m.WHITE, opacity=1.0)
        leaf.set_stroke(color=m.WHITE, width=0.0, opacity=0.0)
    return leaves, width


def slice_subpath_contiguous(subpath_pts: np.ndarray, count: int) -> list[m.VMobject]:
    """Split one contiguous Manim subpath into `count` strictly contiguous curve slices."""
    curves = [subpath_pts[i : i + 4].copy() for i in range(0, len(subpath_pts) - 3, 4)]
    if not curves:
        return []

    def arc_len(c: np.ndarray) -> float:
        # Fast polyline approximation of cubic Bezier arc length.
        ts = np.linspace(0.0, 1.0, 9)
        u = 1.0 - ts
        pts = (
            (u**3)[:, None] * c[0]
            + (3 * u**2 * ts)[:, None] * c[1]
            + (3 * u * ts**2)[:, None] * c[2]
            + (ts**3)[:, None] * c[3]
        )
        return float(np.sum(np.linalg.norm(np.diff(pts, axis=0), axis=1)))

    def split_cubic(c: np.ndarray, t: float) -> tuple[np.ndarray, np.ndarray]:
        p0, p1, p2, p3 = c[0], c[1], c[2], c[3]
        p01 = p0 + (p1 - p0) * t
        p12 = p1 + (p2 - p1) * t
        p23 = p2 + (p3 - p2) * t
        p012 = p01 + (p12 - p01) * t
        p123 = p12 + (p23 - p12) * t
        mid = p012 + (p123 - p012) * t
        return np.array([p0, p01, p012, mid]), np.array([mid, p123, p23, p3])

    if count <= 1:
        mob = m.VMobject()
        mob.set_points(np.vstack(curves))
        return [mob]

    lengths = [arc_len(c) for c in curves]
    total = sum(lengths)
    if total < 1e-6:
        mob = m.VMobject()
        mob.set_points(np.vstack(curves))
        return [mob.copy() for _ in range(count)]

    # Split the single contiguous curve list at exact arc-length fractions 1/count .. (count-1)/count.
    targets = [total * i / count for i in range(1, count)]
    slices: list[list[np.ndarray]] = []
    current: list[np.ndarray] = []
    acc = 0.0
    t_idx = 0
    for c, clen in zip(curves, lengths):
        rem = c
        rem_len = clen
        while t_idx < len(targets) and acc + rem_len >= targets[t_idx] and rem_len > 1e-6:
            frac = max(1e-3, min(1.0 - 1e-3, (targets[t_idx] - acc) / rem_len))
            left, right = split_cubic(rem, frac)
            current.append(left)
            slices.append(current)
            current = []
            rem = right
            rem_len = max(0.0, (acc + rem_len) - targets[t_idx])
            acc = targets[t_idx]
            t_idx += 1
        current.append(rem)
        acc += rem_len
    if current:
        slices.append(current)
    while len(slices) < count:
        slices.append(slices[-1])
    while len(slices) > count:
        last = slices.pop()
        slices[-1].extend(last)

    out: list[m.VMobject] = []
    for sl in slices:
        mob = m.VMobject()
        mob.set_points(np.vstack(sl))
        mob.set_fill(opacity=0.0)
        mob.set_stroke(color=m.WHITE, width=ICON_STROKE_PX, opacity=1.0)
        out.append(mob)
    return out


def match_icon_to_glyphs(icon_leaves: list[m.VMobject], glyphs: list[m.VMobject]) -> list[tuple[m.VMobject, m.VMobject]]:
    """Pair contiguous icon slices with left-to-right glyphs without jumping across gaps."""
    subpaths: list[tuple[float, float, np.ndarray]] = []
    for leaf in icon_leaves:
        for sp in leaf.get_subpaths():
            if len(sp) < 4:
                continue
            cx = float(np.mean(sp[:, 0]))
            span = float(np.sum(np.linalg.norm(np.diff(sp[::4, :2], axis=0), axis=1))) + 0.5
            subpaths.append((cx, span, sp))
    subpaths.sort(key=lambda item: item[0])

    n_sub = len(subpaths)
    n_glyph = len(glyphs)
    pairs: list[tuple[m.VMobject, m.VMobject]] = []

    if n_sub <= n_glyph:
        # Allocate at least 1 glyph per subpath, distributing extras left-to-right by order/span.
        counts = [1] * n_sub
        remaining = n_glyph - n_sub
        while remaining > 0:
            best = max(range(n_sub), key=lambda i: subpaths[i][1] / counts[i])
            counts[best] += 1
            remaining -= 1
        g_cursor = 0
        for (_, _, sp), cnt in zip(subpaths, counts):
            assigned_glyphs = glyphs[g_cursor : g_cursor + cnt]
            g_cursor += cnt
            chunks = slice_subpath_contiguous(sp, cnt)
            chunks.sort(key=lambda c: float(c.get_center()[0]))
            for chunk, glyph in zip(chunks, assigned_glyphs):
                pairs.append((chunk, glyph))
    else:
        # More icon shapes than glyphs (e.g. keyboard dots -> Shortcuts): assign each icon subpath
        # to its proportional left-to-right glyph so every icon stroke still morphs cleanly.
        for idx, (_, _, sp) in enumerate(subpaths):
            g_idx = min(n_glyph - 1, (idx * n_glyph) // n_sub)
            mob = m.VMobject()
            mob.set_points(sp.copy())
            mob.set_fill(opacity=0.0)
            mob.set_stroke(color=m.WHITE, width=ICON_STROKE_PX, opacity=1.0)
            pairs.append((mob, glyphs[g_idx]))
    return pairs


def serialize_aligned_pair(start_mob: m.VMobject, end_mob: m.VMobject) -> tuple[list[list], list[list]]:
    """Serialize aligned Manim VMobjects sharing exact curve boundaries from the target glyph."""
    s_pts = start_mob.points
    e_pts = end_mob.points
    if len(s_pts) != len(e_pts):
        raise RuntimeError(f"Aligned points length mismatch: {len(s_pts)} vs {len(e_pts)}")

    # Walk end_mob's subpath breaks so each target contour stays intact (preserving glyph holes).
    end_subpaths = end_mob.get_subpaths()
    s_out: list[list] = []
    e_out: list[list] = []
    cursor = 0
    for ep in end_subpaths:
        n = len(ep)
        sp = s_pts[cursor : cursor + n]
        cursor += n
        if n < 4:
            continue
        closed = 1 if np.linalg.norm(ep[0][:2] - ep[-1][:2]) < 1e-3 else 0
        s_vals: list[float] = [closed, round(float(sp[0][0]), PRECISION), round(float(-sp[0][1]), PRECISION)]
        e_vals: list[float] = [closed, round(float(ep[0][0]), PRECISION), round(float(-ep[0][1]), PRECISION)]
        for i in range(0, n - 3, 4):
            for arr, vals in ((sp, s_vals), (ep, e_vals)):
                h0, h1, a1 = arr[i + 1], arr[i + 2], arr[i + 3]
                vals.extend(
                    [
                        round(float(h0[0]), PRECISION),
                        round(float(-h0[1]), PRECISION),
                        round(float(h1[0]), PRECISION),
                        round(float(-h1[1]), PRECISION),
                        round(float(a1[0]), PRECISION),
                        round(float(-a1[1]), PRECISION),
                    ]
                )
        s_out.append(s_vals)
        e_out.append(e_vals)
    return s_out, e_out


def align_pair_with_manim(start_mob: m.VMobject, end_mob: m.VMobject) -> tuple[list[list], list[list]]:
    """Run Manim's Transform alignment on one matched (icon_chunk, glyph) pair and export endpoints."""
    working = start_mob.copy()
    anim = m.Transform(working, end_mob.copy(), rate_func=m.linear)
    anim.begin()
    s_data, e_data = serialize_aligned_pair(anim.starting_mobject, anim.target_copy)
    anim.finish()
    return s_data, e_data


def generate_morph(
    morph_id: str,
    icon_stem: str,
    label: str,
    family: str,
    text_scale: float,
    tmp_dir: Path,
) -> dict:
    icon_leaves = load_icon_centered_px(icon_stem, tmp_dir)
    text_leaves, text_w = build_text_leaves(label, family, text_scale)

    # Sort glyphs strictly left-to-right and pair each with a contiguous icon slice.
    text_leaves.sort(key=lambda g: float(g.get_center()[0]))
    matched = match_icon_to_glyphs(icon_leaves, text_leaves)

    pairs: list[dict] = []
    for icon_chunk, glyph in matched:
        s_data, e_data = align_pair_with_manim(icon_chunk, glyph)
        pairs.append({"s": s_data, "e": e_data})

    # Compact exact endpoints (zero redundant subdivision) for resting icon (t=0) and final text (t=1).
    rest_paths = [d for leaf in icon_leaves if (d := points_to_svg_d(leaf))]
    done_paths = [d for leaf in text_leaves if (d := points_to_svg_d(leaf))]
    svg_w = math.ceil(max(ICON_PX, text_w) + 8.0)

    return {
        "id": morph_id,
        "label": label,
        "textW": round(text_w, 1),
        "svgW": svg_w,
        "svgH": BUTTON_H_PX,
        "rest": rest_paths,
        "done": done_paths,
        "pairs": pairs,
    }


def morph_style(t: float) -> tuple[float, float, float]:
    """Stroke-to-fill handoff shared between preview and runtime (bright, crisp mid-morph)."""
    if t <= 0.0:
        return 0.0, 1.0, ICON_STROKE_PX
    if t >= 1.0:
        return 1.0, 0.0, 0.0
    uf = max(0.0, min(1.0, (t - 0.25) / 0.45))
    fo = uf * uf * (3.0 - 2.0 * uf)
    us = max(0.0, min(1.0, (t - 0.35) / 0.45))
    so = 1.0 - (us * us * (3.0 - 2.0 * us))
    sw = ICON_STROKE_PX * (1.0 - 0.8 * fo)
    return fo, so, sw


def render_preview(morphs: list[dict], out_png: Path) -> None:
    """Render a crisp contact sheet PNG by interpolating the exact exported JSON data in Cairo."""
    samples = [0.0, 0.17, 0.33, 0.50, 0.67, 0.83, 1.0]
    scale = 2.5
    cell_w = 104
    cell_h = 46
    label_w = 115
    width = int((label_w + len(samples) * cell_w) * scale)
    height = int((28 + len(morphs) * cell_h) * scale)

    surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, width, height)
    ctx = cairo.Context(surface)
    ctx.scale(scale, scale)

    ctx.set_source_rgb(0.0, 0.0, 0.0)
    ctx.paint()
    ctx.select_font_face("Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_NORMAL)
    ctx.set_font_size(10)

    for col, t in enumerate(samples):
        ctx.set_source_rgba(0.65, 0.65, 0.65, 1.0)
        ctx.move_to(label_w + col * cell_w + cell_w / 2 - 12, 18)
        ctx.show_text(f"{t:.2f}")

    def draw_svg_d(d: str) -> None:
        tokens = re.findall(r"[MCZ]|-?\d+(?:\.\d+)?", d)
        i = 0
        cmd = ""
        while i < len(tokens):
            tok = tokens[i]
            if tok in ("M", "C", "Z"):
                cmd = tok
                i += 1
                if cmd == "Z":
                    ctx.close_path()
                continue
            if cmd == "M":
                ctx.move_to(float(tokens[i]), float(tokens[i + 1]))
                i += 2
            elif cmd == "C":
                ctx.curve_to(
                    float(tokens[i]),
                    float(tokens[i + 1]),
                    float(tokens[i + 2]),
                    float(tokens[i + 3]),
                    float(tokens[i + 4]),
                    float(tokens[i + 5]),
                )
                i += 6

    for row, morph in enumerate(morphs):
        y_top = 28 + row * cell_h
        ctx.set_source_rgba(0.85, 0.85, 0.85, 1.0)
        ctx.move_to(8, y_top + cell_h / 2 + 4)
        ctx.show_text(morph["id"])

        for col, t in enumerate(samples):
            x_center = label_w + col * cell_w + cell_w / 2
            y_center = y_top + cell_h / 2
            btn_w = REST_SLOT_PX + (morph["textW"] - REST_SLOT_PX) * t
            lift_y = -LIFT_PX * math.sin(math.pi * t)

            ctx.save()
            ctx.set_source_rgba(1.0, 1.0, 1.0, 0.14)
            ctx.set_line_width(0.6)
            ctx.rectangle(x_center - btn_w / 2, y_center - 20, btn_w, 40)
            ctx.stroke()

            ctx.translate(x_center, y_center + lift_y)
            ctx.set_fill_rule(cairo.FILL_RULE_EVEN_ODD)
            ctx.set_line_cap(cairo.LINE_CAP_ROUND)
            ctx.set_line_join(cairo.LINE_JOIN_ROUND)

            fo, so, sw = morph_style(t)
            if t <= 0.0:
                ctx.set_source_rgba(1.0, 1.0, 1.0, 1.0)
                ctx.set_line_width(ICON_STROKE_PX)
                for d in morph["rest"]:
                    ctx.new_path()
                    draw_svg_d(d)
                    ctx.stroke()
            elif t >= 1.0:
                ctx.set_source_rgba(1.0, 1.0, 1.0, 1.0)
                for d in morph["done"]:
                    ctx.new_path()
                    draw_svg_d(d)
                    ctx.fill()
            else:
                for pair in morph["pairs"]:
                    ctx.new_path()
                    for sa, ea in zip(pair["s"], pair["e"]):
                        closed = sa[0] == 1 and ea[0] == 1
                        x0 = sa[1] + (ea[1] - sa[1]) * t
                        y0 = sa[2] + (ea[2] - sa[2]) * t
                        ctx.move_to(x0, y0)
                        for j in range(3, len(sa), 6):
                            hx0 = sa[j] + (ea[j] - sa[j]) * t
                            hy0 = sa[j + 1] + (ea[j + 1] - sa[j + 1]) * t
                            hx1 = sa[j + 2] + (ea[j + 2] - sa[j + 2]) * t
                            hy1 = sa[j + 3] + (ea[j + 3] - sa[j + 3]) * t
                            ax = sa[j + 4] + (ea[j + 4] - sa[j + 4]) * t
                            ay = sa[j + 5] + (ea[j + 5] - sa[j + 5]) * t
                            ctx.curve_to(hx0, hy0, hx1, hy1, ax, ay)
                        if closed and t >= 0.35:
                            ctx.close_path()
                    if fo > 0:
                        ctx.set_source_rgba(1.0, 1.0, 1.0, fo)
                        ctx.fill_preserve()
                    if so > 0 and sw > 0:
                        ctx.set_source_rgba(1.0, 1.0, 1.0, so)
                        ctx.set_line_width(sw)
                        ctx.stroke()
            ctx.restore()

    out_png.parent.mkdir(parents=True, exist_ok=True)
    surface.write_to_png(str(out_png))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--preview", type=Path, default=None, help="Optional PNG contact sheet output path")
    args = parser.parse_args()

    m.config.verbosity = "ERROR"

    with tempfile.TemporaryDirectory(prefix="rp-manim-") as td:
        tmp_dir = Path(td)
        # Keep Manim's media cache (e.g. SVG glyph rasters) inside the temp dir
        # so re-runs never recreate media/texts/ in the repo.
        m.config.media_dir = str(tmp_dir)
        family = prepare_archivo_font(tmp_dir)
        text_scale = measure_font_scale(family)
        morphs = [generate_morph(mid, icon, label, family, text_scale, tmp_dir) for mid, icon, label in SPECS]

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "restW": REST_SLOT_PX,
        "svgH": BUTTON_H_PX,
        "iconStroke": ICON_STROKE_PX,
        "liftPx": LIFT_PX,
        "morphs": {entry["id"]: entry for entry in morphs},
    }
    OUT_JSON.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    size_kb = OUT_JSON.stat().st_size / 1024
    print(f"Wrote {OUT_JSON.relative_to(ROOT)} ({size_kb:.1f} KiB, {len(morphs)} morphs)")
    if args.preview:
        render_preview(morphs, args.preview)
        print(f"Wrote preview {args.preview}")


if __name__ == "__main__":
    main()
