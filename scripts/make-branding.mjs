import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = path.join(root, 'assets');
mkdirSync(assetsDir, { recursive: true });

const banner = readFileSync(path.join(assetsDir, 'banner.svg'));
const bannerPng = await sharp(banner, { density: 144 }).resize(1600, 640, { fit: 'fill' }).png({ compressionLevel: 9 }).toBuffer();
writeFileSync(path.join(assetsDir, 'banner.png'), bannerPng);

const logo = readFileSync(path.join(assetsDir, 'logo.svg'));
const logoPng = await sharp(logo, { density: 384 }).resize(512, 512).png({ compressionLevel: 9 }).toBuffer();
writeFileSync(path.join(assetsDir, 'logo.png'), logoPng);

console.log('Bannière et logo générés dans assets/.');
