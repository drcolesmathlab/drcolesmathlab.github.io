# Dr. Cole's Math Lab

A portfolio site for a set of interactive math apps. Each app's page shows a still
preview of the app with a **Try it now!** link over it; the link opens the real, working
app in the same tab — not a video, not an app-store link.

Live at `https://drcolesmathlab.github.io` (GitHub Pages, canonical) and
`https://drcolesmathlab.dr-stock-investing.workers.dev` (Cloudflare Worker). See
*Deploying* below for why the canonical host is GitHub Pages.

---

## The one rule

> **No external-origin requests. Every asset ships in this repository. Every page renders
> correctly from a checkout, offline, with no build step.**

No CDN scripts. No Google Fonts. No analytics. No third-party anything. A page that
depends on a CDN can break invisibly months later, with no way to hotfix a link someone
already shared — and the whole value of this site is that shared links keep working.

`node tools/check-external.js` enforces this, and the chrome generator runs the same
check on every page it writes. Both exit non-zero on a violation.

---

## Layout

```
index.html                  home — search, category filter, sort, light/dark/auto theme
<slug>.html                 one page per app; previews the app, links to it, explains it
apps/<slug>/                the app itself, self-contained, relative paths only
assets/fonts/               woff2 source files + OFL licence text
assets/og-<slug>.png        1200x630 social preview cards
assets/preview-<slug>.jpg   the still preview each app page shows (+ -phone.jpg)
tools/site.config.js        SINGLE SOURCE OF TRUTH — read this first
tools/apply-site-chrome.js  regenerates every shared region of every page
tools/lib/home-css.js       the home page stylesheet (light / dark / auto)
tools/lib/chrome-css.js     the app-page stylesheet (light / dark / auto)
tools/check-contrast.js     measures every home and app-page colour pair against WCAG AA
tools/build-transform-lab.js  vendors Transform Lab (ES modules → one classic script)
tools/vendor-tiger-trail.js   vendors Tiger Trail (copy + five documented patches)
tools/vendor-balancing-act.js vendors Balancing Act (copies six files BY NAME — see below)
tools/build-real-number-monsters.js  builds Real Number Monsters (Vite → one classic script)
tools/vendor-squares-cubes.js vendors Squares & Cubes Explorer (lifts its inline <style> into styles.css)
tools/vendor-power-crusher.js vendors Power Crusher (byte-for-byte; file list read from its index.html)
tools/vendor-scientific-notation-explorer.js  vendors Scientific Notation Explorer (same pattern)
tools/check-external.js     the no-external-origins gate
tools/test-slope-laser.js   Slope Laser's own test: puzzle generator, answer checking, contrast
tools/build-previews.js     screenshots each app into assets/preview-<slug>(-phone).jpg
tools/og-cards.html         card templates
tools/build-og-cards.js     screenshots them into assets/
.nojekyll                   stops Jekyll from reinterpreting anything
_headers                    Cloudflare response headers (GitHub Pages ignores it)
_redirects                  Cloudflare rewrites: / and apps/tiger-trail/ → their index.html
wrangler.jsonc              Cloudflare Worker config (static assets, no script)
.assetsignore               what the Worker must NOT publish — .git, tools/, README …
```

---

## Adding an app

1. Add an entry to `apps` in [`tools/site.config.js`](tools/site.config.js). Array order
   drives the prev/next pager and OG filenames. Give it a `category` id from
   `categories` (algebra, geometry, stats, testprep, games — confirm with Dr. Cole before
   adding a new one) and a `dateAdded` (`YYYY-MM-DD`), which drives "Newest first" on the
   home page. `grade` is optional and adds a grade tag to the home card; leave it off
   until the band is confirmed.
2. Copy the app's files into `apps/<slug>/` so its `payload` path resolves. Relative
   paths only; no CDN references.
3. Give its stylesheet a `/* FONTS:START */` … `/* FONTS:END */` marker pair so the
   generator can inject the fonts (each app is a separate document — its page's
   fonts do not cross the boundary).
4. Copy `transform-lab.html` to `<slug>.html` and rewrite the prose sections. Leave every
   `<!-- NAME:START -->` … `<!-- NAME:END -->` region alone; the generator owns those.
5. Set `published: true` and run:

   ```bash
   node tools/apply-site-chrome.js && node tools/build-previews.js <slug> && node tools/check-external.js && node tools/check-contrast.js && node tools/build-og-cards.js
   ```

   The generator warns that the app's preview pictures are missing until
   `build-previews.js` has run; that is expected the first time.

Apps with `published: false` are left off the home page and out of the pager.

There is deliberately **no add/edit UI on the site** — no button, form or admin panel.
The app list changes only by editing `site.config.js` and redeploying.

### What the generator owns

Everything between these markers is regenerated on every run. **Edits inside them are
lost.** Everything outside is hand-authored and never touched.

| Marker | Where | What |
|---|---|---|
| `META` | every page | canonical, OG, Twitter, theme-color |
| `FONTS` | every page + payload CSS | `@font-face` blocks, base64 |
| `CACHE NAME` | payload `sw.js` | service-worker cache version, hashed from the payload |
| `THEME BOOT` | every page | pre-paint theme script + toggle wiring (one copy, shared) |
| `SITE CHROME` | app pages | the light/dark/auto app-page stylesheet |
| `HOME CHROME`, `THEME TOGGLE` | home | light/dark/auto stylesheet, toggle buttons |
| `HERO FACTS`, `CHIPS`, `APP GRID`, `ABOUT`, `HOME SCRIPT` | home | fact pills, filter chips, cards, about cards, search/filter/sort script |
| `TOPBAR`, `PAGENAV`, `PLAY`, `A11Y`, `SCROLLSPY` | app pages | chrome (incl. theme toggle) + preview and "Try it now!" link + a11y statement |
| `FOOTER` | every page | pager, disclaimer, footer meta |

