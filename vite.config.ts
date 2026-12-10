/// <reference types="vitest/config" />
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import { docsPlugin, readDocs } from './vite-docs.ts';

/**
 * A prerendered route: its static shell (index.html + the page hero injected
 * into #root) paints as soon as the CSS arrives, and React simply replaces it
 * on mount — same markup, no hydration involved. `facade` is the route's lazy
 * chunk, modulepreloaded from the shell so it downloads with the entry.
 */
interface ShellRoute {
  dir: string;
  /** Key prefix into en.json (dot path) holding eyebrow/lede + title keys. */
  prefix: string;
  /** Pages titled titlePre + highlighted span; the rest use a plain `title`. */
  highlight?: boolean;
  facade: string;
  /** Key under `common.pageTitles` — the same one the running app uses. */
  titleKey: string;
}

const SHELL_ROUTES: ShellRoute[] = [
  {
    dir: 'ml',
    prefix: 'ml',
    highlight: true,
    facade: 'features/ml/pages/MlHomePage',
    titleKey: 'ml',
  },
  { dir: 'data', prefix: 'data', facade: 'features/data/DataPage', titleKey: 'data' },
  { dir: 'ai', prefix: 'ai', facade: 'features/ai/AiPage', titleKey: 'ai' },
  {
    dir: 'ai/vision',
    prefix: 'ai.vision',
    facade: 'features/ai/vision/VisionPage',
    titleKey: 'aiVision',
  },
  { dir: 'ai/chat', prefix: 'ai.chat', facade: 'features/ai/chat/ChatPage', titleKey: 'aiChat' },
  { dir: 'about', prefix: 'about', facade: 'features/about/AboutPage', titleKey: 'about' },
  {
    dir: 'privacy',
    prefix: 'privacy',
    facade: 'features/privacy/PrivacyPage',
    titleKey: 'privacy',
  },
  { dir: 'docs', prefix: 'docs', facade: 'features/docs/DocsPage', titleKey: 'docs' },
];

/**
 * V35 — the canonical origin. The audit measured nine prerendered shells all
 * carrying `<title>LabML</title>` and one shared description, with no Open
 * Graph, no Twitter card, no canonical and no sitemap: a link shared on
 * LinkedIn or Slack showed no preview at all, and a crawler saw nine
 * identically-titled pages. Everything below is derived from the same
 * `en.json` keys the hero already uses, so the metadata cannot drift from the
 * page it describes.
 */
const SITE = 'https://app.dominicdapice.com';
/** 1200×630, self-hosted like every other asset — no third-party image host. */
const OG_IMAGE = '/og.png';

/**
 * V41 — `1.<wave>.0`, aligned on the latest delivered wave by `npm run
 * changelog` and pinned to PLAN.md by `src/lib/changelog.test.ts`. Exposed to
 * the app as `__APP_VERSION__` so the home page can name the wave without
 * bundling `package.json`.
 */
const APP_VERSION = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string })
  .version;

/**
 * Lazy routes normally load in a second network phase after the entry has
 * executed. Injecting modulepreload hints for the main routes' chunk graphs
 * lets the browser fetch them in parallel with the entry — the waterfall
 * collapses without giving up code splitting. The root index.html keeps the
 * home + /ml facades; every prerendered shell carries its own facade instead.
 * Dynamic routes (/ml/run/:id, /ml/share) are rewritten by `_redirects` to a
 * bare `shell.html` (V41) — a hero would show the wrong content there.
 */
