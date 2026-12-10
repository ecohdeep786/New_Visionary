# Local Google Sans Flex semibold

The original local Regular, Medium and Bold faces remain unchanged. The added `GoogleSansFlex-Semibold.ttf` supplies a true 600 weight for public content. Runtime font loading stays entirely on this application's origin.

Source: the official [Google Fonts repository](https://github.com/google/fonts/tree/a0e3dbcdc3a3ecfafff3f071159ae0221628922d/ofl/googlesansflex), pinned to commit `a0e3dbcdc3a3ecfafff3f071159ae0221628922d`, Google Sans Flex version 4.005 `[3fe7d0b9f]`. The existing local files report this same version. Default Regular outlines were compared to the bundled face before creating the new weight.

License: SIL Open Font License 1.1; the accompanying `GoogleSansFlex-OFL.txt` must ship with the font.

Generation used FontTools `varLib.instancer.instantiateVariableFont` with every axis pinned (weight 600; optical size 18; width 100; grade, roundness and slant 0), then `subset.Subsetter` restricted to the existing Regular face's Unicode coverage. Full name metadata was updated through `updateFontNames=True`; name records and licensing metadata were retained. The result is a static face with `OS/2.usWeightClass = 600`, not a synthetic bold or a variable font falsely declared static.

Instance metadata:

```json
{
  "version": "Version 4.005;[3fe7d0b9f]",
  "axes": {
    "opsz": 18.0,
    "wdth": 100.0,
    "wght": 600,
    "GRAD": 0.0,
    "ROND": 0.0,
    "slnt": 0.0
  },
  "sourceCommit": "a0e3dbcdc3a3ecfafff3f071159ae0221628922d",
  "sha256": "8b11adac519d26808d65064cc0f8533740bcc8377905dbd04741c90bb36d3b6c"
}
```

## F-27 WOFF2 deployment conversion (2026-11-06)

All seven faces are now deployed as WOFF2 (`GoogleSans*.woff2`), converted from the
recorded TTF sources with FontTools `ttLib.woff2 compress` (Brotli). Glyph outlines,
name records and licensing metadata are unchanged — the WOFF2 container is a lossless
recompression, so rendering is identical; only the transfer size changes. Measured:
static Google Sans faces 1,903,204/1,906,032/1,905,536 B → 450,188/508,972/480,728 B
(−73–76%); Flex faces 118–129 KB → 31–35 KB (−73–74%). Total shipped font weight
6.2 MB → 1.6 MB. The TTF sources were removed from the deployed `public/fonts/`
directory after conversion (they were copied verbatim into every `dist/`); this
README records the source pin and generation recipe above for regeneration.
`src/styles/tokens.css`, `index.html` preloads and
`scripts/auth-font-handoff-review.mjs` reference the `.woff2` files.

## Latin subsets for the product

The three Google Sans Latin files in `src/assets/fonts/` use the bundled Google
Sans `13.002 [5e3df34c1]` originals. The stylesheet selects the subsets by
Unicode range and uses the full faces for other scripts. Vite gives each subset
a content-hashed URL. The Google Sans copyright and license ship in
`GoogleSans-OFL.txt`. [Google Sans license](https://github.com/google/fonts/blob/1179807583d55291a13604e30b6affd988d08bb4/ofl/googlesans/OFL.txt)

With FontTools 4.62.1 and Brotli 1.2.0, run this from `frontend/` for each
`weight` in `Regular`, `Medium`, and `Bold`.

```sh
pyftsubset "public/fonts/GoogleSans-$weight.woff2" \
  --output-file="src/assets/fonts/GoogleSans-Latin-$weight.woff2" \
  --unicodes='U+0000-024F,U+0300-036F,U+1D00-1EFF,U+2000-206F,U+20A0-20CF,U+2100-214F,U+2190-21FF,U+2212,U+2215,U+25CC,U+FEFF,U+FFFD' \
  --layout-features='*' --name-IDs='*' --name-legacy --name-languages='*' \
  --no-recalc-timestamp --flavor=woff2
```
