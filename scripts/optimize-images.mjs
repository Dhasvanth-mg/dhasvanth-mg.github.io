// Turns assets-src/* into responsive WebP files in public/img and records sizes in data/images.generated.json.
import sharp from 'sharp';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(await readFile(path.join(root, 'data/images.manifest.json'), 'utf8'));
const outDir = path.join(root, 'public/img');
await mkdir(outDir, { recursive: true });
const WIDTHS = [480, 960, 1600];
const generated = {};

for (const img of manifest.images) {
  const input = path.join(root, 'assets-src', img.src);
  let base = sharp(input);
  if (img.crop) {
    const [left, top, width, height] = img.crop;
    base = base.extract({ left, top, width, height });
  }
  const buf = await base.toBuffer();
  const meta = await sharp(buf).metadata();
  const variants = [];
  const targets = WIDTHS.filter((w) => w < meta.width);
  targets.push(meta.width <= WIDTHS.at(-1) ? meta.width : WIDTHS.at(-1));
  for (const w of [...new Set(targets)]) {
    const file = `${img.id}-${w}.webp`;
    const info = await sharp(buf).resize({ width: w }).webp({ quality: 80, effort: 5 }).toFile(path.join(outDir, file));
    variants.push({ file, width: info.width, height: info.height, bytes: info.size });
  }
  generated[img.id] = { width: meta.width, height: meta.height, variants };
  console.log(img.id.padEnd(22), variants.map((v) => `${v.width}w ${(v.bytes / 1024).toFixed(0)}KB`).join('  '));
}
await writeFile(path.join(root, 'data/images.generated.json'), JSON.stringify(generated, null, 1));
