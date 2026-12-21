#!/usr/bin/env node
/*
 * apply-site-chrome.js — regenerates every shared region of every page.
 *
 * Because spec §1 forbids external stylesheets, the site chrome cannot live in one
 * site.css — each page carries its own inline copy. This script is what keeps those
 * copies identical: it owns a set of marker-delimited regions in each .html file and
 * rewrites them from tools/site.config.js on every run.
 *
 * Regions it owns (everything between the markers is generated; edits are lost):
 *
 *   <!-- META:START -->        canonical, OG and Twitter tags
 *   /* FONTS:START *\/         @font-face blocks with base64 data: URIs
 *   <!-- THEME BOOT:START -->  pre-paint theme + toggle wiring           (every page)
 *   /* SITE CHROME:START *\/   the app-page stylesheet, light/dark/auto  (app pages)
 *   <!-- TOPBAR:START -->      back link, "App 0N / NN", theme toggle   (app pages)
 *   <!-- PAGENAV:START -->     the sticky in-page section nav            (app pages)
 *   <!-- PLAY:START -->        the preview + "Try it now!" link          (app pages)
 *   <!-- A11Y:START -->        the honest accessibility statement        (app pages)
 *   /* HOME CHROME:START *\/   the home stylesheet, light/dark/auto      (home)
 *   <!-- THEME TOGGLE:START --> the Light / Dark / Auto buttons          (home)
 *   <!-- APP GRID:START -->    the home page card grid                   (home)
 *   <!-- CHIPS:START -->       the category filter chips + counts        (home)
 *   <!-- HERO FACTS:START -->  the home page fact pills                  (home)
 *   <!-- ABOUT:START -->       the home page about cards                 (home)
 *   <!-- HOME SCRIPT:START --> search / filter / sort                    (home)
 *   <!-- FOOTER:START -->      pager, disclaimer, footer meta
 *
 *   <!-- HOME LINK:START -->   "Dr. Cole's Math Lab" → home, in apps/<slug>/index.html
 *                              for apps without a wordmark of their own; an app that has
 *                              one (class="wordmark") gets that turned into the link instead
 *
 * Everything else outside the markers is hand-authored page content and is never touched.
 *
 * The script is idempotent: run it twice and the second run produces no diff.
 *
 * Usage:  node tools/apply-site-chrome.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO = path.resolve(__dirname, '..');
const config = require('./site.config.js');
const chromeCss = require('./lib/chrome-css.js');
const { icon } = require('./lib/icons.js');
const { homeCss } = require('./lib/home-css.js');

const catById = Object.fromEntries(config.categories.map((c) => [c.id, c]));

/* ── assertion harness ─────────────────────────────────────────────────────── */

let failures = 0;
function must(cond, msg, where = '') {
  if (!cond) {
    failures++;
    console.error(`  ✗ ${where ? `[${where}] ` : ''}${msg}`);
  }
  return cond;
}

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* Copy has to read correctly at one app as well as at ten — the site starts at one. */
const plural = (n, one, many) => (n === 1 ? one : many);

/* Replaces the body of a marker region, leaving the markers themselves in place.
 * Returns null when the marker pair isn't present, so the caller can decide whether
 * that's an error (app pages need TOPBAR) or fine (home has no TOPBAR). */
/* Every file under `dir`, as paths relative to it, recursively. */
function listFiles(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(abs, base, out);
    else out.push(path.relative(base, abs));
  }
  return out;
}

function fillRegion(src, name, body, comment = 'html') {
  const open = comment === 'css' ? `/* ${name}:START */` : `<!-- ${name}:START -->`;
  const close = comment === 'css' ? `/* ${name}:END */` : `<!-- ${name}:END -->`;
  const i = src.indexOf(open);
  const j = src.indexOf(close);
  if (i === -1 || j === -1 || j < i) return null;
  return src.slice(0, i + open.length) + '\n' + body.trimEnd() + '\n' + src.slice(j);
}

/* ── fonts → base64 data: URIs ─────────────────────────────────────────────── */

/*
 * Why data: URIs and not relative woff2 files:
 * Chrome fetches @font-face in CORS mode. From a file:// page the origin is opaque,
 * the fetch fails, and the browser quietly falls back to the next family in the stack.
 * The page still renders — just in the wrong typeface — which is the kind of
 * regression nobody notices. A data: URI has no origin and no CORS check.
 *
 * The .woff2 files stay committed under assets/fonts/ as the source of truth, which
 * is also what satisfies the OFL requirement that the licence travel with the font.
 */
function buildFontCss() {
  const blocks = [];
  let total = 0;

  for (const f of config.fonts) {
    const abs = path.join(REPO, 'assets', 'fonts', f.file);
    if (!must(fs.existsSync(abs), `font file missing: assets/fonts/${f.file}`, 'fonts')) continue;

    const buf = fs.readFileSync(abs);
    must(buf.slice(0, 4).toString('latin1') === 'wOF2', `${f.file} is not a valid woff2`, 'fonts');
    total += buf.length;

    blocks.push(
      `@font-face{\n` +
        `  font-family:'${f.family}';\n` +
        `  font-weight:${f.weight};\n` +
        `  font-style:${f.style || 'normal'};\n` +
        `  font-display:swap;\n` +
        `  src:url(data:font/woff2;base64,${buf.toString('base64')}) format('woff2');\n` +
        `}`
    );
  }

  const header =
    `/* Nunito + Space Mono, SIL Open Font License, inlined as base64 so the page has\n` +
    `   zero external requests and renders correctly opened straight from disk.\n` +
    `   Source files and licence text: assets/fonts/. Regenerate with\n` +
    `   node tools/apply-site-chrome.js — do not hand-edit. */`;

  return { css: `${header}\n${blocks.join('\n')}`, bytes: total };
}