function prerenderShells(rootTargets: string[]): Plugin {
  let outDir = 'dist';
  const facadeFiles = new Map<string, string>();
  return {
    name: 'labml-prerender-shells',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    generateBundle(_, bundle) {
      // Facade chunks only: preloading their whole import graphs competes
      // with the entry for bandwidth and makes first paint WORSE (measured).
      const wanted = [...rootTargets, ...SHELL_ROUTES.map((route) => route.facade)];
      for (const entry of Object.values(bundle)) {
        if (entry.type !== 'chunk' || entry.facadeModuleId === null) continue;
        const target = wanted.find((t) => entry.facadeModuleId!.includes(t));
        if (target) facadeFiles.set(target, entry.fileName);
      }
    },
    closeBundle() {
      const preload = (target: string) => {
        const file = facadeFiles.get(target);
        return file ? `    <link rel="modulepreload" crossorigin href="/${file}">\n` : '';
      };
      const htmlPath = join(outDir, 'index.html');
      let base = readFileSync(htmlPath, 'utf8');

      // Inline the (single, ~9 KB gzipped) stylesheet: the last render-blocking
      // request disappears, so the shells paint on HTML arrival. The CSP
      // already allows 'unsafe-inline' for styles.
      const cssTag = base.match(/<link rel="stylesheet"[^>]*href="\/(assets\/[^"]+\.css)"[^>]*>/);
      if (cssTag) {
        let css = readFileSync(join(outDir, cssTag[1]), 'utf8');
        // Both latin text subsets ride INSIDE the CSS as data: URIs: hero and
        // lede paint once, in their final fonts, with no network race at all.
        // Anything else loses — painted in a fallback first, the text reflows
        // when the real font lands: the app's identical h1 then registered as
        // a new, later LCP candidate, and the lede's reflow scored CLS 0.063
        // (both measured). Costs ~90 KB per HTML; needs font-src data: in the
        // CSP. The mono font (code accents) keeps its swap — it shapes no
        // above-the-fold layout.
        // A data: font still decodes ASYNCHRONOUSLY: with swap, a throttled
        // first frame can beat the decode and paint the fallback (measured —
        // the lede reflowed 4→3 lines). block makes the text wait out the
        // few-ms decode instead: one paint, final font, and no network is
        // involved so the block period never actually shows.
        css = css.replace(
          /(@font-face\{[^}]*font-display:)swap([^}]*(?:bricolage-grotesque|public-sans)-latin-wght[^}]*\})/g,
          (_, head: string, tail: string) => `${head}block${tail}`,
        );
        for (const face of [
          ...css.matchAll(/\/assets\/(?:bricolage-grotesque|public-sans)-latin-wght[^)]+\.woff2/g),
        ]) {
          const woff2 = readFileSync(join(outDir, face[0].slice(1))).toString('base64');
          css = css.replace(face[0], () => `data:font/woff2;base64,${woff2}`);
        }
        // The shells reserve the header's exact footprint so the app's mount
        // shifts nothing; heights match the real header at both breakpoints.
        css += '#shell-header{height:105px}@media (min-width:640px){#shell-header{height:65px}}';
        base = base.replace(cssTag[0], () => `<style>${css}</style>`);
      }

      const en = JSON.parse(readFileSync('src/locales/en.json', 'utf8')) as Record<string, unknown>;
      const key = (path: string): string => {
        const value = path
          .split('.')
          .reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], en);
        if (typeof value !== 'string') throw new Error(`shell key missing: ${path}`);
        return value;
      };
      const esc = (s: string) =>
        s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/'/g, '&#39;');
      const attr = (s: string) => esc(s).replace(/"/g, '&quot;');

      /**
       * A description search engines and link previews will actually show:
       * roughly 155 characters, cut at a word rather than mid-syllable. The
       * text is the page's own lede, so it can never describe a different page
       * than the one the reader lands on.
       */
      const describe = (lede: string) => {
        const flat = lede.replace(/\s+/g, ' ').trim();
        if (flat.length <= 155) return flat;
        const cut = flat.slice(0, 155);
        return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 120)).replace(/[,;:.\s]+$/, '')}…`;
      };

      /**
       * Replace the shared head metadata with this page's own, and add what
       * the shells never had: a canonical URL, Open Graph and a Twitter card.
       * Without them a LabML link pasted anywhere shows no preview at all.
       *
       * `index: false` (V41) is for pages a crawler must not keep: the bare
       * shell behind a run or a share link, and the 404 page. They get the
       * social card — a share link pasted in a chat still previews — but a
       * `noindex` instead of a canonical, since there is nothing there to be
       * the canonical of.
       */
      const withMeta = (
        html: string,
        path: string,
        title: string,
        description: string,
        { index = true } = {},
      ) => {
        const url = `${SITE}${path}`;
        const tags = [
          index
            ? `<link rel="canonical" href="${attr(url)}">`
            : `<meta name="robots" content="noindex">`,
          `<meta property="og:type" content="website">`,
          `<meta property="og:site_name" content="LabML">`,
          `<meta property="og:url" content="${attr(url)}">`,
          `<meta property="og:title" content="${attr(title)}">`,
          `<meta property="og:description" content="${attr(description)}">`,
          `<meta property="og:image" content="${attr(SITE + OG_IMAGE)}">`,
          `<meta property="og:image:width" content="1200">`,
          `<meta property="og:image:height" content="630">`,
          `<meta name="twitter:card" content="summary_large_image">`,
          `<meta name="twitter:title" content="${attr(title)}">`,
          `<meta name="twitter:description" content="${attr(description)}">`,
          `<meta name="twitter:image" content="${attr(SITE + OG_IMAGE)}">`,
        ].join('\n    ');
        return html
          .replace(/<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>`)
          .replace(
            /<meta\s+name="description"[\s\S]*?\/>/,
            () => `<meta name="description" content="${attr(description)}" />`,
          )
          .replace('</head>', () => `    ${tags}\n  </head>`);
      };

      const suffix = key('common.pageTitles.suffix');
      /** `Page · LabML`, matching `formatTitle` in src/lib/page-title.ts. */
      const pageTitle = (titleKey: string) => {
        const name = key(`common.pageTitles.${titleKey}`);
        return name.includes(suffix) ? name : `${name} · ${suffix}`;
      };

      /**
       * The hero a shell paints before JavaScript: header footprint, eyebrow,
       * title, lede. The classes are the page component's own — the eyebrow's
       * are `<Eyebrow>`'s (the V9 shells had a copper, semibold label that the
       * app then repainted teal on mount; V41 aligned it) — so React's mount
       * replaces the shell with identical markup and shifts nothing.
       */
      const hero = (parts: {
        eyebrow: string;
        title: string;
        lede: string;
        section: string;
        h1: string;
        ledeClass: string;
        body?: string;
      }) =>
        `<div id="shell-header" class="border-b border-line"></div>` +
        `<div class="mx-auto max-w-6xl px-4"><section class="${parts.section}">` +
        `<p class="font-mono text-xs font-medium tracking-[0.14em] text-accent-strong uppercase">${esc(parts.eyebrow)}</p>` +
        `<h1 class="${parts.h1}">${parts.title}</h1>` +
        `<p class="${parts.ledeClass}">${esc(parts.lede)}</p></section>${parts.body ?? ''}</div>`;
      const highlighted = (pre: string, highlight: string) =>
        `${esc(pre)} <span class="bg-accent-soft box-decoration-clone px-1 text-accent-strong">${esc(highlight)}</span>`;

      // The root file is the home page. Until V41 it was also the SPA
      // fallback, so it could carry no hero (a run page would have flashed
      // the home title for a frame) and `/` was the one section painting
      // nothing before JavaScript — the one most visitors land on. Its
      // description also opened mid-sentence (« entirely in your browser.
      // Drop a dataset… ») because only the highlighted half of the title was
      // prepended to the lede. Written from a `base` that carries no metadata
      // yet, so the shells below inherit preloads and stylesheet but never the
      // home page's title or Open Graph tags.
      writeFileSync(
        htmlPath,
        withMeta(
          base
            .replace('</head>', () => `${rootTargets.map(preload).join('')}  </head>`)
            .replace(
              '<div id="root"></div>',
              () =>
                `<div id="root">${hero({
                  eyebrow: key('home.eyebrow'),
                  title: highlighted(key('home.titlePre'), key('home.titleHighlight')),
                  lede: key('home.lede'),
                  section: 'py-16 sm:py-24',
                  h1: 'mt-3 max-w-3xl font-display text-4xl font-bold text-balance sm:text-6xl',
                  ledeClass: 'mt-6 max-w-2xl text-lg text-muted',
                })}</div>`,
            ),
          '/',
          pageTitle('home'),
          describe(`${key('home.titlePre')} ${key('home.titleHighlight')} ${key('home.lede')}`),
        ),
      );

      // V41 — the bare shell: what `public/_redirects` hands to the routes
      // that have no file of their own (a run, a comparison, a share link).
      // It is exactly what the root file used to be — the site's card for
      // previews, an empty root for the app to paint — plus a `noindex`,
      // because those pages describe one visitor's local data. Also the
      // service worker's navigation fallback, for the same reason: offline, a
      // run page must not flash the home hero for a frame.
      writeFileSync(
        join(outDir, 'shell.html'),
        withMeta(base, '/', pageTitle('home'), describe(key('home.lede')), { index: false }),
      );

      // V41 — a real 404. Pages serves this file, with a 404 status, for every
      // address no file and no rule answers; without it the platform falls
      // back to `index.html` with a 200 and every misspelled URL is a soft
      // 404. The app then mounts and renders its own not-found page over
      // this hero — same words, painted before JavaScript.
      writeFileSync(
        join(outDir, '404.html'),
        withMeta(
          base.replace(
            '<div id="root"></div>',
            () =>
              `<div id="root"><div id="shell-header" class="border-b border-line"></div>` +
              `<div class="mx-auto flex max-w-6xl flex-col items-start px-4 py-24">` +
              `<p class="font-mono text-sm text-copper">404</p>` +
              `<h1 class="mt-3 font-display text-3xl font-bold sm:text-5xl">${esc(key('notFound.title'))}</h1>` +
              `<p class="mt-4 text-lg text-muted">${esc(key('notFound.lede'))}</p></div></div>`,
          ),
          '/',
          pageTitle('notFound'),
          describe(key('notFound.lede')),
          { index: false },
        ),
      );

      // Pages serves an exact file when one exists (after the rules below have
      // had their say — see public/_redirects), so only direct visits get this
      // head start — measured LCP driver on /ml was 87% render delay without it.
      for (const route of SHELL_ROUTES) {
        const title = route.highlight
          ? highlighted(key(`${route.prefix}.titlePre`), key(`${route.prefix}.titleHighlight`))
          : esc(key(`${route.prefix}.title`));
        const shell = withMeta(
          base
            .replace('</head>', () => `${preload(route.facade)}  </head>`)
            .replace(
              '<div id="root"></div>',
              () =>
                `<div id="root">${hero({
                  eyebrow: key(`${route.prefix}.eyebrow`),
                  title,
                  lede: key(`${route.prefix}.lede`),
                  section: 'py-12 sm:py-16',
                  h1: 'mt-3 max-w-3xl font-display text-3xl font-bold text-balance sm:text-5xl',
                  ledeClass: 'mt-5 max-w-2xl text-lg text-muted',
                })}</div>`,
            ),
          `/${route.dir}/`,
          pageTitle(route.titleKey),
          describe(key(`${route.prefix}.lede`)),
        );
        mkdirSync(join(outDir, route.dir), { recursive: true });
        writeFileSync(join(outDir, route.dir, 'index.html'), shell);
      }

      // V41 — one shell per documentation page. Measured on production
      // (29 Sep 2026): the twelve `/docs/<slug>` URLs the sitemap advertised
      // were served by the root fallback — home title, home Open Graph, a
      // canonical pointing at `/`, and an empty root. A crawler saw twelve
      // duplicates of the home page; a tutorial link pasted into a chat
      // previewed the home page. The Markdown is already compiled at build
      // time (`vite-docs.ts`), so the shell carries the finished article: the
      // page reads without JavaScript, and its own title, summary and
      // canonical. Written as `docs/<slug>.html` because Pages serves that at
      // the clean URL `/docs/<slug>` — the form the sitemap and the app's
      // links already use — where a directory would add a redirect to `/`.
      // English, like every other shell; the app switches on mount.
      const docPages = readDocs();
      const docSlugs = [...new Set(docPages.map((page) => page.slug))].sort();
      const docsFacade = SHELL_ROUTES.find((route) => route.dir === 'docs')!.facade;
      for (const slug of docSlugs) {
        const page =
          docPages.find((candidate) => candidate.slug === slug && candidate.lang === 'en') ??
          docPages.find((candidate) => candidate.slug === slug)!;
        const toc = page.headings
          .map(
            (heading) =>
              `<li${heading.level === 3 ? ' class="pl-4"' : ''}><a href="#${attr(heading.id)}" class="text-muted underline decoration-line underline-offset-4 hover:text-accent-strong">${esc(heading.text)}</a></li>`,
          )
          .join('');
        const body =
          `<section class="grid gap-8 pb-20 lg:grid-cols-[1fr_16rem]">` +
          `<article class="doc-prose min-w-0 max-w-3xl">${page.html}</article>` +
          `<aside class="flex flex-col gap-4 lg:sticky lg:top-24 lg:self-start"><div class="flex flex-col gap-2">` +
          `<p class="font-mono text-xs font-medium tracking-[0.14em] text-accent-strong uppercase">${esc(key('docs.onThisPage'))}</p>` +
          `<nav aria-label="${attr(key('docs.onThisPage'))}"><ol class="flex flex-col gap-1.5 text-sm">${toc}</ol></nav>` +
          `</div></aside></section>`;
        const shell = withMeta(
          base
            .replace('</head>', () => `${preload(docsFacade)}  </head>`)
            .replace(
              '<div id="root"></div>',
              () =>
                `<div id="root">${hero({
                  eyebrow: key('docs.eyebrow'),
                  title: esc(page.title),
                  lede: page.summary,
                  section: 'py-12 sm:py-16',
                  h1: 'mt-3 max-w-3xl font-display text-3xl font-bold text-balance sm:text-5xl',
                  ledeClass: 'mt-5 max-w-2xl text-lg text-muted',
                  body,
                })}</div>`,
            ),
          `/docs/${slug}`,
          `${page.title} · ${suffix}`,
          describe(page.summary),
        );
        writeFileSync(join(outDir, 'docs', `${slug}.html`), shell);
      }

      // A sitemap built from the routes that exist, plus the documentation
      // slugs read from the Markdown itself: a page added to `src/content/docs`
      // appears here without anyone remembering to list it, and a page removed
      // stops being advertised. Dynamic routes (a run, a comparison, a share
      // link) are deliberately absent — they describe one visitor's local data
      // and there is nothing there for a crawler to index.
      const slugs = [
        ...new Set(
          readdirSync('src/content/docs').flatMap((lang) =>
            readdirSync(join('src/content/docs', lang)).flatMap((file) => {
              const front = readFileSync(join('src/content/docs', lang, file), 'utf8');
              return /^slug:\s*(\S+)/m.exec(front)?.[1] ?? [];
            }),
          ),
        ),
      ].sort();
      const paths = [
        '/',
        ...SHELL_ROUTES.map((route) => `/${route.dir}/`),
        ...slugs.map((slug) => `/docs/${slug}`),
      ];
      writeFileSync(
        join(outDir, 'sitemap.xml'),
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
          `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
          paths.map((path) => `  <url><loc>${SITE}${path}</loc></url>\n`).join('') +
          `</urlset>\n`,
      );
    },
  };
}

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  plugins: [
    react(),
    tailwindcss(),
    docsPlugin(),
    prerenderShells(['features/home/HomePage', 'features/ml/pages/MlHomePage']),
    // ONNX Runtime's WASM binaries are self-hosted under /ort/ (strict CSP:
    // nothing may load from a CDN).
    viteStaticCopy({
      // Only the plain SIMD build: the jsep/jspi/asyncify variants weigh 15–27 MB
      // each and one of them exceeds Cloudflare Pages' 25 MB per-file limit.
      targets: [
        {
          src: 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.{wasm,mjs}',
          dest: 'ort',
          rename: { stripBase: true },
        },
        // V27: transformers.js pins its OWN onnxruntime-web build, so the
        // local language model gets its runtime under /ort-llm/. The jsep
        // variant carries the WebGPU backend the model requires; the plain
        // and asyncify ones let the library fall back cleanly. All three are
        // under 25 MiB — the jsep build only by 0.1 MiB, so check on upgrades.
        {
          src: 'node_modules/@huggingface/transformers/node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded{,.jsep,.asyncify}.{wasm,mjs}',
          dest: 'ort-llm',
          rename: { stripBase: true },
        },
        // V29: DuckDB-Wasm, self-hosted like everything else — the library
        // defaults to jsDelivr, which the CSP forbids. Two builds only: `eh`
        // (WebAssembly exception handling) and the `mvp` fallback. The `coi`
        // build is deliberately left out: it needs COOP/COEP headers and
        // SharedArrayBuffer, which LabML does not turn on.
        //
        // Version 1.28.0 is PINNED for a measured reason: from 1.29 the
        // binaries jumped past Cloudflare Pages' 25 MiB per-file limit
        // (eh 34.2 MiB, mvp 39.4 MiB) — at 1.28.0 they are 17.3 and 21.1 MiB
        // and fit with room to spare. Re-measure before any upgrade.
        {
          src: 'node_modules/@duckdb/duckdb-wasm/dist/duckdb-{eh,mvp}.wasm',
          dest: 'duckdb',
          rename: { stripBase: true },
        },
        {
          src: 'node_modules/@duckdb/duckdb-wasm/dist/duckdb-browser-{eh,mvp}.worker.js',
          dest: 'duckdb',
          rename: { stripBase: true },
        },
      ],
    }),
    // Offline-first PWA — the strongest proof that nothing needs a server.
    VitePWA({
      // 'prompt' + in-app registration: the update toast lets the user choose
      // when to reload, and no render-blocking registerSW.js is emitted.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'LabML — ML in your browser',
        short_name: 'LabML',
        description:
          'Train machine learning models on your own data, entirely in your browser. Nothing leaves your machine.',
        theme_color: '#0b6e5d',
        background_color: '#f4f7f6',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/pwa-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Demo datasets included: the lab trains fully offline.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,csv}'],
        // The vision model and ONNX runtime are cached on first use instead of
        // being precached — they would bloat the install for non-vision users.
        // V41 — the twelve documentation shells are left out too: each one
        // embeds the inlined stylesheet and fonts (~130 KB), and the app
        // already renders every doc page offline from its bundled `DOCS`
        // module through the navigation fallback. Precaching them would add
        // ~1.5 MB to every install for pages that already work offline. The
        // section index (`docs/index.html`) stays precached like every other
        // section shell — the extglob spares it. The 404 page is not needed
        // offline either.
        globIgnores: [
          'models/**',
          'ort/**',
          'ort-llm/**',
          'llm/**',
          'duckdb/**',
          'docs/!(index).html',
          '404.html',
        ],
        // V41 — the bare shell, not the home page: offline, a run or a share
        // link must not flash the home hero for a frame before the app mounts.
        navigateFallback: '/shell.html',
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: /\/(models|ort)\//,
            handler: 'CacheFirst',
            options: { cacheName: 'labml-vision', expiration: { maxEntries: 12 } },
          },
          // V29: the SQL engine is 17–21 MiB depending on the browser. Cached
          // on first use like the vision models — never precached, so nobody
          // pays for it before opening the console, and offline afterwards.
          {
            urlPattern: /\/duckdb\//,
            handler: 'CacheFirst',
            options: { cacheName: 'labml-sql', expiration: { maxEntries: 6 } },
          },
        ],
      },
    }),
  ],
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        ...(process.env.V27_BENCH
          ? { bench: fileURLToPath(new URL('./bench-v27.html', import.meta.url)) }
          : {}),
      },
    },
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // V72: two projects, one suite. A component test needs a DOM; a test of
    // pure logic does not, and used to pay for one anyway: jsdom was built 130
    // times for 110 files that never touched it (see PLAN.md for the measure).
    // A `*.test.ts` that does need the DOM says so in its first line with
    // `// @vitest-environment jsdom`, where the next reader will see it.
    projects: [
      {
        extends: true,
        test: { name: 'logic', environment: 'node', include: ['src/**/*.test.ts'] },
      },
      {
        extends: true,
        test: { name: 'components', environment: 'jsdom', include: ['src/**/*.test.tsx'] },
      },
    ],
    // V49 — `npm run test:coverage` (what CI runs). The floor is the measured
    // baseline rounded down, not a round number: it exists to catch a change
    // that removes tests or ships a large untested module, and it should be
    // raised whenever a wave moves the measurement up.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/**/*.d.ts', 'src/test/**'],
      reporter: ['text-summary', 'json-summary'],
      reportsDirectory: 'coverage',
      // Measured 09/10/2026 on 898 tests: 64.56 / 53.28 / 54.46 / 65.62.
      // Measured 04/12/2026 on 1,355 tests (V72): 72.23 / 63.10 / 63.58 / 73.51,
      // without the spreadsheet tests, which only add to it.
      // Measured 06/12/2026 on 1,467 tests (V76): 72.91 / 64.57 / 64.29 / 74.19,
      // same conditions. Three floors go up by one; the only new file without a
      // unit test is `backup-db.ts`, IndexedDB only, covered by `e2e/backup.spec.ts`.
      // Measured 09/12/2026 on 1,511 tests (V77): 73.58 / 65.49 / 65.39 / 74.77,
      // same conditions. Three floors go up by one.
      // Measured 10/12/2026 on 1,528 tests (V78): 74.21 / 66.19 / 66.23 / 75.32.
      // The four floors go up by one.
      // Measured 10/12/2026 on 1,541 tests (V79): 74.74 / 66.56 / 67.00 / 75.80.
      // No floor moves: none of the four crosses a whole point with a margin.
      // Measured 10/12/2026 on 1,552 tests (V80): 75.16 / 66.90 / 67.43 / 76.30.
      // Functions and lines go up by one. Statements stay: 0.16 over is no margin.
      // Measured 10/12/2026 on 1,607 tests (V81): 78.03 / 69.39 / 69.58 / 79.29.
      // The worker's handlers ran nothing under test and now run at 91 %, which
      // is where the three points come from. Statements go up by three, branches
      // by three, functions and lines by two: 0.29 over 79 is no margin.
      // Measured 10/12/2026 on 1,621 tests (V82): 78.26 / 69.82 / 69.94 / 79.58.
      // Lines go up by one. The other three stay: none has a margin over a point.
      thresholds: { statements: 77, branches: 69, functions: 69, lines: 79 },
    },
  },
});
