import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import sharp from 'sharp';

const folder = new URL('../src/assets/workspace-apps/', import.meta.url);
const names = readdirSync(folder).filter(name => name.endsWith('.svg'));

// The Apple-family icons are opaque colored squircles with white two-tone
// glyphs. Compare the white glyph mask at each launcher size: this catches
// blank, clipped or duplicated marks without using hue as a differentiator.
async function glyphMask(name, size) {
  const svg = fileURLToPath(new URL(name, folder));
  const rgba = await sharp(svg).resize(size, size).ensureAlpha().raw().toBuffer();
  const mask = [];
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2], a = rgba[i + 3];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const saturation = max ? (max - min) / max : 0;
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    mask.push(a > 240 && saturation < 0.32 && luminance > 195);
  }
  const last = size - 1;
  const cornerAlpha = [rgba[3], rgba[last * 4 + 3], rgba[(last * size) * 4 + 3], rgba[(size * size - 1) * 4 + 3]];
  return { mask, cornerAlpha };
}

for (const size of [18, 24, 40, 52]) {
  test(`workspace icons keep distinct white glyphs and clean squircle tiles at ${size}px`, async () => {
    const rendered = new Map();
    assert.equal(names.length, 12);
    for (const name of names) {
      const { mask: pixels, cornerAlpha } = await glyphMask(name, size);
      assert.ok(cornerAlpha.every(alpha => alpha < 16), `${name} keeps transparent continuous-squircle corners`);
      const area = pixels.filter(Boolean).length / pixels.length;
      assert.ok(area > 0.08 && area < 0.40, `${name} should have a visible glyph and breathing room`);
      assert.ok(pixels.every((ink, i) => !ink || (i >= size && i < pixels.length - size &&
        i % size > 0 && i % size < size - 1)), `${name} glyph touches the tile edge`);

      for (const [other, previous] of rendered) {
        const differences = pixels.filter((ink, i) => ink !== previous[i]).length;
        // A small tolerance lets minor antialiasing changes stay invisible to the test.
        assert.ok(differences > pixels.length * 0.04, `${name} and ${other} have near-identical marks`);
      }
      rendered.set(name, pixels);
    }
  });
}