The generator is idempotent — run it twice, get no diff. That property is worth
protecting; it's what makes it safe to run on every edit.

### What it refuses to do

`apply-site-chrome.js` fails loudly rather than emitting a broken site. It stops on:
duplicate slugs; two apps sharing a category colour (colour has to stay a unique signal);
a `localStorage` key claimed by two apps (every app is served from this one origin, so
they share one storage area and those really would collide); a missing payload; a
`<slug>.html` with no config entry; `#play` not being the first section; a page without
exactly one `<h1>`, without a skip link, or without `<main id="main">`; and any external
URL in the output. A missing preview picture is a warning, not a failure (see *Adding an
app*).

---

## The preview, not the live app

Each app page used to embed the live app in an iframe, with an "Open full screen" link
below it. Since 2026-12-21 the `#play` section shows a still screenshot instead, with a
**Try it now!** link centred on it that opens the app (its `payload`) in the same tab.
Clicking anywhere on the picture does the same: the link's `::after` is stretched over
the whole frame, so it is still one link and one tab stop.
The browser's Back button returns to the page.

- The pictures are made by `node tools/build-previews.js`, which opens each `<slug>.html`
  at 1440x900 and 390x844, measures the `.play-frame` box, then photographs the app on
  its own at exactly that size, in a fresh browser (no saved progress). The phone
  picture is swapped in below 640 px, the same breakpoint where the frame changes height.
- **A picture does not update itself.** Run `build-previews.js` again (all apps, or
  `node tools/build-previews.js <slug>`) whenever an app's look changes.
- The frame keeps each app's own size from `frame` in `site.config.js`.
- The dark scrim and the button use the dark theme's colours in both themes, because the
  screenshots are dark in both.

---

## Why the apps are separate documents

The apps are no longer embedded in the page (see *The preview, not the live app*), but
the reasoning below is why each one is still its own document under `apps/<slug>/`
rather than inlined into its page.

Spec §1 originally asked for one self-contained `.html` file per page. That was written
for hand-built 30 KB arcade games. These are full-screen applications, and inlining them
into a shared page breaks them in six independent ways:

| Problem | Where |
|---|---|
| `window.Storage` is overwritten, shadowing the DOM interface | Tiger Trail `src/storage.js:161` |
| six `export function init()` in one scope | Transform Lab `src/js/modules/*.js` |
| canvas sized from `window.innerHeight` — correct in a frame, wrong on a long page | `canvas.js:64`, `game.js:97` |
| `*`, `body`, `h1` styled directly, plus two `position:fixed` full-viewport overlays | Transform Lab `styles.css` |
| `<style>` injected into `document.head` at runtime | `canvas.js:89` |
| document-level `touchmove` `preventDefault` would kill page scrolling on mobile | Tiger Trail `main.js:33` |

Keeping each app its own document (first in an iframe, now opened directly) fixes all six
with **zero edits to app internals**, and lets each app keep its
own `<h1>` without breaking the one-per-page rule.

A relative, same-repo iframe has no third-party dependency, no DNS, no version drift —
it satisfies the *rationale* of the original rule completely. So the promise is restated
as the one at the top of this file, which is a promise this repo can actually keep.

If an app is ever embedded in an iframe again: **do not add a `sandbox` attribute.** It
creates an opaque origin, which kills `localStorage` (saved scores) and blocks the
`AudioContext` unlock gesture. The only "safe" value would be
`allow-scripts allow-same-origin allow-popups allow-modals`, which is equivalent to
omitting it.

---

## Why the fonts are base64 `data:` URIs

Chrome fetches `@font-face` in CORS mode. From a `file://` page the origin is opaque, the
fetch fails, and the browser quietly falls back to the next family in the stack. The page
still renders — just in the wrong typeface. That is a regression nobody notices, and it
would have silently broken the offline-from-disk promise for the most common browser.

A `data:` URI has no origin and no CORS check, so it works everywhere. Cost is ~76 KB of
base64 per page, which gzips down substantially over the wire.

The `.woff2` files stay committed under `assets/fonts/` as the source of truth. That is
also what satisfies the OFL requirement that the licence travel with a redistributed font
— see [`LICENSE-apps.md`](LICENSE-apps.md).

Nunito ships from Google as a **variable** font, so one 38 KB file covers the whole
400–900 range and the browser interpolates real weights instead of faking them. Space
Mono needs both 400 and 700, because every coordinate label the app paints onto the
canvas uses `bold …px "Space Mono"` and canvas text cannot fake a bold cleanly.

---

## Colour contrast

Measured, not assumed. WCAG 2.1 AA needs **4.5:1** for normal text and **3:1** for large
text (≥24 px, or ≥19 px bold) and for UI-component boundaries.

