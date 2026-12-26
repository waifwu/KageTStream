// Boot: load the extracted game data, show the opening page, wire the engine to the shell.
import { oldLines, Engine } from './engine.js';
import { Gfx, Loader, W, H } from './gfx.js';
import { TextLayer, FONTS, setStoryFont } from './text.js';
import { AudioSys } from './audio.js';
import { Input } from './input.js';
import { Storage } from './storage.js';
import { UI } from './ui.js';
import { Shell, h } from './shell.js';
import { bgOverride, hideSprite } from './skins.js';
import { Guide, choiceTranslator, choiceBack } from './guide.js';
import { setLang, t } from './i18n.js';
import { ACTIONS, setBindings, bindings, isDefault, names } from './keys.js';

const DATA = 'data/';
// The story's languages. English is data/script.txt; each other one is data/script-<code>.txt and is
// offered only where the data holds it (tools/extract.py --ja / --pt / --es / --it / --chs / --ru).
// The opening page names them in full; Settings uses short names to fit its column.
const LANGUAGES = [['English', 'en'], ['\u65e5\u672c\u8a9e', 'ja'], ['Portugu\u00eas', 'pt'], ['Espa\u00f1ol', 'es'], ['Italiano', 'it'], ['简体中文', 'chs'], ['Русский', 'ru']];
const SHORT = { en: 'EN', ja: 'JA', pt: 'PT-BR', es: 'ES', it: 'IT', chs: '简中', ru: 'RU' };
const scriptOf = (l) => 'script-' + l + '.txt';
// The story's language that the device or browser asks for: the first of the reader's languages
// (navigator.languages, most wanted first) that the story has. Any Portuguese is the Brazilian
// translation; Chinese is the Simplified one, so Traditional Chinese (zh-Hant, zh-TW, zh-HK, zh-MO)
// passes on to the reader's next language.
function deviceLanguage() {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  const wanted = nav.languages && nav.languages.length ? nav.languages : [nav.language || ''];
  for (const tag of wanted) {
    const t = String(tag).toLowerCase();
    const base = t.split('-')[0];
    if (base === 'zh') {
      if (/-(hant|tw|hk|mo)\b/.test(t) && !/-hans\b/.test(t)) continue;
      return 'chs';
    }
    if (LANGUAGES.some(([, l]) => l === base)) return base;
  }
  return 'en';
}
// The site has a page for each language (/ja/, /es/, ...: tools/build-site.mjs), the same as the first
// one but for this mark; elsewhere there is none. Its reader came for that language. Choosing another
// one, there or in Settings, goes on at the site's first page, which has no language of its own.
const PAGE_LANG = LANGUAGES.some(([, l]) => l === document.documentElement.dataset.story) ? document.documentElement.dataset.story : '';
const firstPage = () => (PAGE_LANG ? new URL(document.baseURI).pathname : location.pathname);
const SWITCH = { en: 'Switch the story to English?', ja: 'Switch the story to Japanese?', pt: 'Switch the story to Portuguese?', es: 'Switch the story to Spanish?', it: 'Switch the story to Italian?', chs: 'Switch the story to Simplified Chinese?', ru: 'Switch the story to Russian?' };

