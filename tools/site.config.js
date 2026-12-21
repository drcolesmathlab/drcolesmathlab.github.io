/*
 * site.config.js — the single source of truth for Dr. Cole's Math Lab.
 *
 * Everything positional on the site is derived from this file: the home card grid,
 * "App 0N / NN" numbering, prev/next pager links, OG image filenames, canonical URLs,
 * footer meta, hero-fact counts, the per-app iframe box, and the honest accessibility
 * paragraph in each page's #limits section.
 *
 * TO ADD AN APP:
 *   1. Add an entry to `apps` below (order in this array is display + pager order).
 *   2. Copy its payload to apps/<slug>/ so `payload` resolves.
 *   3. Create <slug>.html from an existing page as a skeleton.
 *   4. Run: node tools/apply-site-chrome.js
 *
 * Apps with `published: false` are left off the home page and out of the pager, so an
 * app can be staged here before it ships.
 */

module.exports = {
  site: {
    // Served by GitHub Pages here and by a Cloudflare Worker at
    // drcolesmathlab.dr-stock-investing.workers.dev (see wrangler.jsonc). Canonical,
    // og:url and og:image all point here, not at the Worker: LinkedIn's Post Inspector
    // cannot load any page on workers.dev ("We cannot display a preview for this URL"),
    // and workers.dev is Cloudflare's domain, so there is no zone of ours in which to
    // let LinkedInBot through. If a custom domain is attached to the Worker later,
    // check it in Post Inspector first, then change this and re-run the generator.
    origin: 'https://drcolesmathlab.github.io',
    name: "Dr. Cole's Math Lab",
    wordmarkPre: "Dr. Cole's",
    wordmark: 'Math Lab',
    // Shown as the subtitle under the wordmark, where there is room for it.
    tagline: 'Interactive math you can actually use — right here in the browser',
    // Used for og:title and <title>. LinkedIn truncates around 70 characters and the
    // full tagline would push the home title to 84, cutting mid-phrase in the preview
    // card — which is the one place this link is meant to be seen.
    metaTagline: 'interactive math you can actually use',
    // "App 02 / 03" rather than "Game" — not everything here is a game.
    noun: 'App',
    nounPlural: 'apps',
    author: 'Dr. Cole',
    disclaimer:
      'These are teaching demos built to show one idea clearly. They are not a full ' +
      'curriculum and they are not a substitute for instruction or practice.',
  },

  /*
   * Fonts are committed as .woff2 under assets/fonts/ (source of truth + OFL compliance)
   * and inlined into every page as base64 data: URIs by the generator.
   *
   * Why data: URIs and not relative woff2 files — Chrome fetches @font-face in CORS mode,
   * and from a file:// opaque origin that fetch fails silently. The page still renders,
   * just in the fallback face, which is the kind of regression nobody notices. A data:
   * URI has no origin and no CORS check, so it works from disk in every browser.
   *
   * Nunito ships from Google as a VARIABLE font, so one 38KB file covers the whole
   * 400-900 range the design uses — declared with a `font-weight: 400 900` range so the
   * browser interpolates real weights instead of synthesizing fake ones.
   *
   * Space Mono needs both 400 and 700: every coordinate label the app paints onto the
   * canvas uses `bold ...px "Space Mono"`, and canvas text cannot fake a bold cleanly.
   *
   * Sourced from fonts.gstatic.com (latin subset), SIL Open Font License. The license
   * text sits beside the files, which is what OFL requires of a redistributor.
   */
  fonts: [
    { family: 'Nunito', weight: '400 900', style: 'normal', file: 'nunito-variable.woff2' },
    { family: 'Space Mono', weight: 400, style: 'normal', file: 'space-mono-400.woff2' },
    { family: 'Space Mono', weight: 700, style: 'normal', file: 'space-mono-700.woff2' },
  ],

  /*
   * App-page design tokens, dark and light. The app pages share the home page's
   * Light / Dark / Auto choice (one localStorage key, applied before first paint).
   *
   * Dark is carried verbatim from Dr. Cole's Transform Lab except --mu, which
   * measured 4.40:1 on --bg and failed WCAG AA for normal text. See README for the
   * full measured contrast table.
   *
   * Light keeps the same roles. The neon accents all fail on a light page, so each
   * is darkened until it clears 4.5:1 as text on --bg and --sf; the neutrals match
   * the home page's light palette. tools/check-contrast.js measures both sets.
   *
   * --frame-bg is the letterbox behind the embedded app. It stays dark in both
   * themes: the apps themselves are dark-only, and a light box around a dark app
   * would show as a bright seam while it loads or doesn't fill the frame.
   */
  tokens: {
    '--bg': '#050610',
    '--sf': '#0c0b1d',
    '--sf2': '#141328',
    '--tc': '#00d4ff', '--tc2': 'rgba(0,212,255,.12)',
    '--rc': '#00ff7f', '--rc2': 'rgba(0,255,127,.12)',
    '--oc': '#ffcc00', '--oc2': 'rgba(255,204,0,.12)',
    '--dc': '#ff3355', '--dc2': 'rgba(255,51,85,.12)',
    '--ax': '#bb55ff', '--ax2': 'rgba(187,85,255,.12)',
    '--or': '#ff9500', '--or2': 'rgba(255,149,0,.12)',
    '--pre': '#ffffff',
    '--tx': '#eef2ff',
    '--mu': '#7a83a8',
    '--on-tc': '#04202b',
    '--kbd-border': '#26243f',
    '--topbar-bg': 'rgba(5,6,16,.6)',
    '--nav-bg': 'rgba(5,6,16,.94)',
    '--scan': 'rgba(0,0,0,.05)',
    '--glow': 'rgba(255,255,255,.045)',
    '--shadow': '#000',
    '--frame-bg': '#050610',
  },
  tokensLight: {
    '--bg': '#f7f8fa',
    '--sf': '#ffffff',
    '--sf2': '#e8ebf1',
    '--tc': '#0b6680', '--tc2': 'rgba(11,102,128,.1)',
    '--rc': '#047857', '--rc2': 'rgba(4,120,87,.1)',
    '--oc': '#b45309', '--oc2': 'rgba(180,83,9,.1)',
    '--dc': '#be123c', '--dc2': 'rgba(190,18,60,.1)',
    '--ax': '#6d28d9', '--ax2': 'rgba(109,40,217,.1)',
    '--or': '#c2410c', '--or2': 'rgba(194,65,12,.1)',
    '--pre': '#0b0d14',
    '--tx': '#1f2330',
    '--mu': '#4b5165',
    '--on-tc': '#ffffff',
    '--kbd-border': '#c9cedb',
    '--topbar-bg': 'rgba(255,255,255,.7)',
    '--nav-bg': 'rgba(247,248,250,.94)',
    '--scan': 'transparent',
    '--glow': 'transparent',
    '--shadow': 'rgba(20,23,31,.45)',
    '--frame-bg': '#050610',
  },

  /*
   * Hero facts on the home page. `count` is substituted with the published app count.
   * Each pairs an icon with text — never an icon alone.
   */
  heroFacts: [
    { icon: 'grid', text: '{count} interactive {apps}' },
    { icon: 'browser', text: 'Runs in your browser' },
    { icon: 'shield', text: 'No sign-up, no tracking' },
  ],

  /*
   * Home-page categories: the filter chips, the card colour and the card glyph.
   * Chips with no apps in them are hidden, so listing a category here costs nothing
   * until an app uses it. Confirm with Dr. Cole before adding a new one.
   *
   * Each has a light and a dark colour pair, because the home page has a theme toggle.
   * `color` is used as text (the card kicker, the "Open" link, the active chip) on
   * `soft` and on the card surface, so it must clear 4.5:1 against both — tools/check-contrast.js
   * enforces that. Colours must stay unique per category (colour is one of three
   * signals, alongside glyph and label, and must not become ambiguous).
   */
  categories: [
    { id: 'algebra',  label: 'Algebra',    glyph: '=',
      light: { color: '#B45309', soft: '#FEF3C7' }, dark: { color: '#F0B429', soft: '#3A2E12' } },
    { id: 'geometry', label: 'Geometry',   glyph: '△',
      light: { color: '#047857', soft: '#D1FAE5' }, dark: { color: '#34D399', soft: '#0F2B22' } },
    { id: 'stats',    label: 'Statistics', glyph: '▦',
      light: { color: '#0E7490', soft: '#CFFAFE' }, dark: { color: '#22D3EE', soft: '#0E2A30' } },
    { id: 'testprep', label: 'Test Prep',  glyph: '◎',
      light: { color: '#BE185D', soft: '#FCE7F3' }, dark: { color: '#F472B6', soft: '#331D28' } },
    { id: 'games',    label: 'Games',      glyph: '⚡',
      light: { color: '#6D28D9', soft: '#EDE9FE' }, dark: { color: '#A78BFA', soft: '#241D3A' } },
  ],

  /*
   * Home-page neutral palette, light and dark. Same contrast rules as above; see
   * tools/check-contrast.js for the exact pairs that are measured.
   *
   * Three values differ from the design mockup, because they measured below AA:
   *   --text-faint light #6B7181 → #5F6576  (was 4.20:1 on --border-soft)
   *   --text-faint dark  #7480A0 → #7F8AA8  (was 4.40:1 on --border-soft)
   *   --on-focus   dark  #FFFFFF → #060810  (white on #60A5FA was 2.54:1)
   * The mockup's --text-decorative (#9AA0AF, 2.6:1) is dropped entirely.
   */
  homeTokens: {
    light: {
      '--bg': '#F7F8FA', '--bg-elevated': '#FFFFFF', '--border': '#E1E4EB', '--border-soft': '#ECEEF2',
      '--text': '#14171F', '--text-soft': '#4B5165', '--text-faint': '#5F6576',
      '--focus': '#1D4ED8', '--on-focus': '#FFFFFF',
    },
    dark: {
      '--bg': '#060810', '--bg-elevated': '#0E111B', '--border': '#1D2233', '--border-soft': '#161A29',
      '--text': '#E9EBF2', '--text-soft': '#8B93A6', '--text-faint': '#7F8AA8',
      '--focus': '#60A5FA', '--on-focus': '#060810',
    },
  },

  apps: [
    {
      slug: 'transform-lab',
      title: 'Transform Lab',
      subtitle: 'Geometric transformations you can drag',
      blurb:
        'Translate, reflect, rotate and dilate shapes on a live coordinate grid — then ' +
        'predict where the image lands before you check your answer.',
      published: true,

      // Category id from `categories` above. Colour + glyph + text label are all
      // derived from it, so colour is never the only signal.
      // dateAdded drives "Newest first" on the home page; ties keep array order.
      // Optional `grade` (e.g. 'Algebra I') adds a grade tag to the home card —
      // left off until Dr. Cole confirms the band for each app.
      category: 'geometry',
      dateAdded: '2026-07-29',
      tags: ['Coordinate plane', 'Transformations', 'Prediction'],

      payload: 'apps/transform-lab/index.html',
      // Tall box: the app scrolls internally and caps its canvas at frameHeight - 240.
      // The 620px floor is measured, not guessed — Challenge mode generates a random
      // chain of transformations and retries 80 times to find one that fits on the
      // canvas. Below roughly 620px of frame height it runs out of attempts and shows
      // only the pre-image. At 620px it generates cleanly.
      frame: { height: 'clamp(620px, 80vh, 940px)' },

      storageKeys: [],
      thirdParty: [],

      a11y: {
        keyboard: 'partial',
        liveRegion: false,
        notes:
          'Mode tabs, level buttons and the x/y coordinate inputs are all real, ' +
          'keyboard-reachable controls with proper labels. But every shape, reflection ' +
          'axis and centre of rotation is moved by dragging, and there is no keyboard ' +
          'equivalent for dragging. The canvas state is not announced to a screen reader.',
      },

      og: {
        title: "Transform Lab — Dr. Cole's Math Lab",
        description:
          'Drag shapes across a coordinate grid to explore translation, reflection, ' +
          'rotation and dilation. Playable in the browser, no sign-up.',
      },

      sections: [
        { id: 'play',          label: 'Play',            heading: 'Try it here' },
        { id: 'how-to-play',   label: 'How it works',    heading: 'How it works' },
        { id: 'skills',        label: 'Skills',          heading: 'What it teaches' },
        { id: 'tips',          label: 'Tips',            heading: 'Tips for getting the most out of it' },
        { id: 'limits',        label: 'Limits',          heading: 'Honest limits' },
      ],
    },

    {
      slug: 'tiger-trail',
      title: 'Tiger Trail',
      subtitle: 'Jungle Math Runner',
      blurb:
        'A 3D endless runner built on multiples and factors. Collect the right number ' +
        'coins, dodge the wrong ones, and keep your speed up as the trail accelerates.',
      published: true,

      category: 'games',
      dateAdded: '2026-07-29',
      tags: ['Multiples', 'Factors', 'Speed recall'],

      payload: 'apps/tiger-trail/index.html',
      // Wide and short: the game fills whatever box it gets and is landscape-preferred.
      frame: { height: 'clamp(440px, 76vh, 800px)' },

      storageKeys: ['tigerTrailSave_v1', 'tt_modes'],
      thirdParty: [
        { name: 'three.js r149', license: 'MIT', path: 'apps/tiger-trail/lib/three.min.js' },
      ],

      a11y: {
        keyboard: 'full',
        liveRegion: false,
        notes:
          'Fully playable with arrow keys, WASD and space, and every menu control is a ' +
          'real button. But it is a reaction game rendered in 3D — the state is visual ' +
          'only, and no amount of live-region text makes it playable without sight.',
      },

      og: {
        title: "Tiger Trail: Jungle Math Runner — Dr. Cole's Math Lab",
        description:
          'A 3D endless runner that drills multiples and factors. Playable in the ' +
          'browser, no sign-up.',
      },

      sections: [
        { id: 'play',          label: 'Play',         heading: 'Play it here' },
        { id: 'how-to-play',   label: 'Controls',     heading: 'How to play' },
        { id: 'rules-scoring', label: 'Scoring',      heading: 'Rules and scoring' },
        { id: 'skills',        label: 'Skills',       heading: 'What it teaches' },
        { id: 'tips',          label: 'Tips',         heading: 'Tips' },
        { id: 'limits',        label: 'Limits',       heading: 'Honest limits' },
      ],
    },

    {
      slug: 'balancing-act',
      title: 'Balancing Act',
      subtitle: 'Solve the linear equations',
      blurb:
        'Solve linear equations the column way, with a stick figure on a balance beam ' +
        'that tips the moment you do something to one side and not the other.',
      published: true,

      category: 'algebra',
      dateAdded: '2026-07-29',
      tags: ['Linear equations', 'Inverse operations', 'Properties of equality'],

      payload: 'apps/balancing-act/index.html',
      // Full width: from 840px wide in landscape the app switches to two columns (beam
      // and work log | keypad), so a 560px frame would only ever show the phone layout.
      // Narrower than that, the app's own single column centres inside the frame.
      frame: { height: 'clamp(600px, 84vh, 900px)' },

      storageKeys: ['eqBalanceBest', 'eqBalanceSound', 'eqBalanceShowProps', 'mathlab.balancing-act.keys', 'mathlab.balancing-act.numbers'],
      thirdParty: [],

      a11y: {
        keyboard: 'full',
        liveRegion: true,
        notes:
          'of the apps here it comes closest. Every control is a real button with a spoken ' +
          'name, there is no timer, and each step is announced in words — what you did to which side, the ' +
          'new equation, and whether the beam is balanced or tipped, with the streak read ' +
          'out at each new equation. Struck-through cancellations are spoken too (“add 7, ' +
          'cancelling negative 7”). The work log has a plain-text version for screen ' +
          'readers, the menu and WIPEOUT screens are proper dialogs that take focus, Enter ' +
          'presses whichever button you tabbed to, and the single-key shortcuts can be ' +
          'switched off from the menu. Faded text now meets AA contrast, the game scrolls ' +
          'instead of clipping at 200% zoom, the menu screens scroll whenever they do not ' +
          'fit, and every small button has a 44 px tap ' +
          'area. Text has no glow behind its letters, and on a screen at least 840 px wide in ' +
          'landscape the game switches to two columns with every piece of text at 24 px ' +
          '(18 pt) or larger. The gap: this was checked with automated tests and scripted browser ' +
          'runs, not yet with a screen reader in a real lesson, so the wording may be ' +
          'wordier than it needs to be.',
      },

      og: {
        title: "Balancing Act — Dr. Cole's Math Lab",
        description:
          'Solve linear equations with a balance beam that reacts when you break the ' +
          'property of equality. Playable in the browser, no sign-up.',
      },

      sections: [
        { id: 'play',          label: 'Play',       heading: 'Play it here' },
        { id: 'how-to-play',   label: 'Controls',   heading: 'How to play' },
        { id: 'rules-scoring', label: 'Scoring',    heading: 'Rules and scoring' },
        { id: 'skills',        label: 'Skills',     heading: 'What it teaches' },
        { id: 'tips',          label: 'Tips',       heading: 'Tips' },
        { id: 'limits',        label: 'Limits',     heading: 'Honest limits' },
      ],
    },

    {
      slug: 'real-number-monsters',
      title: 'Real Number Monsters',
      subtitle: 'Sort the real number system',
      blurb:
        'Numbers fall from a machine and five hungry monsters wait below. Feed each one ' +
        'to the monster of its most specific set: Natural, Whole, Integer, Rational or ' +
        'Irrational.',
      published: true,

      category: 'games',
      dateAdded: '2026-09-24',
      tags: ['Real number system', 'Rational vs irrational', 'Classifying numbers'],

      // Built, not copied: tools/build-real-number-monsters.js turns the upstream Vite
      // project into one classic script so it runs from file://.
      payload: 'apps/real-number-monsters/index.html',
      // The game reflows to whatever box it gets (layout() in upstream src/bins.js), but
      // five bins plus the machine need vertical room; landscape reads best.
      frame: { height: 'clamp(560px, 80vh, 860px)' },

      storageKeys: ['rnm-best', 'rnm-muted', 'rnm-touchbar'],
      thirdParty: [],

      a11y: {
        keyboard: 'full',
        liveRegion: false,
        notes:
          'Fully playable from the keyboard: arrow keys steer, Space drops, P or Esc ' +
          'pauses, and every menu control is a real button. But the falling number, the ' +
          'bins and the monsters are drawn on a canvas that has no text alternative, and ' +
          'right/wrong feedback is visual and audio only — nothing is announced to a ' +
          'screen reader. The number keeps falling until you pause, so it is timed unless ' +
          'you choose to stop the clock.',
      },

      og: {
        title: "Real Number Monsters — Dr. Cole's Math Lab",
        description:
          'Feed every falling number to the monster of its most specific set: Natural, ' +
          'Whole, Integer, Rational or Irrational. Playable in the browser, no sign-up.',
      },

      sections: [
        { id: 'play',          label: 'Play',       heading: 'Play it here' },
        { id: 'how-to-play',   label: 'Controls',   heading: 'How to play' },
        { id: 'rules-scoring', label: 'Scoring',    heading: 'Rules and scoring' },
        { id: 'skills',        label: 'Skills',     heading: 'What it teaches' },
        { id: 'tips',          label: 'Tips',       heading: 'Tips' },
        { id: 'limits',        label: 'Limits',     heading: 'Honest limits' },
      ],
    },

    {
      slug: 'squares-cubes',
      title: 'Squares & Cubes Explorer',
      subtitle: 'See what the exponent is doing',
      blurb:
        'Set a side length and watch the square or cube build itself, with the notation ' +
        'and the count changing alongside — so n\u00b2 and n\u00b3 stay attached to the ' +
        'shapes they name.',
      published: true,

      category: 'algebra',
      dateAdded: '2026-09-24',
      tags: ['Perfect squares', 'Perfect cubes', 'Square & cube roots'],

      payload: 'apps/squares-cubes/index.html',
      // Three panels side by side, and the cube needs headroom above the counter.
      // Below about 900px the app drops to a single column and gets much taller than
      // any frame worth giving it, which is what the "works best wide" note is for.
      frame: { height: 'clamp(620px, 80vh, 940px)' },

      storageKeys: [],
      thirdParty: [],

      a11y: {
        // 'partial' because rotating the cube is pointer-only. Everything the app
        // actually teaches is reachable without it, but a drag with no keyboard
        // equivalent is a drag with no keyboard equivalent.
        keyboard: 'partial',
        liveRegion: true,
        notes:
          'every control is a real button or a range input, the slider is fully operable ' +
          'with arrow keys, S/C/E/R/D drive the modes from the keyboard, there is no ' +
          'timer, and a live region announces the side length, the total and the notation ' +
          'on every change — so the arithmetic is available without seeing the figures. ' +
          'Two gaps. Rotating the cube is a drag with no keyboard equivalent, though it ' +
          'only changes the viewing angle and R returns it to the opening one. And the ' +
          'figures themselves — the square, the cube, the exploded layers — are ' +
          'decorative to a screen reader: the live region carries the count, but not the ' +
          'shape of it, which is the part the app exists to show.',
      },

      og: {
        title: "Squares & Cubes Explorer — Dr. Cole's Math Lab",
        description:
          'Grow a square or a cube one unit at a time and watch the notation and the ' +
          'count follow. Runs in the browser, no sign-up.',
      },

      sections: [
        { id: 'play',        label: 'Explore',      heading: 'Explore it here' },
        { id: 'how-to-play', label: 'How it works', heading: 'How it works' },
        { id: 'skills',      label: 'Skills',       heading: 'What it teaches' },
        { id: 'tips',        label: 'Tips',         heading: 'Tips for getting the most out of it' },
        { id: 'limits',      label: 'Limits',       heading: 'Honest limits' },
      ],
    },

    {
      slug: 'power-crusher',
      title: 'Power Crusher',
      subtitle: 'Discover the exponent properties',
      blurb:
        'Watch repeated factors crush into a single power, then simplify products, ' +
        'quotients and powers of powers yourself — each property built from the ' +
        'multiplication it abbreviates, not memorised as a rule.',
      published: true,

      category: 'algebra',
      dateAdded: '2026-09-28',
      // Dr. Cole confirmed the Grade 8 tag on 2026-09-28 (CCSS-M 8.EE.A.1).
      grade: 'Grade 8',
      tags: ['Exponent properties', 'Product & quotient of powers', 'Power of a power'],

      // Vendored, not built: tools/vendor-power-crusher.js copies upstream
      // drcolesmathlab/power-crusher byte for byte. All seven modes are built, and
      // Mixed Practice has its step workspace, with Enter Step checking that each step is a
      // valid move, so re-run the script after each phase.
      payload: 'apps/power-crusher/index.html',
      // The app scrolls inside its own document (home list, then a mode's problem,
      // answer box, keypad and history), so the frame needs height, not a fixed fit.
      frame: { height: 'clamp(640px, 84vh, 960px)' },

      storageKeys: ['mathlab.power-crusher.progress', 'mathlab.power-crusher.settings'],
      thirdParty: [],

      a11y: {
        keyboard: 'full',
        liveRegion: true,
        notes:
          'every control is a real button or field, and the whole app works from the ' +
          'keyboard: the answer box takes exponents and fractions as you type (^ and / to ' +
          'enter them, the arrow keys to move between them), with an on-screen keypad as ' +
          'an alternative. Every problem has a spoken form, results are announced through ' +
          'a live region (switchable in Settings), right and wrong are marked with ✓ and ✗ ' +
          'as well as colour, nothing is timed, and reduced motion — from your system or ' +
          'from Settings — replaces each crush animation with an instant change. The gap: ' +
          'the answer box is a custom control rather than a plain text field. It passes ' +
          'automated checks (axe), but it has not yet been tested with a real screen ' +
          'reader, so how NVDA, JAWS or VoiceOver read an answer back while you type it ' +
          'is unverified.',
      },

      og: {
        title: "Power Crusher — Dr. Cole's Math Lab",
        description:
          'Watch repeated factors crush into a single power, then simplify products, ' +
          'quotients and powers yourself. Runs in the browser, no sign-up.',
      },

      sections: [
        { id: 'play',        label: 'Play',         heading: 'Play it here' },
        { id: 'how-to-play', label: 'How it works', heading: 'How it works' },
        { id: 'skills',      label: 'Skills',       heading: 'What it teaches' },
        { id: 'tips',        label: 'Tips',         heading: 'Tips' },
        { id: 'limits',      label: 'Limits',       heading: 'Honest limits' },
      ],
    },

    {
      slug: 'scientific-notation-explorer',
      title: 'Scientific Notation Explorer',
      subtitle: 'From powers of 10 to choosing a scale',
      blurb:
        'See what a power of 10 does to a number: as a number, as an exponent and ' +
        'written out as tens, then find the exponent that turns a number into scientific ' +
        'notation. Levels 1 and 2 are ready now; four more levels are on the way.',
      // Published 2026-10-13 at Dr. Cole's direction with Level 1's exploration. Level 2's
      // exploration (Part 1) added the same day. Levels 3 to 6 say they are being designed.
      published: true,

      category: 'algebra',
      dateAdded: '2026-10-13',
      // Audience is 8th grade (upstream design/00-overview.md). Standards codes are not
      // cited anywhere until Dr. Cole verifies them against PA Core.
      grade: 'Grade 8',
      tags: ['Scientific notation', 'Powers of 10', 'Magnitude'],

      // Vendored, not built: tools/vendor-scientific-notation-explorer.js copies
      // upstream drcolesmathlab/scientific_notation_explorer byte for byte. Levels are
      // added upstream as they are designed, so re-run the script after each one.
      payload: 'apps/scientific-notation-explorer/index.html',
      // Same reasoning as Power Crusher: the app scrolls inside its own document.
      frame: { height: 'clamp(640px, 84vh, 960px)' },

      storageKeys: ['mathlab.scientific-notation-explorer.progress', 'mathlab.scientific-notation-explorer.settings'],
      thirdParty: [],

      // Tested 2026-10-13: axe (WCAG 2.1 A/AA + best practice) on home, a level, the
      // Powers of 10 exploration and an empty level, at 1280 and 375 px; keyboard-only walk.
      // Level 2's Scientific Notation exploration: axe (WCAG 2.1 A/AA) at 1280 and 375 px.
      a11y: {
        keyboard: 'full',
        liveRegion: true,
        notes:
          'the level list, level pages and the Progress table are plain links, buttons ' +
          'and a native dialog, with focus moved to each new screen’s heading. In the ' +
          'Powers of 10 exploration every control is a real button with a spoken label ' +
          '(“Increase the exponent”), each change is announced through a live region ' +
          '(“4 times 10 to the power negative 2, which is 0.04”), a button at the end of its ' +
          'range is disabled, and nothing is timed or animated. The Level 2 Scientific ' +
          'Notation exploration works the same way, and it adds sound: Submit plays a ' +
          'bell when the answer is right and a buzzer when it is not. A right answer also ' +
          'flashes the problem green for about a second and a wrong one flashes it red, ' +
          'which becomes a steady border with reduced motion on, and both results are ' +
          'announced, so sound is never the only signal. Settings has a Sound toggle, on ' +
          'by default and remembered. Automated checks (axe) found no problems on desktop or phone ' +
          'widths, and Level 1 was walked from the keyboard. The gap: it has not yet been ' +
          'tested with a real screen reader, so how NVDA, JAWS or VoiceOver read the ' +
          'stacked fractions and long decimals is unverified.',
      },

      og: {
        title: "Scientific Notation Explorer — Dr. Cole's Math Lab",
        description:
          'See what a power of 10 does to a number, as a number, an exponent and repeated ' +
          'factors of 10. Runs in the browser, no sign-up.',
      },

      sections: [
        { id: 'play',        label: 'Explore',      heading: 'Explore it here' },
        { id: 'how-to-play', label: 'How it works', heading: 'How it works' },
        { id: 'skills',      label: 'Skills',       heading: 'What it teaches' },
        { id: 'tips',        label: 'Tips',         heading: 'Tips' },
        { id: 'limits',      label: 'Limits',       heading: 'Honest limits' },
      ],
    },

    {
      slug: 'slope-laser',
      title: 'Slope Laser',
      subtitle: 'Aim with the slope formula',
      blurb:
        'Bounce a laser off mirrors and onto a target. Fill in the slope formula for each ' +
        'leg of the path, work out the slope, then fire and watch where your numbers ' +
        'send the beam.',
      published: true,

      category: 'algebra',
      dateAdded: '2026-12-18',
      // Dr. Cole chose Algebra and the Grade 8 tag on 2026-12-18. No standards code is
      // cited on the page yet (same rule as Scientific Notation Explorer): the likely
      // fit is CCSS-M 8.F.B.4, to be confirmed against PA Core first.
      grade: 'Grade 8',
      tags: ['Slope formula', 'Coordinate plane', 'Rise over run'],

      // Written in this repo, for this site: there is no upstream to vendor from.
      // Classic scripts, Canvas 2D, no libraries. `node tools/test-slope-laser.js`
      // checks the puzzle generator, the answer checking and the colour contrast.
      payload: 'apps/slope-laser/index.html',
      // Two columns from 880px: the grid (a square as tall as the frame allows) beside
      // the formula card. The app sizes its own grid to the height it is given (fitScreen
      // in src/app.js), so a round fits a 645px frame (a 768px Chromebook screen) with no
      // scrolling. At phone width the site's frame is shorter than that needs: there the
      // page points to "Open full screen".
      frame: { height: 'clamp(640px, 84vh, 960px)' },

      // progress-b belongs to Version B (apps/slope-laser/index.html?mode=b), which is in the
      // repo but not linked from the site yet.
      storageKeys: ['mathlab.slope-laser.progress', 'mathlab.slope-laser.progress-b', 'mathlab.slope-laser.settings'],
      thirdParty: [],

      // Tested 2026-12-18 in headless Chromium: axe (WCAG 2.1 A/AA + best practice) on the
      // start, a missed shot, the result and both dialogs, at 1280 and 375 px; and a
      // keyboard-only round (Tab, Enter, arrows) through a miss and a hit.
      // Large text, 2026-12-19, same browser: every piece of text measured at 24 px or
      // more and checked for clipping, overlap and sideways scroll on 208 screens (eight
      // sizes from 375 px to 1920 px, both versions), again with the device text size at
      // 125% and 150%; axe with large text on. The text on the grid was checked by eye.
      // Measure level and the one-screen layout, 2026-12-19, same browser: axe on five
      // Measure screens; dragging, tapping and typing a measurement; and 208 screens
      // measured for anything below the bottom edge (it fits except at 375x548).
      // The menu and one-screen large text, 2026-12-21, same browser: the menu opened,
      // used by mouse and by keyboard and checked with axe at five sizes in both text
      // sizes; 286 screens measured at each text size (eleven sizes, both versions).
      a11y: {
        keyboard: 'full',
        liveRegion: true,
        notes:
          'every control is a real button or text box, so the whole game works from the ' +
          'keyboard: Tab moves through the leg tabs, the boxes and Fire, Enter moves ' +
          'to the next empty box, then the next leg, then Fire, and the up and down arrows ' +
          'move between the top and bottom rows of the fraction. A slope typed as a ' +
          'fraction is shown stacked, in two boxes, with the spoken name "3 over 2". A ' +
          'fraction that is not in simplest form holds the shot: the leg tab and the line ' +
          'under Fire say so, and a note saying what to change is shown and announced. The ' +
          'parentheses around each formula box are decoration and are not read. Each box has a spoken ' +
          'name, the grid carries a text description listing every point and its ' +
          'coordinates, and every shot is announced in words through a live region: which ' +
          'leg hit, which missed, which way the beam was off and what to check. Hits and ' +
          'misses are marked with ✓ and ✗ and with text as well as colour, the leg colours ' +
          'are backed by numbers and names, nothing is timed, and reduced motion (from ' +
          'your system or from Settings) shows the beam all at once with no sparks or ' +
          'shake. An on-screen number pad covers touch screens and classroom boards. The ' +
          'Measure level is played by dragging on the grid, or tapping two points, and ' +
          'can be done without either: the rise and the run have their own boxes to type ' +
          'in, and each measurement is announced in words. The slope is then typed, as in ' +
          'the other levels. On a phone the feedback for a ' +
          'miss lies over the number pad until Hide or a box is tapped, and the leg tab ' +
          'brings it back. The level buttons, Large text, How to play and Settings are ' +
          'in one menu, opened by the Menu button in the top right corner: it is a dialog ' +
          'that takes focus, closes with Escape and hands focus back to its button. A ' +
          'Large text switch, the first item in that menu, and in Settings, makes every word and ' +
          'number at least 18 point (24 px), on the grid as well, and is remembered. Sizes ' +
          'follow the text size set on the device, so a larger setting there makes them ' +
          'larger again. With large text on, the tags on the grid show names only and the ' +
          'card gives the coordinates of the leg being worked on, the labels of the four ' +
          'formula boxes are shown inside the boxes until a number is typed (each box ' +
          'keeps its spoken name), and on a phone a four-quadrant grid ' +
          'numbers every fourth line. The ' +
          'gaps: the grid is a canvas, so a screen reader gets the points and the result ' +
          'of each shot in words but cannot explore the picture itself, which is where ' +
          '“too steep” is actually seen. With Show coordinates turned off the points are ' +
          'meant to be read from the picture, and the grid’s description still lists ' +
          'them. And it has been checked with automated tests (axe) and a keyboard-only ' +
          'round in one browser, not yet with a real screen reader. Large text has been ' +
          'measured and looked at in that one browser, not yet tried by a student with ' +
          'low vision, with a screen magnifier, or on a real device. With large text on, ' +
          'a round fits on one screen on a laptop, a tablet and a classroom board; on a ' +
          'phone it does not, and the page scrolls.',
      },

      og: {
        title: "Slope Laser — Dr. Cole's Math Lab",
        description:
          'Aim a laser off mirrors and onto a target by completing the slope formula for ' +
          'each leg of its path. Playable in the browser, no sign-up.',
      },

      sections: [
        { id: 'play',          label: 'Play',       heading: 'Play it here' },
        { id: 'how-to-play',   label: 'How to play', heading: 'How to play' },
        { id: 'rules-scoring', label: 'Scoring',    heading: 'Rules and scoring' },
        { id: 'skills',        label: 'Skills',     heading: 'What it teaches' },
        { id: 'tips',          label: 'Tips',       heading: 'Tips' },
        { id: 'limits',        label: 'Limits',     heading: 'Honest limits' },
      ],
    },
  ],

  /*
   * The four trust-building cards in the home page's #about section.
   */
  about: [
    {
      icon: 'play',
      title: 'Every app is playable right here',
      body:
        'No download, no app store, no account. Each one loads in the page and runs ' +
        'entirely on your machine.',
    },
    {
      icon: 'book',
      title: 'Built to teach, not just to entertain',
      body:
        'Each app targets a specific skill and makes the underlying structure visible — ' +
        'the grid, the beam, the number line — rather than hiding it behind points.',
    },
    {
      icon: 'offline',
      title: 'Each page stands alone',
      body:
        'No CDN, no external fonts, no analytics, no third-party requests of any kind. ' +
        'Save a page to disk and it still works, offline, years from now.',
    },
    {
      icon: 'scale',
      title: 'Honest about limits',
      body:
        'Every app page has a section saying plainly what it does not cover and where ' +
        'its accessibility falls short. Those sections are not marketing.',
    },
  ],
};