| Token | Hex | Role | on `--bg` | on `--sf` | on `--sf2` |
|---|---|---|---|---|---|
| `--pre` | `#ffffff` | headings | 20.19:1 | 19.42:1 | 18.20:1 |
| `--tx` | `#eef2ff` | body text | 18.06:1 | 17.37:1 | 16.28:1 |
| `--rc` | `#00ff7f` | green accent | 15.01:1 | 14.44:1 | 13.53:1 |
| `--oc` | `#ffcc00` | gold accent | 13.36:1 | 12.85:1 | 12.04:1 |
| `--tc` | `#00d4ff` | cyan accent | 11.41:1 | 10.97:1 | 10.28:1 |
| `--or` | `#ff9500` | orange accent | 9.18:1 | 8.83:1 | 8.28:1 |
| `--dc` | `#ff3355` | red accent | 5.63:1 | 5.42:1 | 5.08:1 |
| `--ax` | `#bb55ff` | purple accent | 5.63:1 | 5.42:1 | 5.08:1 |
| `--mu` | `#7a83a8` | muted text | 5.42:1 | 5.22:1 | 4.89:1 |

**One token was changed from the source brand.** `--mu` was `#6b7498`, which measures
**4.40 / 4.23 / 3.97** — below the 4.5:1 floor on all three surfaces. It carries
subtitles, card copy, tags and footer meta, so it is the single most-used text colour
after `--tx`. Lightened to `#7a83a8`. Everything else is carried over unchanged.

Passing the ratio is not the same as being readable: the saturated neons are used as
accents, borders, badges and large headings, not as small paragraph text.

---

## Accessibility

The site chrome — every app page, and everything on it — is held to WCAG 2.1 AA:
skip link as the first focusable element, landmark elements, one `<h1>` per page, real heading
hierarchy, visible focus rings, 44 px touch targets, verified contrast, and full
`prefers-reduced-motion` support including the spinning logo the source app never
guarded.

The apps themselves are existing projects and do not all meet that bar. Rather than
paper over it, each page carries a generated **"Accessibility, honestly"** block naming
the specific gaps — sourced from `a11y` in the config so it cannot drift from what was
actually tested. For Transform Lab that means saying plainly that dragging a shape has
no keyboard equivalent and canvas state is not announced.

Cheap, attribute-only improvements *were* made to the vendored app: `tabindex="0"`,
`role="img"` and a descriptive `aria-label` on each of the six canvases, a
reduced-motion guard, and a visible note about what needs a pointer.

**Every page has the same Light / Dark / Auto toggle, and one choice covers the whole
site.** The home page has it in its header; each app page has it in the top bar. The
choice is saved in `localStorage` under `mathlab.theme`, a tiny script in `<head>` (the
`THEME BOOT` region, identical on every page) applies it before first paint so it never
flashes, Auto follows `prefers-color-scheme` live, and a change in one tab is picked up
by the site's other open tabs. The old home-only key, `mathlab.home.theme`, is still read
as a fallback and removed on the next save, so an existing choice carries over. Without
JavaScript the app-page toggle is hidden (it would do nothing) and the page follows the
OS theme.

**Only the page around the app changes; the apps stay dark.** Each app is its
own document with its own dark design, and theming them means editing each app's CSS —
a separate project. The preview frame's background (`--frame-bg`) is kept dark in both
themes so a light page never shows a bright seam around a dark picture. The light app-page palette is
in `tokensLight` in `tools/site.config.js`; every neon accent is darkened there until it
clears 4.5:1 on the light surfaces, and `node tools/check-contrast.js` measures it.

The home page also has search (across name, subtitle, description, category and topic
tags), multi-select category chips with per-category counts, and a Newest / A→Z /
By-category sort. The count is announced through an `aria-live` region. It is progressive
enhancement: with JavaScript off, every card still renders and the controls are hidden.
Chips for categories with no apps are not rendered.

The home palette comes from the design mockup, checked by `node tools/check-contrast.js`
(114 pairs across home and app pages, both themes). Three mockup values failed AA and were changed: `--text-faint`
(light and dark, 4.20 and 4.40:1 on `--border-soft`) and the pressed-button text in dark
mode (white on `#60A5FA` was 2.54:1, now `#060810`). The mockup's decorative grey
(`#9AA0AF`, 2.6:1) is not used.

---

## Deploying

The same `main` branch is served two ways, with no build step:

- **GitHub Pages: `https://drcolesmathlab.github.io` (canonical).** `site.origin` in
  `tools/site.config.js` points here, so canonical, `og:url` and `og:image` all do too.
- **Cloudflare Worker: `https://drcolesmathlab.dr-stock-investing.workers.dev`.** Static
  assets only — no script. Every page works here, but **share the github.io links**:
  LinkedIn's Post Inspector cannot load any page on `workers.dev` ("We cannot display a
  preview for this URL"), so a shared workers.dev link gets no card. The likely cause is
  Cloudflare's bot protection treating LinkedInBot as a bad bot; `workers.dev` is
  Cloudflare's domain, not ours, so there is nowhere to add a rule letting it through.
  A custom domain on the Worker would give us that zone (see below).

### How the Cloudflare Worker is set up

The dashboard project (**Workers & Pages → drcolesmathlab**) is connected to this repo
and redeploys on every push to `main`. Build settings: **no build command**, deploy
command **`npx wrangler deploy`**. Everything else lives in committed files:

- **`wrangler.jsonc`** — Worker name `drcolesmathlab` (must match the dashboard), assets
  served from the repo root, `workers_dev` on, **preview URLs off**. Without this file,
  `wrangler deploy` generates its own config on the build machine — and that generated
  config is what published `.git/` as public files on the very first deploy.
- **`.assetsignore`** — because the Worker serves the repo root, *anything not listed
  here is public*. It excludes `.git`, `tools/`, `README.md`, `wrangler.jsonc`, the dot
  files and `.wrangler/`. **Never remove `.git` from it.** `LICENSE-apps.md` and
  `assets/fonts/OFL-*.txt` are deliberately public (the OFL requires the licence to
  travel with the fonts).