/* ── head meta ─────────────────────────────────────────────────────────────── */

function buildMeta(page) {
  const { origin, name } = config.site;
  // The home page advertises the bare origin, not /index.html. Both resolve, but the
  // bare form is what gets pasted into a post — and if og:url disagrees with the URL
  // someone shared, LinkedIn canonicalises to the og:url and the shared link shows the
  // uglier variant.
  //
  // App pages advertise the real file path (/foo.html). The Cloudflare Worker serves
  // files at exactly their own path (html_handling "none" in wrangler.jsonc), so there
  // is no extensionless form to canonicalise to.
  const url = page.kind === 'home' ? `${origin}/` : `${origin}/${page.file}`;
  const img = `${origin}/assets/og-${page.ogSlug}.png`;
  return [
    `<link rel="canonical" href="${url}">`,
    `<meta name="description" content="${esc(page.description)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${esc(name)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:title" content="${esc(page.title)}">`,
    `<meta property="og:description" content="${esc(page.description)}">`,
    `<meta property="og:image" content="${img}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(page.title)}">`,
    `<meta name="twitter:description" content="${esc(page.description)}">`,
    `<meta name="twitter:image" content="${img}">`,
    ...(() => {
      const [l, d] = page.kind === 'home'
        ? [config.homeTokens.light['--bg'], config.homeTokens.dark['--bg']]
        : [config.tokensLight['--bg'], config.tokens['--bg']];
      return [
        `<meta name="theme-color" media="(prefers-color-scheme: light)" content="${l}">`,
        `<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${d}">`,
      ];
    })(),
  ].join('\n');
}

/* ── home page regions ─────────────────────────────────────────────────────── */

function buildHeroFacts(published) {
  const n = published.length;
  const noun = plural(n, config.site.noun, config.site.nounPlural).toLowerCase();
  return config.heroFacts
    .map(
      (f) =>
        `<li class="hero-fact">${icon(f.icon)}<span>${esc(
          f.text.replace('{count}', n).replace('{apps}', noun)
        )}</span></li>`
    )
    .join('\n');
}

/*
 * The home card grid. Rendered in full here, so the page is complete with no JS and
 * opened straight from disk; the HOME SCRIPT only filters and re-orders these nodes.
 * The data-* attributes are the script's whole data source — there is no second copy.
 */
function buildAppGrid(apps) {
  return apps
    .filter((a) => a.published)
    .map((a, i) => {
      const c = catById[a.category];
      const search = [a.title, a.subtitle, a.blurb, c.label, ...a.tags].join(' ').toLowerCase();
      const tags = [...(a.grade ? [a.grade] : []), ...a.tags];
      // Colour is never the only signal: every card carries the category glyph and the
      // category name as text alongside the colour.
      return (
        `<li data-cat="${c.id}" data-name="${esc(a.title)}" data-date="${esc(a.dateAdded)}" ` +
        `data-order="${i}" data-search="${esc(search)}">\n` +
        `<article class="card" style="--cat:var(--${c.id});--cat-soft:var(--${c.id}-soft)">\n` +
        `  <div class="card-top">\n` +
        `    <span class="glyph" aria-hidden="true">${esc(c.glyph)}</span>\n` +
        `    <span class="idx" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span>\n` +
        `  </div>\n` +
        `  <div>\n` +
        `    <h3>${esc(a.title)}</h3>\n` +
        `    <p class="card-kicker"><span class="cat">${esc(c.label)}</span> &middot; ${esc(a.subtitle)}</p>\n` +
        `  </div>\n` +
        `  <p class="card-desc">${esc(a.blurb)}</p>\n` +
        `  <ul class="card-tags" aria-label="Topics">${tags.map((t) => `<li class="tag">${esc(t)}</li>`).join('')}</ul>\n` +
        `  <a class="open-link" href="${a.slug}.html">Open ${esc(a.title)}${icon('arrowRight')}</a>\n` +
        `</article>\n</li>`
      );
    })
    .join('\n');
}

/* Filter chips. Categories with no published app are left out entirely — a chip that
 * can only ever produce "no results" is noise. */
