/**
 * Regenerates every app icon from the brand sources.
 *   node scripts/generate-icons.mjs
 * Sources: brand/mark.svg (transparent mark), brand/lockup.svg (mark + FLICKS INDIA)
 * Needs: npm i --no-save sharp
 */
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(".");
const markSvg = readFileSync(path.join(root, "brand/mark.svg"));
const lockupSvg = readFileSync(path.join(root, "brand/lockup.svg"));

const NAVY_A = "#0B1220";
const NAVY_B = "#151C33";

const darkBg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <linearGradient id="bg" gradientUnits="userSpaceOnUse" x1="0" y1="${size}" x2="${size}" y2="0">
      <stop offset="0" stop-color="${NAVY_A}"/>
      <stop offset="1" stop-color="${NAVY_B}"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.55">
      <stop offset="0" stop-color="#FF8A4C" stop-opacity="0.16"/>
      <stop offset="1" stop-color="#FF8A4C" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${size}" height="${size}" fill="url(#bg)"/>
  <rect width="${size}" height="${size}" fill="url(#glow)"/>
</svg>`;

// trim the transparent border so every asset is optically centred
const markPng = await sharp(markSvg, { density: 300 }).png().toBuffer();
const trimmed = await sharp(markPng).trim({ threshold: 1 }).png().toBuffer();
const tMeta = await sharp(trimmed).metadata();

async function markOn(size, ratio) {
  const inner = Math.max(1, Math.round(size * ratio));
  const scaled = await sharp(trimmed)
    .resize({ width: inner, height: inner, fit: "inside" })
    .png()
    .toBuffer();
  const m = await sharp(scaled).metadata();
  return sharp({
    create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([
      {
        input: scaled,
        left: Math.round((size - (m.width ?? inner)) / 2),
        top: Math.round((size - (m.height ?? inner)) / 2),
      },
    ])
    .png()
    .toBuffer();
}

// shape the tile: "square" (full bleed, for Play/adaptive) or "rounded"
async function shaped(buf, size, shape) {
  if (shape !== "rounded") return buf;
  const radius = Math.round(size * 0.26);
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect x="0" y="0" width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="#fff"/></svg>`,
  );
  return sharp(buf).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
}

async function tile(size, ratio, shape = "square") {
  const bg = await sharp(Buffer.from(darkBg(size))).png().toBuffer();
  const mark = await markOn(size, ratio);
  return shaped(await sharp(bg).composite([{ input: mark }]).png().toBuffer(), size, shape);
}

async function roundTile(size, ratio) {
  const square = await tile(size, ratio);
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`,
  );
  return sharp(square)
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
}

const webDir = path.join(root, "public/icons");
await mkdir(webDir, { recursive: true });

const web = [
  // Play Store master: full bleed square, Google applies its own mask
  ["icon-1024.png", 1024, 0.74, "square"],
  // in-app / PWA / bookmark icons look better as a rounded tile
  ["icon-512.png", 512, 0.76, "rounded"],
  ["icon-192.png", 192, 0.76, "rounded"],
  // maskable must stay full bleed or the launcher crop eats the mark
  ["icon-maskable-512.png", 512, 0.58, "square"],
  // iOS rounds the tile itself and renders transparency as black
  ["apple-touch-icon-180.png", 180, 0.74, "square"],
  ["favicon-32.png", 32, 0.88, "rounded"],
  ["favicon-16.png", 16, 0.92, "rounded"],
];
for (const [file, size, ratio, shape] of web) {
  await sharp(await tile(size, ratio, shape)).toFile(path.join(webDir, file));
}

// Open Graph / in-app logo: dark tile + wordmark lockup
const lockupPng = await sharp(lockupSvg, { density: 220 }).resize(1024, 1024).png().toBuffer();
await sharp(await sharp(Buffer.from(darkBg(1024))).png().toBuffer())
  .composite([{ input: lockupPng }])
  .png()
  .toFile(path.join(root, "public/logo.png"));

// Android launcher + adaptive foreground layers
const densities = [
  ["mdpi", 48, 108],
  ["hdpi", 72, 162],
  ["xhdpi", 96, 216],
  ["xxhdpi", 144, 324],
  ["xxxhdpi", 192, 432],
];
for (const [dpi, legacy, adaptive] of densities) {
  const dir = path.join(root, "android/app/src/main/res", `mipmap-${dpi}`);
  await sharp(await tile(legacy, 0.8, "rounded")).toFile(path.join(dir, "ic_launcher.png"));
  await sharp(await roundTile(legacy, 0.72)).toFile(path.join(dir, "ic_launcher_round.png"));
  await sharp(await markOn(adaptive, 0.58)).toFile(path.join(dir, "ic_launcher_foreground.png"));
}

console.log(
  `icons done — mark ${tMeta.width}x${tMeta.height}, web ${web.length} files, android 5 densities`,
);