- **`html_handling: "none"`** — every file is served at exactly its own path, with no
  automatic `/foo.html → /foo` redirects. Cloudflare's default does redirect, and in a
  local `wrangler dev` test that broke the embedded app frames and left Tiger Trail's
  frame without a working service worker. The site's URLs are the real file paths, the
  same as from disk and on GitHub Pages.
- **`_redirects`** — with `html_handling: "none"` a directory URL doesn't map to its
  `index.html` by itself, so `/` and `/apps/tiger-trail/` (which Tiger Trail's service
  worker precaches) are rewritten — status `200`, not a redirect. If you add another app
  with a service worker that caches `./`, add a line for it.
- **`_headers`** — `nosniff`, a referrer policy, `SAMEORIGIN` framing, and revalidation
  for `.html` and Tiger Trail's `sw.js`. Don't use `X-Frame-Options: DENY`; the app
  pages frame their own apps.

To check a change the way Cloudflare will serve it, run `npx wrangler dev` from the repo
root and open `http://localhost:8787`. `/.git/config`, `/tools/…` and `/README.md` must
all be 404.

Preview (non-`main`) branch builds are **switched off** in the dashboard (**Settings →
Build → Previews Base → Builds for Preview branches**). With preview URLs off they only
ever failed, which put a red *Workers Builds* check on every PR.

**Custom domain later:** add it in the Worker's **Settings → Domains & Routes**, confirm a
page on it passes LinkedIn's Post Inspector (allow LinkedInBot in the zone's security
settings if it doesn't), then set
`site.origin` to it, run `node tools/apply-site-chrome.js`, update the URLs in
`tools/og-cards.html`, re-render the cards and commit.

Before sharing a new or changed URL, paste it into LinkedIn's Post Inspector to confirm
the card renders. LinkedIn caches aggressively, so check before you share, not after.

`tools/build-og-cards.js` needs a desktop Chrome/Chromium with Nunito available (a Mac
has it via the page's font stack). On a headless Linux box the cards render in a
fallback font, so check the PNGs before committing them.

---

## Verifying a change

```bash
node tools/apply-site-chrome.js   # regenerate; fails loudly on a structural problem
node tools/apply-site-chrome.js   # run twice — the second run must produce no diff
node tools/check-external.js      # must report zero external origins
node tools/check-contrast.js      # every home + app-page colour pair, both themes, must pass AA
```

Then, manually:

- Open every `.html` from disk with Wi-Fi off, in Chrome, Firefox and Safari. Check the
  headings render in **Nunito, not Helvetica** — that is the check that catches a font
  regression, and it is easy to miss.
- DevTools → Network, sort by domain. Every row must be this origin or `(data:)`.
- Tab through each page with the mouse unplugged: skip link first, then the **Try it
  now!** link must show a visible focus ring and open the app with Enter.
- Force `prefers-reduced-motion: reduce` — the logo must stop spinning.
- Theme: try each button on the home page and on an app page, reload (the choice must
  stick), move between pages (it must carry over), then pick Auto and flip the OS theme
  (the page must follow).
- Home page: Search "factors", toggle chips, change sort,
  and check the "N of M apps shown" line updates. Turn JS off — all cards must still show.
- Run axe DevTools or Lighthouse on each page and on each app itself. Expect findings in
  the apps; record them in the `#limits` copy rather than hiding them.
- Check 375 / 768 / 1280 / 1920 px widths.

---

## Notes carried forward

- **Transform Lab is built, not copied.** Its upstream is nine ES modules, and ES modules
  do not load from `file://` in any browser. `tools/build-transform-lab.js` concatenates
  them into one classic script. It sources exclusively from `src/` — the upstream repo
  also has a stale v1 `css/`+`js/` duplicate and a stale v2.6 `dist/` hardcoded to
  `/Dr-Coles-Transform-Lab/` that would 404 here.
- **Challenge mode needs vertical room.** It generates a random chain of transformations
  and retries 80 times to find one that fits the canvas. Below roughly 620 px of frame
  height it runs out of attempts and shows only the starting shape. That is why the frame
  floor in the config is 620 px and not the 560 px originally planned — measured, not
  guessed. The behaviour is inherited from upstream and reproduces there too.
- **Service-worker cache names are derived, not written.** Tiger Trail ships a
  cache-first service worker. The classic failure mode is shipping a payload change
  without bumping its version constant, which leaves every previous visitor on the old
  build permanently with no signal anything is wrong. So the version is not a rule
  anyone has to remember: `apply-site-chrome.js` hashes everything in the app folder and
  writes the cache name between the `CACHE NAME` markers in `sw.js`. Change any file and
  the cache name changes with it. Do not replace it with a literal.

  Scope is also safe by construction: a worker's maximum scope is its own directory, so
  one at `apps/tiger-trail/sw.js` can never reach the rest of the site. Registration is
  guarded to `http(s)`, so it no-ops when the page is opened from disk. If you add
  another app with a worker, keep it in the app folder and give it the same markers.
- **Namespace new localStorage keys** as `mathlab.<slug>.<key>`. Every app is served
  from this one origin, so they all share one storage area. The existing apps happen not to collide; the generator asserts
  it stays that way.
- **Never `cp -R` the Balancing Act source folder.** Its upstream `tpt-package/` holds
  ~69 MB of video plus another party's commercial branding and Terms-of-Use PDFs, and
  this repo is public. `tools/vendor-balancing-act.js` copies six files by name and then
  asserts nothing else came along — keep it that way if you ever re-vendor.
- **Balancing Act's accessibility layer is ours, not upstream.** `apps/balancing-act/a11y.css`
  and `js/a11y.js` add the screen-reader announcements, dialog focus, control names,
  contrast, target size, zoom reflow and the two-column landscape layout (24 px minimum
  text, from 840 px wide) without touching the game's own files. The vendor
  script keeps them, re-links them, and fails if either is missing. Edit them here; never
  copy them upstream by hand-merging into `game.js`.
- **Balancing Act's losing rules are ours too, but they live in `game.js`.** SUBMIT a
  wrong x, or take a next step while the figure is tipped, and the run ends, with the
  WIPEOUT panel (over the work log) saying why and offering Last Valid Step, Retry or
  New Game (the "losing" section of `apps/balancing-act/js/game.js`, plus the how-to text
  and WIPEOUT markup the vendor script patches into `index.html`).
  Upstream does not have them yet, so `tools/vendor-balancing-act.js` refuses to copy an
  upstream `game.js` without `function tippedReason(`. `docs/balancing-act-upstream/` holds
  the patch and CSS to apply upstream first, with steps; the vendor script then goes ahead
  and skips its own `index.html` edits that upstream already has.
- **Balancing Act's number modes are ours too** (Integer, Decimal and Fraction, chosen
  along the bottom of the menu; `js/algebra.js`, `js/game.js`, `index.html`, and their
  styles in `a11y.css`). The vendor script likewise refuses an upstream `algebra.js`
  without `function setNumbers(`; `docs/balancing-act-upstream/number-modes.patch` and
  `number-modes.css` carry them upstream. The chosen mode is saved under
  `mathlab.balancing-act.numbers`.
