// node tools/build-site.mjs [--out FOLDER]: the site as it is published (Cloudflare Pages runs this).
// node tools/build-site.mjs --index:        rewrites the marked parts of index.html, the English page.
//
// What a search engine or a shared link shows is written here: each page's title, description and
// share picture, what it says about the game to a reader without JavaScript, robots.txt and
// sitemap.xml. The game itself is one page in seven languages; a search engine lists a page in one,
// so each language gets an address of its own (/ja/, /es/, ...) holding the same page with its words
// in that language. js/main.js opens the game in the language of the page (data-story).
//
// The two marked parts of index.html ("page:head", "page:text") come from here. After a change to
// the texts below, or a new file in js/, run it with --index; the build stops if index.html is behind.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setLang, t } from '../js/i18n.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://kagetsu.pages.dev/';
const SOURCE = 'https://github.com/waifwu/KageTStream';
const PICTURE = { url: SITE + 'css/share.jpg', width: 1200, height: 630 };

// story: the game's own code for the language (js/main.js LANGUAGES). tag: the one browsers and
// search engines know. dir: where its page is.
export const PAGES = [
  { story: 'en', tag: 'en', dir: '', locale: 'en_US', name: 'English',
    title: 'Kagetsu Tohya in English: play in your browser or download',
    description: 'Unofficial fan port of Kagetsu Tohya, the Tsukihime sequel. Play in the browser with nothing to install, or on Windows, macOS, Linux and Android.',
    script: 'The game needs JavaScript. Turn it on in your browser and reload the page.' },
  { story: 'ja', tag: 'ja', dir: 'ja/', locale: 'ja_JP', name: '日本語',
    title: '歌月十夜 ブラウザ版｜月姫ファンディスクの非公式移植',
    description: 'TYPE-MOONの『月姫』の続編「歌月十夜」の非公式ブラウザ移植版。インストール不要で、そのまま遊べます。Windows・macOS・Linux・Android版もダウンロードできます。',
    script: 'ゲームにはJavaScriptが必要です。ブラウザで有効にして、ページを再読み込みしてください。' },
  { story: 'pt', tag: 'pt', dir: 'pt/', locale: 'pt_BR', name: 'Português',
    title: 'Kagetsu Tohya em português: jogue no navegador ou baixe',
    description: 'Versão não oficial de Kagetsu Tohya, a continuação de Tsukihime. Jogue no navegador sem instalar nada, ou no Windows, macOS, Linux e Android.',
    script: 'O jogo precisa de JavaScript. Ative-o no navegador e recarregue a página.' },
  { story: 'es', tag: 'es', dir: 'es/', locale: 'es_ES', name: 'Español',
    title: 'Kagetsu Tohya en español: juega en el navegador o descárgalo',
    description: 'Versión no oficial de Kagetsu Tohya, la continuación de Tsukihime. Juega en el navegador sin instalar nada, o en Windows, macOS, Linux y Android.',
    script: 'El juego necesita JavaScript. Actívalo en el navegador y vuelve a cargar la página.' },
  { story: 'it', tag: 'it', dir: 'it/', locale: 'it_IT', name: 'Italiano',
    title: 'Kagetsu Tohya in italiano: gioca nel browser o scaricalo',
    description: 'Versione non ufficiale di Kagetsu Tohya, il seguito di Tsukihime. Gioca nel browser senza installare nulla, o su Windows, macOS, Linux e Android.',
    script: 'Il gioco ha bisogno di JavaScript. Attivalo nel browser e ricarica la pagina.' },
  { story: 'chs', tag: 'zh-Hans', dir: 'zh/', locale: 'zh_CN', name: '简体中文',
    title: '歌月十夜 简体中文版：浏览器在线游玩与下载（非官方移植）',
    description: '《月姬》续作《歌月十夜》的非官方浏览器移植版，支持简体中文。无需安装，打开即可游玩，另提供 Windows、macOS、Linux 和 Android 版本下载。',
    script: '游戏需要 JavaScript。请在浏览器中启用后刷新页面。' },
  { story: 'ru', tag: 'ru', dir: 'ru/', locale: 'ru_RU', name: 'Русский',
    title: 'Kagetsu Tohya на русском: играть в браузере или скачать',
    description: 'Неофициальный порт Kagetsu Tohya, продолжения Tsukihime. Играйте в браузере без установки или скачайте для Windows, macOS, Linux и Android.',
    script: 'Для игры нужен JavaScript. Включите его в браузере и перезагрузите страницу.' },
];