function buildChips(published) {
  const counts = {};
  for (const a of published) counts[a.category] = (counts[a.category] || 0) + 1;
  const check = `<span class="chip-check" aria-hidden="true">✓</span>`;
  const chips = [
    `<button class="chip" type="button" data-all aria-pressed="true">${check}All ${esc(config.site.nounPlural)}` +
      `<span class="count">${published.length}</span></button>`,
  ];
  for (const c of config.categories) {
    if (!counts[c.id]) continue;
    chips.push(
      `<button class="chip" type="button" data-cat="${c.id}" data-label="${esc(c.label)}" aria-pressed="false" ` +
        `style="--cat:var(--${c.id});--cat-soft:var(--${c.id}-soft)">${check}` +
        `<span class="chip-glyph" aria-hidden="true">${esc(c.glyph)}</span>${esc(c.label)}` +
        `<span class="count"><span class="sr-only">, </span>${counts[c.id]}` +
        `<span class="sr-only"> ${plural(counts[c.id], config.site.noun, config.site.nounPlural).toLowerCase()}</span></span></button>`
    );
  }
  return chips.join('\n');
}

function buildThemeToggle() {
  const opts = [
    ['light', 'sun', 'Light'],
    ['dark', 'moon', 'Dark'],
    ['auto', 'monitor', 'Auto'],
  ];
  return opts
    .map(
      ([v, ic, label]) =>
        `<button type="button" data-theme-choice="${v}" aria-pressed="${v === 'auto'}">${icon(ic)}<span>${label}</span></button>`
    )
    .join('\n');
}

/*
 * The site-wide theme script, identical on every page. It runs in <head> before first
 * paint so an explicit Light/Dark choice never flashes the other theme, then wires up
 * whatever [data-theme-choice] buttons the page has once the DOM is ready. One key for
 * the whole site, so a choice made on any page holds on every page; the `storage`
 * event keeps other open tabs in step.
 *
 * LEGACY_THEME_KEY is the key the home page used when it was the only themed page.
 * It is read as a fallback and removed on the next save, so nobody's choice is lost.
 *
 * Also swaps the no-js class, which hides the home filter controls for readers without
 * JavaScript (they would do nothing), and un-hides the app-page toggle, which is
 * rendered hidden for the same reason.
 */
const THEME_KEY = 'mathlab.theme';
const LEGACY_THEME_KEY = 'mathlab.home.theme';
function buildThemeBoot() {
  return `<script>
(function () {
  var d = document.documentElement;
  var KEY = '${THEME_KEY}', OLD = '${LEGACY_THEME_KEY}';
  d.className = d.className.replace(/\\bno-js\\b/, 'js');

  function read() {
    try { return localStorage.getItem(KEY) || localStorage.getItem(OLD) || 'auto'; }
    catch (e) { return 'auto'; }
  }
  function apply(pref, save) {
    if (pref === 'light' || pref === 'dark') d.setAttribute('data-theme', pref);
    else { pref = 'auto'; d.removeAttribute('data-theme'); }
    var btns = document.querySelectorAll('[data-theme-choice]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-pressed', String(btns[i].getAttribute('data-theme-choice') === pref));
    }
    if (save) {
      try { localStorage.setItem(KEY, pref); localStorage.removeItem(OLD); } catch (e) {}
    }
  }
  apply(read(), false);

  document.addEventListener('DOMContentLoaded', function () {
    apply(read(), false);
    var groups = document.querySelectorAll('.theme-toggle[hidden]');
    for (var i = 0; i < groups.length; i++) groups[i].hidden = false;
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-theme-choice]');
      if (b) apply(b.getAttribute('data-theme-choice'), true);
    });
  });
  window.addEventListener('storage', function (e) {
    if (e.key === KEY) apply(e.newValue || 'auto', false);
  });
})();
</script>`;
}

/*
 * Search, filter and sort. Progressive enhancement throughout: without it the page
 * still lists every app in config order. The theme toggle is wired by THEME BOOT.
 */
function buildHomeScript() {
  const noun = config.site.noun.toLowerCase();
  const nouns = config.site.nounPlural.toLowerCase();
  return `<script>
(function () {
  'use strict';

  /* ── library ── */
  var grid = document.getElementById('grid');
  if (!grid) return;
  var items = Array.prototype.slice.call(grid.children);
  var search = document.getElementById('search');
  var sort = document.getElementById('sort');
  var chips = Array.prototype.slice.call(document.querySelectorAll('#chips .chip'));
  var meta = document.getElementById('result-meta');
  var empty = document.getElementById('empty');
  var active = {};
  var labels = {};
  chips.forEach(function (c) {
    var id = c.getAttribute('data-cat');
    if (id) labels[id] = c.getAttribute('data-label');
  });

  function catLabel(li) { return labels[li.getAttribute('data-cat')] || ''; }
  var comparators = {
    newest: function (a, b) {
      var d = b.getAttribute('data-date').localeCompare(a.getAttribute('data-date'));
      return d || a.getAttribute('data-order') - b.getAttribute('data-order');
    },
    az: function (a, b) { return a.getAttribute('data-name').localeCompare(b.getAttribute('data-name')); },
    category: function (a, b) {
      return catLabel(a).localeCompare(catLabel(b)) || comparators.az(a, b);
    }
  };

  function render() {
    var q = search.value.trim().toLowerCase();
    var anyCat = Object.keys(active).length > 0;
    var shown = items.filter(function (li) {
      var okQ = !q || li.getAttribute('data-search').indexOf(q) > -1;
      var okC = !anyCat || active[li.getAttribute('data-cat')];
      return okQ && okC;
    });
    shown.sort(comparators[sort.value] || comparators.newest);

    items.forEach(function (li) { li.hidden = true; });
    shown.forEach(function (li, i) {
      li.hidden = false;
      li.querySelector('.idx').textContent = (i < 9 ? '0' : '') + (i + 1);
      grid.appendChild(li);
    });

    grid.hidden = shown.length === 0;
    empty.hidden = shown.length !== 0;
    meta.textContent = shown.length + ' of ' + items.length + ' ' +
      (items.length === 1 ? '${noun}' : '${nouns}') + ' shown';
  }

  chips.forEach(function (c) {
    c.addEventListener('click', function () {
      var id = c.getAttribute('data-cat');
      if (id) { if (active[id]) delete active[id]; else active[id] = true; }
      else active = {};
      var anyCat = Object.keys(active).length > 0;
      chips.forEach(function (o) {
        var oid = o.getAttribute('data-cat');
        o.setAttribute('aria-pressed', String(oid ? !!active[oid] : !anyCat));
      });
      render();
    });
  });
  search.addEventListener('input', render);
  sort.addEventListener('change', render);
  // A search typed before the script ran (or restored by the back button) still counts.
  render();
})();
</script>`;
}