- **Real Number Monsters is built, not copied.** Upstream
  (`drstockinvesting/real-number-monsters`) is a Vite project of ES modules, and Vite's
  normal output is a `type="module"` script, which does not load from `file://`.
  `tools/build-real-number-monsters.js` runs upstream's own Vite (so `npm ci` in a sibling
  checkout at `../real-number-monsters` first, or set `RNM_SRC`) with an override config
  that emits one classic IIFE `game.js`, a `game.css`, and an `index.html` with a `defer`
  script and no `crossorigin`. No game code is changed. The stylesheet is deliberately
  `game.css`, not `style.css`: the game uses a system font stack everywhere, so the
  generator's base64 font injection would be ~76 KB of dead weight. Its storage keys
  (`rnm-best`, `rnm-muted`, `rnm-touchbar`) are kept as upstream wrote them; they are
  already prefixed and listed in the config for the collision check. After any upstream
  change, re-run the script — the site's copy does not update by itself.
- **Power Crusher is vendored, not built, and is still growing.** Upstream
  (`drcolesmathlab/power-crusher`) was written for this site: classic IIFE scripts, an
  empty FONTS block, and storage only under `mathlab.power-crusher.progress` and
  `.settings`. `tools/vendor-power-crusher.js` copies it unchanged (the generator then
  fills its FONTS block) from a sibling checkout at `../power-crusher` (or a path given
  as the first argument). The files it
  copies are exactly `index.html`, `styles.css` and the `<script src>` tags in that
  `index.html`, so upstream's developer test bench (`sandbox.html`), tests and design
  notes never ship. All seven modes are built, and Mixed Practice has its step workspace (checking that
  each step is a valid property move is still to come); after each new phase merges upstream, re-run the script and the generator, and
  update the page's *Honest limits*.
- **Scientific Notation Explorer is vendored, not built, and is still growing.** Upstream
  (`drcolesmathlab/scientific_notation_explorer`) follows Power Crusher's pattern: classic
  scripts, an empty FONTS block, and two storage keys,
  `mathlab.scientific-notation-explorer.progress` and `.settings` (the sound on/off
  choice, added 2026-10-14).
  `tools/vendor-scientific-notation-explorer.js` copies it unchanged (the generator then
  fills its FONTS block) from a sibling
  checkout at `../scientific_notation_explorer`. The file list comes from its
  `index.html`, so upstream's `design/` notes and tests never ship. Published on
  2026-10-13 at Dr. Cole's direction with Level 1's *Powers of 10* exploration. Level 2's
  *Scientific Notation* exploration (Part 1) was added the same day; it plays a bell and a
  buzzer made with Web Audio, so there are no sound files to vendor. A wrong Submit also
  flashes red, and Settings has a Sound toggle copied from Power Crusher's (2026-10-14). Levels 3 to 6 are
  open and say they are being designed. Levels are added
  upstream as Dr. Cole designs them: after each one merges, re-run the script and the
  generator, and update the page's *How it works* and *Honest limits*. Its OG card was
  rendered with Playwright's Chromium and the repo's own Nunito
  (`assets/fonts/nunito-variable.woff2`) injected, because `tools/build-og-cards.js`
  re-renders every card and a Linux box would put the others in a fallback font.