// The opening page's own words (js/main.js), so both say the same in every language
const LINE = 'An unofficial browser port of Kagetsu Tohya, also available to download for Windows, macOS, Linux and Android.';
export const ABOUT = 'Kagetsu Tohya (歌月十夜) is a visual novel that TYPE-MOON released in 2001 as a sequel to Tsukihime. Shiki Tohno keeps waking up to the same day, and what he chooses to do with it opens new scenes and side stories, the Ten Nights of Dream among them.';
const FEATURES = [
  ['Languages', 'The story in English, Japanese, Portuguese, Spanish, Italian, Simplified Chinese or Russian.'],
  ['Gallery', 'In place of End game: the four picture galleries, the flowchart, the guide and a music player.'],
  ['Flowchart', 'Drawn from the script’s own flow and laid out by place and time.'],
  ['Guide', 'Off until you turn it on; it marks the choice to take.'],
  ['HD pictures', 'The standing pictures and event CGs, enlarged four times so they stay sharp on a large screen.'],
];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const lines = (list, indent) => list.filter(Boolean).map((l) => indent + l).join('\n');

const tagsFor = () => [...PAGES.map((p) => [p.tag, SITE + p.dir]), ['x-default', SITE]];

function data(page) {
  return { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebSite', '@id': SITE + '#site', url: SITE, name: 'Kagetsu Tohya in the browser', inLanguage: PAGES.map((p) => p.tag) },
    { '@type': 'VideoGame', '@id': SITE + '#game', url: SITE + page.dir, name: t('Kagetsu Tohya'), alternateName: ['Kagetsu Tohya', '歌月十夜'].filter((n) => n !== t('Kagetsu Tohya')),
      description: page.description, image: PICTURE.url, inLanguage: PAGES.map((p) => p.tag),
      genre: 'Visual novel', playMode: 'https://schema.org/SinglePlayer', contentRating: '18+',
      applicationCategory: 'GameApplication', operatingSystem: 'Web browser, Windows, macOS, Linux, Android',
      isPartOf: { '@id': SITE + '#site' },
      isBasedOn: { '@type': 'VideoGame', name: 'Kagetsu Tohya', alternateName: '歌月十夜', datePublished: '2001',
        author: { '@type': 'Organization', name: 'TYPE-MOON' }, sameAs: ['https://en.wikipedia.org/wiki/Kagetsu_Tohya', 'https://vndb.org/v47'] } },
  ] };
}

