// =============================================================================
// CLARY Sklad (mobil) — ikon, adaptiv ikon, splash va ilova ichidagi logotip.
// Brend tizimi scripts/brand/gen-brand-assets.mjs bilan bir xil: to'q plitka,
// oq "C" monogramma (Bahnschrift/DIN) + Sklad belgisi — ko'k→zumrad quti.
//   node apps/mobile-sklad/scripts/gen-assets.mjs   (repo ildizidan)
// =============================================================================
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../../..');
let sharp;
try {
  sharp = require('sharp');
} catch {
  sharp = require(path.join(ROOT, 'node_modules/.pnpm/sharp@0.33.5/node_modules/sharp'));
}

const OUT = path.resolve(here, '../assets');
mkdirSync(OUT, { recursive: true });

const INK = '#0A0A0A';
const INK_2 = '#161B26';
const FONT = "Bahnschrift, 'DIN Next', 'Segoe UI Variable Display', 'Segoe UI', Arial, sans-serif";
const svg = (w, h, body) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`,
  );

async function raster(body, w, h) {
  const density = Math.min(600, Math.max(96, Math.round((72 * 2048) / Math.max(w, h))));
  return sharp(svg(w, h, body), { density })
    .resize(w, h, { fit: 'fill' })
    .png()
    .toBuffer();
}

/** Harf — shaffof fonda chizilib, chetlari kesiladi (shriftdan mustaqil markazlash). */
async function glyph(text, targetH, fill = '#FFFFFF') {
  const fs = Math.round(targetH * 3);
  const pad = Math.round(fs * 0.6);
  const w = Math.round(fs * (text.length + 1) * 0.9 + pad * 2);
  const h = Math.round(fs * 2 + pad);
  const body = `<text x="${w / 2}" y="${h / 2 + fs * 0.35}" text-anchor="middle" font-family="${FONT}" font-size="${fs}" font-weight="700" fill="${fill}">${text}</text>`;
  const big = await sharp(svg(w, h, body), { density: 96 })
    .png()
    .toBuffer();
  const trimmed = await sharp(big).trim({ threshold: 1 }).png().toBuffer();
  const m = await sharp(trimmed).metadata();
  const k = targetH / m.height;
  return sharp(trimmed)
    .resize({ height: Math.round(targetH), width: Math.round(m.width * k) })
    .png()
    .toBuffer();
}

/** Sklad belgisi: posilka qutisi (ko'k→zumrad), yopishqoq lenta bilan. mono — oq siluet. */
function crate(x, y, s, mono = false) {
  const r = s * 0.2;
  const fill = mono ? '#FFFFFF' : 'url(#cg)';
  const tape = mono ? '#00000000' : 'rgba(255,255,255,0.88)';
  const lid = mono ? '#00000000' : 'rgba(10,10,10,0.28)';
  return (
    `<defs><linearGradient id="cg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2563EB"/><stop offset="1" stop-color="#10B981"/></linearGradient></defs>` +
    `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${r}" fill="${fill}"/>` +
    `<rect x="${x}" y="${y + s * 0.3}" width="${s}" height="${s * 0.06}" fill="${lid}"/>` +
    `<rect x="${x + s * 0.42}" y="${y}" width="${s * 0.16}" height="${s * 0.36}" fill="${tape}"/>`
  );
}

/** C + quti kompozitsiyasi shaffof kvadratda (adaptiv ikon / splash / logotip uchun). */
async function mark(size, { mono = false } = {}) {
  const glyphH = Math.round(size * 0.58);
  const g = await glyph('C', glyphH, '#FFFFFF');
  const gm = await sharp(g).metadata();
  const cs = Math.round(size * 0.31);
  const gap = Math.round(size * 0.05);
  // "C" + quti bitta guruh: guruh markazda, quti tagi harf tagi bilan bir chiziqda.
  const gx = Math.round((size - (gm.width + gap + cs)) / 2);
  const gy = Math.round((size - gm.height) / 2);
  const bx = gx + gm.width + gap;
  const by = gy + gm.height - cs;
  const box = await raster(crate(bx, by, cs, mono), size, size);
  const base = await raster('', size, size);
  return sharp(base)
    .composite([
      { input: g, left: gx, top: gy },
      { input: box, left: 0, top: 0 },
    ])
    .png()
    .toBuffer();
}

async function tile(size) {
  const r = Math.round(size * 0.22);
  const bg = await raster(
    `<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${INK_2}"/><stop offset="1" stop-color="${INK}"/></linearGradient></defs>` +
      `<rect width="${size}" height="${size}" rx="${r}" fill="url(#bg)"/>`,
    size,
    size,
  );
  const m = await mark(Math.round(size * 0.74));
  return sharp(bg)
    .composite([{ input: m, gravity: 'center' }])
    .png()
    .toBuffer();
}

async function main() {
  // 1) Ilova ikoni (legacy / iOS / Play) — to'liq plitka
  writeFileSync(path.join(OUT, 'icon.png'), await tile(1024));
  // 2) Logotip (ilova ichida: kirish, yuklanish)
  writeFileSync(path.join(OUT, 'logo-mark.png'), await tile(512));
  // 3) Android adaptiv ikon: oldingi qatlam (shaffof), xavfsiz zona ~66% — belgi 58%
  const fg = await mark(Math.round(1024 * 0.58));
  writeFileSync(
    path.join(OUT, 'adaptive-icon.png'),
    await sharp(await raster('', 1024, 1024))
      .composite([{ input: fg, gravity: 'center' }])
      .png()
      .toBuffer(),
  );
  const mono = await mark(Math.round(1024 * 0.58), { mono: true });
  writeFileSync(
    path.join(OUT, 'adaptive-mono.png'),
    await sharp(await raster('', 1024, 1024))
      .composite([{ input: mono, gravity: 'center' }])
      .png()
      .toBuffer(),
  );
  // 4) Splash: markazda plitka + "CLARY Sklad" yozuvi (fon app.json'da #0A0A0A)
  const W = 1242;
  const H = 2436;
  const t = await tile(320);
  const word = await glyph('CLARY', 64);
  const sub = await raster(
    `<text x="${300 + 7}" y="56" text-anchor="middle" font-family="${FONT}" font-size="44" font-weight="400" letter-spacing="14" fill="#9CA3AF">SKLAD</text>`,
    600,
    80,
  );
  const wm = await sharp(word).metadata();
  writeFileSync(
    path.join(OUT, 'splash.png'),
    await sharp(await raster('', W, H))
      .composite([
        { input: t, left: Math.round((W - 320) / 2), top: Math.round(H / 2 - 260) },
        { input: word, left: Math.round((W - wm.width) / 2), top: Math.round(H / 2 + 110) },
        { input: sub, left: Math.round((W - 600) / 2), top: Math.round(H / 2 + 190) },
      ])
      .png()
      .toBuffer(),
  );
  // 5) favicon (veb eksport bo'lsa)
  writeFileSync(path.join(OUT, 'favicon.png'), await tile(64));
  console.log('✓ assets →', OUT);
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