- **Slope Laser is written here, not vendored.** It has no upstream repo: `apps/slope-laser/`
  is the source (added 2026-12-18). Classic scripts, Canvas 2D, no libraries, sounds made
  with Web Audio, and two storage keys, `mathlab.slope-laser.progress` and `.settings`.
  `src/puzzle.js` holds all the math (generation, parsing a typed slope, checking, where a
  shot goes) with no DOM in it, and `node tools/test-slope-laser.js` runs it in Node:
  every accepted answer form, each named mistake, 4,000 generated puzzles per level
  validated from scratch, and the contrast of every colour pair in its stylesheet. Run it
  after any change to the app. Design decisions worth knowing before changing it:
  the beam is aimed by the typed slope alone (the formula boxes are checked and cost a star
  when wrong, but do not stop a hit); a slope is compared as an exact fraction; and a puzzle
  has at most one horizontal or vertical leg (about 16% each). **A fraction has to be typed
  in simplest form** (asked for on 2026-12-20): `3/2`, not `6/4`; a whole number on its own
  (`2`, not `6/3` or `2/1`; `0`, not `0/5`); one minus sign at most, on the top or on the bottom
  (`-3/4` and `3/-4` are both accepted since 2026-12-21, because the answer box is a
  stacked fraction; `-3/-4` is `3/4`). The game never shows a slope back on one line
  with a slash before a minus sign: slopes are shown stacked. A decimal is accepted only when it is exactly the slope (`1.5`
  for 3/2): `parseSlope` reads it as the exact fraction it names and nothing is rounded
  anywhere, so `0.33` for 1/3 fires and misses, with the note "that decimal is rounded"
  (`slopeCode` returns `'rounded'`). Dr. Cole's rule, 2026-12-21: rounding of any sort is
  not acceptable. A mixed number is not accepted, and
  "undefined" is unchanged. `slopeForm` in `puzzle.js` decides, and it looks only at how the
  slope is written, never at whether it is right, so being asked to reduce gives nothing
  away. A slope that is not in simplest form does not fire: the leg counts as not ready,
  its tab says "reduce" (or "sign"), and Fire or Enter puts a note on the leg saying what
  to change (`formNote` in `app.js`). No shot is taken, so no star is lost and no miss is
  counted. Two display rules were
  asked for on 2026-12-19 and should stay: every box that takes a substituted value sits
  inside visible parentheses, and a slope is shown stacked (top, bar, bottom), never with a
  slash, both while it is typed (`/` in the slope box splits it into two boxes) and wherever
  the game shows one back. No standards code is cited on
  its page until Dr. Cole confirms one. Its OG card was rendered the same way as Scientific
  Notation Explorer's: Playwright's Chromium with the repo's Nunito injected.
- **Slope Laser's shot is three sounds**, asked for on 2026-12-19: a brief electrical
  surge as the laser fires (`surge`), a sizzle for as long as the beam is in the air
  (`Sound.sizzle(true)` at launch, `false` when it lands or dies) and a small glassy
  tinkle at each mirror (`tinkle`). All in `src/sound.js`, all Web Audio, no files. With
  reduced motion the board shows the path at once, so `fire()` in `src/app.js` plays the
  same sounds in order over about a second. iPhone Safari only starts audio inside a tap,
  so `sound.js` listens for the first touch or key on the page and starts the audio there
  (`unlock`), and again after the phone has paused it. Nobody has listened to these on a
  real iPhone yet, and the phone's silent switch mutes Web Audio whatever the page does.
- **Slope Laser starts with a measuring level** (asked for on 2026-12-19): "Measure",
  id 0 in both `LEVELS` and Version B's `STAGES` in `src/puzzle.js`, ahead of the formula
  levels. The student drags on the grid from one point of a leg to the next (or taps the
  two points); `src/board.js` snaps the tool to whole grid points, draws the run and the
  rise with a mark per unit, and plays a soft tick (`click` in `src/sound.js`, off with
  the sound setting) each time the snapped measurement changes. Measuring fills in the
  rise and the run and nothing else: since 2026-12-20 the student types the slope, rise
  over run in simplest form, in the same slope box the formula levels use (a measured 6
  over 4 is typed as 3 over 2), and that typed slope aims the beam. Before then the game
  wrote the slope itself, unsimplified. `diagnoseMeasure` in `puzzle.js` does the
  checking: a right slope on a wrong measurement still hits, and costs a star, the same
  bargain as the formula boxes. The rise and run boxes can be typed in, which is the
  keyboard and screen-reader path, and the number pad shows in this level now, because
  there is a slope to type. Coordinates are left off the grid in this level
  on purpose: counting squares is the point.
- **Slope Laser's pointing level** (asked for on 2026-12-21; built as "Level 0", now
  Level 1): a straight shot, no mirrors, nothing typed. Its id is -1, because id 0 was
  Measure's and scores are saved by id. The beam goes the way it is
  pointed (`aimPlan` in `src/puzzle.js`), so the right slope pointed away from the target
  misses. Version B is untouched.
- **Pointing (Level 1) is two drags, in order: the rise, then the run** (Dr. Cole, 2026-12-21: slope
  is rise over run, so students see the vertical change first and the horizontal change
  after it, every time; the first build set both with one free drag, which was not what
  was asked for). Step 1 is a drag up or down, step 2 a drag left or right, and letting go
  sets the step. A drag can start anywhere on the grid; only the distance along the
  step's own direction counts, in whole grid squares, with a soft tick for each one, and
  the other direction is ignored. **A press that goes nowhere sets 0**: a flat shot is a
  press for the rise and then a drag for the run, and a shot straight up is a drag and
  then a press. A rise of 0 with a run of 0 points nowhere, so Fire waits. Once both are
  set, the next press on the grid starts again from the rise. The two step buttons in the
  card (`#aimRiseBtn`, `#aimRunBtn`) show which step is open and each number; pressing
  the open step sets it where it is, and pressing a set step opens it again (setting the
  rise again clears the run). The keyboard's way is the up and down arrows and Enter,
  then the left and right arrows and Enter. The formula follows the order: the top boxes
  fill with the rise, the bottom boxes with the run. On the grid the rise is drawn from
  the laser first and the run from the top of it (`drawAim` and `riseFirst` in
  `drawRiseRun`, `src/board.js`), and the result's triangle is drawn the same way in this
  level. The state is `entry.aim = { rise, run, riseSet, runSet }` in `src/app.js`
  (`aimMove`, `aimCommit`, `aimReopen`); the board only reports how far a drag has gone
  (`onAim`). In the two levels where the grid is a tool for the finger, a touch on it is
  cancelled for the browser (`touchstart` in `src/board.js`): without that a quick drag
  was also read as a flick to scroll, and the next tap, the one on Fire, was swallowed.
  The other levels still draw the run before the rise. Not yet done: real devices.
  Each difference on the grid is named: its tag has "Rise" or "Run" over the subtraction
  (`drawTag` with a title, `src/board.js`).