function buildAbout() {
  return config.about
    .map(
      (c) =>
        `<li class="about-card">\n` +
        `  <h3>${icon(c.icon)}<span>${esc(c.title)}</span></h3>\n` +
        `  <p>${esc(c.body)}</p>\n</li>`
    )
    .join('\n');
}

/* ── app page regions ──────────────────────────────────────────────────────── */

function buildTopbar(app, index, total) {
  const num = String(index + 1).padStart(2, '0');
  return (
    `<div class="wrap">\n` +
    `  <a href="index.html">${icon('arrowLeft')}<span>All ${esc(config.site.nounPlural)}</span></a>\n` +
    `  <div class="topbar-end">\n` +
    `    <span class="crumb-meta">${esc(config.site.noun)} ${num} / ${String(total).padStart(2, '0')}</span>\n` +
    `    <div class="theme-toggle" role="group" aria-label="Colour theme" hidden>\n` +
    buildThemeToggle().replace(/^/gm, '      ') + `\n` +
    `    </div>\n` +
    `  </div>\n` +
    `</div>`
  );
}

function buildPageNav(app) {
  const items = app.sections
    .map((s) => `    <li><a href="#${s.id}">${esc(s.label)}</a></li>`)
    .join('\n');
  return `<div class="wrap">\n  <ul>\n${items}\n  </ul>\n</div>`;
}

/*
 * The #play block: a still screenshot of the app with a "Try it now!" link centred on
 * it. The link opens the app itself in the same tab (Back returns to this page), and
 * its ::after (chrome-css.js) stretches over the whole picture, so a click anywhere
 * on the preview does the same.
 *
 * The page used to embed the live app in an iframe. It now shows a picture instead,
 * made by tools/build-previews.js: a desktop shot, and a phone shot swapped in at the
 * same 640px breakpoint where the frame changes height. The frame keeps its per-app
 * size from site.config.js, and object-fit:cover fills it.
 */
function buildPlay(app) {
  const img = `assets/preview-${app.slug}.jpg`;
  const phone = `assets/preview-${app.slug}-phone.jpg`;
  return (
    `<div class="play-frame" data-app="${app.slug}">\n` +
    `  <picture>\n` +
    `    <source media="(max-width:640px)" srcset="${phone}">\n` +
    `    <img class="play-preview" src="${img}" alt="Screenshot of ${esc(app.title)}" decoding="async">\n` +
    `  </picture>\n` +
    `  <div class="play-scrim">\n` +
    `    <a class="btn-play-try" href="${app.payload}">Try it now!` +
    `<span class="sr-only"> Open ${esc(app.title)}</span></a>\n` +
    `  </div>\n` +
    `</div>\n\n` +
    `<p class="play-note">Works best on a screen at least 900&nbsp;px wide. ` +
    `Use your browser's Back button to return to this page.</p>`
  );
}

/*
 * Scroll-spy for the sticky section nav.
 *
 * Keyed off --scroll-offset, the same custom property the nav's `top` and every
 * section's `scroll-margin-top` use — keeping all three in sync is what makes an
 * anchor jump land on the section the nav says is current.
 *
 * It picks the LAST section whose top has crossed the line just under the sticky nav.
 * An earlier IntersectionObserver version picked the first still-intersecting section
 * instead, which is off by one: a section that has only just scrolled out still
 * overlaps the top of the observation band and beats the section actually being read.
 *
 * Progressive enhancement — without the script the nav is still a working anchor list.
 */
