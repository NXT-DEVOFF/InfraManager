import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';

mkdirSync('build', { recursive: true });
const svg = readFileSync('build/icon.svg');

const sizes = [16, 24, 32, 48, 64, 128, 256, 512];
const pngBuffers = [];
for (const size of sizes) {
  const buffer = await sharp(svg, { density: 384 }).resize(size, size).png().toBuffer();
  pngBuffers.push(buffer);
  writeFileSync(`build/icon-${size}.png`, buffer);
}
writeFileSync('build/icon.png', pngBuffers[pngBuffers.length - 1]);

const ico = await pngToIco(pngBuffers.filter((_, index) => sizes[index] <= 256));
writeFileSync('build/icon.ico', ico);
console.log('Icônes générées dans build/.');
