"""Fontes do PDF do nutricionista (src/lib/pdf).

O app usa a Plus Jakarta Sans variável, em WOFF2, que um PDF não aceita. Este script tira dela três
pesos fixos em TrueType, só com os caracteres usados em português, e grava as larguras das letras em
font-metrics.js, para o app montar as páginas sem precisar medir texto no navegador.

Só precisa rodar de novo se a fonte mudar:
    pip install fonttools brotli
    python scripts/pdf-fonts.py
"""

import json
import shutil
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
PACKAGE = ROOT / "node_modules/@fontsource-variable/plus-jakarta-sans"
SOURCE = PACKAGE / "files/plus-jakarta-sans-latin-wght-normal.woff2"
OUT = ROOT / "src/lib/pdf"
WEIGHTS = [500, 700, 800]
# Latim básico e suplementar e a pontuação tipográfica. O que não estiver aqui não é desenhado.
CHARS = [chr(c) for c in (*range(0x20, 0x7F), *range(0xA1, 0x100))] + list("–—‘’“”•…€−")

available = set(TTFont(SOURCE).getBestCmap())
chars = sorted(c for c in CHARS if ord(c) in available)
widths = {}
glyphs = None
for weight in WEIGHTS:
    font = instantiateVariableFont(TTFont(SOURCE), {"wght": weight})
    font.flavor = None
    options = subset.Options()
    options.hinting = False
    options.layout_features = []
    options.name_IDs = [0, 1, 2, 6, 13, 14]
    options.notdef_outline = True
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=[ord(c) for c in chars])
    subsetter.subset(font)
    cmap = font.getBestCmap()
    ids = [font.getGlyphID(cmap[ord(c)]) for c in chars]
    assert glyphs in (None, ids), "os pesos precisam ter os glifos na mesma ordem"
    glyphs = ids
    scale = 1000 / font["head"].unitsPerEm
    widths[weight] = [round(font["hmtx"][cmap[ord(c)]][0] * scale) for c in chars]
    hhea, os2, head = font["hhea"], font["OS/2"], font["head"]
    box = [round(v * scale) for v in (head.xMin, head.yMin, head.xMax, head.yMax)]
    vertical = {
        "ascent": round(hhea.ascent * scale),
        "descent": round(hhea.descent * scale),
        "capHeight": round(os2.sCapHeight * scale),
        "box": box,
    }
    widths[f"{weight}-vertical"] = vertical
    font.save(OUT / f"fonts/jakarta-{weight}.ttf")
shutil.copy(PACKAGE / "LICENSE", OUT / "fonts/OFL.txt")

lines = [
    "// Gerado por scripts/pdf-fonts.py: não edite à mão.",
    "// Caracteres que as fontes do PDF têm, o glifo de cada um e a largura em milésimos do tamanho da letra.",
    f"export const FONT_CHARS = {json.dumps(''.join(chars), ensure_ascii=False)};",
    "// prettier-ignore",
    f"export const FONT_GLYPHS = {json.dumps(glyphs)};",
    "// prettier-ignore",
    "export const FONT_WIDTHS = {",
    *[f"  {w}: {json.dumps(widths[w])}," for w in WEIGHTS],
    "};",
    "// prettier-ignore",
    "export const FONT_METRICS = {",
    *[
        "  {}: {{ ascent: {ascent}, descent: {descent}, capHeight: {capHeight}, box: {box} }},".format(
            w, **widths[f"{w}-vertical"]
        )
        for w in WEIGHTS
    ],
    "};",
]
(OUT / "font-metrics.js").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(len(chars), "caracteres; faltam na fonte:", "".join(c for c in CHARS if c not in chars) or "nenhum")
