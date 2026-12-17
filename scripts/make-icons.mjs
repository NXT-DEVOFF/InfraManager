import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const buildDir = path.join(root, 'build');
mkdirSync(buildDir, { recursive: true });
const svg = readFileSync(path.join(root, 'assets', 'logo.svg'));

const sizes = [16, 24, 32, 48, 64, 128, 256, 512];
const pngBuffers = [];
for (const size of sizes) {
  const buffer = await sharp(svg, { density: 384 }).resize(size, size).png().toBuffer();
  pngBuffers.push(buffer);
  writeFileSync(path.join(buildDir, `icon-${size}.png`), buffer);
}
writeFileSync(path.join(buildDir, 'icon.png'), pngBuffers[pngBuffers.length - 1]);

const ico = await pngToIco(pngBuffers.filter((_, index) => sizes[index] <= 256));
writeFileSync(path.join(buildDir, 'icon.ico'), ico);
console.log('Icônes générées dans build/.');
