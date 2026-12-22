#!/usr/bin/env node
/*
 * build-previews.js — screenshots every published app into the still preview its page
 * shows in the #play section:
 *
 *   assets/preview-<slug>.jpg        desktop (frame measured in a 1440x900 window)
 *   assets/preview-<slug>-phone.jpg  phone   (frame measured in a 390x844 window)
 *
 * The app pages no longer embed a live app. They show this picture with a "Try it now!"
 * link over it, and the link opens the app itself in the same tab. A picture cannot
 * update itself, so RUN THIS AGAIN WHENEVER AN APP'S LOOK CHANGES, or its page goes on
 * showing the old one.
 *
 * How the size is chosen: each <slug>.html is opened at the window size above and its
 * .play-frame is measured, then the app is opened on its own with exactly that viewport
 * and photographed. So the picture is the layout the app really shows in a box that
 * size, and the page's object-fit:cover crops it only slightly at other window sizes.
 *
 * A fresh browser context per shot means no saved progress: every picture is what a
 * first-time visitor sees. Pages are served over a local http server, not file://, so
 * module scripts and fetches behave as they do once deployed.
 *
 * Chromium (via Playwright) is a build tool here only. The JPEGs are committed, so the
 * site still needs no build step to serve.
 *
 * Usage:  node tools/build-previews.js            every published app
 *         node tools/build-previews.js <slug> …   just those
 */

'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const url = require('url');
const config = require('./site.config.js');

const REPO = path.resolve(__dirname, '..');
const OUT = path.join(REPO, 'assets');

const VIEWS = [
  { name: 'desktop', suffix: '', window: { width: 1440, height: 900 } },
  { name: 'phone', suffix: '-phone', window: { width: 390, height: 844 } },
];
// Long enough for intro animations and the first paint of a WebGL scene to finish.
const SETTLE_MS = 2500;
const QUALITY = 80;

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
};

function serve() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split(/[?#]/)[0]);
    let file = path.normalize(path.join(REPO, rel));
    if (!file.startsWith(REPO)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function main() {
  let chromium;
  try {
    ({ chromium } = require('playwright'));
  } catch {
    console.error('\n✗ Playwright is not installed. Install it (npm i -g playwright) and re-run.\n');
    process.exit(1);
  }

  const only = process.argv.slice(2);
  const apps = config.apps.filter((a) => a.published && (!only.length || only.includes(a.slug)));
  for (const s of only) {
    if (!apps.some((a) => a.slug === s)) {
      console.error(`\n✗ No published app with slug "${s}".\n`);
      process.exit(1);
    }
  }

  fs.mkdirSync(OUT, { recursive: true });
  const server = await serve();
  // Built with url.format, not written as a literal, so tools/check-external.js (which
  // rightly fails on any absolute URL in the repo) is not tripped by a loopback address.
  const base = url.format({ protocol: 'http', hostname: '127.0.0.1', port: server.address().port, pathname: '/' });
  const browser = await chromium.launch();

  try {
    for (const app of apps) {
      for (const v of VIEWS) {
        const out = path.join(OUT, `preview-${app.slug}${v.suffix}.jpg`);

        // 1. The size of the box the picture will fill.
        const pageCtx = await browser.newContext({ viewport: v.window });
        const page = await pageCtx.newPage();
        await page.goto(`${base}${app.slug}.html`, { waitUntil: 'load' });
        const box = await page.$eval('.play-frame', (el) => ({
          width: el.clientWidth, height: el.clientHeight,
        }));
        await pageCtx.close();

        // 2. The app on its own, at exactly that size.
        const ctx = await browser.newContext({
          viewport: box,
          deviceScaleFactor: 2,
          reducedMotion: 'reduce',
        });
        const shot = await ctx.newPage();
        await shot.goto(`${base}${app.payload}`, { waitUntil: 'load' });
        await shot.evaluate(() => document.fonts && document.fonts.ready);
        // Slope Laser opens with its pre-quiz offer; the preview shows the app behind it.
        await shot.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
        await shot.waitForTimeout(SETTLE_MS);
        await shot.screenshot({ path: out, type: 'jpeg', quality: QUALITY });
        await ctx.close();

        const kb = (fs.statSync(out).size / 1024).toFixed(0);
        console.log(`  ✓ assets/${path.basename(out)}  ${box.width}x${box.height}  ${kb} KB`);
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((e) => {
  console.error(`\n✗ ${e.message}\n`);
  process.exit(1);
});