// alternates: whether the other languages' pages exist beside this one (they do in the built site)
function head(page, alternates) {
  const url = SITE + page.dir;
  const alt = t('Kagetsu Tohya') + ', ' + t('in the browser');
  // Cloudflare Pages also sends the modulepreload lines ahead of the page, as Link headers, and there
  // they are read from the page's own address, not from its <base>: on /ja/ they name the site's top.
  const top = page.dir ? '/' : '';
  const modules = fs.readdirSync(path.join(root, 'js')).filter((f) => f.endsWith('.js') && f !== 'main.js').sort();
  return lines([
    `<title>${esc(page.title)}</title>`,
    `<meta name="description" content="${esc(page.description)}">`,
    `<link rel="canonical" href="${url}">`,
    ...(alternates ? tagsFor().map(([tag, href]) => `<link rel="alternate" hreflang="${tag}" href="${href}">`) : []),
    '<meta property="og:type" content="website">',
    `<meta property="og:site_name" content="${esc(t('Kagetsu Tohya'))}">`,
    `<meta property="og:title" content="${esc(page.title)}">`,
    `<meta property="og:description" content="${esc(page.description)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:locale" content="${page.locale}">`,
    `<meta property="og:image" content="${PICTURE.url}">`,
    `<meta property="og:image:width" content="${PICTURE.width}">`,
    `<meta property="og:image:height" content="${PICTURE.height}">`,
    `<meta property="og:image:alt" content="${esc(alt)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    `<script type="application/ld+json">${JSON.stringify(data(page)).replace(/</g, '\\u003c')}</script>`,
    '<!-- the opening page\'s picture and the scripts, asked for at once rather than when main.js names them -->',
    `<link rel="preload" as="image" href="${top}data/arc/image/gamestart/load.jpg" fetchpriority="high">`,
    ...modules.map((f) => `<link rel="modulepreload" href="${top}js/${f}">`),
  ], '');
}

function text(page, alternates) {
  const p = (s, cls) => `<p${cls ? ` class="${cls}"` : ''}>${esc(t(s))}</p>`;
  return lines([
    '<noscript>',
    '<main class="nojs">',
    `  <h1>${esc(t('Kagetsu Tohya'))}</h1>`,
    '  ' + p(LINE),
    `  <p class="need">${esc(page.script)}</p>`,
    `  <h2>${esc(t('What this is'))}</h2>`,
    '  ' + p(ABOUT),
    '  ' + p('Nothing to install. The game’s files arrive as you play, and the day you are on is saved by itself each time it ends.'),
    `  <h2>${esc(t('What is new here'))}</h2>`,
    '  <ul>',
    ...FEATURES.map(([a, b]) => `    <li><b>${esc(t(a))}</b>: ${esc(t(b))}</li>`),
    '  </ul>',
    `  <h2>${esc(t('The game as a program'))}</h2>`,
    '  ' + p('The same port in a window of its own, with every file inside it: about 380 MB, and it plays with no connection.'),
    `  <p>${esc(t('Every version is on GitHub:'))} <a href="${SOURCE}/releases/latest">github.com/waifwu/KageTStream/releases</a></p>`,
    ...(alternates ? [
      `  <h2>${esc(t('Language'))}</h2>`,
      `  <p>${PAGES.map((o) => `<a href="/${o.dir}" hreflang="${o.tag}" lang="${o.tag}">${o.name}</a>`).join(' · ')}</p>`,
    ] : []),
    '  ' + p('An unofficial fan project, not affiliated with TYPE-MOON. Please support the official release.', 'fine'),
    '</main>',
    '</noscript>',
  ], '');
}

// One marked part of index.html, from its "<!-- page:name" comment to its "<!-- /page:name -->"
function fill(html, name, body) {
  const re = new RegExp(`(<!-- page:${name}\\b[^>]*-->\\n)[\\s\\S]*?(<!-- /page:${name} -->)`);
  if (!re.test(html)) throw new Error(`index.html has no part marked page:${name}`);
  return html.replace(re, (_, a, b) => a + body + '\n' + b);
}

export function pageHtml(index, page, alternates) {
  setLang(page.story);
  let html = fill(fill(index, 'head', head(page, alternates)), 'text', text(page, alternates));
  // A language's page is a folder down: its files are still the site's own, from the top.
  if (page.dir) {
    html = html.replace('<html lang="en">', `<html lang="${page.tag}" data-story="${page.story}">`)
      .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<base href="/">');
    if (!html.includes('data-story=') || !html.includes('<base ')) throw new Error('index.html does not begin as expected');
  }
  setLang('en');
  return html;
}

function sitemap() {
  const links = tagsFor().map(([tag, href]) => `    <xhtml:link rel="alternate" hreflang="${tag}" href="${href}"/>`).join('\n');
  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
    + PAGES.map((p) => `  <url>\n    <loc>${SITE + p.dir}</loc>\n${links}\n  </url>\n`).join('')
    + '</urlset>\n';
}

function build(out) {
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  if (index !== pageHtml(index, PAGES[0], false)) throw new Error('index.html is behind its texts: run  node tools/build-site.mjs --index');
  if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error(`${out} is not empty`);
  fs.mkdirSync(out, { recursive: true });
  // (google….html: Google Search Console's proof of who owns the site. It looks again from time to time, so it stays.)
  for (const f of ['favicon.ico', '404.html', '_headers', '_redirects', 'google0f2350a232909af9.html']) fs.copyFileSync(path.join(root, f), path.join(out, f));
  // (a copy that shares the original's blocks where the disk can: data/ is some hundreds of MB)
  for (const d of ['css', 'js', 'data']) fs.cpSync(path.join(root, d), path.join(out, d), { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
  for (const page of PAGES) {
    fs.mkdirSync(path.join(out, page.dir), { recursive: true });
    fs.writeFileSync(path.join(out, page.dir, 'index.html'), pageHtml(index, page, true));
  }
  fs.writeFileSync(path.join(out, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}sitemap.xml\n`);
  fs.writeFileSync(path.join(out, 'sitemap.xml'), sitemap());
  console.log(`${PAGES.length} pages, robots.txt and sitemap.xml in ${out}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--index')) {
    const file = path.join(root, 'index.html');
    fs.writeFileSync(file, pageHtml(fs.readFileSync(file, 'utf8'), PAGES[0], false));
    console.log('index.html written');
  } else {
    const at = args.indexOf('--out');
    build(path.resolve(at >= 0 ? args[at + 1] : path.join(root, 'dist')));
  }
}
