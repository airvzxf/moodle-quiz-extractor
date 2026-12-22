// Genera las imágenes de la extensión y de las tiendas con Chromium.
//   icons        store/icon.svg → public/icon/*.png y store/images/mosaico-440x280.png
//   screenshots  capturas de `pnpm smoke:lab:firefox` → store/images/captura-*.png
// Uso: pnpm store:images [icons|screenshots]   (sin argumento, las dos cosas)
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';
import { chromium } from 'playwright-core';

const BOX = join('.output-smoke', 'firefox-box');
const IMAGES = join('store', 'images');
const what = process.argv[2] ?? 'all';
if (!['all', 'icons', 'screenshots'].includes(what)) throw new Error(`No existe «${what}»: usa icons o screenshots.`);

const CANDIDATES = [process.env.CHROMIUM_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome-stable'];
const executablePath = CANDIDATES.find((p) => p && existsSync(p));
if (!executablePath) throw new Error('No se encontró Chromium; define CHROMIUM_PATH.');
const browser = await chromium.launch({ executablePath });
const page = await browser.newPage();
const dataUrl = (bytes, type) => `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;

async function render(path, width, height, html) {
  await page.setViewportSize({ width, height });
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0}</style>${html}`);
  await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode())));
  await page.screenshot({ path, omitBackground: true });
  console.log(`${path} (${width}×${height})`);
}

async function icons() {
  mkdirSync(join('public', 'icon'), { recursive: true });
  const icon = dataUrl(readFileSync(join('store', 'icon.svg')), 'image/svg+xml');
  for (const size of [16, 32, 48, 96, 128]) {
    // Chrome Web Store pide el de 128 con el dibujo a 96 y 16 px libres por lado.
    const margin = size === 128 ? 16 : 0;
    await render(join('public', 'icon', `${size}.png`), size, size,
      `<img src="${icon}" style="display:block;margin:${margin}px;width:${size - 2 * margin}px;height:${size - 2 * margin}px">`);
  }
  await render(join(IMAGES, 'mosaico-440x280.png'), 440, 280, `
    <div style="width:440px;height:280px;background:#f3f0fb;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;font-family:'DejaVu Sans',sans-serif;color:#2d1a5e">
      <img src="${icon}" width="120" height="120">
      <div style="font-size:36px;font-weight:bold">Quiz Extractor</div>
    </div>`);
}

async function screenshots() {
  // Se recorta la barra del navegador: la captura vale para las dos tiendas.
  const TOP = 104;
  const shots = { '1-exportar': '07-imagenes', '3-revisar': '03-m4-revisar', '4-aplicar': '04-m5-aplicar' };
  for (const [name, source] of Object.entries(shots)) {
    const image = dataUrl(readFileSync(join(BOX, `${source}.png`)), 'image/png');
    await render(join(IMAGES, `captura-${name}.png`), 1280, 800,
      `<div style="width:1280px;height:800px;overflow:hidden"><img src="${image}" style="display:block;margin-top:-${TOP}px"></div>`);
  }

  // Lo que hay dentro del ZIP exportado: sus archivos y quiz.md ya dibujado.
  const files = Object.entries(unzipSync(new Uint8Array(readFileSync(join(BOX, 'imagenes.zip'))))).filter(([n]) => !n.endsWith('/'));
  const markdown = files.find(([n]) => n.endsWith('quiz.md'));
  const folder = markdown[0].slice(0, -'quiz.md'.length);
  let html = micromark(strFromU8(markdown[1]), { extensions: [gfm()], htmlExtensions: [gfmHtml()], allowDangerousHtml: true });
  for (const [n, bytes] of files) {
    if (n.endsWith('.png')) html = html.replaceAll(`src="./${n.slice(folder.length)}"`, `src="${dataUrl(bytes, 'image/png')}"`);
  }
  const list = files.map(([n, bytes]) => `<li>${n.slice(folder.length)} <small>${(bytes.length / 1024).toFixed(1)} KB</small></li>`).join('');
  await render(join(IMAGES, 'captura-2-zip.png'), 1280, 800, `
    <style>
      .all{display:grid;grid-template-columns:360px 1fr;width:1280px;height:800px;overflow:hidden;background:#fff;color:#1f2328;font:16px/1.5 'DejaVu Sans',sans-serif}
      aside{background:#f3f0fb;padding:32px 28px} aside h2{font-size:18px;margin:0 0 16px;overflow-wrap:anywhere} aside ul{list-style:none;margin:0;padding:0;font:14px/2.2 'DejaVu Sans Mono',monospace;overflow-wrap:anywhere} small{color:#666}
      main{padding:8px 48px;overflow:hidden} main li{list-style:none} main hr{border:0;border-top:2px solid #d8dee4} main h1{font-size:28px} main blockquote{color:#666;margin:0;padding-left:1em;border-left:4px solid #d8dee4} main img{vertical-align:middle}
    </style>
    <div class="all"><aside><h2>${folder.replace(/\/$/, '') || 'ZIP'}</h2><ul>${list}</ul></aside><main>${html}</main></div>`);
}

mkdirSync(IMAGES, { recursive: true });
try {
  if (what !== 'screenshots') await icons();
  if (what !== 'icons') await screenshots();
} finally {
  await browser.close();
}