// What the Japanese script calls its scenes. Each says so in the question it asks before a re-read
// ("ここは、「学校・昼休み～食堂。…」のシーンです。"): the place before the first "・", then the name.
function sceneNames(src) {
  const out = new Map();
  const re = /^[ \t]*\*(s\d+)\b[^\n]*\n(?:(?![ \t]*\*)[^\n]*\n){0,10}?[ \t\u3000;]*ここは_?、「(.*?)_?」のシーンです/gm;
  for (const m of src.matchAll(re)) {
    const title = m[2].replace(/_/g, '').trim();
    if (!title || /^[a-z0-9_ ]+$/i.test(title)) continue;     // skip stray script commands (s1: "monocro off")
    const cut = title.indexOf('・');
    out.set(m[1].toLowerCase(), cut > 0 && cut <= 8 ? { zone: title.slice(0, cut), name: title.slice(cut + 1) } : { zone: '', name: title });
  }
  return out;
}
function sceneNamesChinese(src) {
  // A few early scenes have only informal skip prompts instead of a title.
  const out = new Map(Object.entries({
    s1: { zone: '早晨', name: '破碎的梦' },
    s2: { zone: '早晨', name: '今天做些什么？' },
    s3: { zone: '早晨', name: '一如往常的餐桌' },
    s4: { zone: '学校', name: '爱尔奎特的公寓' },
    s243: { zone: '文化祭', name: '下午～校内徘徊。复苏的恶魔' },
  }));
  const re = /^[ \t]*\*(s\d+)\b[^\n]*\n(?:(?![ \t]*\*)[^\n]*\n){0,12}?[^\n]*?(?:场景(?:是)?|事件|已经显示|这是)「([^」]+)」/gm;
  for (const m of src.matchAll(re)) {
    const title = m[2].replace(/_/g, '').trim();
    const parts = /^(学校(?:路线|路上)?|宅邸|街道|街上|早晨|傍晚|夜晚)[ ·・－-]+(.+)$/.exec(title);
    out.set(m[1].toLowerCase(), parts ? { zone: parts[1], name: parts[2] } : { zone: '', name: title });
  }
  return out;
}
// The same in the Portuguese, Spanish and Russian scripts, which ask as the English one does: Essa cena é
// "Mansão - Manhã - …", Esta escena es "Mansión - Mañana - …", Это сцена "Школа - Утро.". The place is what
// comes before the first dash or colon, as the English titles are split. The Italian one gives the title alone
// on the line above the question: "Scuola - Mattino: …" / Saltare questa scena?
const SCENE_IS = { pt: 'Essa cena é', es: 'Esta escena es', it: '`(?=[^\\n]*\\n`Saltare questa scena)', ru: 'Эт[ао]\\s+сцена(?:\\s+называется)?(?:\\s*[-–—:])?' };
function sceneNamesLatin(src, lead) {
  const out = new Map();
  const re = new RegExp('^[ \\t]*\\*(s\\d+)\\b[^\\n]*\\n(?:(?![ \\t]*\\*)[^\\n]*\\n){0,10}?[^\\n]*?' + lead + '\\s*["“«]([^\\n]*)', 'gim');
  for (const m of src.matchAll(re)) {
    const title = m[2].replace(/["”»]\s*$/, '').replace(/\.$/, '').replace(/\|/g, '…').replace(/\^/g, ' ').trim();
    const cut = /^([\p{L}' ]{3,22}?)\s*(?:-|:|–|—)\s+(.+)$/u.exec(title);
    out.set(m[1].toLowerCase(), cut ? { zone: cut[1].trim(), name: cut[2].trim() } : { zone: '', name: title });
  }
  return out;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => (document.hidden ? setTimeout(r, 16) : requestAnimationFrame(() => r())));

// The opening page's Controls, a row to an action: what the mouse and the touch screen do, the keys
// as they are set (Settings > Controls changes them), and what it does. The page draws each key as a cap.
const gestures = (...parts) => parts.map((s) => t(s)).join(t(', '));
const controlsRows = () => [
  [gestures('Click, tap'), names('confirm'), 'Go on to the next line, or take what is pointed at.'],
  [gestures('Right-click, two-finger tap', 'swipe right'), names('menu'), 'The menu: save, load, history, flowchart, guide, settings, title.'],
  [gestures('Wheel up', 'swipe up'), names('up', 'pageup'), 'Text history. Scroll past its end to return.'],
  [gestures('A finger held down'), names('hold'), 'Fast-forward through what you have read, for as long as it is held.'],
  ['', names('skip'), 'Fast-forward on and off. It stops at a choice; a click stops it too.'],
  ['', names('auto'), 'Let the story advance by itself.'],
  ['', names('speed0', 'speed1', 'speed2'), 'Text speed: slow, normal, fast.'],
  ['', names('mute', 'full'), 'Mute, fullscreen.'],
  [gestures('Top edge', 'swipe down'), [], 'The quick bar appears while the story waits for you. On a touch screen a swipe brings it down, and a tap beside it puts it away.'],
];

// The desktop program (desktop/main.js) serves these same pages over its own scheme. It is only the
// game: there the opening page is passed over, and the story begins as the window opens.
const DESKTOP = location.protocol === 'app:';
// The Android app (android/) serves them from inside its APK, and gives the page an object to ask it for what a
// browser would do (AndroidHost). It too opens straight into the game, always on its side and on the whole screen.
const ANDROID = !!window.AndroidHost;
if (ANDROID) document.documentElement.classList.add('android');
const RELEASES = 'https://github.com/waifwu/KageTStream/releases';

// A phone. The game is played with the phone on its side, filling the screen: held upright, a
// notice asks for it to be turned (it stands outside the stage, at the screen's own size, and is
// shown by the style sheet for as long as the screen is taller than it is wide: css/shell.css,
// #phone-note). The page takes the whole screen at the first touch, where the browser lets a page
// do that, and asks for the screen to be kept on its side with it. The opening page is the one
// thing read upright (shell.js fit): there the notice waits until Play, and Play takes the screen.
const onPhone = () => {
  if (DESKTOP) return false;
  if (ANDROID) return true;       // a tablet too: it is played by touch
  const coarse = !!window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  return /Mobi|iPhone|iPod/i.test(navigator.userAgent) || (coarse && Math.min(window.screen.width, window.screen.height) < 600);
};
const PHONE = onPhone();
const IPHONE = !DESKTOP && !ANDROID && (
  /iPhone|iPod/i.test(navigator.userAgent)
  || (PHONE && navigator.maxTouchPoints > 1 && /Mac/i.test(navigator.platform || navigator.userAgent))
);
const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
// Whether the whole screen can be asked for at all. An iPhone's browser has no such thing, and the
// Android app is always on the whole screen: neither is offered "Full" or a Fullscreen setting.
const CAN_FULL = (() => {
  if (ANDROID) return false;
  const d = document.documentElement;
  if (!(d.requestFullscreen || d.webkitRequestFullscreen)) return false;
  const may = document.fullscreenEnabled !== undefined ? document.fullscreenEnabled : document.webkitFullscreenEnabled;
  return may !== false;
})();
if (!CAN_FULL) document.documentElement.classList.add('nofull');
const sideways = () => {
  try { if (PHONE && screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* not to be had here */ }
};
// The whole screen (a browser grants it only in answer to a touch, a click or a key).
let asking = false;
const enterFull = () => {
  const d = document.documentElement, ask = d.requestFullscreen || d.webkitRequestFullscreen;
  if (isFull()) { sideways(); return; }
  if (!ask || asking) return;       // an iPhone's browser has no such thing: there the game fills the screen from the Home Screen
  asking = true;
  const over = () => { asking = false; };
  try { Promise.resolve(ask.call(d, { navigationUI: 'hide' })).then(() => { over(); sideways(); }, over); } catch (e) { over(); }
};
const leaveFull = () => {
  const out = document.exitFullscreen || document.webkitExitFullscreen;
  try { if (out) Promise.resolve(out.call(document)).catch(() => {}); } catch (e) { /* it was not on the whole screen */ }
};
function phoneSetup(upright) {
  document.documentElement.classList.add('phone');
  const make = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = t(text);
    return e;
  };
  const box = make('div');
  box.id = 'phone-note';
  box.setAttribute('role', 'alert');
  const turn = make('div', 'turn');
  turn.appendChild(make('span'));
  box.appendChild(turn);
  box.appendChild(make('h1', null, 'Turn your phone sideways to play'));
  box.appendChild(make('p', null, 'If the screen does not turn with it, switch off the rotation lock.'));
  document.body.appendChild(box);
  if (ANDROID) return;            // the app has the whole screen, on its side, from the start
  // The first touch takes the whole screen. After that it is the reader's: having left it, they
  // are not put back by every touch (Settings has Fullscreen; so has a touch on the notice).
  let went = false;
  const onFull = () => { if (isFull()) { went = true; sideways(); } };
  document.addEventListener('fullscreenchange', onFull);
  document.addEventListener('webkitfullscreenchange', onFull);
  const touched = (e) => { if (upright()) return; if (!went || box.contains(e.target)) enterFull(); };
  window.addEventListener('pointerup', touched, true);
  window.addEventListener('click', touched, true);
}

async function boot() {
  const shell = new Shell();
  const canvas = document.getElementById('screen');
  const autostart = DESKTOP || ANDROID || new URLSearchParams(location.search).has('autostart');

  // -------------------------------------------------------------- data
  // The story runs from one script. Where the data also holds another language's (script-ja.txt,
  // script-pt.txt, script-es.txt: see tools/extract.py) Settings offers the choice, and `lang` is the
  // one in use. The English script is read either way: the flowchart, the track names and the guide
  // are made from it, so those pages are the same in every language.
  let manifest = null, script = null, refScript = null, lang = 'en', failed = false, guideText = '', oldScript = null;
  const languages = () => LANGUAGES.filter(([, l]) => l === 'en' || (manifest && manifest.files.includes(scriptOf(l))));
  const loading = (async () => {
    try {
      const [m, s] = await Promise.all([fetch(DATA + 'manifest.json'), fetch(DATA + 'script.txt')]);
      if (!m.ok || !s.ok) throw new Error('missing');
      manifest = await m.json();
      script = refScript = await s.text();
      if (settings.lang && settings.lang !== 'en' && manifest.files.includes(scriptOf(settings.lang))) {
        try {
          const j = await fetch(DATA + scriptOf(settings.lang));
          if (j.ok) { script = await j.text(); lang = settings.lang; }
        } catch (e) { /* the English script stands */ }
      }
      if (manifest.files.includes('guide.txt')) {
        try { const g = await fetch(DATA + 'guide.txt'); if (g.ok) guideText = await g.text(); } catch (e) { /* no guide */ }
      }
      // English saves made before the wording was redone: where the lines of that script began (engine.js findOld)
      if (lang === 'en' && manifest.files.includes('script-old-lines.json')) {
        try { const o = await fetch(DATA + 'script-old-lines.json'); if (o.ok) oldScript = oldLines(await o.json()); } catch (e) { /* those saves stay shut */ }
      }
      try {
        const font = new FontFace('NSFont', 'url(' + DATA + 'default.ttf)');
        document.fonts.add(await font.load());
      } catch (e) { console.warn('default.ttf could not be loaded; using a system font', e); }
    } catch (e) { failed = true; }
  })();

  const storage = new Storage('nsweb:game:');
  const settings = Object.assign({ muted: false, speed: 1, autoPace: 1, bgmVol: 1, seVol: 1, ambient: !IPHONE, ambientWide: false, wide: false, hd: true, font: 'serif', flowAll: false, flowHints: false }, storage.loadSettings());
  storage.remove('trace');      // (a note that earlier builds of this page kept of what the game was doing)
  // A reader who has never chosen a language reads in the one their device or browser is set to.
  // One who has played here before without choosing has been reading in English and keeps it:
  // saved games are each language's own, and theirs are English. Either is kept from then on, as
  // a choice made on the Play page or in Settings is. A language's own page opens in that language
  // until something has been played.
  if (!settings.lang || PAGE_LANG) {
    const kept = storage.exportAll();
    const played = 'global' in kept || Object.keys(kept).some((k) => /(^|:)save\d+$/.test(k));
    settings.lang = played ? settings.lang || 'en' : PAGE_LANG || deviceLanguage();
    storage.saveSettings(settings);
  }
  setBindings(settings.keys);      // which key does what (keys.js): the reader's own, or the ones the game comes with


  // The picture at the game's own 4:3, or at 16:9 with nothing bare at its sides. The stage takes
  // its shape at once, the opening page with it; the game's picture when it is made (below).
  // The glow around the picture is kept for each shape by itself: on at 4:3, where it softens the
  // bare sides of a wide window, and off at 16:9 until the reader turns it on there.
  const glowKey = () => (settings.wide ? 'ambientWide' : 'ambient');
  // (An iPhone at 16:9 has no glow, and Settings does not offer it there: the picture all but fills
  // the screen, and the glow is the whole screen blurred several times a second, the kind of thing
  // that was taken off a phone's menus and history after issue #3.)
  const noGlow = () => IPHONE && !!settings.wide;
  const glowOn = () => !noGlow() && !!settings[glowKey()];
  let applyWide = () => { shell.setWide(settings.wide); shell.setAmbient(glowOn()); };
  // 16:9 fills the screen by cutting into the pictures: the reader is told so before it is taken
  // (it is what they asked for, so "Yes" is the answer pointed at)
  const confirmWide = async () => (await shell.ask('Switch the picture to 16:9?',
    'Backgrounds and event pictures are enlarged to fill the screen, so some of them are cut off at the top and the bottom. '
    + 'The Gallery still shows every picture whole, and 4:3 can be chosen again at any time.', undefined, 0)) === true;
  shell.setWide(settings.wide);
  // The interface speaks the story's language. The setting is known at once; whether the data
  // really holds that language's script is known when it has loaded, and is put right then.
  const wording = (l) => {
    setLang(l);
    document.documentElement.lang = l === 'chs' ? 'zh-Hans' : l;
    // the parts of the page that are written in index.html
    for (const n of document.querySelectorAll('#quickbar .plate, #modes .chip, #qb-handle')) {
      for (const c of n.childNodes) if (c.nodeType === 3 && c.data.trim()) { n.dataset.en = n.dataset.en || c.data.trim(); c.data = t(n.dataset.en); }
      for (const a of ['title', 'aria-label']) {
        if (!n.hasAttribute(a)) continue;
        const key = 'en' + a.replace('-', '');
        n.dataset[key] = n.dataset[key] || n.getAttribute(a);
        n.setAttribute(a, t(n.dataset[key]));
      }
    }
    keyHints();
  };
  // ... and the parts of it that name a key, which say the key as it is set
  const keyHints = () => {
    const keys = (...a) => names(...a).join(t(', '));
    const hint = (sel, text) => { const n = document.querySelector(sel); if (n) { if (text) n.title = text; else n.removeAttribute('title'); } };
    const stop = (text, k) => t(text) + (k ? ' (' + k + ')' : '');
    hint('#mode-skip', stop('Fast-forwarding. Click to stop', keys('skip')));
    hint('#mode-auto', stop('Advancing by itself. Click to stop', keys('auto')));
    hint('#quickbar [data-act="menu"]', [t('Right-click'), keys('menu')].filter(Boolean).join(' / '));
    hint('#quickbar [data-act="skip"]', [keys('skip'), keys('hold') && t('hold {k}').replace('{k}', keys('hold'))].filter(Boolean).join(t(', or ')));
    for (const act of ['auto', 'full', 'save', 'load', 'config']) hint('#quickbar [data-act="' + act + '"]', keys(act));
    hint('#quickbar [data-act="hide"]', stop('Show the picture without text', keys('hide')));
  };
  wording(settings.lang || 'en');
  shell.uprightHome = PHONE;
  if (PHONE) phoneSetup(() => shell.upright);
  const applyFont = () => {
    if (!FONTS[settings.font]) settings.font = 'serif';
    setStoryFont(settings.font, lang === 'chs' ? 'chs' : 'en');
    document.documentElement.style.setProperty('--story-font', FONTS[settings.font].stack);
  };
  applyFont();
  // until the game is running the glow comes from the opening page's picture
  const homeArt = new Image();
  homeArt.src = DATA + 'arc/image/gamestart/load.jpg';
  shell.ambientSource = () => (homeArt.complete && homeArt.naturalWidth ? homeArt : null);
  shell.setAmbient(glowOn());

  // -------------------------------------------------------------- opening page
  let ready = false;
  let start = () => {};
  // Everything kept here (saves, progress, settings) as one file, and back again. Both are offered
  // on the opening page and in Settings, so they are at hand where there is no opening page.
  const exportSaves = () => {
    // the app asks where to keep the file (a WebView does not download)
    if (ANDROID) { window.AndroidHost.saveFile('kagetsu-tohya-saves.json', JSON.stringify(storage.exportAll())); return; }
    const blob = new Blob([JSON.stringify(storage.exportAll())], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'kagetsu-tohya-saves.json';
    a.click();
    // (not at once: a browser may only start reading the file after the click has been dealt with)
    const url = a.href;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  let replaced = false;       // the store was just filled from a file: nothing in memory is written over it
  const saveCount = () => {
    let n = 0;
    for (let i = 1; i <= 20; i++) if (storage.loadSlot(i)) n++;
    return n;
  };
  const tabs = [
    { plate: 'About', build(p) {
      h.head(p, 'What this is');
      h.p(p, 'Kagetsu Tohya (歌月十夜) is a visual novel that TYPE-MOON released in 2001 as a sequel to Tsukihime. Shiki Tohno keeps waking up to the same day, and what he chooses to do with it opens new scenes and side stories, the Ten Nights of Dream among them.');
      h.p(p, 'Kagetsu Tohya, playing in a web browser. A small engine written in JavaScript reads the game’s own script, pictures, sound and music as they are in your copy; nothing in them was rewritten or re-encoded.');
      h.p(p, 'An unofficial fan project, not affiliated with TYPE-MOON. Please support the official release.', 'fine');
      h.link(p, 'The source is on GitHub:', 'github.com/waifwu/KageTStream', 'https://github.com/waifwu/KageTStream');
      // the game's files in three numbers (the script has 72,288 lines), and the program it follows
      h.head(p, 'How it was taken apart');
      h.facts(p, [['72,000', 'lines of script'], ['1,194', 'pictures and sound effects'], ['17', 'music tracks']], 'counts');
      h.p(p, 'ONScripter-EN, an open reimplementation of NScripter. Its behaviour was followed from its public source.', 'fine');
      // a line each, two to a row: the Controls tab and the README say the rest
      h.head(p, 'What is new here');
      h.features(p, [
        ['The menus', 'The title, Start game and each story\u2019s page are redrawn to match one another.'],
        ['Gallery', 'In place of End game: the four picture galleries, the flowchart, the guide and a music player.'],
        ['Flowchart', 'Drawn from the script\u2019s own flow and laid out by place and time.'],
        ['Guide', 'Off until you turn it on; it marks the choice to take.'],
        ['Settings', 'One page for everything: the story\u2019s font, text speed, sound, and the game\u2019s own four switches.'],
        ['Saves', 'Twenty slots with a picture and a line of the page, kept in this browser.'],
        ['History', 'Everything read this session, as one scroll.'],
        ['16:9', 'The picture fills a wide screen, with nothing bare at its sides.'],
        ['Languages', 'The story in English, Japanese, Portuguese, Spanish, Italian, Simplified Chinese or Russian.'],
        ['HD pictures', 'The standing pictures and event CGs, enlarged four times so they stay sharp on a large screen.'],
        ['Keys', 'Every key can be changed, in Settings under Controls.'],
        ['Phones', 'Played with the phone on its side, across the whole screen.'],
        ['Unlock everything', 'Opens every scene, picture, track and story, without changing your own progress.'],
        ['Drinking, Dreaming Moon', 'The special story can be read: from the flowchart, below the Summer Festivals.'],
        ['Desktop program', 'The same port for Windows, macOS and Linux, on the Download page.'],
      ]);
    } },
    { plate: 'Controls', build(p) {
      h.head(p, 'Mouse, keyboard and touch');
      h.controls(p, controlsRows());
      h.p(p, 'The keys can be changed once the game is running: Settings, then Controls.', 'fine');
    } },
    { plate: 'Save data', build(p) {
      h.head(p, 'Kept in this browser');
      // scenes read: the script marks the end of each scene with a label "se<N>", and the engine keeps the labels passed
      const g = storage.loadGlobals();
      const read = g && g.labelLog ? g.labelLog.filter((l) => /^se\d+$/.test(l)).length : 0;
      h.facts(p, [[String(saveCount()), 'saves of 20'], [String(read), read === 1 ? 'scene read' : 'scenes read']]);
      h.p(p, 'Saves, progress and settings live in this browser, for this address. Clearing the site’s data removes them, and another browser starts empty, so a file is the way to carry them across or to keep a copy.');
      h.actions(p, [
        ['Export to a file', () => exportSaves()],
        ['Import from a file', () => document.getElementById('import-file').click()],
        ['Erase everything', async () => {
          if (await shell.confirm('Erase every save and all progress?', 'This cannot be undone.')) { storage.eraseAll(); location.reload(); }
        }, 'warn'],
      ]);
    } },
    // The game as a program (desktop/), for those who would rather keep it than visit it.
    { plate: 'Download', build(p) {
      h.head(p, 'The game as a program');
      h.p(p, 'The same port in a window of its own, with every file inside it: about 380 MB, and it plays with no connection.');
      h.downloads(p, [
        ['Windows', 'Kagetsu-Tohya-Setup.exe', RELEASES + '/latest/download/Kagetsu-Tohya-Setup.exe'],
        ['macOS · Apple silicon', 'Kagetsu-Tohya-mac-arm64.dmg', RELEASES + '/latest/download/Kagetsu-Tohya-mac-arm64.dmg'],
        ['macOS · Intel', 'Kagetsu-Tohya-mac-x64.dmg', RELEASES + '/latest/download/Kagetsu-Tohya-mac-x64.dmg'],
        ['Linux · x86-64', 'Kagetsu-Tohya-linux-x86_64.AppImage', RELEASES + '/latest/download/Kagetsu-Tohya-linux-x86_64.AppImage'],
        ['Android', 'Kagetsu-Tohya-android.apk', RELEASES + '/latest/download/Kagetsu-Tohya-android.apk'],
      ]);
      h.p(p, 'The programs are not signed, so each system asks once. Windows: “More info”, then “Run anyway”. macOS: open it once, then allow it under System Settings, Privacy & Security, “Open Anyway”.', 'fine');
      h.p(p, 'Linux: allow the file to run as a program (in its Properties, or chmod +x), then open it. On Ubuntu 22.04 and later, install the libfuse2 package first.', 'fine');
      h.p(p, 'Android: open the file once it has downloaded, and let the browser install apps when the phone asks. A newer version installs over this one and keeps the saves.', 'fine');
      h.p(p, 'It opens straight into the game, and keeps its saves apart from this browser’s. Settings has Save data: export to a file here, import it there, or the other way.', 'fine');
      h.link(p, 'Every version is on GitHub:', 'github.com/waifwu/KageTStream/releases', RELEASES);
    } },
    { plate: 'Play', build(p) {
      p.classList.add('hm-play');        // "press any button" stands in the middle of the space below
      h.head(p, 'Play here, in the browser');
      h.p(p, 'Nothing to install. The game’s files arrive as you play, and the day you are on is saved by itself each time it ends.');
      if (failed) h.p(p, 'The game data was not found. Run  python3 tools/extract.py "<path to the Game folder>"  and reload.', 'fine');
      if (languages().length > 1) {
        // upright on a phone, the languages by their short names (as in Settings), so they stand on one line
        const names = shell.upright ? languages().map(([, l]) => [SHORT[l], l]) : languages();
        h.choice(p, 'Language', names, lang, (value) => {
          settings.lang = value;
          storage.saveSettings(settings);
          const page = firstPage();
          location.replace(page + '#play');
          if (page === location.pathname) location.reload();      // (only the "#play" changed, which loads nothing)
        });
      }
      // the same switch as Settings > Aspect ratio, here before the game begins
      h.choice(p, 'Aspect ratio', [['4:3', false], ['16:9', true]], !!settings.wide, async (value) => {
        if (value && !(await confirmWide())) return;
        settings.wide = value;
        storage.saveSettings(settings);
        applyWide();
        if (shell.homeRefresh) shell.homeRefresh();
      });
      h.startArea(p, failed ? 'No game data' : ready ? 'press any button' : 'Loading…', ready, () => start());
    } },
  ];
  if (!autostart) {
    shell.showHome({
      art: DATA + 'arc/image/gamestart/load.jpg',
      brand: 'Tsukihime fan disc',
      title: 'Kagetsu Tohya',
      sub: 'in the browser',
      line: 'An unofficial browser port of Kagetsu Tohya, also available to download for Windows, macOS, Linux and Android.',
      foot: 'Unofficial · not affiliated with TYPE-MOON',
      tabs,
      onStart: () => { if (ready) start(); },
      open: location.hash === '#play' ? tabs.length - 1 : -1,     // back from changing the language there
    });
    if (location.hash === '#play') history.replaceState(null, '', location.pathname + location.search);
    shell.setHomeStatus('Loading the game’s script…');
  }
  document.getElementById('import-file').addEventListener('change', async (ev) => {
    const f = ev.target.files[0];
    ev.target.value = '';       // so that the same file, chosen again, is heard of again
    if (!f) return;
    let data = null;
    try { data = JSON.parse(await f.text()); } catch (e) { /* not JSON at all */ }
    if (!storage.isExport(data)) { shell.notice('That file is not a save export.'); return; }
    try { storage.importAll(data); } catch (e) { shell.notice('That file is not a save export.'); return; }
    replaced = true;
    location.reload();
  });

  await loading;
  if (failed) {
    shell.setHomeStatus('Game data not found — see the Play page.');
    if (shell.homeRefresh) shell.homeRefresh();
    return;
  }

  // -------------------------------------------------------------- engine
  const across = PHONE ? Math.max(window.innerWidth, window.innerHeight) : window.innerWidth;
  const down = PHONE ? Math.min(window.innerWidth, window.innerHeight) : window.innerHeight;
  const fitScale = Math.min(across / W, down / H);
  const scale = Math.max(1, Math.min(3, Math.ceil(fitScale * (window.devicePixelRatio || 1) - 0.25)));
  storage.slotPrefix = lang === 'en' ? '' : lang + ':';
  wording(lang);
  applyFont();
  if (lang !== 'en') {
    // the story's own words for what the flowchart and the walkthrough have in English
    const back = choiceBack(script, refScript);
    shell.word = (s) => back.exact(s) || s;
    shell.stepWord = (s) => back.near(s) || s;
  }
  // a language's own pictures and sounds (data/pt/..., data/es/...) stand in for the shared ones
  const own = lang + '/';
  // the enlarged standing pictures and CGs (tools/hd.py), if data/ has them: without the list, or
  // with one that cannot be read, the game shows its own pictures
  const hdIndex = await fetch(DATA + 'hd/index.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  // (how much decoded picture is kept for a return to it: a phone's browser ends a page that takes too much)
  const loader = new Loader(DATA, manifest, manifest.files.some((f) => f.startsWith(own)) ? own : '', hdIndex, (PHONE ? 128 : 512) * 1048576);
  loader.hdOn = !!loader.hd && settings.hd !== false;
  const gfx = new Gfx(canvas, loader, scale, settings.wide);
  const text = new TextLayer(gfx);
  gfx.text = text;
  gfx.bgOverride = (file, img, wide) => bgOverride(file, img, wide, engine);
  gfx.hideSprite = hideSprite;
  gfx.onBgChange = (same) => { if (!same) shell.releaseLeaving(); };   // a real change of picture: no menu page stays over it
  const audio = new AudioSys(loader);
  // Sound is turned off and on only with its key (M, see keys.js); a phone has none, so there it is never left off
  if (PHONE) settings.muted = false;
  audio.setMuted(settings.muted);
  audio.setVolumes(settings.bgmVol, settings.seVol);

  let engine = null;
  const saveSettings = () => storage.saveSettings(settings);
  const refresh = () => { if (engine) shell.setModes({ skip: engine.skipMode, auto: engine.autoMode }); };
  const fullscreen = (on) => {
    if (!CAN_FULL) return;        // (the Android app is always on the whole screen; an iPhone's browser never)
    const is = isFull();
    if (on === undefined) on = !is;
    if (on && !is) enterFull();
    else if (!on && is) leaveFull();
  };
  const actions = {
    skip() { engine.setSkip(!engine.skipMode); input.push({ type: 'wake' }); },
    auto() { engine.autoMode = !engine.autoMode; input.push({ type: 'wake' }); refresh(); shell.toast(engine.autoMode ? 'Advancing by itself.' : 'Auto off.'); },
    mute() { settings.muted = !settings.muted; audio.setMuted(settings.muted); saveSettings(); shell.toast(settings.muted ? 'Sound off.' : 'Sound on.'); },
    speed(n) { settings.speed = n; engine.textSpeedNo = n; saveSettings(); shell.toast('Text speed: ' + ['slow', 'normal', 'fast'][n] + '.'); },
    full() { fullscreen(); },
    menu() { input.push({ type: 'rclick' }); },
    log() { input.push({ type: 'sys', action: 'lookback' }); },
    save() { input.push({ type: 'sys', action: 'save' }); },
    load() { input.push({ type: 'sys', action: 'load' }); },
    hide() { input.push({ type: 'sys', action: 'windowerase' }); },
    config() { input.push({ type: 'sys', action: 'config' }); },
  };
  // the keys that are neither a click nor a movement (input.js), by what they are set to do
  const onShortcut = (action) => {
    switch (action) {
      case 'skip': case 'auto': case 'mute': case 'full': case 'save': case 'load': case 'hide': case 'config': actions[action](); break;
      case 'speed0': actions.speed(0); break;
      case 'speed1': actions.speed(1); break;
      case 'speed2': actions.speed(2); break;
      default: return false;
    }
    return true;
  };
  const input = new Input(canvas, onShortcut);
  shell.input = input;
  // A finger drawn across the picture. Down brings the quick bar from the top, where it is; to
  // the right opens the menu, whose list stands at the left; up opens the text history (or, with
  // the bar down, sends the bar back up). With the bar there, a tap beside it or a swipe to the
  // left puts it away too, and the tap is not also taken as "go on".
  input.onSwipe = (dir) => {
    const bar = shell.quickBarUp();
    if (dir === 'down') shell.pinQuickBar(true);
    else if (dir === 'right') { shell.pinQuickBar(false); actions.menu(); }
    else if (dir === 'up' && !bar) actions.log();
    else shell.pinQuickBar(false);
  };
  input.onTap = () => { if (!shell.quickBarUp()) return false; shell.pinQuickBar(false); return true; };
  // a phone has no moon to tap for the bar, and nothing on the picture says what a finger can do:
  // it is said once, the first time the story waits
  // (if a page opens over it before it can have been read, it is said again the next time the story waits)
  const swipeHint = () => {
    const at = Date.now();
    shell.toast('Swipe down for the controls, right for the menu, up for the text history.', 6000, true);
    shell.onToastCut = () => { if (Date.now() - at < 3500) shell.onText = swipeHint; };
  };
  if (PHONE) shell.onText = swipeHint;
  // Settings > Aspect ratio, changed while the game runs: the stage, the game's picture and
  // where the pointer is taken to be all follow.
  applyWide = () => {
    shell.setWide(settings.wide);
    shell.setAmbient(glowOn());
    gfx.setWide(settings.wide);
    input.vw = gfx.VW;
    input.ox = gfx.OX;
  };
  applyWide();
  shell.syncModal();
  shell.onAction((act) => { if (actions[act]) actions[act](); });
  // a click on the picture stops fast-forward, as it does in the original engine
  canvas.addEventListener('pointerdown', () => { if (engine && engine.skipMode) { engine.setSkip(false); input.flush(); } });

  // The game's own four switches (its Options > Game settings page) are variables of the script;
  // "effects" also needs the script's routine that fills in the effect speeds.
  const gameVar = (name) => engine.numalias.get(name);
  const GAME = {
    'g:effects': { get: () => engine.getNum(gameVar('effectskip')) === 1,
      set: (on) => { engine.setNum(gameVar('effectskip'), on ? 1 : 0); engine.callSub(on ? 'velocity_effectspeed' : 'normal_effectspeed'); } },
    'g:scenes': { get: () => engine.getNum(gameVar('sceneskip')) === 1, set: (on) => engine.setNum(gameVar('sceneskip'), on ? 1 : 0) },
    'g:daily': { get: () => engine.getNum(gameVar('wordskip')) === 0, set: (on) => engine.setNum(gameVar('wordskip'), on ? 0 : 1) },
    'g:adult': { get: () => engine.getNum(gameVar('eroskip')) === 1, set: (on) => engine.setNum(gameVar('eroskip'), on ? 1 : 0) },
  };
  const onOff = [['On', true], ['Off', false]];

  // "Unlock everything" is a view laid over the reader's own progress, never a change to it. The
  // port's own pages (gallery, music player, flowchart) ask host.unlocked(). The game's Start game
  // pages are the script's: there, and only there, the flags that decide which entries are offered
  // read as set. So does the flag that lets the reader into the English patch's staff room (the
  // title's hidden button), while the script tests it. They are stored as they really are, and the
  // story goes on setting them, so switching this off shows the reader's own progress again, with
  // whatever was read meanwhile.
  const MENU_FLAGS = ['yume_on', 'finish_yume', 'twilight_aday', 'twilight_ep',
    ...Array.from({ length: 10 }, (_, i) => 'yume' + String(i + 1).padStart(2, '0'))];
  // where each set of flags reads as set: from one label to another, or (`to` null) to the first label after it
  const UNLOCK_AREAS = [
    { from: 'gamestart_menu', to: 'option', names: MENU_FLAGS },
    { from: 'easter_controller', to: null, names: ['unlock_sr'] },
  ];
  const applyUnlock = () => {
    const on = !!settings.unlockAll;
    shell.everything = on;
    if (!engine) return;
    const next = (off) => {
      let best = Infinity;
      for (const l of engine.labels.values()) if (l.off > off && l.off < best) best = l.off;
      return best;
    };
    const areas = [];
    for (const a of UNLOCK_AREAS) {
      const from = engine.labels.get(a.from), to = a.to ? engine.labels.get(a.to) : null;
      const end = !from ? -1 : a.to ? (to ? to.off : -1) : next(from.off);
      // (the script names its variables as it starts, so the flags are looked up when first needed)
      if (from && end > from.off) areas.push({ from: from.off, to: end, names: a.names, flags: null });
    }
    engine.numOverride = on && areas.length
      ? (i, v) => {
        if (v > 0) return v;
        const s = engine.stmtStart;
        const a = areas.find((x) => s >= x.from && s < x.to);
        if (!a) return v;
        if (!a.flags) a.flags = new Set(a.names.filter((n) => engine.numalias.has(n)).map((n) => engine.numalias.get(n)));
        return a.flags.has(i) ? 1 : v;
      }
      : null;
  };
  // Settings > Controls: every key and what it does, each one the reader's to change. The keys are
  // kept with the settings once they differ from the ones the game comes with.
  const READING = ['confirm', 'menu', 'hold', 'skip', 'auto', 'up', 'down', 'left', 'right', 'pageup', 'pagedown'];
  const openControls = () => shell.controls([
    { title: 'Reading', rows: ACTIONS.filter(([a]) => READING.includes(a)) },
    { title: 'Shortcuts', rows: ACTIONS.filter(([a]) => !READING.includes(a)) },
  ], () => {
    if (isDefault()) delete settings.keys; else settings.keys = bindings();
    saveSettings();
    keyHints();
  });
  // On a phone there are no keys to set: Settings shows what a finger does instead.
  const openTouch = () => shell.touchControls([
    { title: 'On the picture', rows: [
      ['Go on / choose', 'Tap'],
      ['Quick bar', 'Swipe down'],
      ['Menu', 'Swipe right, or two-finger tap'],
      ['Text history', 'Swipe up'],
      ['Return to a page of the text history', 'Tap'],
      ['Fast-forward', 'Hold a finger down'],
      ['Put the quick bar away', 'Tap beside it'],
    ] },
    { title: 'In the menus', rows: [
      ['Go back', 'Two-finger tap'],
      ['Close the menu', 'Swipe left'],
      ['Leave the text history', 'Scroll past its end'],
      ['Move the flowchart', 'One finger'],
      ['Zoom the flowchart', 'Two fingers'],
    ] },
  ]);
  const openConfig = () => {
    const story = [
      { key: 'font', label: 'Story font', options: [['Original', 'original'], ['Serif', 'serif'], ['Sans', 'sans']] },
      { key: 'speed', label: 'Text speed', options: [['Slow', 0], ['Normal', 1], ['Fast', 2]] },
      { key: 'autoPace', label: 'Auto-advance pace', options: [['Slow', 0], ['Normal', 1], ['Fast', 2]] },
    ];
    if (guide.available) story.push({ key: 'guide', label: 'Guide: mark the choices to take', options: onOff });
    for (const [key, name, label] of [['g:effects', 'effectskip', 'Display effects instantly'], ['g:scenes', 'sceneskip', 'Skip parts previously read'],
      ['g:daily', 'wordskip', 'Display daily message at startup'], ['g:adult', 'eroskip', 'Skip explicit sexual content']]) {
      if (engine.numalias.has(name)) story.push({ key, label, options: onOff });
    }
    const more = [{ key: 'unlockAll', label: 'Unlock everything', options: onOff },
      { key: 'savefile', label: 'Save data', options: [['Export to a file', 'export'], ['Import from a file', 'import']] }];
    if (languages().length > 1) more.unshift({ key: 'lang', label: 'Language', options: languages().map(([, l]) => [SHORT[l], l]) });
    return shell.config([
      { title: 'The story', rows: story },
      { title: 'Controls', under: true, rows: [PHONE
        ? { key: 'controls', label: 'Touch', options: [['See controls', 'open']] }
        : { key: 'controls', label: 'Keyboard', options: [['Change the keys', 'open']] }] },
      { title: 'Sound and picture', rows: [
        { key: 'bgmVol', label: 'Music', range: true },
        { key: 'seVol', label: 'Sound effects', range: true },
        { key: 'wide', label: 'Aspect ratio', options: [['4:3', false], ['16:9', true]] },
        ...(loader.hd ? [{ key: 'hd', label: 'HD pictures', options: onOff }] : []),
        { key: 'ambient', label: 'Glow around the picture', options: onOff, show: () => !noGlow() },
        ...(CAN_FULL ? [{ key: 'full', label: 'Fullscreen', options: onOff }] : []),
      ] },
      { title: more.length > 1 ? 'Language and progress' : 'Progress', under: true, rows: more },
    ], (key) => (GAME[key] ? GAME[key].get() : key === 'guide' ? guide.state.on : key === 'full' ? isFull()
      : key === 'unlockAll' ? !!settings.unlockAll : key === 'controls' ? null : key === 'lang' ? lang : key === 'ambient' ? glowOn() : settings[key]), async (key, value) => {
      if (key === 'controls') { await (PHONE ? openTouch() : openControls()); return; }
      if (key === 'lang') {
        if (value === lang) return;
        if (!(await shell.confirm(SWITCH[value] || SWITCH.en,
          'The game starts again from the opening page. What you have read, the gallery and the flowchart carry over; '
          + 'saved games are kept separately for each language, so the day in progress is not carried across.'))) return;
        settings.lang = value;
        saveSettings();
        engine.flushGlobals(true);
        location.href = firstPage();
        return;
      }
      if (key === 'savefile') {
        if (value === 'export') {
          engine.flushGlobals(true);      // what has been read since the last write goes into the file too
          exportSaves();
        } else if (await shell.confirm('Import save data from a file?', 'What the file holds replaces what is kept here, and the game starts again.')) {
          document.getElementById('import-file').click();
        }
        return;
      }
      if (key === 'unlockAll') {
        if (!!settings.unlockAll === value) return;
        // (the patches' scripts have a staff room behind the title's hidden button; the Japanese one has none)
        const what = engine && engine.labels.has('easter_controller')
          ? 'Every scene on the flowchart, every picture and track in the Gallery, every story on the Start game page, '
            + 'and the staff room (behind “FUN” at the top of the title) open. '
          : 'Every scene on the flowchart, every picture and track in the Gallery, and every story on the Start game page opens. ';
        if (value && !(await shell.confirm('Unlock everything?',
          what + 'Your own progress is not changed and goes on being kept: turn this off again here to go back to it.'))) return;
        settings.unlockAll = value;
        applyUnlock();
        saveSettings();
        shell.toast(value ? 'Everything is unlocked.' : 'Back to your own progress.');
        return;
      }
      if (GAME[key]) { GAME[key].set(value); engine.flushGlobals(true); return; }
      if (key === 'guide') { guide.setOn(value); return; }
      if (key === 'full') { fullscreen(value); return; }
      if (key === 'hd') { settings.hd = value; saveSettings(); await gfx.setHd(value); return; }
      if (key === 'ambient' && noGlow()) return;
      if (key === 'wide' && value && !settings.wide && !(await confirmWide())) return;
      const fontChanged = key === 'font' && settings.font !== value;
      const shapeChanged = key === 'wide' && !!settings.wide !== value;
      settings[key === 'ambient' ? glowKey() : key] = value;
      if (fontChanged) { applyFont(); text.reflow(); gfx.present(engine.textMode); }
      if (shapeChanged) applyWide();
      engine.textSpeedNo = settings.speed;
      engine.autoPace = settings.autoPace;
      audio.setMuted(settings.muted);
      audio.setVolumes(settings.bgmVol, settings.seVol);
      shell.setAmbient(glowOn());
      saveSettings();
    });
  };

  const ui = new UI(null);
  const host = {
    gfx, text, audio, input, storage, loader, ui, shell,
    sleep, frame, openConfig,
    unlocked: () => !!settings.unlockAll,
    refScript,                                   // the English script: the flowchart and track names are read from it
    lang,                                        // the script's language: what has been read is kept for each
    oldScript,
    sceneNames: lang === 'chs' ? sceneNamesChinese(script) : lang === 'ja' ? sceneNames(script) : SCENE_IS[lang] ? sceneNamesLatin(script, SCENE_IS[lang]) : null,
    // the options of a choice in the walkthrough's (English) wording, for the guide
    guideTexts: lang === 'en' ? null : choiceTranslator(script, refScript),
    flowPrefs: { view: settings.flowView, all: !!settings.flowAll, hints: !!settings.flowHints },
    dayHistory: () => {
      const days = storage.get('flowDays');
      return Array.isArray(days) ? days.filter(d => d && Array.isArray(d.path) && Number.isInteger(d.n)) : [];
    },
    onDayComplete: (path) => {
      const days = host.dayHistory();
      const n = days.length ? days[days.length - 1].n + 1 : 1;
      storage.set('flowDays', [...days.slice(-39), { n, path }]);
    },
    saveFlowPrefs: () => { settings.flowView = host.flowPrefs.view; settings.flowAll = host.flowPrefs.all; settings.flowHints = host.flowPrefs.hints; saveSettings(); },
    yield: () => sleep(0),
    random: Math.random,
    onCaption: (c) => { document.title = c.split('//')[0].trim() || c; },
    onState: () => refresh(),
    confirmSkipCredits: () => shell.confirm('Skip the credits?'),
    onEnd: async () => {
      audio.stopBgm(500);
      shell.curtain(true);
      await sleep(700);
      location.href = location.pathname;      // back to the opening page
    },
  };
  // The optional guide (guide.js): the walkthrough, followed a day at a time. The script passes
  // "*f500" when a day begins and "*endofplay" when it ends; the opening and the epilogue are
  // days of their own and end back on the story's page or the title.
  const guide = new Guide(guideText, settings.guide, () => { settings.guide = guide.state; saveSettings(); });
  host.guide = guide;
  // what is kept beside the place a page of the text history can be returned to, and put back with it
  text.onMark = () => ({ guide: guide.place(), dayStart: host.dayStart });
  host.onReturn = (beside) => { if (!beside) return; guide.returnTo(beside.guide); host.dayStart = beside.dayStart; };
  host.onMusic = () => ui.releaseMusic(false);
  host.onLabel = (name) => {
    if (name === 'f500') host.dayStart = Object.assign({}, engine.nums);     // the values a day begins with (for the flowchart's route)
    if (name === 'f500' || name === 'twilight_op' || name === 'twilight_ep' || /^(yume\d\d|summer_[a-z]+|yoiyumetsuki|ciel_teacher|nsweb_replay_end)$/.test(name)) ui.releaseMusic(true);
    if (!guide.on) return;
    const entry = name === 'f500' ? 'a day' : name === 'twilight_op' ? 'op' : name === 'twilight_ep' ? 'ep' : null;
    if (entry) {
      guide.beginDay(entry);
      const t = guide.today;
      if (t && !guide.lost) shell.toast('Guide: this is Day ' + t.n + ' of the walkthrough.' + (t.quiz === 'miss' ? ' In its quiz, miss a question on purpose.' : ''));
      return;
    }
    if (name === 'endofplay' || name === 'twilight' || name === 'title' || name === 'title_loop') {
      const t = guide.today, kept = guide.active && !guide.lost && t && guide.step >= t.steps.length;
      if (guide.endDay()) shell.toast(guide.finished ? 'Guide: Day ' + t.n + ' done. That was the last one.' : 'Guide: Day ' + t.n + ' done. Day ' + guide.today.n + ' is next up.');
      else if (kept === false && t && guide.state.on && name === 'endofplay') shell.toast('Guide: Day ' + t.n + ' is still next up.');
    }
  };
  ui.host = host;
  engine = new Engine(script, host);
  ui.engine = engine;
  applyUnlock();
  engine.textSpeedNo = settings.speed;
  engine.autoPace = settings.autoPace;
  window.__engine = engine; // handy for debugging from the console
  window.addEventListener('pagehide', () => { if (!replaced) engine.flushGlobals(true); });
  // The Android app going to the background, where it may be ended without a pagehide, and coming back from there:
  // what has been read is written at once, and the sound stops where it is and goes on from there.
  if (ANDROID) {
    window.appSuspend = () => { if (!replaced) engine.flushGlobals(true); audio.sleep(); };
    window.appResume = () => audio.wake();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden && !replaced) engine.flushGlobals(true); });
  refresh();

  let started = false;
  start = () => {
    if (started) return;
    started = true;
    if (PHONE && !ANDROID) enterFull();    // the whole screen, on its side (while Play is still a touch: a browser asks for one)
    shell.ambientSource = () => gfx.screen;    // the picture as it is displayed
    shell.ambientVersion = () => gfx.drawn;    // and how often it has been drawn on
    audio.unlock();
    shell.closeHome();
    engine.run().catch((e) => {
      console.error(e);
      shell.notice('The engine stopped on an error.', e.message);
    });
  };
  ready = true;
  shell.setHomeStatus('');
  if (shell.homeRefresh) shell.homeRefresh();
  if (autostart) start();
}

boot();