- **Level 2 (one mirror; Level 1 before the renumbering) shows the student's own rise
  and run on the grid as they type** (Dr. Cole, 2026-12-21; that level only, Version A). Once both y-values are in the formula, an arrow
  for the rise they make goes up or down from the point the leg starts at, with "Rise 5"
  or "Rise −5" at its tip; once both x-values are in, an arrow for the run goes across
  from the end of the rise, with "Run 3" at its tip (`updateLive` in `src/app.js`,
  `drawLive` in `src/board.js`). The numbers are whatever the boxes say, right or wrong,
  so a wrong box shows as arrows that do not end on the next point. Only the leg being
  worked on is shown, and the arrows go while a shot is in the air, on the result, and
  under "Show the work".
- **Slope Laser's Version A starts at Measure, and its levels count from 1** (Dr. Cole,
  2026-12-21). `LEVELS` in `src/puzzle.js` is in menu order: Measure (id 0), Level 1
  pointing (id -1, was Level 0), Level 2 one mirror (id 1, was Level 1), Level 3 (id 2)
  and Level 4 (id 3). A new player starts on the first entry, Measure (`loadProgress` in
  `src/store.js`); a returning player still opens on the level they last played. Only the
  order and the labels changed: the ids, and so the saved scores, are as they were. The
  menu buttons in `index.html` follow the same order. Version B already counted its
  stages from 1, after Measure, and is unchanged.
- **On Slope Laser's grid, text is drawn last and never overlaps** (Dr. Cole, 2026-12-22).
  `drawText` in `src/board.js` runs after the beams and effects. New tags go through
  `place()`, never straight to `drawTag`, so they keep clear of the name tags and each
  other; an axis number that a tag needs the room of is left out. `board.textBoxes()`
  returns every text box for tests. The quiz graphs (`src/quiz-app.js`) follow the same rule.
- **Slope Laser has a pre-quiz and a post-quiz** (Dr. Cole, 2026-12-22): `quiz.html`, a page of its
  own in the app's folder (Version A only). `quiz.html?quiz=pre` is first in the menu and
  offered in a dialog (`#preDlg`) until there is a pre-quiz score or a hit; `quiz.html`,
  the post-quiz, is last, after Level 4 (moved from after Level 3 the same day). Both are built from the same plan. `PLAN` in `src/quiz.js` sets the ten question types; the numbers and the order
  are new each time. Answers go through `src/puzzle.js`, so it accepts what the game
  accepts (except a number over 0, which must be typed as undefined), and an unsimplified fraction gets a prompt to fix it, not a mark against it.
  The score and worked solutions show at the end (`src/quiz-app.js`). The first pre-quiz and the latest post-quiz are kept in
  `mathlab.slope-laser.quiz` and shown side by side by skill.
- **Slope Laser's regular play fits one screen** (asked for on 2026-12-19: no scrolling
  to see the grid, the formula, Fire and the feedback). `fitScreen()` in `src/app.js`
  gives the grid the height that is left after everything else (`--fit` on `#boardWrap`)
  and runs again whenever something changes size; the block headed ONE SCREEN in
  `styles.css` makes everything around the grid small enough for there to be room. On a
  phone that means: "undefined" becomes a key on the number pad, and the feedback for a
  miss lies over the pad with a Hide button. It holds from a 390 by 664 phone screen up. It
  does not hold on a 375 by 548 screen (an iPhone SE with Safari's bars: the grid stays at
  200 px and the page scrolls about 80 px), or with large text
  on a phone, where 18 point type cannot share the screen with a grid. When changing the
  layout, add nothing above or below the grid without checking a phone.
- **Slope Laser's top bar is one row with a menu** (asked for on 2026-12-21, to keep all
  of play on screen): the title, the level being played (`#levelNow`) and one button in
  the top right corner (`#menuBtn`). The menu it opens (`#menuDlg`, a `<dialog>` placed in
  that corner) holds Large text first, then the level buttons (`#levelBtns`), then How to
  play and Settings. It is the same on every screen and at both text sizes; the phone's
  level `<select>` and the symbol-only header buttons are gone. Choosing a level or a page
  closes the menu; Large text switches with the menu left open. A locked stage in Version
  B says why in the menu (`#menuNote`). The bar runs the full width of the window (the
  width cap is on `main`, not on `.app`), so the button is in the screen's own corner.
- **A tablet held sideways** (touch, so the number pad shows beside the grid) gets a
  two-row pad under Fire with "undefined" as a key, and an open miss note takes the pad's
  place until Hide or a tap in a box puts it away (`.aim.msg-up`, set in `renderMessage`).
  Found and fixed on 2026-12-21: before then that size scrolled at the usual text size.