function buildScrollSpy(app) {
  const ids = app.sections.map((s) => s.id);
  return `<script>
(function () {
  var nav = document.querySelector('.page-nav');
  if (!nav) return;

  var ids = ${JSON.stringify(ids)};
  var links = {}, sections = [];
  ids.forEach(function (id) {
    var el = document.getElementById(id);
    var a = nav.querySelector('a[href="#' + id + '"]');
    if (el && a) { links[id] = a; sections.push(el); }
  });
  if (!sections.length) return;

  var offset = parseInt(
    getComputedStyle(document.documentElement).getPropertyValue('--scroll-offset'), 10
  ) || 60;

  var current = null, ticking = false;

  function update() {
    ticking = false;
    var line = offset + 16;
    var pick = sections[0];
    for (var i = 0; i < sections.length; i++) {
      if (sections[i].getBoundingClientRect().top <= line) pick = sections[i];
    }
    // The last section is often short enough that its top never reaches the line,
    // so at the bottom of the page select it explicitly.
    if (window.innerHeight + window.pageYOffset >= document.documentElement.scrollHeight - 2) {
      pick = sections[sections.length - 1];
    }
    if (pick.id === current) return;
    if (current && links[current]) links[current].removeAttribute('aria-current');
    current = pick.id;
    links[current].setAttribute('aria-current', 'true');
  }

  function onScroll() {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }

  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll, { passive: true });
  update();
})();
</script>`;
}

/*
 * The accessibility statement. Generated from config so it cannot drift from what
 * was actually measured, and worded to state the gaps rather than imply they aren't
 * there — an employer reading a portfolio can tell the difference.
 */
function buildA11y(app) {
  const parts = [];
  parts.push(
    `<h3>Accessibility, honestly</h3>`,
    `<p>The page around this app meets <strong>WCAG 2.1 AA</strong>: a skip link as the ` +
      `first focusable element, verified colour contrast on every token ` +
      `pair, visible focus rings, 44&nbsp;px touch targets, and full ` +
      `<code>prefers-reduced-motion</code> support.</p>`,
    `<p>The app itself, which opens from the "Try it now!" link, is an existing project, ` +
      `and it does not meet that bar ` +
      `in full. Specifically: ${esc(app.a11y.notes)}</p>`
  );

  if (app.storageKeys.length) {
    parts.push(
      `<p class="muted">This app saves progress in your browser's local storage ` +
        `(<code>${app.storageKeys.map(esc).join('</code>, <code>')}</code>). Nothing is sent ` +
        `anywhere. Safari clears script-written storage after about a week without a visit, ` +
        `so saved scores can disappear there — that is a browser policy, not a bug I can fix.</p>`
    );
  } else {
    parts.push(
      `<p class="muted">This app stores nothing — no local storage, no cookies, no analytics, ` +
        `no network requests of any kind.</p>`
    );
  }

  if (app.thirdParty.length) {
    parts.push(
      `<p class="muted">Third-party code: ` +
        app.thirdParty.map((t) => `${esc(t.name)} (${esc(t.license)})`).join(', ') +
        `, vendored into this repository rather than loaded from a CDN.</p>`
    );
  }

  return parts.join('\n');
}

/* ── footer ────────────────────────────────────────────────────────────────── */

function buildFooter(page, published) {
  const out = [];

  if (page.kind === 'app') {
    const i = published.findIndex((a) => a.slug === page.app.slug);
    const prev = i > 0 ? published[i - 1] : null;
    const next = i < published.length - 1 ? published[i + 1] : null;

    if (prev || next) {
      const cards = [];
      if (prev) {
        cards.push(
          `  <a class="prev" href="${prev.slug}.html">\n` +
            `    <span class="dir">${icon('arrowLeft')}<span>Previous</span></span>\n` +
            `    <span class="pt">${esc(prev.title)}</span>\n` +
            `    <span class="ps">${esc(prev.subtitle)}</span>\n  </a>`
        );
      }
      if (next) {
        cards.push(
          `  <a class="next" href="${next.slug}.html">\n` +
            `    <span class="dir"><span>Next</span>${icon('arrowRight')}</span>\n` +
            `    <span class="pt">${esc(next.title)}</span>\n` +
            `    <span class="ps">${esc(next.subtitle)}</span>\n  </a>`
        );
      }
      out.push(`<nav class="pager" aria-label="More ${esc(config.site.nounPlural)}">\n${cards.join('\n')}\n</nav>`);
    }

    out.push(
      `<p><a class="footer-back" href="index.html">${icon('arrowLeft')}` +
        `<span>Back to all ${esc(config.site.nounPlural)}</span></a></p>`
    );
  }

  out.push(`<p class="footer-disclaimer">${esc(config.site.disclaimer)}</p>`);

  const meta = [esc(config.site.name)];
  if (page.kind === 'app') {
    const i = published.findIndex((a) => a.slug === page.app.slug);
    meta.push(
      `${esc(config.site.noun)} ${i + 1} of ${published.length} — ${esc(page.app.title)}`
    );
  } else {
    meta.push(
      `${published.length} ${esc(
        plural(published.length, config.site.noun, config.site.nounPlural).toLowerCase()
      )}`
    );
  }
  meta.push('No tracking, no third-party requests');

  out.push(
    `<p class="footer-meta">` +
      meta.join('<span class="sep">·</span>') +
      `</p>`
  );

  return out.join('\n');
}

/* ── driver ────────────────────────────────────────────────────────────────── */

