#!/usr/bin/env python3
"""
VibeKit Studio — Local Batch Background Remover & Image Tagger CLI
Requires: pip install pillow  (and optionally: pip install rembg onnxruntime)

Usage:
  python scripts/batch_image_clean.py --input ./raw_images --output ./cleaned_images --mode auto
"""

import argparse
import json
import os
from collections import Counter
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    raise SystemExit("Pillow is required: pip install pillow")

try:
    from rembg import remove as rembg_remove
    HAS_REMBG = True
except ImportError:
    HAS_REMBG = False


def extract_palette(img: Image.Image, n_colors: int = 4) -> list[str]:
    small = img.convert("RGB").resize((64, 64))
    quantized = small.quantize(colors=n_colors).convert("RGB")
    counts = Counter(quantized.getdata()).most_common(n_colors)
    return [f"#{r:02x}{g:02x}{b:02x}" for (r, g, b), _ in counts]


def heuristic_remove_bg(img: Image.Image, tolerance: int = 38) -> Image.Image:
    rgba = img.convert("RGBA")
    w, h = rgba.size
    pixels = rgba.load()
    corners = [pixels[0, 0][:3], pixels[w - 1, 0][:3], pixels[0, h - 1][:3], pixels[w - 1, h - 1][:3]]
    bg_r = sum(c[0] for c in corners) / 4
    bg_g = sum(c[1] for c in corners) / 4
    bg_b = sum(c[2] for c in corners) / 4

    for y in range(h):
        for x in range(w):
            r, g, b, a = pixels[x, y]
            dist = ((r - bg_r) ** 2 + (g - bg_g) ** 2 + (b - bg_b) ** 2) ** 0.5
            if dist < tolerance:
                pixels[x, y] = (r, g, b, 0)
            elif dist < tolerance + 18:
                alpha = int(a * (dist - tolerance) / 18)
                pixels[x, y] = (r, g, b, alpha)
    return rgba


def infer_tags(img: Image.Image, name: str) -> list[str]:
    w, h = img.size
    tags = []
    ratio = w / max(h, 1)
    if ratio > 1.25:
        tags.append("landscape")
    elif ratio < 0.8:
        tags.append("portrait")
    else:
        tags.append("square")

    if max(w, h) >= 1600:
        tags.append("high-res")
    elif max(w, h) <= 512:
        tags.append("icon-or-thumb")

    gray = img.convert("L")
    mean_lum = sum(gray.getdata()) / (w * h)
    tags.append("bright" if mean_lum > 155 else "dark" if mean_lum < 90 else "balanced-light")

    lower = name.lower()
    for kw, tag in [("receipt", "receipt"), ("invoice", "document"), ("product", "product"), ("avatar", "avatar"), ("logo", "brand-asset"), ("screen", "screenshot")]:
        if kw in lower:
            tags.append(tag)
    return sorted(set(tags))


def main():
    parser = argparse.ArgumentParser(description="Batch remove backgrounds & tag local images.")
    parser.add_argument("--input", required=True, help="Input directory of images")
    parser.add_argument("--output", required=True, help="Output directory for cleaned PNGs & manifest.json")
    parser.add_argument("--mode", choices=["auto", "rembg", "chroma"], default="auto")
    parser.add_argument("--tolerance", type=int, default=38, help="Color distance threshold for chroma fallback")
    args = parser.parse_args()

    in_dir = Path(args.input)
    out_dir = Path(args.output)
    out_dir.mkdir(parents=True, exist_ok=True)

    exts = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}
    files = [p for p in sorted(in_dir.iterdir()) if p.suffix.lower() in exts]
    if not files:
        print(f"No images found in {in_dir}")
        return

    use_rembg = (args.mode == "rembg") or (args.mode == "auto" and HAS_REMBG)
    print(f"Processing {len(files)} images using {'rembg (U2-Net)' if use_rembg else 'Pillow chroma fallback'}...")

    manifest = []
    for path in files:
        img = Image.open(path)
        palette = extract_palette(img)
        tags = infer_tags(img, path.name)
        cleaned = rembg_remove(img) if use_rembg else heuristic_remove_bg(img, args.tolerance)
        out_path = out_dir / f"{path.stem}_nobg.png"
        cleaned.save(out_path, "PNG")
        manifest.append({
            "source": str(path.name),
            "output": str(out_path.name),
            "width": img.width,
            "height": img.height,
            "palette": palette,
            "tags": tags,
        })
        print(f"  [OK] {path.name} -> {out_path.name} | tags={', '.join(tags)}")

    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"\nDone! Wrote {len(manifest)} cleaned PNGs and {manifest_path}")


if __name__ == "__main__":
    main()