- **Slope Laser's desktop layout gives the grid the height** (asked for on 2026-12-19).
  On a wide screen `fitScreen()` puts `wide` on `<html>`: the grid starts right under the
  header and is as tall as the window allows (up to 960 px), its column is no wider than
  the grid, the formula column takes the width that leaves (470 to 640 px, `--aim-w`), and
  the pair sits in the middle of the window. The score row (`#hud`) is moved by the script
  under Fire, so it costs the grid nothing; where the width is what limits the grid (the
  site's 1034 px frame) it stays above the grid instead. On a monitor from 1500 by 880 the
  formula, tabs and Fire are larger. The rules are the `html.wide` blocks in `styles.css`.
- **Slope Laser has a large-text mode** (added 2026-12-19 for a student who needs 18 point
  type at the least). **Large text**, the first item in the menu, and the same switch in
  Settings, puts `large` on `<html>`; the choice is kept in `mathlab.slope-laser.settings`
  and both versions share it. The rule it keeps: no text under 24 CSS px anywhere, the
  grid included. How: every `font-size` in `styles.css` is written
  `max(var(--min-text), <size in rem>)`, and `--min-text` is `0px` normally and `1.5rem`
  under `html.large`, so write any new size the same way and it is covered. Sizes are in
  rem so the device's own text size scales them too. Text on the canvas goes through
  `fontPx()` and `tickPx()` in `src/board.js`, which hold the same floor; the tags on the
  grid drop their coordinates in this mode. The layout rules for the mode are one block in
  `styles.css` headed LARGE TEXT.
- **Large text fits one screen too, on anything bigger than a phone** (asked for on
  2026-12-21). From 700 px across, `fitScreen()` sizes the grid to the room in large text
  as it does at the usual size (`html.lfit`), and from 1000 px the grid sits beside the
  formula (`html.lwide`, formula column 560 to 760 px). The type keeps its 18 point floor;
  the room comes from the layout: a leg tab is its number and its state (no "m ="), the
  card's heading is spoken only and its points row names the leg's two points with short
  names, **the labels y2, y1, x2, x1 sit inside the empty formula boxes** (`.in-l`, hidden
  by `:placeholder-shown` once a number is typed, so the empty formula reads
  (y2) - (y1) over (x2) - (x1)), the number pad is two rows, the mission, the hints and
  the line under Fire are spoken only, and the result shows the work for one leg at a
  time (the leg whose tab is chosen). Beside the grid the formula column is capped at the
  window's height (`--aim-h`): if a note is too long, the card scrolls inside itself and
  the page stays put. Measured at 1366 by 650, 1280 by 720, 1920 by 1080 and four iPad
  sizes, both versions: nothing is off screen. A phone gets the same compact rows and
  still scrolls (about 640 px at 390 by 664, down from about 2,270), and lists the
  points under the grid (`#pointsList`) as before. Two places where a long miss note
  scrolls inside the card: the site's own 1034 by 643 frame, and (seen once in three runs)
  a 1024 by 690 screen, an older iPad held sideways, on Version B's four-leg stage, where
  the tabs take two rows. The formula column is given 700 px when the grid can keep 460
  (`LARGE_AIM_WANT`, `LARGE_GRID_KEEP`), because at 700 the four tabs fit one row, each
  point fits one line and "undefined" sits beside the answer. The slope box is one width
  in large text, wide enough for the word "undefined", so the answer never moves.
- **Slope Laser has a Version B in the same files** (added 2026-12-19, not linked from the
  site yet): `apps/slope-laser/index.html?mode=b`. Version A is the game as it was and is
  the default. Version B is a run of five stages: measuring a straight shot, the same
  shot with the formula, then a
  wall in the way and one mirror that the student places on a grid point, then two
  mirrors, then three; two hits on a stage open the next. It is a mode, not a copy:
  `app.js` reads the mode once and sets `data-mode` on `<html>`, markup for one version is
  marked `data-only="a"` or `data-only="b"`, and everything about formulas, slopes, firing
  and feedback is the same code, so a fix lands in both. What Version B adds is marked
  "Version B" in each file: walls, sight lines, the fewest-mirrors search and the stage
  generator in `src/puzzle.js`; walls, dotted sight lines and the placing cursor in
  `src/board.js`; the mirror list, placing, moving and stage unlocks in `src/app.js`. Its
  scores are kept apart in `mathlab.slope-laser.progress-b`. Its puzzles promise, and the
  test checks on every generated puzzle: it cannot be done with fewer mirrors than the
  stage says; it has plenty of answers (ten mirror spots at the least with one mirror, a
  dozen layouts with two or three); and the walls ask for slanted legs. That last one was
  asked for on 2026-12-19 in place of any rule about which legs a student may use: no
  answer to any puzzle has more than one flat or straight-up leg, and in most puzzles
  (about 70% with one mirror, 65% with two, 45% with three) no answer has even one. How:
  `barriers()` lays long walls across the grid, some reaching from one edge and some edge
  to edge with a window in them; `craft()` then tries places for the laser and target and
  keeps one where `layouts()`, which counts every answer by how many of its legs are flat
  or straight up, says the lazy answers are not there. The share is set by
  `P_ALL_SLANTED` and `MAX_EASY_LEGS` in `src/puzzle.js`. A new three-mirror puzzle takes
  about 70 ms to make on a laptop, at worst a few hundred.
  The intent is for the two to become one game later, with Version B as a challenge mode.