function main() {
  console.log("Applying site chrome for Dr. Cole's Math Lab …\n");

  /* -- config sanity, before touching any file ----------------------------- */
  const slugs = new Set();
  // The site-wide theme keys live in the same shared storage area as the apps' keys.
  const storage = new Map([[THEME_KEY, 'the site theme'], [LEGACY_THEME_KEY, 'the site theme']]);
  for (const theme of ['light', 'dark']) {
    const seen = new Map();
    for (const c of config.categories) {
      const col = c[theme].color.toLowerCase();
      must(!seen.has(col), `categories ${seen.get(col)} and ${c.id} share the ${theme} colour ${col} — colour must stay a unique per-category signal`, 'config');
      seen.set(col, c.id);
    }
  }
  for (const a of config.apps) {
    must(!slugs.has(a.slug), `duplicate slug "${a.slug}"`, 'config');
    slugs.add(a.slug);
    must(!!catById[a.category], `${a.slug}: category "${a.category}" is not in config.categories`, 'config');
    must(/^\d{4}-\d{2}-\d{2}$/.test(a.dateAdded || ''), `${a.slug}: dateAdded must be YYYY-MM-DD`, 'config');
    for (const k of a.storageKeys) {
      must(
        !storage.has(k),
        `localStorage key "${k}" is used by both ${storage.get(k)} and ${a.slug} — every app is served from one origin and shares one storage area, so these would collide`,
        'config'
      );
      storage.set(k, a.slug);
    }
    must(a.sections.length > 0 && a.sections[0].id === 'play', `${a.slug}: #play must be the first section`, 'config');
  }

  const published = config.apps.filter((a) => a.published);
  must(published.length > 0, 'no published apps', 'config');

  for (const a of published) {
    must(fs.existsSync(path.join(REPO, a.payload)), `${a.slug}: payload not found at ${a.payload}`, 'config');
    must(fs.existsSync(path.join(REPO, `${a.slug}.html`)), `${a.slug}: page not found at ${a.slug}.html`, 'config');
  }

  // Every <slug>.html at the repo root must correspond to a published app.
  for (const f of fs.readdirSync(REPO).filter((f) => f.endsWith('.html'))) {
    if (f === 'index.html') continue;
    const slug = f.replace(/\.html$/, '');
    must(
      published.some((a) => a.slug === slug),
      `${f} has no published entry in site.config.js — add one or delete the page`,
      'config'
    );
  }

  if (failures) {
    console.error(`\n✗ ${failures} config problem(s) — nothing written.\n`);
    process.exit(1);
  }

  const fonts = buildFontCss();
  const css = chromeCss(config);
  const hcss = homeCss(config);

  /* -- the page list ------------------------------------------------------- */
  const pages = [
    {
      kind: 'home',
      file: 'index.html',
      ogSlug: 'home',
      title: `${config.site.name} — ${config.site.metaTagline}`,
      description:
        `${published.length} interactive math ` +
        `${plural(published.length, 'app', 'apps')} you can use right in the browser — ` +
        `no download, no sign-up, no tracking. Built by ${config.site.author}.`,
    },
    ...published.map((a, i) => ({
      kind: 'app',
      app: a,
      index: i,
      file: `${a.slug}.html`,
      ogSlug: a.slug,
      title: a.og.title,
      description: a.og.description,
    })),
  ];

  /* -- rewrite each page --------------------------------------------------- */
  for (const page of pages) {
    const abs = path.join(REPO, page.file);
    const before = fs.readFileSync(abs, 'utf8');
    let html = before;
    const where = page.file;

    const apply = (name, body, comment, required) => {
      const next = fillRegion(html, name, body, comment);
      if (next === null) {
        must(!required, `missing ${name}:START / ${name}:END markers`, where);
        return;
      }
      html = next;
    };

    apply('META', buildMeta(page), 'html', true);
    apply('FONTS', fonts.css, 'css', true);
    apply('FOOTER', buildFooter(page, published), 'html', true);
    apply('THEME BOOT', buildThemeBoot(), 'html', true);

    if (page.kind === 'home') {
      // The home page has its own sheet; SITE CHROME is the app-page sheet and must
      // not leak onto it.
      must(!html.includes('/* SITE CHROME:START */'), 'home must not carry SITE CHROME markers', where);
      apply('HOME CHROME', hcss, 'css', true);
      apply('THEME TOGGLE', buildThemeToggle(), 'html', true);
      apply('HERO FACTS', buildHeroFacts(published), 'html', true);
      apply('CHIPS', buildChips(published), 'html', true);
      apply('APP GRID', buildAppGrid(config.apps), 'html', true);
      apply('ABOUT', buildAbout(), 'html', true);
      apply('HOME SCRIPT', buildHomeScript(), 'html', true);
    } else {
      apply('SITE CHROME', css, 'css', true);
      apply('TOPBAR', buildTopbar(page.app, page.index, published.length), 'html', true);
      apply('PAGENAV', buildPageNav(page.app), 'html', true);
      apply('PLAY', buildPlay(page.app), 'html', true);
      apply('A11Y', buildA11y(page.app), 'html', true);
      apply('SCROLLSPY', buildScrollSpy(page.app), 'html', true);
    }

    /* -- structural assertions on the finished page ----------------------- */
    const h1s = (html.match(/<h1[\s>]/g) || []).length;
    must(h1s === 1, `expected exactly one <h1>, found ${h1s}`, where);
    must(/<html lang="en"[\s>]/.test(html), 'missing <html lang="en">', where);
    must(/class="skip-link"/.test(html), 'missing the skip link', where);
    must(/<main[\s>]/.test(html), 'missing <main> landmark', where);
    must(/id="main"/.test(html), 'missing id="main" for the skip link target', where);

    // No external origins anywhere. This is the rule the whole site rests on, so it
    // is checked here as well as in check-external.js — cheap, and it fails at the
    // moment a stray CDN reference is introduced rather than months later.
    const urls = html.match(/\bhttps?:\/\/[^\s"'<>()]+/g) || [];
    for (const u of urls) {
      const ok = u.startsWith(config.site.origin) || u.startsWith('http://www.w3.org/');
      must(ok, `external URL in markup: ${u}`, where);
    }

    if (page.kind === 'app') {
      must(/id="play"/.test(html), 'missing #play section', where);
      for (const s of page.app.sections) {
        must(new RegExp(`id="${s.id}"`).test(html), `missing section #${s.id}`, where);
      }
      // The preview pictures are made by tools/build-previews.js; a page pointing at a
      // missing one shows an empty box. A warning, not a failure: build-previews measures
      // the frame on the page this script writes, so for a new app this script has to
      // run (and write the page) before its pictures can exist.
      for (const f of [`assets/preview-${page.app.slug}.jpg`, `assets/preview-${page.app.slug}-phone.jpg`]) {
        if (!fs.existsSync(path.join(REPO, f))) {
          console.warn(`  ⚠ [${where}] missing ${f} — run: node tools/build-previews.js ${page.app.slug}`);
        }
      }
    }

    if (failures) continue;

    const changed = html !== before;
    fs.writeFileSync(abs, html);
    console.log(`  ${changed ? '✓ updated' : '· unchanged'}  ${page.file}`);
  }

  /* -- payload stylesheets ------------------------------------------------- */
  /*
   * Each embedded app is a separate document, so it needs its own copy of the
   * @font-face rules — the page's fonts do not carry over to it.
   * Any stylesheet under apps/ carrying FONTS markers gets filled here.
   */
  const appsDir = path.join(REPO, 'apps');
  if (fs.existsSync(appsDir)) {
    for (const slug of fs.readdirSync(appsDir)) {
      for (const name of ['styles.css', 'style.css']) {
        const abs = path.join(appsDir, slug, name);
        if (!fs.existsSync(abs)) continue;
        const before = fs.readFileSync(abs, 'utf8');
        const next = fillRegion(before, 'FONTS', fonts.css, 'css');
        if (next === null) {
          must(false, `apps/${slug}/${name} has no FONTS markers — the embedded app would fall back to system fonts`, 'payload');
          continue;
        }
        // Strip comments and the base64 payloads before checking — a comment that
        // mentions @import is documentation, not a reference.
        const live = next
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/data:font\/woff2;base64,[A-Za-z0-9+/=]+/g, '');
        must(!/@import/.test(live), `apps/${slug}/${name} has an @import`, 'payload');
        must(!/https?:\/\//.test(live), `apps/${slug}/${name} references an external URL`, 'payload');
        if (next !== before) fs.writeFileSync(abs, next);
        console.log(`  ${next !== before ? '✓ updated' : '· unchanged'}  apps/${slug}/${name}`);
      }
    }
  }

  /* -- wordmark → home link ------------------------------------------------ */
  /*
   * Every app gets a "Dr. Cole's Math Lab" wordmark in its top-left corner that links
   * back to the site's home page. Done here rather than in each app because the apps
   * are vendored or built from upstream, and a re-vendor would drop a hand edit; this
   * script runs after every vendor. Idempotent.
   *
   * Two cases:
   *  - The app already has a wordmark (class="wordmark") in its own top bar: it is
   *    rewritten as a link, keeping the app's own styling.
   *  - The app has none (the full-screen games): a HOME LINK region is inserted right
   *    after an anchor in its markup, listed in HOME_LINK_ANCHORS. 'corner' pins it to
   *    the top-left of that element (the start screen); 'inline' puts it in the flow.
   *    It carries its own <style>, so it does not depend on the app's stylesheet.
   *    If an anchor disappears upstream this fails loudly instead of silently dropping it.
   */
  const HOME_HREF = '../../index.html';
  const HOME_LINK_ANCHORS = {
    // Inside the start menu overlay (position: fixed, full screen).
    // a11y.css centres it with `.overlay > :first-child { margin-top: auto }`; the
    // inserted <style> becomes the first child, so the title gets that rule back here.
    'balancing-act': {
      after: '<div id="menu" class="overlay">', mode: 'corner',
      css: '#menu > .title{margin-top:auto}@media (max-width:700px){#menu{padding-top:56px}}',
    },
    // Inside the start overlay, which covers the play area below the score bar.
    'real-number-monsters': { after: '<div id="title-overlay" class="overlay">', mode: 'corner' },
    // Inside the main-menu screen (position: absolute, full screen).
    // On phones the menu panel reaches the top-left corner; push it below the link.
    'tiger-trail': {
      after: '<div id="screen-menu" class="screen visible">', mode: 'corner',
      css: '@media (max-width:640px){#screen-menu{padding-top:calc(48px + env(safe-area-inset-top))}}',
    },
    // At the very top of the page, above the subtitle line.
    'transform-lab': { after: '<div class="app">', mode: 'inline' },
  };
  const homeLinkBody = ({ mode, css = '' }) => [
    '<style>',
    '.mathlab-home{display:inline-block;padding:4px 11px;border-radius:999px;' +
      'background:rgba(10,14,30,.78);border:1px solid rgba(0,212,255,.35);' +
      'font-family:inherit;font-size:13px;font-weight:900;line-height:1.3;letter-spacing:.02em;color:#00d4ff;' +
      'text-decoration:none;white-space:nowrap}',
    '.mathlab-home b{color:#fff;font-weight:900}',
    '.mathlab-home:hover{border-color:#00d4ff}',
    '.mathlab-home:focus-visible{outline:3px solid #00d4ff;outline-offset:2px}',
    mode === 'corner'
      ? '.mathlab-home{position:absolute;top:calc(10px + env(safe-area-inset-top));' +
        'left:calc(10px + env(safe-area-inset-left));z-index:1}'
      : '.mathlab-home{margin:10px 0 4px}',
    ...(css ? [css] : []),
    '</style>',
    `<a class="mathlab-home" href="${HOME_HREF}"><b>Dr. Cole&rsquo;s</b> Math Lab</a>`,
  ].join('\n');

  const wordmarkRe = /<(span|a)\b([^>]*\bclass="wordmark"[^>]*)>([\s\S]*?)<\/\1>/;
  for (const slug of fs.existsSync(appsDir) ? fs.readdirSync(appsDir) : []) {
    const abs = path.join(appsDir, slug, 'index.html');
    if (!fs.existsSync(abs)) continue;
    const before = fs.readFileSync(abs, 'utf8');
    let next = before;
    const m = wordmarkRe.exec(before);
    const anchor = HOME_LINK_ANCHORS[slug];
    if (m) {
      next = before.replace(m[0],
        `<a class="wordmark" href="${HOME_HREF}" style="text-decoration:none">${m[3]}</a>`);
    } else if (anchor) {
      const body = homeLinkBody(anchor);
      next = fillRegion(before, 'HOME LINK', body);
      if (next === null) {
        if (!must(before.split(anchor.after).length === 2,
                  `apps/${slug}/index.html: expected "${anchor.after}" exactly once — the home link has nowhere to go`,
                  'home-link')) continue;
        next = before.replace(anchor.after,
          `${anchor.after}\n<!-- HOME LINK:START -->\n${body}\n<!-- HOME LINK:END -->`);
      }
    } else {
      must(false, `apps/${slug}/index.html has no wordmark and no entry in HOME_LINK_ANCHORS`, 'home-link');
      continue;
    }
    if (next !== before) fs.writeFileSync(abs, next);
    console.log(`  ${next !== before ? '✓ updated' : '· unchanged'}  apps/${slug}/index.html  (home link)`);
  }

  /* -- service-worker cache names ------------------------------------------ */
  /*
   * A cache-first service worker with a hardcoded version string is the nastiest
   * failure mode available here: ship a payload change without bumping it and every
   * previous visitor keeps the old build permanently, with nothing to indicate it.
   *
   * So the version is not a rule anyone has to remember — it is derived from a hash of
   * the payload. Change any file in the app folder and the cache name changes with it.
   */
  for (const slug of fs.existsSync(appsDir) ? fs.readdirSync(appsDir) : []) {
    const swPath = path.join(appsDir, slug, 'sw.js');
    if (!fs.existsSync(swPath)) continue;

    const dir = path.join(appsDir, slug);
    const hash = crypto.createHash('sha256');
    // sw.js is excluded from its own hash — including it would be self-referential.
    for (const rel of listFiles(dir).filter((f) => f !== 'sw.js').sort()) {
      hash.update(rel);
      hash.update(fs.readFileSync(path.join(dir, rel)));
    }
    const name = `${slug}-${hash.digest('hex').slice(0, 10)}`;

    const before = fs.readFileSync(swPath, 'utf8');
    const next = fillRegion(before, 'CACHE NAME', `const CACHE = '${name}';`, 'css');
    if (next === null) {
      must(false, `apps/${slug}/sw.js has no CACHE NAME markers — its cache version cannot be derived`, 'sw');
      continue;
    }
    if (next !== before) fs.writeFileSync(swPath, next);
    console.log(`  ${next !== before ? '✓ updated' : '· unchanged'}  apps/${slug}/sw.js  (cache: ${name})`);
  }

  if (failures) {
    console.error(`\n✗ ${failures} problem(s) found.\n`);
    process.exit(1);
  }

  console.log(
    `\n  fonts inlined: ${(fonts.bytes / 1024).toFixed(1)} KB raw ` +
      `→ ~${((fonts.bytes * 4) / 3 / 1024).toFixed(0)} KB base64 per page`
  );
  console.log(`  ${published.length} published, ${config.apps.length - published.length} in progress\n`);
  console.log('Done. Now run: node tools/check-external.js\n');
}

main();
