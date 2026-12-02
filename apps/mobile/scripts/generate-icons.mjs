// Renders the SAMAY SVG marks in assets/brand into the PNGs referenced by app.config.ts.
// Usage (from apps/mobile): pnpm icons   — requires the `sharp` devDependency.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import sharp from 'sharp';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'brand');

// The app-store icon must be full-bleed and opaque (iOS applies its own mask and rejects alpha), so the rounded
// corners of the mark are flattened onto the (provisional) brand background colour.
const jobs = [
  { src: 'samay-mark.svg', out: 'icon.png', size: 1024, flatten: '#2563CF' },
  { src: 'samay-mark-foreground.svg', out: 'adaptive-icon.png', size: 1024 },
  { src: 'samay-mark-monochrome.svg', out: 'adaptive-icon-monochrome.png', size: 1024 },
  { src: 'samay-mark.svg', out: 'splash-icon.png', size: 512 },
  { src: 'samay-mark.svg', out: 'logo.png', size: 256 },
  { src: 'samay-mark.svg', out: 'favicon.png', size: 48 },
];

for (const j of jobs) {
  const input = await readFile(path.join(dir, j.src));
  let img = sharp(input, { density: 384 }).resize(j.size, j.size);
  if (j.flatten) img = img.flatten({ background: j.flatten });
  await img.png().toFile(path.join(dir, j.out));
  console.log(`wrote assets/brand/${j.out} (${j.size}x${j.size})`);
}
