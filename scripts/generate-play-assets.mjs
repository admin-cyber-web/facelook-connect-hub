/**
 * Google Play promotional graphics for Flicks India.
 *   node scripts/generate-play-assets.mjs   (needs: npm i --no-save sharp opentype.js)
 *
 * Writes only into play-store-assets/ — never touches public/icons, public/logo.png
 * or android/app/src/main/res.
 *
 * NOTE: the panels below are brand-styled promo mockups, not device captures.
 * Replace them with real screenshots from the app before publishing.
 */
import sharp from "sharp";
import opentype from "opentype.js";
import { readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(".");
const outDir = path.join(root, "play-store-assets");
await mkdir(outDir, { recursive: true });

const loadFont = (file) => {
  const buf = readFileSync(path.join(root, "brand/fonts", file));
  return opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
};
const bold = loadFont("Poppins-Bold.ttf");
const medium = loadFont("Poppins-Medium.ttf");

// opentype's toPathData() can emit tiny coordinates in exponent form, which makes
// librsvg drop the rest of the path — serialise the commands ourselves instead.
const num = (n) => (Number.isFinite(n) ? String(Math.round(n * 100) / 100) : "0");
function toD(path) {
  let d = "";
  for (const c of path.commands) {
    if (c.type === "M") d += `M${num(c.x)} ${num(c.y)}`;
    else if (c.type === "L") d += `L${num(c.x)} ${num(c.y)}`;
    else if (c.type === "C") d += `C${num(c.x1)} ${num(c.y1)} ${num(c.x2)} ${num(c.y2)} ${num(c.x)} ${num(c.y)}`;
    else if (c.type === "Q") d += `Q${num(c.x1)} ${num(c.y1)} ${num(c.x)} ${num(c.y)}`;
    else if (c.type === "Z") d += "Z";
  }
  return d;
}

function text(font, str, { size, tracking = 0, x, y, anchor = "start" }) {
  let width = 0;
  const glyphs = [];
  for (const ch of str) {
    const g = font.charToGlyph(ch);
    const adv = (g.advanceWidth * size) / font.unitsPerEm;
    glyphs.push({ g, adv });
    width += adv + tracking;
  }
  width -= tracking;
  let cursor = anchor === "middle" ? x - width / 2 : anchor === "end" ? x - width : x;
  let d = "";
  for (const { g, adv } of glyphs) {
    d += toD(g.getPath(cursor, y, size));
    cursor += adv + tracking;
  }
  return { d, width };
}

// shrink a line until it fits the banner width
function fitted(font, str, opts) {
  const measure = (size) => text(font, str, { ...opts, size }).width;
  let size = opts.size;
  while (size > 14 && measure(size) > opts.maxWidth) size -= 2;
  return text(font, str, { ...opts, size });
}

const grad = (id, from, to, x1 = 0, y1 = 0, x2 = 1, y2 = 1) => `
  <linearGradient id="${id}" gradientUnits="objectBoundingBox" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">
    <stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/>
  </linearGradient>`;

const AMBER = "#FFC46B";
const PINK = "#FF5FA2";
const INK = "#0B1220";
const MUTED = "#8A93A6";

/* ───────────────────────── Feature graphic 1024 × 500 ───────────────────── */
const fgWord = fitted(bold, "FLICKS", { size: 78, tracking: 4, x: 232, y: 258, maxWidth: 330 });
const fgIndia = text(medium, "INDIA", { size: 24, tracking: 13, x: 234, y: 300 });
const fgTag1 = fitted(bold, "Real connections.", { size: 40, tracking: 0, x: 964, y: 214, anchor: "end", maxWidth: 400 });
const fgTag2 = fitted(bold, "Real stories.", { size: 40, tracking: 0, x: 964, y: 268, anchor: "end", maxWidth: 400 });
const fgSub = fitted(medium, "Flicks India · Social app for India", { size: 20, tracking: 1, x: 964, y: 318, anchor: "end", maxWidth: 400 });

const featureGraphic = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" viewBox="0 0 1024 500">
  <defs>
    ${grad("fgBg", "#0B1220", "#161E36", 0, 0, 1, 1)}
    ${grad("fgInk", AMBER, PINK, 0, 1, 1, 0)}
    <radialGradient id="fgGlow" cx="0.12" cy="0.9" r="0.75">
      <stop offset="0" stop-color="${PINK}" stop-opacity="0.35"/>
      <stop offset="1" stop-color="${PINK}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="fgGlow2" cx="0.95" cy="0.05" r="0.6">
      <stop offset="0" stop-color="${AMBER}" stop-opacity="0.22"/>
      <stop offset="1" stop-color="${AMBER}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1024" height="500" fill="url(#fgBg)"/>
  <rect width="1024" height="500" fill="url(#fgGlow)"/>
  <rect width="1024" height="500" fill="url(#fgGlow2)"/>
  <g>
    <image href="data:image/svg+xml;base64,__MARK__" x="54" y="168" width="150" height="150"/>
    <path d="${fgWord.d}" fill="url(#fgInk)"/>
    <path d="${fgIndia.d}" fill="${MUTED}"/>
    <path d="${fgTag1.d}" fill="#F6F7FB"/>
    <path d="${fgTag2.d}" fill="url(#fgInk)"/>
    <path d="${fgSub.d}" fill="${MUTED}"/>
    <rect x="580" y="170" width="2" height="170" rx="1" fill="#FFFFFF" opacity="0.14"/>
  </g>
</svg>`;

/* ─────────────────────── Phone promo panels 1080 × 1920 ─────────────────── */
const bar = (x, y, w, h, o = 0.16, r = null) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r ?? h / 2}" fill="#FFFFFF" opacity="${o}"/>`;

const avatar = (cx, cy, r = 26, o = 0.3) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#FFFFFF" opacity="${o}"/>`;

const card = (x, y, w, h, o = 0.05) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="34" fill="#FFFFFF" opacity="${o}" stroke="#FFFFFF" stroke-opacity="0.08"/>`;

const variants = {
  feed: `
    ${card(140, 420, 800, 380, 0.055)}
    ${avatar(196, 486, 30)}
    ${bar(242, 468, 180, 16, 0.3)}
    ${bar(242, 496, 110, 12, 0.16)}
    <rect x="176" y="548" width="728" height="216" rx="26" fill="url(#panelAccent)" opacity="0.85"/>
    ${card(140, 830, 800, 380, 0.055)}
    ${avatar(196, 896, 30)}
    ${bar(242, 878, 210, 16, 0.3)}
    ${bar(242, 906, 130, 12, 0.16)}
    <rect x="176" y="958" width="728" height="216" rx="26" fill="#FFFFFF" opacity="0.08"/>
    ${card(140, 1240, 800, 330, 0.045)}
    ${bar(176, 1290, 340, 18, 0.22)}
    ${bar(176, 1330, 520, 14, 0.12)}
    ${bar(176, 1364, 460, 14, 0.12)}
    ${bar(176, 1420, 180, 44, 0.18, 22)}`,
  hooks: `
    ${card(140, 420, 800, 1180, 0.045)}
    ${bar(180, 470, 220, 18, 0.24)}
    ${[0, 1, 2, 3]
      .map(
        (i) => `
      <rect x="180" y="${540 + i * 250}" width="720" height="210" rx="28" fill="#FFFFFF" opacity="${0.05 + i * 0.005}"/>
      <rect x="212" y="${572 + i * 250}" width="146" height="146" rx="24" fill="url(#panelAccent)" opacity="${0.9 - i * 0.12}"/>
      ${bar(384, 596 + i * 250, 380, 18, 0.26)}
      ${bar(384, 636 + i * 250, 300, 14, 0.13)}
      ${bar(384, 680 + i * 250, 150, 30, 0.16, 15)}`,
      )
      .join("")}`,
  circles: `
    ${bar(180, 430, 300, 22, 0.22)}
    ${[0, 1]
      .map(
        (r) =>
          [0, 1]
            .map(
              (c) => `
        <rect x="${160 + c * 400}" y="${500 + r * 470}" width="360" height="430" rx="36" fill="#FFFFFF" opacity="0.05" stroke="#FFFFFF" stroke-opacity="0.08"/>
        <circle cx="${340 + c * 400}" cy="${640 + r * 470}" r="76" fill="url(#panelAccent)" opacity="${0.92 - r * 0.14 - c * 0.05}"/>
        ${bar(220 + c * 400, 750 + r * 470, 240, 18, 0.26)}
        ${bar(240 + c * 400, 786 + r * 470, 200, 13, 0.13)}
        ${bar(250 + c * 400, 840 + r * 470, 180, 40, 0.16, 20)}`,
            )
            .join(""),
      )
      .join("")}`,
  quotes: `
    <rect x="140" y="420" width="800" height="700" rx="40" fill="url(#panelAccent)" opacity="0.9"/>
    ${bar(220, 560, 520, 26, 0.5, 13)}
    ${bar(220, 616, 420, 26, 0.38, 13)}
    ${bar(220, 700, 300, 20, 0.3, 10)}
    ${card(140, 1150, 800, 450, 0.05)}
    ${bar(180, 1200, 200, 16, 0.24)}
    ${[0, 1, 2, 3, 4]
      .map((i) => `<circle cx="${210 + i * 96}" cy="1276" r="30" fill="#FFFFFF" opacity="${0.22 - i * 0.03}"/>`)
      .join("")}
    ${bar(180, 1340, 720, 46, 0.12, 23)}
    ${bar(180, 1410, 560, 14, 0.1)}
    ${bar(180, 1444, 480, 14, 0.1)}
    ${bar(760, 1520, 140, 54, 0.5, 27)}`,
  stories: `
    ${[0, 1, 2, 3, 4]
      .map(
        (i) => `
      <circle cx="${190 + i * 176}" cy="500" r="62" fill="none" stroke="url(#panelAccent)" stroke-width="7" stroke-opacity="${0.95 - i * 0.12}"/>
      <circle cx="${190 + i * 176}" cy="500" r="52" fill="#FFFFFF" opacity="${0.24 - i * 0.03}"/>`,
      )
      .join("")}
    <rect x="140" y="620" width="800" height="740" rx="44" fill="url(#panelAccent)" opacity="0.92"/>
    ${bar(200, 700, 240, 22, 0.5, 11)}
    ${bar(200, 742, 170, 16, 0.36, 8)}
    <rect x="180" y="1250" width="720" height="60" rx="30" fill="#0B1220" opacity="0.35"/>
    ${card(140, 1420, 800, 180, 0.05)}
    ${bar(180, 1470, 300, 16, 0.22)}
    ${bar(180, 1508, 460, 12, 0.12)}`,
  chat: `
    ${card(140, 420, 800, 640, 0.045)}
    ${avatar(196, 476, 30, 0.3)}
    ${bar(242, 462, 170, 16, 0.26)}
    <rect x="180" y="560" width="440" height="120" rx="28" fill="#FFFFFF" opacity="0.08"/>
    ${bar(210, 592, 340, 14, 0.14)}
    ${bar(210, 626, 250, 14, 0.14)}
    <rect x="480" y="716" width="420" height="110" rx="28" fill="url(#panelAccent)" opacity="0.85"/>
    ${bar(510, 748, 320, 14, 0.55)}
    ${bar(510, 780, 210, 14, 0.45)}
    <rect x="180" y="860" width="360" height="110" rx="28" fill="#FFFFFF" opacity="0.08"/>
    ${bar(210, 892, 280, 14, 0.14)}
    ${bar(210, 926, 190, 14, 0.14)}
    ${card(140, 1120, 800, 470, 0.05)}
    ${bar(180, 1170, 260, 18, 0.22)}
    ${[0, 1, 2]
      .map((i) => `${avatar(216, 1260 + i * 92, 26, 0.26)}${bar(266, 1244 + i * 92, 380 - i * 60, 16, 0.16)}`)
      .join("")}
    ${bar(180, 1500, 720, 52, 0.12, 26)}`,
};

const panels = [
  ["screenshot-1", "Moments", "Share the little things that matter", "feed"],
  ["screenshot-2", "Hooks", "Short, sharp moments worth a second look", "hooks"],
  ["screenshot-3", "Circles", "Find your people, keep the conversation going", "circles"],
  ["screenshot-4", "Quotes Maker", "Turn a thought into something worth sharing", "quotes"],
  ["screenshot-5", "Stories", "Little windows into your day", "stories"],
  ["screenshot-6", "Chat", "Talk, react and stay close", "chat"],
];

const panel = (caption, sub, variant) => {
  const cap = fitted(bold, caption, { size: 92, tracking: -1, x: 540, y: 250, anchor: "middle", maxWidth: 900 });
  const subT = fitted(medium, sub, { size: 36, tracking: 0, x: 540, y: 316, anchor: "middle", maxWidth: 900 });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
    <defs>
      ${grad("pBg", "#0B1220", "#18213C", 0, 0, 1, 1)}
      ${grad("panelAccent", AMBER, PINK, 0, 1, 1, 0)}
      <radialGradient id="pGlow" cx="0.5" cy="0.06" r="0.7">
        <stop offset="0" stop-color="${PINK}" stop-opacity="0.3"/>
        <stop offset="1" stop-color="${PINK}" stop-opacity="0"/>
      </radialGradient>
      <clipPath id="panelClip"><rect x="140" y="420" width="800" height="1180" rx="44"/></clipPath>
    </defs>
    <rect width="1080" height="1920" fill="url(#pBg)"/>
    <rect width="1080" height="1200" fill="url(#pGlow)"/>
    <path d="${cap.d}" fill="#F7F8FC"/>
    <path d="${subT.d}" fill="${MUTED}"/>
    <rect x="140" y="420" width="800" height="1180" rx="44" fill="#FFFFFF" opacity="0.03" stroke="#FFFFFF" stroke-opacity="0.1"/>
    <g clip-path="url(#panelClip)">
      ${variants[variant]}
    </g>
    <g opacity="0.85">
      <image href="data:image/svg+xml;base64,__MARK__" x="452" y="1680" width="76" height="76"/>
      <path d="${text(bold, "FLICKS INDIA", { size: 30, tracking: 8, x: 540, y: 1850, anchor: "middle" }).d}" fill="${MUTED}"/>
    </g>
  </svg>`;
};

const mark = readFileSync(path.join(root, "brand/mark.svg")).toString("base64");
const withMark = (svg) => svg.replaceAll("__MARK__", mark);

await sharp(Buffer.from(withMark(featureGraphic))).png().toFile(path.join(outDir, "feature-graphic.png"));
for (const [name, caption, sub, variant] of panels) {
  await sharp(Buffer.from(withMark(panel(caption, sub, variant))))
    .resize(1080, 1920)
    .png()
    .toFile(path.join(outDir, `${name}.png`));
}
console.log(`play assets written: feature-graphic.png + ${panels.length} screenshots`);
