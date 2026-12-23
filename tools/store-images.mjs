// Generates the images of the extension and of the stores with Chromium.
//   icons        store/icon.svg → public/icon/*.png and store/images/promo-tile-440x280.png
//   screenshots  captures of `pnpm smoke:lab:firefox`, in English and in Spanish →
//                store/images/{en,es}/screenshot-*.png
// Usage: pnpm store:images [icons|screenshots]   (without an argument, both)
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';
import { chromium } from 'playwright-core';

const BOX = join('.output-smoke', 'firefox-box');
const IMAGES = join('store', 'images');
const LANGUAGES = ['en', 'es'];
// Screenshot 2, what is inside the ZIP, is not a capture: it is made here.
const SHOTS = { '1-export': '07-images.png', '3-check': '03-m4-check.png', '4-apply': '04-m5-apply.png' };
const ZIP = 'images.zip';
const what = process.argv[2] ?? 'all';
if (!['all', 'icons', 'screenshots'].includes(what)) throw new Error(`"${what}" does not exist: use icons or screenshots.`);
// Before writing anything: either the screenshots of both languages are made or none.
const incomplete = (language) => [...Object.values(SHOTS), ZIP].some((file) => !existsSync(join(BOX, language, file)));
const missing = what === 'icons' ? [] : LANGUAGES.filter(incomplete);
if (missing.length > 0) {
  const commands = missing.map((language) => `MQX_LAB_LANG=${language} pnpm smoke:lab:firefox`).join(' && ');
  throw new Error(`There are captures missing in ${missing.map((language) => join(BOX, language)).join(' and ')}: run ${commands}`);
}

const CANDIDATES = [process.env.CHROMIUM_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome-stable'];
const executablePath = CANDIDATES.find((p) => p && existsSync(p));
if (!executablePath) throw new Error('Chromium was not found; set CHROMIUM_PATH.');
const browser = await chromium.launch({ executablePath });
const page = await browser.newPage();
const dataUrl = (bytes, type) => `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;

async function render(path, width, height, html, language = 'en') {
  await page.setViewportSize({ width, height });
  await page.setContent(`<!doctype html><html lang="${language}"><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0}</style>${html}`);
  await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode())));
  await page.screenshot({ path, omitBackground: true });
  console.log(`${path} (${width}×${height})`);
}

async function icons() {
  mkdirSync(join('public', 'icon'), { recursive: true });
  const icon = dataUrl(readFileSync(join('store', 'icon.svg')), 'image/svg+xml');
  for (const size of [16, 32, 48, 96, 128]) {
    // The Chrome Web Store asks for the 128 one with the drawing at 96 and 16 px free on each side.
    const margin = size === 128 ? 16 : 0;
    await render(join('public', 'icon', `${size}.png`), size, size,
      `<img src="${icon}" style="display:block;margin:${margin}px;width:${size - 2 * margin}px;height:${size - 2 * margin}px">`);
  }
  await render(join(IMAGES, 'promo-tile-440x280.png'), 440, 280, `
    <div style="width:440px;height:280px;background:#f3f0fb;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;font-family:'DejaVu Sans',sans-serif;color:#2d1a5e">
      <img src="${icon}" width="120" height="120">
      <div style="font-size:36px;font-weight:bold">Quiztractor</div>
    </div>`);
}

async function screenshots(language) {
  const box = join(BOX, language);
  const images = join(IMAGES, language);
  mkdirSync(images, { recursive: true });
  // The browser toolbar is cropped: the screenshot works for both stores.
  const TOP = 104;
  for (const [name, source] of Object.entries(SHOTS)) {
    const image = dataUrl(readFileSync(join(box, source)), 'image/png');
    await render(join(images, `screenshot-${name}.png`), 1280, 800,
      `<div style="width:1280px;height:800px;overflow:hidden"><img src="${image}" style="display:block;margin-top:-${TOP}px"></div>`, language);
  }

  // What is inside the exported ZIP: its files and quiz.md already rendered.
  const files = Object.entries(unzipSync(new Uint8Array(readFileSync(join(box, ZIP))))).filter(([n]) => !n.endsWith('/'));
  const markdown = files.find(([n]) => n.endsWith('quiz.md'));
  const folder = markdown[0].slice(0, -'quiz.md'.length);
  let html = micromark(strFromU8(markdown[1]), { extensions: [gfm()], htmlExtensions: [gfmHtml()], allowDangerousHtml: true });
  for (const [n, bytes] of files) {
    if (n.endsWith('.png')) html = html.replaceAll(`src="./${n.slice(folder.length)}"`, `src="${dataUrl(bytes, 'image/png')}"`);
  }
  const list = files.map(([n, bytes]) => `<li>${n.slice(folder.length)} <small>${(bytes.length / 1024).toFixed(1)} KB</small></li>`).join('');
  await render(join(images, 'screenshot-2-zip.png'), 1280, 800, `
    <style>
      .all{display:grid;grid-template-columns:360px 1fr;width:1280px;height:800px;overflow:hidden;background:#fff;color:#1f2328;font:16px/1.5 'DejaVu Sans',sans-serif}
      aside{background:#f3f0fb;padding:32px 28px} aside h2{font-size:18px;margin:0 0 16px;overflow-wrap:anywhere} aside ul{list-style:none;margin:0;padding:0;font:14px/2.2 'DejaVu Sans Mono',monospace;overflow-wrap:anywhere} small{color:#666}
      main{padding:8px 48px;overflow:hidden} main li{list-style:none} main hr{border:0;border-top:2px solid #d8dee4} main h1{font-size:28px} main blockquote{color:#666;margin:0;padding-left:1em;border-left:4px solid #d8dee4} main img{vertical-align:middle}
    </style>
    <div class="all"><aside><h2>${folder.replace(/\/$/, '') || 'ZIP'}</h2><ul>${list}</ul></aside><main>${html}</main></div>`, language);
}

mkdirSync(IMAGES, { recursive: true });
try {
  if (what !== 'screenshots') await icons();
  if (what !== 'icons') for (const language of LANGUAGES) await screenshots(language);
} finally {
  await browser.close();
}
