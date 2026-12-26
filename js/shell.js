// The interface around the game: the opening page, the quick bar, the system
// menu, save / load, the text history, settings and questions. It is HTML laid
// over the canvas inside the stage, so it scales with the picture.
//
// Every screen is a "layer"; openLayer() returns a promise for what was chosen,
// so the engine can simply await it from wherever it is waiting.

import { parseCond, evalCond, reachableRoute, cleanGlyphs } from './flowchart-model.js';
import { drawDayView } from './flowchart-views.js';
import { t, when as whenJa } from './i18n.js';
import { decorateTitle } from './title-sky.js';
import { titleX } from './skins.js';
import { SLOTS, keyOf, keyName, slotsOf, assign, clear, resetBindings, isDefault, bindable, actionLabel, pageKey } from './keys.js';

// (several functions below have a `t` of their own: there the wording is asked of `tr`)
const tr = t;

// The stage: 1280 x 960, or 16:9 at the same height (Settings > Picture). Its pages are laid out
// for either by css/shell.css ("#stage.wide").
const SW = 1280, SH = 960, SW_WIDE = (SH * 16) / 9;
// The opening page on a phone held upright (fit): the stage is this wide, and as tall as the screen's own shape.
const UPW = 750;

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = t(text);
  return e;
};
const pad2 = (n) => String(n).padStart(2, '0');
// A page's title and tabs stand on one line with a count at its far end. Where the words are too
// long for that (another language's), the title and tabs are set smaller until they end before
// the count begins. The 90px before the title is the page's margin and stays as it is.
const fitHead = (head, count) => {
  head.style.removeProperty('--fit');
  const h = head.getBoundingClientRect(), c = count.getBoundingClientRect();
  if (!h.width || !c.width || !head.offsetWidth) return;
  const unit = h.width / head.offsetWidth;          // the stage is scaled as a whole
  const room = (c.left - h.left) / unit - 30, natural = head.offsetWidth, margin = 90;
  if (natural > room) head.style.setProperty('--fit', Math.max(0.55, (room - margin) / (natural - margin)).toFixed(3));
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const when = (time) => {
  const ja = whenJa(time);
  if (ja) return ja;
  return whenEn(time);
};
const whenEn = (t) => {
  const d = new Date(t);
  return d.getDate() + ' ' + MONTHS[d.getMonth()] + '  ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
};

export class Shell {
  constructor() {
    this.stage = document.getElementById('stage');
    this.sheet = document.getElementById('sheet');
    this.home = document.getElementById('home');
    this.toastEl = document.getElementById('toast');
    this.ambient = document.getElementById('ambient');
    this.input = null;
    this.everything = false;      // "Unlock everything" is on (main.js sets it): the pages' counts say so
    // A choice of the story, in the words of the script that is running (main.js sets these when
    // that is not the script the flowchart and the walkthrough were read from).
    this.word = (s) => s;         // a choice exactly as the reference script writes it
    this.stepWord = (s) => s;     // a choice as the walkthrough words it
    this.layers = [];
    this.leaving = [];
    this.homeOpen = false;
    this.wide = false;
    this.SW = SW;
    this.uprightHome = false;     // a phone (main.js): held upright, the opening page stands upright too
    this.upright = false;         // ... and it does now
    this.stageW = SW;             // the stage as it is now
    this.stageH = SH;
    this.scale = 1;
    this.toastTimer = null;
    this.lastAmbient = 0;
    this.makeGrain();
    this.fit();
    this.watchSize();
    window.addEventListener('keydown', (e) => this.onKey(e), true);
    // (a page waiting to be told a key hears of keys let go as well: see controls())
    window.addEventListener('keyup', (e) => { const top = this.layers[this.layers.length - 1]; if (top && top.grab) top.grab(e); }, true);
    this.wireQuickBar();
  }

  // The paper's grain: a small tile of soft noise, made once. (An SVG turbulence filter gives the
  // same look but is rendered afresh for every page that uses it, which stalls each page's arrival.)
  makeGrain() {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 192;
      const x = c.getContext('2d');
      const id = x.createImageData(192, 192);
      const d = id.data;
      for (let i = 0; i < d.length; i += 4) {
        const v = Math.random();
        d[i] = 120 + v * 26; d[i + 1] = 106 + v * 22; d[i + 2] = 122 + v * 26;
        d[i + 3] = Math.random() * 30;
      }
      x.putImageData(id, 0, 0);
      document.documentElement.style.setProperty('--grain', 'url(' + c.toDataURL('image/png') + ')');
    } catch (e) { /* no grain */ }
  }

  // The window's size, in CSS pixels. A browser gives it in two places: the window itself
  // (innerWidth, innerHeight) and its visual viewport. They agree nearly always, and then the
  // window's own is used, as it always was. When they do not (after a turn, an iPhone's Home
  // Screen app can leave one of them at the size it had before), the one that has changed since
  // it was last looked at is believed: the one left behind is the one that has not moved. Both
  // changed and still apart, the visual viewport is taken, being what is seen; neither changed,
  // whichever was believed before. (The viewport's size is taken times its scale: in a browser
  // where a pinch that zooms the page leaves the window's own size alone, it leaves this one too.)
  viewSize() {
    const inner = [window.innerWidth, window.innerHeight];
    const vv = window.visualViewport;
    const k = (vv && vv.scale) || 1;
    const view = vv && vv.width > 0 && vv.height > 0 ? [Math.round(vv.width * k), Math.round(vv.height * k)] : null;
    const was = this.sizeSeen, now = { inner: inner.join('x'), view: view ? view.join('x') : '' };
    this.sizeSeen = now;
    if (!view || (Math.abs(view[0] - inner[0]) < 2 && Math.abs(view[1] - inner[1]) < 2)) { this.sizeFrom = 'inner'; return inner; }
    if (was && was.view !== now.view) this.sizeFrom = 'view';
    else if (was && was.inner !== now.inner) this.sizeFrom = 'inner';
    return this.sizeFrom === 'view' ? view : inner;
  }

  // The stage as large as the window allows. On a phone held upright, while the opening page is
  // open, the stage stands upright as well: UPW across and as tall as the screen's shape, with the
  // page laid out for that (css/shell.css, "upright"). The game itself is only played on its side:
  // once it starts, the stage is the picture's shape again, and the phone is asked to be turned.
  fit() {
    const [iw, ih] = this.viewSize();
    if (!iw || !ih) return;
    this.fitFor = iw + 'x' + ih;
    if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
    const up = this.uprightHome && this.homeOpen && ih > iw;
    if (up !== this.upright) {
      this.upright = up;
      document.documentElement.classList.toggle('upright', up);
      if (this.homeOpen && this.homeRefresh) this.homeRefresh();      // a page that words itself for the shape (Play's languages)
    }
    const w = up ? UPW : this.SW, hh = up ? Math.round((UPW * ih) / iw) : SH;
    this.stage.style.width = up ? w + 'px' : '';
    this.stage.style.height = up ? hh + 'px' : '';
    this.stageW = w;
    this.stageH = hh;
    const s = Math.min(iw / w, ih / hh);
    this.scale = s;
    // (the screen's safe-area insets are in its own pixels: --px turns one into the stage's)
    this.stage.style.setProperty('--px', String(1 / s));
    const x = Math.round((iw - w * s) / 2), y = Math.round((ih - hh * s) / 2);
    this.stage.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + s + ')';
    this.fitTitle();
  }
  // The stage is fitted again whenever the window's size changes. A phone that is turned does not
  // always say so in a way that can be relied on: an iPhone's Home Screen app can send its one
  // `resize` while the window still has the size it had before the turn, and nothing after, which
  // left the picture fitted for the other way up (small, in a corner) until something else moved.
  // So every sign of a change is taken, the size is looked at again several times in the two
  // seconds after one, and once more at each touch: a picture that is fitted wrongly does not
  // stay so.
  watchSize() {
    let timers = [];
    const check = () => {
      const [iw, ih] = this.viewSize();
      if (iw + 'x' + ih !== this.fitFor) this.fit();
    };
    const changed = () => {
      this.fit();
      timers.forEach(clearTimeout);
      timers = [60, 200, 450, 900, 1800].map((ms) => setTimeout(check, ms));
    };
    window.addEventListener('resize', changed);
    window.addEventListener('orientationchange', changed);
    window.addEventListener('pageshow', changed);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) changed(); });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', changed);
    try { if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', changed); } catch (e) { /* not to be had here */ }
    try {
      const mq = window.matchMedia && window.matchMedia('(orientation: portrait)');
      if (mq && mq.addEventListener) mq.addEventListener('change', changed);
    } catch (e) { /* not to be had here */ }
    window.addEventListener('pointerdown', check, true);
  }
  // The opening page's title on one line, upright. Its face is whichever serif the phone has (few
  // have Palatino), and some are a good deal wider: the title is set smaller until it fits.
  fitTitle() {
    const h1 = this.homeOpen && this.home.querySelector('.hm-intro h1');
    if (!h1) return;
    h1.style.fontSize = '';
    h1.style.lineHeight = '';
    if (!this.upright) return;
    const room = h1.clientWidth, need = h1.scrollWidth;
    if (need <= room) return;
    const size = parseFloat(getComputedStyle(h1).fontSize) * (room / need) * 0.98;
    h1.style.fontSize = size.toFixed(1) + 'px';
    h1.style.lineHeight = (size * 1.13).toFixed(1) + 'px';
  }
  // the stage at 16:9, or back at the game's own 4:3
  setWide(on) {
    this.wide = !!on;
    this.SW = this.wide ? SW_WIDE : SW;
    this.stage.classList.toggle('wide', this.wide);
    this.fit();
  }

  // ---------------------------------------------------------------- ambient backdrop
  // The glow shows what is on screen: the picture as displayed, or, while a page of the
  // interface is open, that page's paper or veil. It eases towards it rather than jumping, so
  // a text window opening or the black between two pictures does not make it blink.
  //
  // Nothing of it is ever read back from the GPU, where the screen is drawn: reading back waits
  // for the GPU to catch up, and done ten times a second it held the page up (on a slow phone,
  // tens of milliseconds at a time; in the Android app most of all). So the glow and its sketch
  // are drawn on the GPU as well, and for that they are 256 x 192 (index.html): a browser keeps a
  // smaller canvas in memory, and drawing the screen into one is that same reading back. The
  // sketch is drawn as 64 x 48 all the same, scaled up.
  setAmbient(on) {
    const want = !!on;
    if (this.ambientOn === want) return;
    this.ambientOn = want;
    clearInterval(this.ambientTimer);
    clearTimeout(this.ambientHideTimer);
    if (!want) {
      this.ambient.classList.remove('on');
      // once the fade finishes, take the element out of layout so its blur filter holds no GPU layer
      if (this.ambient.classList.contains('shown')) {
        this.ambientHideTimer = setTimeout(() => { if (!this.ambientOn) this.ambient.classList.remove('shown'); }, 1300);
      }
      return;
    }
    if (!this.ambient.classList.contains('shown')) {
      this.ambient.classList.add('shown');
      void this.ambient.offsetWidth;        // let the fade start from opacity 0
    }
    this.ambient.classList.add('on');
    const ctx = this.ambient.getContext('2d');
    const tmp = document.createElement('canvas');
    tmp.width = this.ambient.width;
    tmp.height = this.ambient.height;
    const t = tmp.getContext('2d');
    t.setTransform(tmp.width / 64, 0, 0, tmp.height / 48, 0, 0);
    let primed = false, seen = '', still = 0;
    this.ambientTimer = setInterval(() => {
      // nothing of the glow shows while the stage covers the window: it is left as it was
      const [iw, ih] = this.viewSize();
      if (this.stageW * this.scale >= iw - 1 && this.stageH * this.scale >= ih - 1) return;
      if (document.hidden) return;
      // Once the glow has caught up with a picture that is not changing it is left alone: every
      // touch of the canvas has the whole window's blur worked out again, ten times a second.
      const key = this.ambientKey();
      if (!key) return;
      if (key === seen) { if (++still > 45) return; } else { still = 0; seen = key; }
      if (!this.paintAmbient(t)) return;
      ctx.globalAlpha = primed ? 0.13 : 1;
      ctx.drawImage(tmp, 0, 0);
      primed = true;
    }, 100);
  }
  // What the sketch shows, in a few words, without drawing it: the same words, the same sketch.
  // The picture on the stage is told apart by how often it has been drawn on (ambientVersion).
  // Empty when there is nothing to go by yet. (It follows paintAmbient case by case.)
  ambientKey() {
    const src = this.ambientSource && this.ambientSource();
    const scene = src ? 'scene ' + (this.ambientVersion ? this.ambientVersion() : '') : '';
    const top = this.layers[this.layers.length - 1];
    if (top) {
      const c = top.layer.classList;
      if (c.contains('paper')) return 'paper';
      if (c.contains('clear')) return scene;
      if (c.contains('viewer')) {
        const im = top.layer.querySelector('img');
        return 'viewer ' + (im && im.complete && im.naturalWidth ? im.src : '');
      }
      return scene + (c.contains('veil') ? ' veil' : ' shade');
    }
    if (this.homeOpen) return scene && scene + ' home' + (this.home.classList.contains('tabbed') ? ' tabbed' : '');
    return scene;
  }
  // a 64 x 48 sketch of what the stage is showing; false when there is nothing to go by yet
  paintAmbient(t) {
    const src = this.ambientSource && this.ambientSource();
    const scene = () => {
      t.globalAlpha = 1;
      t.fillStyle = '#000';
      t.fillRect(0, 0, 64, 48);
      if (!src) return false;
      try { t.drawImage(src, 0, 0, 64, 48); } catch (e) { return false; }
      return true;
    };
    const paper = (x, y, w, h) => {
      t.fillStyle = '#efe9e9';
      t.fillRect(x, y, w, h);
      const wash = (cx, cy, r, col) => {
        const g = t.createRadialGradient(x + w * cx, y + h * cy, 0, x + w * cx, y + h * cy, w * r);
        g.addColorStop(0, col);
        g.addColorStop(1, 'rgba(239,233,233,0)');
        t.fillStyle = g;
        t.fillRect(x, y, w, h);
      };
      wash(0.86, 0.18, 0.5, 'rgba(228,176,176,.75)');
      wash(0.08, 0.72, 0.5, 'rgba(228,182,178,.65)');
      wash(0.44, 0.3, 0.4, 'rgba(204,205,230,.75)');
      wash(0.7, 0.88, 0.45, 'rgba(214,208,232,.7)');
    };
    const top = this.layers[this.layers.length - 1];
    if (top) {
      const c = top.layer.classList;
      if (c.contains('paper')) { paper(0, 0, 64, 48); return true; }
      if (c.contains('clear')) return scene();
      if (c.contains('viewer')) {
        const im = top.layer.querySelector('img');
        t.fillStyle = '#000';
        t.fillRect(0, 0, 64, 48);
        try { if (im && im.complete && im.naturalWidth) t.drawImage(im, 0, 0, 64, 48); } catch (e) { /* not ready */ }
        return true;
      }
      scene();
      if (c.contains('veil')) {
        const g = t.createLinearGradient(0, 0, 20, 48);
        g.addColorStop(0, 'rgba(34,24,56,.84)');
        g.addColorStop(0.46, 'rgba(72,44,76,.72)');
        g.addColorStop(1, 'rgba(120,72,30,.58)');
        t.fillStyle = g;
        t.fillRect(0, 0, 64, 48);
      } else {
        t.fillStyle = 'rgba(22,14,34,.55)';
        t.fillRect(0, 0, 64, 48);
        paper(18, 17, 28, 13);
      }
      return true;
    }
    if (this.homeOpen) {
      if (!scene()) return false;
      const g = t.createLinearGradient(0, 0, 0, 48);
      g.addColorStop(0, 'rgba(28,18,44,.7)');
      g.addColorStop(0.46, 'rgba(28,18,44,0)');
      g.addColorStop(1, 'rgba(14,8,4,.88)');
      t.fillStyle = g;
      t.fillRect(0, 0, 64, 48);
      if (this.home.classList.contains('tabbed')) paper(7.5, 8.3, 49, 35.9);
      return true;
    }
    return scene();
  }

  // ---------------------------------------------------------------- story furniture
  // 'text' while the story waits for the reader, 'busy' otherwise (the game's own
  // button screens use the whole picture, so the quick bar stays out of their way).
  setContext(ctx) {
    this.stage.classList.toggle('ctx-text', ctx === 'text');
    this.stage.classList.toggle('ctx-busy', ctx !== 'text');
    if (ctx !== 'text') this.stage.classList.remove('qb');
    else if (this.onText) { const told = this.onText; this.onText = null; told(); }     // the first time the story waits
  }
  setModes(m) {
    document.getElementById('mode-skip').classList.toggle('on', !!m.skip);
    document.getElementById('mode-auto').classList.toggle('on', !!m.auto);
    for (const p of document.querySelectorAll('#quickbar .plate')) {
      const a = p.dataset.act;
      if (a === 'skip') p.classList.toggle('on', !!m.skip);
      if (a === 'auto') p.classList.toggle('on', !!m.auto);
    }
  }
  wireQuickBar() {
    const stage = this.stage;
    let pinned = false, hideTimer = null;
    const show = (on) => {
      clearTimeout(hideTimer);
      if (on) stage.classList.add('qb');
      else if (!pinned) hideTimer = setTimeout(() => stage.classList.remove('qb'), 350);
    };
    stage.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const r = stage.getBoundingClientRect();
      show((e.clientY - r.top) / this.scale < 96);
    });
    stage.addEventListener('pointerleave', () => show(false));
    document.getElementById('qb-handle').addEventListener('click', () => {
      pinned = !stage.classList.contains('qb') || !pinned;
      stage.classList.toggle('qb', pinned);
    });
    // Brought up and put away by a finger (a swipe on the picture: main.js). It comes only while
    // the story is waiting, which is the only time it is shown.
    this.pinQuickBar = (on) => {
      clearTimeout(hideTimer);
      pinned = !!on && stage.classList.contains('ctx-text');
      stage.classList.toggle('qb', pinned);
      if (pinned) this.clearStoryToast(false);      // (the reader has done what it says)
      return pinned;
    };
    this.quickBarUp = () => stage.classList.contains('qb') && stage.classList.contains('ctx-text');
  }
  onAction(fn) {
    for (const p of document.querySelectorAll('#quickbar .plate')) {
      let finger = false;
      p.addEventListener('pointerdown', (e) => { finger = e.pointerType === 'touch'; });
      // (under a finger the bar has done its work once a plate is chosen, and is put away)
      p.addEventListener('click', () => { fn(p.dataset.act); p.blur(); if (finger) this.pinQuickBar(false); finger = false; });
    }
    document.getElementById('mode-skip').addEventListener('click', () => fn('skip'));
    document.getElementById('mode-auto').addEventListener('click', () => fn('auto'));
  }
  // `story`: it is about the picture (what a finger does there), and goes when a page opens over it
  toast(msg, ms = 2200, story = false) {
    const t = this.toastEl;
    t.textContent = tr(msg);
    t.classList.add('on');
    this.toastStory = story;
    this.onToastCut = null;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.remove('on'), ms);
  }
  // What was being said about the picture goes when something comes up over it. `cut`: it was
  // not the reader's doing (a page of the story's own), so whoever said it may want to say it again.
  clearStoryToast(cut = true) {
    if (!this.toastStory) return;
    this.toastStory = false;
    this.toastEl.classList.remove('on');
    const again = this.onToastCut;
    this.onToastCut = null;
    if (cut && again) again();
  }
  curtain(on) { document.getElementById('curtain').classList.toggle('on', on); }

  // ---------------------------------------------------------------- layers
  syncModal() {
    const m = this.layers.length > 0 || this.homeOpen;
    this.stage.classList.toggle('modal', m);
    if (this.input) {
      this.input.modal = m;
      if (!m) this.input.flush();
    }
  }

  openLayer(cls, build) {
    return new Promise((resolve) => {
      const layer = el('div', 'layer ' + cls);
      const ctl = {
        layer, items: [], cur: -1, onCur: null, onKey: null, closed: false,
        // A page that has answered does not leave at once: if another page follows straight away
        // (menu to settings, gallery to pictures) it stays until that one is in, so the picture
        // underneath never shows between them. If nothing follows, it fades out.
        done: (v) => {
          if (ctl.closed) return;
          ctl.closed = true;
          this.layers.splice(this.layers.indexOf(ctl), 1);
          layer.style.pointerEvents = 'none';
          this.leaving.push(ctl);
          ctl.leaveTimer = setTimeout(() => this.fadeOut(ctl), 90);
          this.syncModal();
          resolve(v);
        },
        setCur: (i) => {
          if (ctl.cur === i) return;
          if (ctl.items[ctl.cur]) ctl.items[ctl.cur].classList.remove('cur');
          ctl.cur = i;
          if (ctl.items[i]) ctl.items[i].classList.add('cur');
          if (ctl.onCur) ctl.onCur(i);
        },
        // a thing that can be pointed at, moved to with the arrow keys, and chosen
        nav: (button, pick) => {
          const idx = ctl.items.length;
          ctl.items.push(button);
          button.addEventListener('pointerenter', () => { if (!button.disabled) ctl.setCur(idx); });
          button.addEventListener('click', (e) => { e.stopPropagation(); if (!button.disabled) pick(); });
          return button;
        },
        move: (d) => {
          const n = ctl.items.length;
          let k = ctl.cur;
          for (let i = 0; i < n; i++) {
            k = k < 0 ? (d > 0 ? 0 : n - 1) : (k + d + n) % n;
            if (!ctl.items[k].disabled) { ctl.setCur(k); return; }
          }
        },
      };
      layer.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!ctl.sticky) ctl.done(null); });
      // A touch screen has no right button: two fingers tapped together are "back" here, as they
      // are the menu on the picture. (Two fingers that stay down, or that move, are something
      // else: a pinch.)
      const fingers = new Map();      // the fingers that are down, by id: where each came down
      let both = 0;
      layer.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch') return;
        fingers.set(e.pointerId, [e.clientX, e.clientY]);
        both = fingers.size === 2 ? performance.now() : 0;
      });
      layer.addEventListener('pointermove', (e) => {
        const from = both && fingers.get(e.pointerId);
        if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 14) both = 0;
      });
      const lift = (e) => {
        if (!fingers.delete(e.pointerId) || fingers.size) return;
        const tapped = e.type === 'pointerup' && both && performance.now() - both < 320;
        both = 0;
        if (tapped && !ctl.sticky) ctl.done(null);
      };
      layer.addEventListener('pointerup', lift);
      layer.addEventListener('pointercancel', lift);
      build(layer, ctl);
      // pages on their way out: under a page that covers the stage they wait until it is in;
      // under one that lets the picture through they fade as it arrives
      const covers = layer.classList.contains('paper') || layer.classList.contains('viewer');
      const held = [];
      for (const old of this.leaving.splice(0)) {
        clearTimeout(old.leaveTimer);
        if (covers) held.push(old); else this.fadeOut(old);
      }
      if (held.length) {
        // let go of them only once this page has really finished arriving (not after a set time:
        // a busy browser can start the fade late), with a long stop in case the event never comes
        let released = false;
        const release = (e) => {
          if (released || (e && (e.target !== layer || e.propertyName !== 'opacity'))) return;
          released = true;
          layer.removeEventListener('transitionend', release);
          for (const old of held) old.layer.remove();
        };
        layer.addEventListener('transitionend', release);
        setTimeout(() => release(null), 2500);
      }
      this.sheet.appendChild(layer);
      this.layers.push(ctl);
      this.clearStoryToast();
      this.syncModal();
      if (ctl.ready) ctl.ready();
      void layer.offsetWidth;          // so the fade starts from 0 even when no frame is drawn in between
      layer.classList.add('in');
    });
  }

  // Keep the pages that have just answered where they are, for the script to bring up the next
  // one (it hands over as usual when that opens); releaseLeaving lets them go when what follows
  // is not a page after all.
  holdLeaving(ms = 1500) {
    for (const c of this.leaving) {
      clearTimeout(c.leaveTimer);
      c.leaveTimer = setTimeout(() => this.fadeOut(c), ms);
    }
  }
  releaseLeaving() {
    for (const c of this.leaving.slice()) {
      clearTimeout(c.leaveTimer);
      this.fadeOut(c);
    }
  }

  fadeOut(ctl) {
    const i = this.leaving.indexOf(ctl);
    if (i >= 0) this.leaving.splice(i, 1);
    ctl.layer.classList.remove('in');
    setTimeout(() => ctl.layer.remove(), 240);
  }

  back(layer, ctl, label = 'Back') {
    const b = el('button', 'back', label);
    ctl.nav(b, () => ctl.done(null));
    layer.appendChild(b);
    return b;
  }

  // A key pressed while a page is open. The pages read the keys they were written for; a key the
  // reader has set to do the same (Settings > Controls) is handed to them as that one (keys.js).
  onKey(e) {
    const top = this.layers[this.layers.length - 1];
    // a page that is waiting to be told a key takes whatever is pressed, Ctrl and Esc among them
    if (top && top.grab && !e.metaKey) { e.preventDefault(); e.stopPropagation(); top.grab(e); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = pageKey(e);
    const ev = key === e.key ? e : { key, target: e.target, repeat: e.repeat };
    if (this.homeOpen && !this.layers.length) { if (this.homeKey(ev)) { e.preventDefault(); e.stopPropagation(); } return; }
    const ctl = top;
    if (!ctl) return;
    e.stopPropagation();
    const res = ctl.onKey && ctl.onKey(ev, e);
    if (res === true) { e.preventDefault(); return; }
    if (res === 'pass') return;
    // A slider keeps the arrow keys and leaves every other key to the page it is on. A box that is
    // typed in keeps them all, and Esc leaves it.
    if (e.target && e.target.tagName === 'INPUT') {
      if (e.target.type === 'range') { if (key.startsWith('Arrow')) return; }
      else {
        if (key === 'Escape') { e.target.blur(); e.preventDefault(); }
        return;
      }
    }
    switch (key) {
      case 'Escape': case 'Backspace': if (!ctl.sticky) ctl.done(null); break;
      case 'ArrowUp': case 'ArrowLeft': ctl.move(-1); break;
      case 'ArrowDown': case 'ArrowRight': case 'Tab': ctl.move(1); break;
      case 'Enter': case ' ': if (ctl.items[ctl.cur]) ctl.items[ctl.cur].click(); break;
      default: return;
    }
    e.preventDefault();
  }

  // ---------------------------------------------------------------- system menu
  // items: [{ label, value }]; info: { title, track }
  menu(items, info) {
    return this.openLayer('veil sysmenu', (layer, ctl) => {
      layer.appendChild(el('div', 'sm-head', info.title || ''));
      const rule = el('div', 'rulecursor');
      layer.appendChild(rule);
      const list = el('div', 'sm-list');
      for (const it of items) list.appendChild(ctl.nav(el('button', 'sm-item', it.label), () => ctl.done(it.value)));
      layer.appendChild(list);
      const side = el('div', 'sm-side');
      if (info.track) {
        side.appendChild(el('div', 'lbl', 'Now playing'));
        side.appendChild(el('div', 'big', info.track));
      }
      side.appendChild(el('div', null, 'Right-click or Esc returns to the story'));
      layer.appendChild(side);
      const back = this.back(layer, ctl);
      // the rule runs in from the edge of the screen and stops under the item pointed at
      ctl.onCur = (i) => {
        const b = ctl.items[i];
        if (!b || b === back) { rule.style.opacity = 0; return; }
        rule.style.opacity = 1;
        rule.style.top = list.offsetTop + b.offsetTop + b.offsetHeight - 9 + 'px';
        rule.style.width = list.offsetLeft + b.offsetWidth + 34 + 'px';
      };
      ctl.ready = () => ctl.setCur(0);
      layer.addEventListener('click', (e) => { if (e.target === layer) ctl.done(null); });
      // a finger brings the menu with a swipe to the right (main.js), and sends it back with one to the left
      let from = null;
      layer.addEventListener('pointerdown', (e) => { from = e.pointerType === 'touch' ? [e.clientX, e.clientY] : null; });
      layer.addEventListener('pointerup', (e) => {
        if (!from) return;
        const dx = e.clientX - from[0], dy = e.clientY - from[1];
        from = null;
        if (dx < -44 && -dx > Math.abs(dy) * 1.3) ctl.done(null);
      });
    });
  }

  // ---------------------------------------------------------------- questions
  ask(question, detail, options = [['Yes', true], ['No', false]], initial = 1) {
    return this.openLayer('ask', (layer, ctl) => {
      const box = el('div', 'dialog paper');
      const q = el('div', 'q', question);
      if (detail) q.appendChild(el('small', null, detail));
      box.appendChild(q);
      const opts = el('div', 'opts');
      for (const [label, value] of options) opts.appendChild(ctl.nav(el('button', 'opt', label), () => ctl.done(value)));
      box.appendChild(opts);
      layer.appendChild(box);
      ctl.ready = () => ctl.setCur(Math.min(initial, options.length - 1));
    });
  }
  async confirm(question, detail) { return (await this.ask(question, detail)) === true; }
  notice(message, detail) { return this.ask(message, detail, [['OK', true]], 0); }

  // ---------------------------------------------------------------- save / load
  // slots: [{ no, info: { time, thumb, excerpt } | null, disabled }]
  // (`loading`: it is the page to load from, where a filled slot is the one to point at; its title
  // is the script's own, in the script's language, and says nothing that can be gone by)
  saves(title, note, slots, loading) {
    return this.openLayer('paper saves', (layer, ctl) => {
      layer.appendChild(el('h1', 'page-title', title));
      layer.appendChild(el('div', 'page-note', note));
      const grid = el('div', 'grid');
      const excerpt = el('div', 'excerpt');
      for (const s of slots) {
        const b = el('button', 'slot' + (s.info ? '' : ' empty'));
        const thumb = el('div', 'thumb');
        if (s.info && s.info.thumb) thumb.style.backgroundImage = 'url(' + s.info.thumb + ')';
        b.appendChild(thumb);
        const cap = el('div', 'cap');
        cap.appendChild(el('span', 'no', 'No. ' + pad2(s.no)));
        cap.appendChild(el('span', 'when', s.info ? when(s.info.time) : ''));
        b.appendChild(cap);
        b.disabled = !!s.disabled;
        grid.appendChild(ctl.nav(b, () => ctl.done(s.no)));
      }
      layer.appendChild(grid);
      layer.appendChild(excerpt);
      const back = this.back(layer, ctl);
      ctl.onCur = (i) => {
        const s = slots[i];
        excerpt.textContent = s && s.info && s.info.excerpt ? s.info.excerpt : '';
      };
      // arrow keys walk the grid, five to a row
      ctl.onKey = (e) => {
        const n = slots.length;
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -5, ArrowDown: 5 }[e.key];
        if (!step) return false;
        let k = ctl.cur < 0 || ctl.items[ctl.cur] === back ? (step > 0 ? -step : n) : ctl.cur;
        for (let i = 0; i < n; i++) {
          k += step;
          if (k < 0 || k >= n) { if (Math.abs(step) === 5 && k >= n) ctl.setCur(ctl.items.indexOf(back)); return true; }
          if (!ctl.items[k].disabled) { ctl.setCur(k); return true; }
        }
        return true;
      };
      ctl.ready = () => {
        const first = slots.findIndex((s) => !s.disabled && (loading ? s.info : !s.info));
        ctl.setCur(first >= 0 ? first : ctl.items.indexOf(back));
      };
    });
  }

  // ---------------------------------------------------------------- text history
  // pages: [{ lines: [string], now: bool, back: bool }], oldest first. A page with `back` can be
  // returned to: a click or a tap on it asks, and on "yes" the history answers with the page's
  // place in the list (otherwise with null, as it is left).
  // On a phone it opens without the blur of the picture behind it and without its entrance (css:
  // "a phone: nothing blurred").
  log(pages, color) {
    return this.openLayer('veil log', (layer, ctl) => {
      layer.appendChild(el('h1', 'page-title', 'Text history'));
      const note = el('div', 'page-note');
      const leave = t('Scroll past the end to return');
      const phone = document.documentElement.classList.contains('phone');
      note.textContent = pages.some((p) => p.back)
        ? t(phone ? 'Tap a page to go back to it' : 'Click a page to go back to it') + ' \u00b7 ' + leave : leave;
      layer.appendChild(note);
      const scroll = el('div', 'log-scroll');
      scroll.style.color = color || '';
      let asking = false;
      pages.forEach((p, i) => {
        const page = el('div', 'log-page' + (p.now ? ' now' : '') + (p.back ? ' returns' : ''));
        page.textContent = p.lines.join('\n');       // the story's own words, as they are
        // (a finger that scrolls makes no click; the question stands over the history, which stays
        // where it was scrolled to if the answer is no)
        if (p.back) page.addEventListener('click', async () => {
          if (asking || ctl.closed) return;
          asking = true;
          const yes = await this.confirm('Return to this page?', 'Anything not saved since is left behind.');
          asking = false;
          if (yes) ctl.done(i);
        });
        scroll.appendChild(page);
      });
      layer.appendChild(scroll);
      this.back(layer, ctl);
      const atEnd = () => scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2;
      let overshoot = 0;
      scroll.addEventListener('wheel', (e) => {
        if (e.deltaY > 0 && atEnd()) { if (++overshoot >= 2) ctl.done(null); } else overshoot = 0;
      }, { passive: true });
      // (a finger does the same by drawing the page on up when it is already at its end)
      let pull = null;
      scroll.addEventListener('touchstart', (e) => { pull = e.touches.length === 1 && atEnd() ? e.touches[0].clientY : null; }, { passive: true });
      scroll.addEventListener('touchmove', (e) => {
        if (pull === null || e.touches.length !== 1) return;
        if (!atEnd()) { pull = null; return; }
        if (pull - e.touches[0].clientY > 70) { pull = null; ctl.done(null); }
      }, { passive: true });
      ctl.onKey = (e) => {
        const page = scroll.clientHeight * 0.85;
        const by = { ArrowUp: -90, ArrowDown: 90, PageUp: -page, PageDown: page, k: -90, j: 90 }[e.key];
        if (by === undefined) return false;
        if (by > 0 && atEnd()) { ctl.done(null); return true; }
        scroll.scrollBy({ top: by });
        return true;
      };
      ctl.ready = () => {
        const last = scroll.lastElementChild;
        // open on the newest finished page, with the page being read just below it
        const target = pages.length && pages[pages.length - 1].now && last.previousElementSibling ? last.previousElementSibling : last;
        scroll.scrollTop = target ? Math.max(0, target.offsetTop + target.offsetHeight - scroll.clientHeight) : 0;
      };
    });
  }

  // ---------------------------------------------------------------- the game's own menus
  // The title: its entries along the foot of the picture, where the game has them.
  // items: [{ no, label, cx }] (cx of 640); secret: { no, x, y, w, h } of 640 x 480. Resolves to a button number.
  gameTitle({ items, secret, note, sky }) {
    return this.openLayer('clear gtitle', (layer, ctl) => {
      ctl.sticky = true;
      const rule = el('div', 'rulecursor');
      layer.appendChild(rule);
      if (sky) decorateTitle(layer, sky);
      // At 16:9 the picture is a wider one made from the game's (skins.js): its entries stand
      // across the whole of it, and the line of capitals along its top, which could not be made
      // wider with the rest, is set here.
      const wide = this.wide;
      if (wide) {
        const brand = el('div', 'gt-brand');
        for (const ch of 'TSUKIHIME FUN DISC') brand.appendChild(el('span', null, ch));
        layer.appendChild(brand);
      }
      for (const it of items) {
        const b = ctl.nav(el('button', 'gt-item', it.label), () => ctl.done(it.action || it.no));
        b.style.left = (wide ? (it.cx / 640) * this.SW : it.cx * 2) + 'px';
        layer.appendChild(b);
      }
      if (note) layer.appendChild(el('div', 'gt-note', note));
      if (secret) {
        const b = el('button', 'gt-secret');
        const left = wide ? titleX(secret.x, 854) * this.SW : secret.x * 2;
        b.style.cssText = 'left:' + left + 'px;top:' + secret.y * 2 + 'px;width:' + secret.w * 2 + 'px;height:' + secret.h * 2 + 'px';
        b.tabIndex = -1;
        b.addEventListener('click', () => ctl.done(secret.no));
        layer.appendChild(b);
      }
      ctl.onCur = (i) => {
        const b = ctl.items[i];
        if (!b) { rule.style.opacity = 0; return; }
        rule.style.opacity = 1;
        rule.style.top = b.offsetTop + b.offsetHeight - 2 + 'px';
        rule.style.width = b.offsetLeft + b.offsetWidth / 2 + 26 + 'px';
      };
      layer.addEventListener('pointerleave', () => ctl.setCur(-1));
    });
  }

  // A page of the game's menus: a title, its entries, "back". items: [{ no, label }], aside: { no, label }.
  // Resolves to a button number, or null for back.
  gamePage({ title, items, aside }) {
    return this.openLayer('paper gpage', (layer, ctl) => {
      layer.appendChild(el('h1', 'page-title', title));
      const rule = el('div', 'rulecursor ink');
      layer.appendChild(rule);
      const list = el('div', 'gp-list' + (items.length > 7 ? ' long' : ''));
      for (const it of items) {
        const two = tr(it.label).includes('\n') ? ' two' : '';         // a name set on two lines
        const b = ctl.nav(el('button', 'gp-item' + (it.guide ? ' guided' : '') + two, it.label), () => ctl.done(it.no));
        if (it.guide) { b.title = tr('The guide begins the day here'); b.appendChild(el('span', 'moon')); }
        list.appendChild(b);
      }
      layer.appendChild(list);
      let asideBtn = null;
      if (aside) {
        asideBtn = ctl.nav(el('button', 'gp-aside', aside.label), () => ctl.done(aside.no));
        layer.appendChild(asideBtn);
      }
      const back = this.back(layer, ctl);
      ctl.onCur = (i) => {
        const b = ctl.items[i];
        if (!b || b === back || b === asideBtn) { rule.style.opacity = 0; return; }
        rule.style.opacity = 1;
        rule.style.top = list.offsetTop + b.offsetTop + b.offsetHeight - 8 + 'px';
        rule.style.width = list.offsetLeft + b.offsetWidth + 34 + 'px';
      };
      ctl.ready = () => ctl.setCur(Math.max(0, items.findIndex((it) => it.guide)));
    });
  }

  // ---------------------------------------------------------------- the guide
  // guide: a Guide (guide.js). The page says where the guide has got to, in plain words: the
  // walkthrough is a numbered list of play-throughs of the day ("Day 1", "Day 2", ...), to be
  // played in order; one of them is next, the ones before it are done.
  guidePage(guide) {
    return this.openLayer('paper guide', (layer, ctl) => {
      layer.appendChild(el('h1', 'page-title', 'Guide'));
      const note = el('div', 'page-note');
      layer.appendChild(note);
      const left = el('div', 'gd-left');
      const right = el('div', 'gd-right');
      layer.appendChild(left);
      layer.appendChild(right);
      const backBtn = this.back(layer, ctl);
      let shown = null;
      const cap = (t) => t[0].toUpperCase() + t.slice(1);

      const render = () => {
        const days = guide.days;
        const total = days.length;
        const at = Math.min(guide.state.day, total + 1);          // the place in the list of the day that is next
        const finished = at > total;
        if (shown === null || shown > total) shown = Math.min(at, total);
        const next = finished ? null : days[at - 1];
        ctl.items.length = 0;
        ctl.cur = -1;
        note.textContent = tr(at - 1 + ' of ' + total + ' done');
        left.innerHTML = '';
        right.innerHTML = '';

        const row = (label, options, current, pick) => {
          const r = el('div', 'cf-row');
          r.appendChild(el('div', 'cf-label', label));
          const opts = el('div', 'cf-opts');
          for (const [name, value] of options) {
            const b = ctl.nav(el('button', 'cf-opt' + (value === current ? ' sel' : ''), name), () => { pick(value); render(); });
            opts.appendChild(b);
          }
          r.appendChild(opts);
          left.appendChild(r);
        };
        row('Mark the choices to take', [['On', true], ['Off', false]], guide.state.on, (v) => guide.setOn(v));
        const names = Object.keys(guide.endings);
        if (names.length > 1) row('Ending to head for', names.map((n) => [cap(n), n]), guide.state.ending || names[0], (v) => guide.setEnding(v));

        // where it has got to
        const status = el('div', 'gd-status');
        status.appendChild(el('div', 'gd-sub', finished ? 'Finished' : 'Next up'));
        status.appendChild(el('div', 'gd-next', finished ? 'All ' + total + ' done' : 'Day ' + next.n));
        const bar = el('div', 'gd-bar');
        const fill = el('div', 'gd-fill');
        fill.style.width = Math.round(((at - 1) / total) * 100) + '%';
        bar.appendChild(fill);
        status.appendChild(bar);
        status.appendChild(el('p', 'gd-line', finished
          ? 'Every day of the walkthrough has been played the guide’s way.'
          : guide.state.on
            ? 'Start “' + cap(next.entry) + '” on the story’s page, and the choices listed for Day ' + next.n + ' are marked as you reach them.'
            : 'The guide is off, so nothing is marked. Turn it on above to have Day ' + next.n + '’s choices marked.'));
        left.appendChild(status);

        // every day, as a strip to look through
        const grid = el('div', 'gd-days');
        days.forEach((d, i) => {
          const state = i + 1 < at ? 'done' : i + 1 === at ? 'next' : 'later';
          const b = el('button', 'gd-day ' + state + (i + 1 === shown ? ' shown' : ''), String(d.n));
          b.title = tr(state === 'done' ? 'Day ' + d.n + ': done' : state === 'next' ? 'Day ' + d.n + ': next up' : 'Day ' + d.n + ': still to come');
          ctl.nav(b, () => { shown = i + 1; render(); });
          grid.appendChild(b);
        });
        left.appendChild(grid);
        const key = el('div', 'gd-key');
        for (const [cls, label] of [['done', 'Done'], ['next', 'Next up'], ['later', 'Still to come'], ['shown', 'Shown on the right']]) {
          const k = el('span', 'gd-keyitem');
          k.appendChild(el('span', 'gd-day mini ' + cls));
          k.append(tr(label));
          key.appendChild(k);
        }
        left.appendChild(key);

        const how = el('div', 'gd-how');
        how.appendChild(el('div', 'gd-sub', 'How it works'));
        for (const line of [
          'The walkthrough is ' + total + ' play-throughs of the story’s day, meant to be played in order. It calls each one a Day.',
          'Finish one having taken every marked choice, and the next Day becomes next up.',
          'Take any other choice and the marks stop for that play-through; the same Day stays next up.',
        ]) how.appendChild(el('p', null, line));
        left.appendChild(how);

        // the day being looked at
        const d = days[shown - 1];
        const isNext = shown === at, isDone = shown < at;
        right.appendChild(el('div', 'gd-sub', isDone ? 'Done' : isNext ? 'Next up' : 'Still to come'));
        right.appendChild(el('h2', 'gd-title', 'Day ' + d.n));
        right.appendChild(el('div', 'gd-entry', 'Begins with “' + cap(d.entry) + '” on the story’s page.'));
        if (d.steps.length) {
          right.appendChild(el('div', 'gd-sub steps', 'Choices to take, in order'));
          const ol = el('ol', 'gd-steps');
          for (const st of d.steps) ol.appendChild(el('li', null, this.stepWord(st.text)));
          right.appendChild(ol);
        } else right.appendChild(el('div', 'gd-entry', 'No choices are made in this one.'));
        if (d.quiz === 'miss') right.appendChild(el('div', 'gd-note', 'There is a quiz in this one, and the walkthrough has you miss a question on purpose, so nothing is marked in it.'));
        else if (Array.isArray(d.quiz)) right.appendChild(el('div', 'gd-note', 'There is a quiz in this one. Its questions come from one of ' + d.quiz.length + ' sets; the right answer is marked in each.'));
        for (const n of d.notes) right.appendChild(el('div', 'gd-note', cap(n.toLowerCase().replace(/^unlock:\s*/, 'unlocks ').replace(/ten nights of dream:\s*/, 'the dream ')) + '.'));
        if (!isNext) {
          const box = el('div', 'gd-move');
          const b = el('button', 'hm-link', 'Make Day ' + d.n + ' next up');
          ctl.nav(b, () => { guide.setDay(shown); render(); });
          box.appendChild(b);
          box.appendChild(el('p', 'gd-entry', isDone
            ? 'To play it again with its choices marked. The days after it count as not done.'
            : 'If your save is already further along than the guide thinks. The days before it count as done.'));
          right.appendChild(box);
        }
        ctl.items.push(backBtn);
      };
      ctl.ready = render;
    });
  }

  // ---------------------------------------------------------------- gallery: pictures
  // cats: [{ label, items: [{ url, title, artist, unlocked }] }]
  // cats: [{ label, items }]; `start`: the tab to open on. Resolves to { story, tab } when a story's card is chosen.
  cgGallery(cats, start = 0) {
    return this.openLayer('paper flow cgpage', (layer, ctl) => {
      const head = el('div', 'fc-head');
      head.appendChild(el('h1', 'page-title', 'Graphics mode'));
      const tabBar = el('div', 'fc-tabs');
      head.appendChild(tabBar);
      layer.appendChild(head);
      const count = el('div', 'fc-count');
      layer.appendChild(count);
      const scroll = el('div', 'cg-scroll');
      layer.appendChild(scroll);
      const backBtn = this.back(layer, ctl);
      let current = 0;
      let watcher = null;
      const closeLayer = ctl.done;
      ctl.done = (v) => { if (watcher) watcher.disconnect(); closeLayer(v); };
      const tabs = cats.map((c, i) => {
        const b = el('button', 'fc-tab', c.label);
        b.addEventListener('click', () => show(i));
        tabBar.appendChild(b);
        return b;
      });
      const show = (index) => {
        current = index;
        const cat = cats[index];
        tabs.forEach((b, k) => b.classList.toggle('on', k === index));
        const open = cat.items.filter((it) => it.unlocked);
        const pictures = open.filter((it) => !it.story);     // what the viewer goes through
        count.textContent = tr(this.everything ? 'All ' + cat.items.length + ' unlocked' : open.length + ' of ' + cat.items.length + ' seen');
        fitHead(head, count);
        requestAnimationFrame(() => fitHead(head, count));
        scroll.innerHTML = '';
        scroll.scrollTop = 0;
        ctl.items.length = 0;
        ctl.cur = -1;
        const grid = el('div', 'cg-grid');
        // A card rises into place when it comes into view (also the row that only just shows at
        // the foot, and the ones scrolled to later), a little after the one before it; its
        // picture fades in once it has arrived, so nothing pops in after the movement is over.
        if (watcher) watcher.disconnect();
        watcher = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
          const coming = entries.filter((en) => en.isIntersecting).map((en) => en.target)
            .sort((p, q) => (p.compareDocumentPosition(q) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
          coming.forEach((card, k) => {
            watcher.unobserve(card);
            card.style.animationDelay = Math.min(k, 14) * 28 + 'ms';
            card.classList.remove('wait');
            card.classList.add('arrive');
          });
        }, { root: scroll, threshold: 0.01 });
        for (const it of cat.items) {
          const b = el('button', 'cg' + (it.story ? ' story' : '') + (it.unlocked ? '' : ' locked') + (watcher ? ' wait' : ' arrive'));
          if (it.unlocked) {
            const img = el('img');
            img.loading = 'lazy';
            img.decoding = 'async';
            img.alt = tr(this.word(it.title || ''));
            // a story's card shows its piece (`crop`, of a 640 x 480 picture) of the whole picture
            const c = it.crop;
            if (c) img.style.cssText = 'left:' + (-c.x / c.w * 100) + '%;top:' + (-c.y / c.h * 100) + '%;width:' + (640 / c.w * 100) + '%;height:' + (480 / c.h * 100) + '%';
            img.addEventListener('load', () => img.classList.add('on'));
            img.src = it.url;
            if (img.complete && img.naturalWidth) img.classList.add('on');
            b.appendChild(img);
            // a story is read, which this page hands back to be done; a picture is looked at
            if (it.story) ctl.nav(b, () => ctl.done({ story: it.story, tab: index }));
            else ctl.nav(b, async () => { await this.viewer(pictures, pictures.indexOf(it)); });
          } else b.disabled = true;
          grid.appendChild(b);
          if (watcher) watcher.observe(b);
        }
        scroll.appendChild(grid);
        ctl.items.push(backBtn);
      };
      ctl.onKey = (e) => {
        if (e.key === 'Tab') { show((current + 1) % cats.length); return true; }
        if (e.key === 'PageDown') { scroll.scrollBy({ top: 500 }); return true; }
        if (e.key === 'PageUp') { scroll.scrollBy({ top: -500 }); return true; }
        return false;
      };
      ctl.ready = () => show(Math.min(start, cats.length - 1));
    });
  }

  // one picture at full size; click or the arrow keys go on to the next
  viewer(items, start) {
    return this.openLayer('viewer', (layer, ctl) => {
      // At 16:9 a picture of the game's shape leaves the sides bare. A soft, dark copy of it lies
      // there: painted once, small, into a canvas that is simply shown large. (A blur asked of the
      // style sheet is worked out again for every frame the page fades or the picture changes.)
      const back = this.wide ? document.createElement('canvas') : null;
      if (back) {
        back.className = 'vw-back';
        back.width = 96;
        back.height = 54;
        layer.appendChild(back);
      }
      const soften = (im) => {
        if (!back || !im.naturalWidth) return;
        const x = back.getContext('2d');
        const k = Math.max(back.width / im.naturalWidth, back.height / im.naturalHeight) * 1.12;
        const w = im.naturalWidth * k, hgt = im.naturalHeight * k;
        x.fillStyle = '#000';
        x.fillRect(0, 0, back.width, back.height);
        try { x.filter = 'blur(3px) saturate(1.15)'; } catch (e) { /* no canvas filters: it is small enough to be soft as it is */ }
        x.drawImage(im, (back.width - w) / 2, (back.height - hgt) / 2, w, hgt);
        x.filter = 'none';
        x.fillStyle = 'rgba(0,0,0,.5)';
        x.fillRect(0, 0, back.width, back.height);
        back.classList.add('on');
      };
      const img = el('img', 'vw-img');
      img.decoding = 'async';
      layer.appendChild(img);
      const cap = el('div', 'vw-cap');
      layer.appendChild(cap);
      const num = el('div', 'vw-num');
      layer.appendChild(num);
      let i = start;
      const show = () => {
        const it = items[i];
        img.classList.remove('on');
        const arrived = () => { if (items[i] !== it) return; img.classList.add('on'); soften(img); };
        img.onload = arrived;
        img.onerror = () => { if (items[i] === it && it.hd) { it.hd = null; img.src = it.url; } };   // an HD file that is not there: the game's own
        img.src = it.hd || it.url;
        if (img.complete && img.naturalWidth) arrived();
        // the one that follows is fetched meanwhile, so going on to it does not wait
        if (items.length > 1) { const next = new Image(); next.decoding = 'async'; const n = items[(i + 1) % items.length]; next.src = n.hd || n.url; }
        cap.innerHTML = '';
        if (it.title) cap.appendChild(el('div', 'vw-title', it.title));
        if (it.artist) cap.appendChild(el('div', 'vw-artist', it.artist));
        num.textContent = i + 1 + ' / ' + items.length;
      };
      const go = (d) => { i = (i + d + items.length) % items.length; show(); };
      layer.addEventListener('click', () => { if (i + 1 >= items.length) ctl.done(null); else go(1); });
      ctl.onKey = (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ' || e.key === 'Enter') { if (i + 1 >= items.length) ctl.done(null); else go(1); return true; }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { go(-1); return true; }
        return false;
      };
      show();
    });
  }

  // ---------------------------------------------------------------- gallery: music
  // tracks: [{ no, title }]
  // api: play(no), toggle(), next(), prev(), seek(0..1), state() -> { no, paused, time, duration }, repeat (get / set)
  musicPlayer(tracks, api) {
    const icon = (d, size) => '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" aria-hidden="true"><path fill="currentColor" d="' + d + '"/></svg>';
    const ICON = {
      play: 'M8 5.2v13.6L19 12z',
      pause: 'M7 5h3.6v14H7zM13.4 5H17v14h-3.6z',
      prev: 'M6 5h2.4v14H6zM19 5.4v13.2L9.4 12z',
      next: 'M15.6 5H18v14h-2.4zM5 5.4v13.2L14.6 12z',
    };
    const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
    return this.openLayer('paper music', (layer, ctl) => {
      layer.appendChild(el('h1', 'page-title', 'Music player'));
      const open = tracks.filter((t) => !t.locked);
      layer.appendChild(el('div', 'page-note', this.everything ? 'All ' + tracks.length + ' unlocked' : open.length === tracks.length ? 'All ' + tracks.length + ' heard' : open.length + ' of ' + tracks.length + ' heard in the story'));
      const list = el('div', 'mp-list');
      const rows = [];
      for (const t of tracks) {
        const b = el('button', 'mp-row' + (t.locked ? ' locked' : ''));
        b.appendChild(el('span', 'moon'));
        b.appendChild(el('span', 'mp-no', String(t.no).padStart(2, '0')));
        b.appendChild(el('span', 'mp-title', t.locked ? '? ? ?' : t.title));
        if (t.locked) {
          // not met in the story yet: no name, and nothing to press
          b.disabled = true;
          b.title = tr('Not heard in the story yet');
        } else {
          ctl.nav(b, () => { if (api.state().no === t.no) api.toggle(); else api.play(t.no); paint(); });
          rows.push([b, t]);
        }
        list.appendChild(b);
      }
      layer.appendChild(list);

      // the player: previous, play / pause, next; the track and where it is; repeat
      const bar = el('div', 'mp-player');
      const mk = (cls, title, fn) => {
        const b = el('button', cls);
        b.title = tr(title);
        ctl.nav(b, () => { fn(); paint(); });
        return b;
      };
      const prev = mk('mp-btn small', 'Previous track', () => api.prev());
      prev.innerHTML = icon(ICON.prev, 26);
      const play = mk('mp-btn', 'Play / pause', () => api.toggle());
      const next = mk('mp-btn small', 'Next track', () => api.next());
      next.innerHTML = icon(ICON.next, 26);
      const mid = el('div', 'mp-mid');
      const name = el('div', 'mp-name');
      const line = el('div', 'mp-line');
      const now = el('span', 'mp-time', '0:00');
      const seek = el('input');
      seek.type = 'range'; seek.min = 0; seek.max = 1000; seek.value = 0;
      const total = el('span', 'mp-time', '0:00');
      line.appendChild(now); line.appendChild(seek); line.appendChild(total);
      mid.appendChild(name); mid.appendChild(line);
      const repeat = mk('mp-repeat', 'When a track ends: play it again, or go on to the next', () => { api.repeat = !api.repeat; });
      bar.appendChild(prev); bar.appendChild(play); bar.appendChild(next); bar.appendChild(mid); bar.appendChild(repeat);
      layer.appendChild(bar);

      // While the handle is held the slider is the reader's, and `change` gives it back. But no
      // `change` comes when the handle is let go where it was picked up, or the touch is taken away:
      // the slider would then never follow the music again. So letting go gives it back as well, a
      // moment later: a `change` on its way comes after the finger is up, and is to find the
      // slider where the reader left it.
      // (A mouse let go away from the slider tells the window, not the slider: while the handle is
      // held, the window is listened to as well.)
      let dragging = false, shownPlay = null, freeing = null;
      const watch = (on) => { for (const type of ['pointerup', 'pointercancel']) window[on ? 'addEventListener' : 'removeEventListener'](type, free, true); };
      const hold = () => { clearTimeout(freeing); dragging = true; watch(true); };
      const free = () => { clearTimeout(freeing); freeing = setTimeout(() => { dragging = false; }, 400); watch(false); };
      seek.addEventListener('pointerdown', hold);
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) seek.addEventListener(type, free);
      seek.addEventListener('change', () => { clearTimeout(freeing); watch(false); api.seek(seek.value / 1000); dragging = false; paint(); });
      seek.addEventListener('input', () => { if (dragging) hold(); const st = api.state(); now.textContent = clock((seek.value / 1000) * st.duration); });
      const paint = () => {
        const st = api.state();
        const t = tracks.find((x) => x.no === st.no);
        rows.forEach(([b, tr]) => { b.classList.toggle('playing', tr.no === st.no && !st.paused); b.classList.toggle('chosen', tr.no === st.no); });
        name.textContent = tr(t ? t.title : open.length ? 'Choose a track' : 'No music heard in the story yet');
        name.classList.toggle('idle', !t);
        for (const b of [prev, play, next]) b.disabled = !open.length;
        const showPlay = !t || st.paused;
        if (showPlay !== shownPlay) { play.innerHTML = icon(showPlay ? ICON.play : ICON.pause, 34); shownPlay = showPlay; }
        repeat.textContent = tr(api.repeat ? 'Repeat' : 'Play through');
        seek.disabled = !t || !st.duration;
        if (!dragging) {
          seek.value = st.duration ? Math.round((st.time / st.duration) * 1000) : 0;
          now.textContent = clock(st.time);
        }
        total.textContent = clock(st.duration);
      };
      const timer = setInterval(paint, 250);
      const done = ctl.done;
      ctl.done = (v) => { clearInterval(timer); clearTimeout(freeing); watch(false); done(v); };
      this.back(layer, ctl);
      ctl.onKey = (e) => {
        if (e.key === ' ') { api.toggle(); paint(); return true; }
        return false;
      };
      ctl.ready = paint;
    });
  }

  // ---------------------------------------------------------------- settings
  // sections: [{ title, rows: [{ key, label, options: [[label, value]] } | { key, label, range: true }] }]
  config(sections, get, set) {
    return this.openLayer('paper config', (layer, ctl) => {
      layer.appendChild(el('h1', 'page-title', 'Settings'));
      // the desktop program (desktop/) and the Android app (android/) are no browser
      layer.appendChild(el('div', 'page-note', location.protocol === 'app:' ? 'Kept on this computer' : window.AndroidHost ? 'Kept on this device' : 'Kept in this browser'));
      const cols = el('div', 'cols');
      const rows = [];
      let box = null;
      for (const sec of sections) {
        // a section marked `under` goes below the one before it, in the same column
        const below = sec.under && box;
        if (!below) box = el('div', 'cf-col');
        box.appendChild(el('div', 'cf-sec' + (below ? ' below' : ''), sec.title));
        for (const row of sec.rows) {
          rows.push(row);
          const r = el('div', 'cf-row');
          r.appendChild(el('div', 'cf-label', row.label));
          const buttons = [];
          let paint = () => {};
          if (row.range) {
            const wrap = el('label', 'cf-range');
            const inp = el('input');
            inp.type = 'range'; inp.min = 0; inp.max = 100; inp.step = 5;
            inp.value = Math.round(get(row.key) * 100);
            const out = el('output', null, inp.value + '%');
            inp.addEventListener('input', () => { out.textContent = inp.value + '%'; set(row.key, inp.value / 100); });
            wrap.appendChild(inp);
            wrap.appendChild(out);
            r.appendChild(wrap);
          } else {
            const opts = el('div', 'cf-opts' + (row.key === 'lang' ? ' languages' : ''));
            paint = () => buttons.forEach(([b, v]) => b.classList.toggle('sel', get(row.key) === v));
            for (const [label, value] of row.options) {
              // `set` may ask first (and so take a while, or decline): the row shows what was kept
              // (every row is shown again: one setting can change what another reads, as the picture's shape does the glow)
              const b = ctl.nav(el('button', 'cf-opt', label), async () => { await set(row.key, value); rows.forEach((r) => r.repaint && r.repaint()); });
              buttons.push([b, value]);
              opts.appendChild(b);
            }
            r.appendChild(opts);
          }
          row.repaint = () => {
            const shown = !row.show || !!row.show();
            r.hidden = !shown;
            buttons.forEach(([b]) => { b.disabled = !shown; });
            if (shown) paint();
          };
          row.repaint();
          box.appendChild(r);
        }
        if (!below) cols.appendChild(box);
      }
      layer.appendChild(cols);
      this.back(layer, ctl);
      const onFs = () => rows.forEach((r) => r.repaint && r.repaint());
      document.addEventListener('fullscreenchange', onFs);
      document.addEventListener('webkitfullscreenchange', onFs);
      const done = ctl.done;
      ctl.done = (v) => { document.removeEventListener('fullscreenchange', onFs); document.removeEventListener('webkitfullscreenchange', onFs); done(v); };
    });
  }

  // ---------------------------------------------------------------- settings: controls
  // Every key and what it does (keys.js), two to an action. Choosing one and pressing a key gives
  // that key to the action; Del, or a right-click, leaves the place empty.
  // sections: [{ title, rows: [[action, label]] }], a column each; changed() after every change.
  controls(sections, changed) {
    return this.openLayer('paper config controls', (layer, ctl) => {
      layer.appendChild(el('h1', 'page-title', 'Controls'));
      layer.appendChild(el('div', 'page-note', 'Choose a key, then press the one to use instead'));
      const cols = el('div', 'cols');
      const slots = [];           // { b, action, slot }, in the order they are walked
      let waiting = null;         // the place that is waiting to be told its key
      const HINT = 'Del, or a right-click, empties a place. A key does one thing: given to another, it leaves the first.';
      const hint = el('div', 'ct-hint', HINT);
      const say = (text) => { hint.textContent = text; hint.classList.toggle('said', text !== tr(HINT)); };
      const paint = () => {
        for (const s of slots) {
          const key = slotsOf(s.action)[s.slot];
          s.b.textContent = s === waiting ? tr('Press a key') : key ? keyName(key) : '\u2014';
          s.b.classList.toggle('listening', s === waiting);
          s.b.classList.toggle('empty', !key && s !== waiting);
        }
      };
      const stop = () => {
        waiting = null;
        ctl.grab = null;
        layer.removeEventListener('click', cancel, true);
        layer.removeEventListener('contextmenu', cancel, true);
        paint();
      };
      // while a place is waiting, a click or a right-click anywhere only calls it off
      const cancel = (e) => { e.preventDefault(); e.stopPropagation(); stop(); say(tr(HINT)); };
      const listen = (s) => {
        waiting = s;
        say(tr('Press the key for \u201c{a}\u201d. A click leaves it as it was.').replace('{a}', tr(actionLabel(s.action))));
        // Shift, Ctrl and Alt may be keys of their own, or held for another (Shift and / for "?"):
        // one of them is taken when it is let go, if nothing else was pressed meanwhile.
        let held = '';
        ctl.grab = (e) => {
          if (e.repeat) return;
          const key = keyOf(e);
          if (e.type === 'keyup') { if (!held || key !== held) return; }
          else if (key === 'Shift' || key === 'Control' || key === 'Alt') { held = key; return; }
          if (!bindable(key)) { say(tr('That key cannot be used. Press another, or click to leave it as it was.')); return; }
          const from = assign(s.action, s.slot, key);
          stop();
          say(from ? tr('{k} is now \u201c{a}\u201d, and no longer \u201c{b}\u201d.').replace('{k}', keyName(key)).replace('{a}', tr(actionLabel(s.action))).replace('{b}', tr(actionLabel(from))) : tr(HINT));
          changed();
        };
        layer.addEventListener('click', cancel, true);
        layer.addEventListener('contextmenu', cancel, true);
        paint();
      };
      const empty = (s) => {
        if (!clear(s.action, s.slot)) return;
        paint();
        say(tr(HINT));
        changed();
      };
      for (const sec of sections) {
        const box = el('div', 'cf-col');
        box.appendChild(el('div', 'cf-sec', sec.title));
        for (const [action, label] of sec.rows) {
          const r = el('div', 'cf-row');
          r.appendChild(el('div', 'cf-label', label));
          const keys = el('div', 'cf-keys');
          for (let slot = 0; slot < SLOTS; slot++) {
            const s = { b: el('button', 'cf-key'), action, slot };
            ctl.nav(s.b, () => listen(s));
            s.b.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); empty(s); });
            slots.push(s);
            keys.appendChild(s.b);
          }
          r.appendChild(keys);
          box.appendChild(r);
        }
        cols.appendChild(box);
      }
      // under the last column: everything back as it came, and how the page is worked
      const last = cols.lastElementChild;
      last.appendChild(el('div', 'cf-sec below', 'All keys'));
      const r = el('div', 'cf-row');
      r.appendChild(el('div', 'cf-label', 'The keys the game comes with'));
      const opts = el('div', 'cf-opts');
      const restore = ctl.nav(el('button', 'cf-opt', 'Restore'), async () => {
        if (isDefault()) { say(tr('These are the keys the game comes with.')); return; }
        if (!(await this.confirm('Restore every key?', 'Each action gets back the keys the game comes with.'))) return;
        resetBindings();
        paint();
        say(tr(HINT));
        changed();
      });
      opts.appendChild(restore);
      r.appendChild(opts);
      last.appendChild(r);
      last.appendChild(hint);
      layer.appendChild(cols);
      this.back(layer, ctl);
      // up and down go from row to row, left and right between a row's two places
      ctl.onKey = (e) => {
        const s = slots[ctl.cur];
        if (!s) return false;
        if (e.key === 'Delete') { empty(s); return true; }
        const step = { ArrowUp: -SLOTS, ArrowDown: SLOTS }[e.key];
        if (!step) return false;
        ctl.setCur(Math.max(0, Math.min(slots.length, ctl.cur + step)));
        return true;
      };
      paint();
    });
  }

  // ---------------------------------------------------------------- settings: controls, on a phone
  // What a finger does: there is no keyboard to set there, so this is the page Settings opens in
  // place of the one above. It is only read. sections: [{ title, rows: [[what, how]] }], a column each.
  touchControls(sections) {
    return this.openLayer('paper config touch', (layer, ctl) => {
      layer.appendChild(el('h1', 'page-title', 'Controls'));
      layer.appendChild(el('div', 'page-note', 'What a finger does'));
      const cols = el('div', 'cols');
      for (const sec of sections) {
        const box = el('div', 'cf-col');
        box.appendChild(el('div', 'cf-sec', sec.title));
        for (const [what, how] of sec.rows) {
          const r = el('div', 'cf-row');
          r.appendChild(el('div', 'cf-label', what));
          r.appendChild(el('div', 'cf-how', how));
          box.appendChild(r);
        }
        cols.appendChild(box);
      }
      layer.appendChild(cols);
      this.back(layer, ctl);
    });
  }

  // ---------------------------------------------------------------- flowchart
  // tabs: [{ label, note, chart, seen: Set of block ids, open: Set of block ids whose name may be shown,
  //          current: block id, fog: bool }], the first being the day itself.
  // opts: { canReplay, value(name) -> number, prefs: { all, hints }, savePrefs(), unlocked, restore }
  // Resolves to { replay: sceneId, play, first, state } or null.
  flowchart(tabs, opts) {
    const NS = 'http://www.w3.org/2000/svg';
    // `rawText` is written verbatim (never re-translated — avoids translating wrapped fragments);
    // pass `tr(...)` explicitly for UI strings like band labels.
    const svg = (tag, attrs, rawText) => {
      const e = document.createElementNS(NS, tag);
      for (const k in attrs) e.setAttribute(k, attrs[k]);
      if (rawText !== undefined) e.textContent = rawText;
      return e;
    };
    const mkBtn = (cls, text, attrs) => {
      const b = el('button', cls, text);
      b.type = 'button';
      if (attrs) for (const k in attrs) b.setAttribute(k, attrs[k]);
      return b;
    };

    // Fast cached offscreen canvas text wrapper — wraps to exact pixel width on the first draw,
    // eliminating the 200+ node rAF getComputedTextLength() layout-thrashing loop and first-frame snap.
    const measureCanvas = document.createElement('canvas');
    const mctx = measureCanvas.getContext('2d');
    const wrapCache = new Map();
    const wrapFit = (str, maxW, font, maxLines = 2) => {
      const text = cleanGlyphs(str);
      const key = font + '\0' + maxW + '\0' + maxLines + '\0' + text;
      if (wrapCache.has(key)) return wrapCache.get(key);
      if (!mctx) return [text];
      mctx.font = font;
      const fitEllipsis = (s) => {
        let out = s.replace(/[ ,.;:、。]+$/, '');
        while (out.length > 1 && mctx.measureText(out + '…').width > maxW) out = out.slice(0, -1).replace(/[ ,.;:、。]+$/, '');
        return out + '…';
      };
      if (maxLines === 1) {
        const res = [mctx.measureText(text).width <= maxW ? text : fitEllipsis(text)];
        wrapCache.set(key, res);
        return res;
      }
      // Split into words when spaced Latin; break by character for CJK or single overlong tokens.
      const tokens = text.includes(' ') ? text.split(' ') : [...text];
      const joiner = text.includes(' ') ? ' ' : '';
      const lines = [];
      let line = '';
      for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        const cand = line ? line + joiner + tok : tok;
        if (mctx.measureText(cand).width <= maxW) {
          line = cand;
          continue;
        }
        if (line) {
          lines.push(line);
          if (lines.length === 2) { lines[1] = fitEllipsis(lines[1]); wrapCache.set(key, lines); return lines; }
          line = '';
        }
        // Single token wider than maxW (e.g., long CJK clause or unspaced word): break by char
        if (mctx.measureText(tok).width > maxW) {
          let chunk = '';
          for (const ch of tok) {
            if (chunk && mctx.measureText(chunk + ch).width > maxW) {
              lines.push(chunk);
              if (lines.length === 2) { lines[1] = fitEllipsis(lines[1]); wrapCache.set(key, lines); return lines; }
              chunk = ch;
            } else chunk += ch;
          }
          line = chunk;
        } else {
          line = tok;
        }
      }
      if (line) {
        if (lines.length >= 2) lines[1] = fitEllipsis(lines[1]);
        else lines.push(mctx.measureText(line).width > maxW ? fitEllipsis(line) : line);
      }
      const res = lines.length ? lines : [''];
      wrapCache.set(key, res);
      return res;
    };

    // Smooth rounded-elbow orthogonal path for Night bus rails and Mansion/Summer collector trunks
    const orthPath = (rawPts, radius = 8) => {
      const pts = [];
      for (const p of rawPts) {
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.5) pts.push(p);
      }
      // Drop redundant collinear points
      const clean = [];
      for (let i = 0; i < pts.length; i++) {
        if (i > 0 && i + 1 < pts.length) {
          const a = clean[clean.length - 1], b = pts[i], c = pts[i + 1];
          if ((Math.abs(a[0] - b[0]) < 0.5 && Math.abs(b[0] - c[0]) < 0.5) ||
              (Math.abs(a[1] - b[1]) < 0.5 && Math.abs(b[1] - c[1]) < 0.5)) continue;
        }
        clean.push(pts[i]);
      }
      if (clean.length < 2) return '';
      let d = 'M' + clean[0][0].toFixed(1) + ' ' + clean[0][1].toFixed(1);
      for (let i = 1; i + 1 < clean.length; i++) {
        const p0 = clean[i - 1], p1 = clean[i], p2 = clean[i + 1];
        const v1x = p0[0] - p1[0], v1y = p0[1] - p1[1], d1 = Math.hypot(v1x, v1y);
        const v2x = p2[0] - p1[0], v2y = p2[1] - p1[1], d2 = Math.hypot(v2x, v2y);
        const r = Math.min(radius, d1 / 2, d2 / 2);
        const ax = p1[0] + (v1x / d1) * r, ay = p1[1] + (v1y / d1) * r;
        const bx = p1[0] + (v2x / d2) * r, by = p1[1] + (v2y / d2) * r;
        d += 'L' + ax.toFixed(1) + ' ' + ay.toFixed(1) + 'Q' + p1[0].toFixed(1) + ' ' + p1[1].toFixed(1) + ' ' + bx.toFixed(1) + ' ' + by.toFixed(1);
      }
      const last = clean[clean.length - 1];
      d += 'L' + last[0].toFixed(1) + ' ' + last[1].toFixed(1);
      return d;
    };

    const NONAME = 'A scene without a name';
    const DOTS = '· · ·';
    const prefs = opts.prefs;
    const EXTRA_LABEL = { cat: 'Cat', stroll: 'Stroll', dream: 'Dream' };
    const extrasBadge = (extras) => {
      if (!extras) return '';
      if (!extras.length) return tr('Base');
      return '+ ' + extras.map((k) => tr(EXTRA_LABEL[k] || k)).join(' · ');
    };
    const wireToolbar = (bar) => {
      // Modern Web Guidance (toolbar): keep native focusgroup="toolbar wrap"; only install a
      // roving-tabindex fallback when native focusgroup is unsupported.
      if ('focusGroup' in HTMLElement.prototype) return null;
      const getItems = () => [...bar.querySelectorAll('button:not([hidden])')];
      const sync = () => {
        const items = getItems();
        if (!items.length) return;
        const cur = items.find((b) => b.tabIndex === 0) || items[0];
        items.forEach((b) => { b.tabIndex = b === cur ? 0 : -1; });
      };
      sync();
      bar.addEventListener('focusin', ({ target }) => {
        const items = getItems();
        if (items.includes(target)) items.forEach((b) => { b.tabIndex = b === target ? 0 : -1; });
      });
      // A key is stopped at the window before it reaches anything on the page (Shell.onKey), so a
      // listener on the bar would never hear one: the page hands the bar its keys instead. True
      // when the key moved the focus.
      return (key) => {
        const items = getItems();
        const i = items.indexOf(document.activeElement);
        if (i < 0) return false;
        const rtl = getComputedStyle(bar).direction === 'rtl';
        const step = key === 'ArrowRight' ? (rtl ? -1 : 1) : key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0;
        let next = -1;
        if (step) next = (i + step + items.length) % items.length;
        else if (key === 'Home') next = 0;
        else if (key === 'End') next = items.length - 1;
        if (next < 0) return false;
        items.forEach((b, k) => { b.tabIndex = k === next ? 0 : -1; });
        items[next].focus();
        return true;
      };
    };

    return this.openLayer('paper flow', (layer, ctl) => {
      const serifStack = getComputedStyle(document.documentElement).getPropertyValue('--serif').trim() || 'Georgia, serif';
      const fontScene = '13.5px ' + serifStack;
      const fontSide = '14.5px ' + serifStack;
      const fontEdge = '11.5px ' + serifStack;

      // Accessible status live region outside the toolbar for action feedback
      const liveStatus = el('p', 'sr-only');
      liveStatus.setAttribute('role', 'status');
      liveStatus.setAttribute('aria-live', 'polite');
      layer.appendChild(liveStatus);
      const announce = (msg) => { liveStatus.textContent = ''; liveStatus.textContent = msg; };

      // the title and the tabs stand on one rule: full under the title and the chosen tab, faint between
      const head = el('div', 'fc-head');
      head.appendChild(el('h1', 'page-title', 'Flowchart'));
      const tabBar = el('div', 'fc-tabs');
      tabBar.setAttribute('role', 'tablist');
      head.appendChild(tabBar);
      layer.appendChild(head);
      const legend = el('div', 'fc-legend');
      layer.appendChild(legend);
      const count = el('div', 'fc-count');
      layer.appendChild(count);
      const body = el('div', 'fc-body');
      layer.appendChild(body);
      const tabButtons = tabs.map((t, i) => {
        const b = mkBtn('fc-tab', t.label, { role: 'tab', 'aria-selected': 'false' });
        // (a tab the mouse or a finger chose does not keep the focus, as with the bar's buttons below:
        // with it there, Left and Right would go from tab to tab and no longer move the chart)
        b.addEventListener('click', (e) => { show(i); if (e.detail > 0) b.blur(); });
        tabBar.appendChild(b);
        return b;
      });
      const backBtn = this.back(layer, ctl);
      let keys = null;
      let showKey = false;
      let unreadOn = false;
      const modes = { overview: 'Overview', explore: 'Explore', history: 'History', map: 'Full map' };
      let mode = Object.keys(modes).includes(prefs.view) ? prefs.view : 'overview';
      let dayFocus = null;
      let trace = [];
      const changeMode = (next, id, trail = []) => {
        mode = next;
        trace = trail;
        if (prefs.view !== next) {
          prefs.view = next;
          opts.savePrefs?.();
        }
        show(0, id);
      };

      // what has been read, per tab: a gate counts as passed when the story has been on both sides of it
      const seenOf = tabs.map((t) => {
        const chart = t.chart;
        const m = new Map(chart.nodes.map((n) => [n.id, n.kind === 'scene' && t.seen.has(n.id)]));
        const into = new Map(chart.nodes.map((n) => [n.id, []]));
        for (const e of chart.edges) into.get(e.to).push(e.from);
        for (let pass = 0; pass < 3; pass++) {
          for (const n of chart.nodes) {
            if (n.kind !== 'gate') continue;
            const before = n.id === chart.nodes[0].id || into.get(n.id).some((f) => m.get(f));
            m.set(n.id, before && n.outs.some((e) => m.get(e.to)));
          }
        }
        return m;
      });

      // Entering a scene reveals its name without counting it as read or enabling replay.
      const dayNamed = id => id === tabs[0].current || seenOf[0].get(id);
      const show = (index, focus, keepView = null) => {
        const t = tabs[index], chart = t.chart, isSeen = seenOf[index];
        if (index !== 0) trace = [];
        const named = n => index === 0 ? dayNamed(n.id) : isSeen.get(n.id) || t.open?.has(n.id);
        const nameOf = (n) => cleanGlyphs(tr(this.word(n.name || n.title || NONAME)));
        const inEdges = new Map(chart.nodes.map((n) => [n.id, []]));
        for (const e of chart.edges) inEdges.get(e.to).push(e);
        tabButtons.forEach((b, k) => {
          b.classList.toggle('on', k === index);
          b.setAttribute('aria-selected', k === index ? 'true' : 'false');
          // the Tab key comes to the tab that is shown; Left and Right go on from it to the others
          b.tabIndex = k === index ? 0 : -1;
        });
        body.innerHTML = '';
        ctl.items.length = 0;
        ctl.cur = -1;
        legend.innerHTML = '';
        if (t.note) legend.appendChild(el('span', 'fc-note', t.note));
        const scenes = chart.nodes.filter((n) => n.kind === 'scene');
        count.textContent = tr(opts.unlocked ? 'All ' + scenes.length + ' scenes unlocked'
          : scenes.filter((n) => isSeen.get(n.id)).length + ' of ' + scenes.length + ' scenes read');
        fitHead(head, count);
        requestAnimationFrame(() => fitHead(head, count));

        // Reachable unread frontier: unread scenes directly one step ahead of a read scene (passing
        // through gates). Computed once per tab so "Unread" works both with fog on and Everything on.
        const frontier = new Set();
        if (t.fog) {
          const walkFront = (id, visited) => {
            if (visited.has(id)) return;
            visited.add(id);
            const n = chart.byId.get(id);
            if (!n) return;
            if (n.kind === 'scene') { if (!isSeen.get(id)) frontier.add(id); return; }
            for (const e of n.outs) walkFront(e.to, visited);
          };
          const seeds = chart.nodes.filter((n) => isSeen.get(n.id));
          if (chart.nodes.length) seeds.push(chart.nodes[0]);
          for (const n of seeds) for (const e of n.outs) walkFront(e.to, new Set());
        }
        const frontierList = chart.nodes.filter((n) => frontier.has(n.id));

        // What is drawn. By default only what has been reached: the scenes read, and the next
        // step from each (through any turn in the road). "Everything" draws the whole chart.
        const fog = !!t.fog && !prefs.all;
        const vis = new Set();
        if (!fog) for (const n of chart.nodes) vis.add(n.id);
        else {
          const reach = (id) => {
            if (vis.has(id)) return;
            vis.add(id);
            const n = chart.byId.get(id);
            if (n.kind === 'gate' && !isSeen.get(id)) for (const e of n.outs) reach(e.to);
          };
          const from = chart.nodes.filter((n) => isSeen.get(n.id));
          if (chart.nodes.length) { vis.add(chart.nodes[0].id); from.push(chart.nodes[0]); }
          for (const n of from) { vis.add(n.id); for (const e of n.outs) reach(e.to); }
        }
        if (chart.byId.has(t.current)) vis.add(t.current);
        const routeLinks = new Set();
        const onRoute = new Set(t.route || []);
        if (t.route) {
          for (const id of t.route) vis.add(id);
          for (let i = 0; i + 1 < t.route.length; i++) routeLinks.add(t.route[i] + '>' + t.route[i + 1]);
        }

        let selected = null, select, tx = 0, ty = 0, z = 1;
        body.classList.toggle('day-view', index === 0);
        if (index === 0) {
          const bar = el('div', 'fc-modes');
          bar.setAttribute('role', 'group');
          bar.setAttribute('aria-label', tr('The day'));
          for (const [key, label] of Object.entries(modes)) {
            const button = mkBtn('fc-mode', label, { 'aria-pressed': String(key === mode) });
            button.onclick = ev => {
              changeMode(key, selected || dayFocus);
              if (!ev.detail) body.querySelector('.fc-mode[aria-pressed=true]').focus();
            };
            bar.append(button);
          }
          body.append(bar);
        }

        // ---- conditions in plain words (hints): same-day vs persistent, live evaluation, weights, expandable list
        const refTo = (fid, varName) => {
          const d = chart.byId.get(fid);
          const seen = isSeen.get(fid);
          const wt = varName && chart.setWeights && chart.setWeights.get(varName)?.get(fid);
          const baseLbl = named(d) ? (d.kind === 'gate' ? tr('A turn in the road') : nameOf(d)) : DOTS;
          const label = wt && wt > 1 ? baseLbl + ' (+' + wt + ')' : baseLbl;
          if (!vis.has(fid)) {
            const sp = el('span', 'ref hidden');
            sp.textContent = label;
            return sp;
          }
          const b = mkBtn('ref' + (seen ? ' done' : ''), undefined);
          b.textContent = label;
          b.addEventListener('click', (ev) => { ev.stopPropagation(); select(fid, true); });
          return b;
        };
        const condEl = (text) => {
          const box = el('span', 'how');
          const terms = parseCond(text);
          terms.forEach((term, k) => {
            if (k) box.append(tr(' and '));
            const wrapSpan = el('span', 'cond-term');
            const met = opts.value ? evalCond([term], false, opts.value) : null;
            if (met !== null) {
              const mark = el('span', 'cond-mark ' + (met ? 'met' : 'unmet'));
              mark.textContent = met ? '✓ ' : '○ ';
              wrapSpan.appendChild(mark);
            }
            const spec = chart.specialVars && chart.specialVars[term.name];
            const up = term.op === '>=' || term.op === '>';
            const down = term.op === '<' || term.op === '<=';
            const least = term.op === '>' ? term.n + 1 : term.n;
            const most = term.op === '<' ? term.n : term.n + 1;
            const sameDay = chart.resets && chart.resets.has(term.name);
            if (spec && spec.kind === 'night') {
              const phrase = up ? 'after reaching Night at least once' : down ? 'before reaching Night' : 'depending on ';
              const btn = vis.has(spec.node) ? mkBtn('ref', phrase) : el('span', 'ref hidden', phrase);
              if (btn.tagName === 'BUTTON') btn.addEventListener('click', (ev) => { ev.stopPropagation(); select(spec.node, true); });
              wrapSpan.appendChild(btn);
            } else if (spec && spec.kind === 'quiz') {
              const phrase = up ? 'after passing the quiz' : down ? 'if the quiz was not passed' : 'depending on ';
              const btn = vis.has(spec.node) ? mkBtn('ref', phrase) : el('span', 'ref hidden', phrase);
              if (btn.tagName === 'BUTTON') btn.addEventListener('click', (ev) => { ev.stopPropagation(); select(spec.node, true); });
              wrapSpan.appendChild(btn);
            } else {
              const setters = (chart.setters.get(term.name) || []).filter((fid) => chart.byId.has(fid) && chart.byId.get(fid).kind === 'scene');
              const many = up ? least > 1 : down ? most > 1 : true;
              wrapSpan.append(tr(up ? (many ? 'after ' + least + ' of ' : 'after ') : down ? (many ? 'with fewer than ' + most + ' of ' : 'before ') : 'depending on '));
              if (!setters.length) wrapSpan.append(tr('something outside the day'));
              else {
                const renderList = (expanded) => {
                  const listSpan = el('span', 'cond-list');
                  const shown = expanded ? setters : setters.slice(0, 5);
                  shown.forEach((fid, n) => { if (n) listSpan.append(tr(many ? ', ' : ' or ')); listSpan.appendChild(refTo(fid, term.name)); });
                  if (setters.length > 5) {
                    const moreTxt = expanded ? tr('Show less') : tr(' and ' + (setters.length - 5) + ' more');
                    if (expanded || /^\s/.test(moreTxt)) listSpan.append(' ');
                    const moreBtn = mkBtn('ref more');
                    moreBtn.textContent = moreTxt.trim();
                    moreBtn.addEventListener('click', (ev) => {
                      ev.stopPropagation();
                      listSpan.replaceWith(renderList(!expanded));
                    });
                    listSpan.appendChild(moreBtn);
                  }
                  return listSpan;
                };
                wrapSpan.appendChild(renderList(false));
              }
              if (sameDay) wrapSpan.append(tr(' (same day)'));
              if (many && opts.value) wrapSpan.append(tr(' (now ' + opts.value(term.name) + ')'));
            }
            box.appendChild(wrapSpan);
          });
          return box;
        };
        const howEl = (e) => {
          if (e.alts && e.alts.length > 1 && e.alts.every((a) => a.kind === 'choice')) {
            const box = el('span', 'how');
            box.append(tr('Any of ' + e.alts.length + ' choices') + ': ');
            const preview = e.alts.map((a) => '“' + cleanGlyphs(this.word(a.text)) + '”').join(' / ');
            const small = el('span', 'alts-list');
            small.textContent = preview;
            box.appendChild(small);
            return box;
          }
          // several branches to one place, drawn as one line: each is said on a line of its own, in
          // the script's order (two that read the same, as they do without hints, are said once)
          if (e.alts && e.alts.length > 1) {
            const box = el('span', 'how');
            let last = null;
            for (const a of e.alts) {
              const one = howEl({ kind: a.kind, text: a.text });
              if (one.textContent === last) continue;
              last = one.textContent;
              box.appendChild(one);
            }
            return box;
          }
          if (e.kind === 'choice') {
            const s = el('span', 'how');
            s.textContent = '“' + cleanGlyphs(this.word(e.text)) + '”';
            return s;
          }
          if (e.kind === 'if') return prefs.hints ? condEl(e.text) : el('span', 'how', 'depending on what has happened');
          return el('span', 'how', e.kind === 'else' ? 'otherwise' : 'then');
        };

        // Determine which outgoing branch of a gate is currently active given opts.value. The
        // branches are asked in the script's order, not the drawn lines': an "otherwise" drawn with
        // an earlier branch to the same place still comes after the conditions written between
        // them. None is marked where the way out is not drawn (the day ends, or a loop closes), nor
        // at the block that goes wherever an earlier one said ($nextflow), which no number tells.
        const activeGateEdge = (n) => {
          if (n.kind !== 'gate' || !opts.value || n.id === chart.dynNode) return null;
          for (const b of n.branches || []) {
            if (b.kind === 'choice') continue;
            if (b.kind !== 'if' || evalCond(parseCond(b.text), false, opts.value)) return n.outs.find((e) => e.to === b.to) || null;
          }
          return null;
        };

        // the card for the block pointed at
        const card = el('div', 'fc-card');
        card.setAttribute('role', 'region');
        card.setAttribute('aria-label', tr('Scene'));
        body.appendChild(card);

        const renderCard = () => {
          card.innerHTML = '';
          card.classList.toggle('on', !!selected);
          if (!selected) return;
          const id = selected;
          const n = chart.byId.get(id);
          const seen = isSeen.get(id);

          const closeBtn = mkBtn('fc-card-close', '×', { 'aria-label': tr('Close'), title: tr('Close') });
          closeBtn.addEventListener('click', (ev) => { ev.stopPropagation(); select(null); });
          card.appendChild(closeBtn);

          if (n.kind === 'gate') {
            card.appendChild(el('div', 'fc-zone', 'A turn in the road'));
            card.appendChild(el('div', 'fc-name', 'The story goes on from here by what has happened so far.'));
          } else {
            const zTxt = named(n) ? (n.zone || 'Scene') : index === 0 ? 'Scene' : t.label;
            const zEl = el('div', 'fc-zone z-' + n.zoneKey);
            zEl.textContent = (n.num ? n.num + ' · ' : '') + tr(zTxt);
            card.appendChild(zEl);
            const nmEl = el('div', 'fc-name');
            nmEl.textContent = named(n) ? nameOf(n) : tr(index === 0 ? 'Not yet read.' : 'Not yet opened.');
            card.appendChild(nmEl);
            if (named(n) && n.extras) {
              const exEl = el('div', 'fc-endnote');
              exEl.textContent = extrasBadge(n.extras);
              card.appendChild(exEl);
            }
            if (index > 0) card.appendChild(el('div', 'fc-endnote', seen ? 'Read.' : !named(n) ? 'Still closed.'
              : n.play ? 'Open, not yet read.' : 'Open on the game-start page, not yet read.'));
          }

          const rows = (title, list) => {
            if (!list.length) return;
            const box = el('div', 'fc-outs');
            if (title) box.appendChild(el('div', 'fc-sub', title));
            for (const [how, to, isActive] of list) {
              const row = el('div', 'fc-out' + (isActive ? ' active-branch' : ''));
              let first = how.firstChild;
              while (first && first.nodeType === 1 && first.classList.contains('how')) first = first.firstChild;
              if (first && first.nodeType === 3 && first.data) first.data = first.data[0].toUpperCase() + first.data.slice(1);
              if (isActive) row.appendChild(el('span', 'fc-pill-cur', 'Current path'));
              row.appendChild(how);
              if (to) row.appendChild(to);
              box.appendChild(row);
            }
            card.appendChild(box);
          };
          const target = (fid) => {
            const to = chart.byId.get(fid);
            const b = mkBtn('to');
            b.textContent = to.kind === 'gate' ? tr('A turn in the road') : named(to) ? nameOf(to) : DOTS;
            if (!vis.has(fid)) { b.disabled = true; return b; }
            b.addEventListener('click', (ev) => { ev.stopPropagation(); select(fid, true); });
            return b;
          };

          // where it leads: a read scene's own choices always; a turn's branches and their conditions with hints
          if (index === 0 && (seen && n.kind === 'scene' ? true : n.kind === 'gate' && prefs.hints)) {
            const curEdge = n.kind === 'gate' && prefs.hints ? activeGateEdge(n) : null;
            rows(n.kind === 'gate' ? 'From here' : '', n.outs.map((e) => [howEl(e), target(e.to), e === curEdge]));
          } else if (index > 0 && seen && n.kind === 'scene') {
            rows('', n.outs.map((e) => [howEl(e), target(e.to), false]));
          }
          // how to get to a scene not yet read (hints)
          if (index === 0 && prefs.hints && !seen && n.kind === 'scene') {
            const ways = inEdges.get(id).filter((e) => vis.has(e.from));
            rows('How to get here', ways.map((e) => {
              const how = howEl(e);
              if (e.kind === 'choice' && !(e.alts && e.alts.length > 1)) how.prepend(tr('Choose '));
              const from = chart.byId.get(e.from);
              const b = mkBtn('to');
              b.textContent = tr('From ' + (from.kind === 'gate' ? 'a turn in the road' : named(from) ? nameOf(from) : DOTS));
              b.addEventListener('click', (ev) => { ev.stopPropagation(); select(e.from, true); });
              return [how, b, false];
            }));
          }
          if (index === 0 && prefs.hints && seen && n.sets && n.sets.length) {
            card.appendChild(el('div', 'fc-endnote', 'Reading this counts towards something later.'));
          }
          if (index === 0 && (seen || prefs.hints) && n.guests && n.guests.length) {
            card.appendChild(el('div', 'fc-endnote guest-note', 'Opens guest art in the Gallery.'));
          }
          // links between the day and the dreams it opens (including Dream #2's 2-of-4 threshold)
          const links = [];
          // (a dream is named here only once it is open or read, as its own tab names it: a scene
          // not yet read, or one that only counts towards a dream, would give its title away)
          const dreamName = (ti, key) => (seenOf[ti].get(key) || (tabs[ti].open && tabs[ti].open.has(key))
            ? tr(tabs[ti].chart.byId.get(key).name) : DOTS);
          if (index === 0 && (seen || prefs.hints)) {
            for (const key of n.opens || []) {
              const ti = tabs.findIndex((x, k) => k > 0 && x.chart.byId.has(key));
              if (ti > 0) links.push([tr('opens a dream'), dreamName(ti, key), ti, key]);
            }
            for (const req of n.opensNeed || []) {
              const ti = tabs.findIndex((x, k) => k > 0 && x.chart.byId.has(req.dream));
              if (ti > 0) {
                const nowTxt = opts.value ? tr(' (now ' + opts.value(req.var) + ')') : '';
                links.push([tr('counts toward a dream') + nowTxt, dreamName(ti, req.dream), ti, req.dream]);
              }
            }
          }
          if (index > 0 && n.openedBy && n.openedBy.length) {
            const lead = n.openedNeed > 1
              ? tr('opened by 2 of these in the day') + (opts.value && n.openedVar ? tr(' (now ' + opts.value(n.openedVar) + ')') : '')
              : tr('opened in the day by');
            for (const fid of n.openedBy) {
              const d = tabs[0].chart.byId.get(fid);
              if (d) {
                const dName = dayNamed(fid) ? cleanGlyphs(tr(this.word(d.name || d.title || NONAME))) : DOTS;
                links.push([lead, dName, 0, fid]);
              }
            }
          }
          rows('', links.map(([how, label, ti, id2]) => {
            const b = mkBtn('to');
            b.textContent = label;
            b.addEventListener('click', (ev) => {
              ev.stopPropagation();
              // If jumping back to a Day scene hidden by fog, reveal the full chart instead of silently dropping to fit()
              if (ti === 0 && tabs[0].fog && !prefs.all && !dayNamed(id2)) {
                prefs.all = true;
                if (opts.savePrefs) opts.savePrefs();
                this.toast('Revealed the full chart to show that scene.');
              }
              if (ti === 0 && mode === 'history') changeMode('explore', id2);
              else show(ti, id2);
            });
            const hSpan = el('span', 'how');
            hSpan.textContent = how;
            return [hSpan, b, false];
          }));
          if (index === 0 && inEdges.get(id).some(e => vis.has(e.from))) {
            const traceBtn = mkBtn('fc-trace', 'How to get here');
            traceBtn.onclick = () => changeMode('explore', id, [id]);
            card.append(traceBtn);
          }
          if (seen && n.ends) card.appendChild(el('div', 'fc-endnote', 'The day can end here.'));
          if (n.kind === 'scene' && opts.canReplay && (seen || (n.play && named(n)))) {
            const b = mkBtn('hm-link', seen ? 'Read this scene again' : 'Read this scene');
            b.addEventListener('click', (ev) => {
              ev.stopPropagation();
              ctl.done({ replay: n.scene, play: n.play, first: !seen, state: { tab: index, selected, tx, ty, z } });
            });
            card.appendChild(b);
          }
        };

        if (index === 0 && mode !== 'map') {
          const compact = drawDayView({
            mode, trace, chart, t, opts, vis, isSeen, inEdges, onRoute, routeLinks, frontierList,
            body, card, el, mkBtn, named, nameOf, howEl, activeGateEdge, announce, changeMode,
            focus: focus || dayFocus || t.current,
            setFocus: id => { dayFocus = id; },
            inspect: id => { selected = id; renderCard(); },
            refresh: () => { opts.savePrefs?.(); show(0, dayFocus); },
          });
          select = id => id ? changeMode('explore', id) : compact.close();
          keys = e => {
            if (e.key === 'Escape') {
              if (selected) { compact.close(); return true; }
              if (trace.length) { changeMode('explore', trace[0]); return true; }
              return false;
            }
            if (tabBar.contains(document.activeElement) && ['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) {
              const k = e.key === 'Home' ? 0 : e.key === 'End' || e.key === 'ArrowLeft' ? tabs.length - 1 : 1;
              show(k);
              tabButtons[k].focus();
              return true;
            }
            if (e.key === 'Backspace') return false;
            return compact.key(e.key);
          };
          ctl.items.push(backBtn);
          return;
        }

        const view = el('div', 'fc-view');
        view.id = 'fc-view';
        const world = el('div', 'fc-world');
        const root = svg('svg', { width: chart.width, height: chart.height, viewBox: '0 0 ' + chart.width + ' ' + chart.height });
        // Subtle directional arrowheads for active / hovered / guided routes
        const defs = svg('defs');
        const mkMarker = (id, cls) => {
          const mk = svg('marker', { id, viewBox: '0 0 10 10', refX: 8.5, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse', class: 'fc-arr ' + cls });
          mk.appendChild(svg('path', { d: 'M 1 1.5 L 9 5 L 1 8.5 z' }));
          defs.appendChild(mk);
        };
        mkMarker('fc-arr-in', 'in');
        mkMarker('fc-arr-out', 'out');
        mkMarker('fc-arr-guide', 'guide');
        mkMarker('fc-arr-hov', 'hov');
        root.appendChild(defs);

        const gBands = svg('g'), gEdges = svg('g'), gNodes = svg('g'), gEdgeLabels = svg('g', { class: 'fc-elbls' });
        root.appendChild(gBands);
        root.appendChild(gEdges);
        root.appendChild(gNodes);
        root.appendChild(gEdgeLabels);

        for (const b of chart.bands || []) {
          gBands.appendChild(svg('rect', { class: 'fc-band z-' + b.key, x: b.x, y: b.y, width: b.w, height: b.h, rx: 8 }));
          gBands.appendChild(svg('line', { class: 'fc-band-rule z-' + b.key, x1: b.x + 28, y1: b.y + 52, x2: b.x + Math.min(b.w - 28, 360), y2: b.y + 52 }));
          gBands.appendChild(svg('text', { class: 'fc-band-label z-' + b.key, x: b.x + 28, y: b.y + 40 }, tr(b.label)));
        }

        const bottom = (n) => n.y + (n.kind === 'gate' ? 38 : n.h);
        const top = (n) => n.y + (n.kind === 'gate' ? 14 : 0);
        const edgePathD = (e) => {
          const a = chart.byId.get(e.from), z = chart.byId.get(e.to);
          if (e.bus && e.bus.kind === 'night') {
            return orthPath([[e.bus.exitX, bottom(a)], [e.bus.exitX, e.bus.railY], [z.x, e.bus.railY], [z.x, top(z)]], 7);
          }
          if (e.bus && e.bus.kind === 'collector') {
            const { railY, trunkX, joinY } = e.bus;
            if (e.points.length <= 2) {
              return orthPath([[a.x, bottom(a)], [a.x, railY], [trunkX, railY], [trunkX, joinY], [z.x, joinY], [z.x, top(z)]], 8);
            }
            // Start with smooth bend drop down to maxSrcLayer, then continue cleanly into orthogonal collector rail
            const pre = e.points.slice(0, -1).map((p, i) => (i === 0 ? [p[0], bottom(a)] : [p[0], p[1] + 26]));
            let d = 'M' + pre[0][0].toFixed(1) + ' ' + pre[0][1].toFixed(1);
            for (let i = 1; i < pre.length; i++) {
              const my = ((pre[i - 1][1] + pre[i][1]) / 2).toFixed(1);
              d += 'C' + pre[i - 1][0].toFixed(1) + ' ' + my + ' ' + pre[i][0].toFixed(1) + ' ' + my + ' ' + pre[i][0].toFixed(1) + ' ' + pre[i][1].toFixed(1);
            }
            const last = pre[pre.length - 1];
            const rest = orthPath([[last[0], last[1]], [last[0], railY], [trunkX, railY], [trunkX, joinY], [z.x, joinY], [z.x, top(z)]], 8);
            return d + rest.replace(/^M[^LQ]+/, '');
          }
          const pts = e.points.map((p, i) => (i === 0 ? [p[0], bottom(a)] : i === e.points.length - 1 ? [p[0], top(z)] : [p[0], p[1] + 26]));
          let d = 'M' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1);
          for (let i = 1; i < pts.length; i++) {
            const my = ((pts[i - 1][1] + pts[i][1]) / 2).toFixed(1);
            d += 'C' + pts[i - 1][0].toFixed(1) + ' ' + my + ' ' + pts[i][0].toFixed(1) + ' ' + my + ' ' + pts[i][0].toFixed(1) + ' ' + pts[i][1].toFixed(1);
          }
          return d;
        };

        const edgeEls = [];
        const edgeElByEdge = new Map();
        const edgeLabels = [];
        for (const e of chart.edges) {
          if (!vis.has(e.from) || !vis.has(e.to)) continue;
          const a = chart.byId.get(e.from), z = chart.byId.get(e.to);
          const d = edgePathD(e);
          const on = isSeen.get(e.to) && (isSeen.get(e.from) || (chart.nodes.length && a.id === chart.nodes[0].id));
          const guided = routeLinks.has(e.from + '>' + e.to);
          const cls = 'fc-e' + (on ? ' on' : '') + (e.kind === 'if' ? ' if' : '') + (e.bus ? ' bus' : '') + (guided ? ' guide' : '');
          const path = svg('path', { d, class: cls });
          if (guided) path.setAttribute('marker-end', 'url(#fc-arr-guide)');
          if (on || guided) gEdges.appendChild(path); else gEdges.insertBefore(path, gEdges.firstChild);
          edgeEls.push([e, path]);
          edgeElByEdge.set(e, path);

          // Compact choice label on normal non-bus choice edges (shown when zoomed in or selected)
          if (e.kind === 'choice' && !e.bus && isSeen.get(e.from) && e.points.length === 2) {
            const rawLbl = e.alts && e.alts.length > 1
              ? tr('Any of ' + e.alts.length + ' choices')
              : cleanGlyphs(this.word(e.text));
            const shortLbl = wrapFit(rawLbl, 168, fontEdge, 1)[0];
            if (shortLbl) {
              const mx = (a.x + z.x) / 2, my = (bottom(a) + top(z)) / 2;
              const tw = Math.min(180, (mctx ? ((mctx.font = fontEdge), mctx.measureText(shortLbl).width) : shortLbl.length * 6.5) + 12);
              const lg = svg('g', { class: 'fc-elbl', transform: 'translate(' + mx.toFixed(1) + ',' + my.toFixed(1) + ')' });
              lg.appendChild(svg('rect', { x: (-tw / 2).toFixed(1), y: -9, width: tw.toFixed(1), height: 18, rx: 4 }));
              lg.appendChild(svg('text', { x: 0, y: 3.5, 'text-anchor': 'middle' }, shortLbl));
              gEdgeLabels.appendChild(lg);
              edgeLabels.push([e, lg]);
            }
          }
        }

        const nodeEls = new Map();
        const isSide = index > 0;
        const boxFont = isSide ? fontSide : fontScene;
        for (const n of chart.nodes) {
          if (!vis.has(n.id)) continue;
          const seen = isSeen.get(n.id);
          const isFront = frontier.has(n.id);
          const cls = 'fc-n ' + n.kind + (seen ? ' seen' : named(n) ? ' open' : ' unseen')
            + ' z-' + n.zoneKey + (n.id === t.current ? ' cur' : '') + (onRoute.has(n.id) ? ' onroute' : '')
            + (isFront ? ' frontier' : '');
          const g = svg('g', { class: cls, transform: 'translate(' + (n.x - n.w / 2).toFixed(1) + ',' + top(n) + ')' });
          g.dataset.id = n.id;
          if (n.kind === 'gate') {
            g.appendChild(svg('rect', { class: 'box', x: 3, y: 3, width: 18, height: 18, transform: 'rotate(45 12 12)' }));
          } else {
            g.appendChild(svg('rect', { class: 'box', x: 0, y: 0, width: n.w, height: n.h, rx: 3 }));
            g.appendChild(svg('rect', { class: 'bar', x: 0, y: 0, width: 5, height: n.h, rx: 1.5 }));
            const hasMarkers = (n.opens && n.opens.length) || (n.opensNeed && n.opensNeed.length) || (n.guests && n.guests.length);
            const rightPad = hasMarkers ? 20 : 12;
            const leftPad = n.num ? 34 : 13;
            if (n.num) {
              g.appendChild(svg('text', { class: 'num', x: 13, y: n.h / 2 + 5 }, n.num));
            }
            if (named(n)) {
              const badge = n.extras ? extrasBadge(n.extras) : '';
              if (badge) {
                const line1 = wrapFit(nameOf(n), n.w - leftPad - rightPad, boxFont, 1)[0];
                g.appendChild(svg('text', { x: leftPad, y: 21 }, line1));
                g.appendChild(svg('text', { class: 'sub', x: leftPad, y: 39 }, wrapFit(badge, n.w - leftPad - 10, '11.5px ' + serifStack, 1)[0]));
              } else {
                const lines = wrapFit(nameOf(n), n.w - leftPad - rightPad, boxFont);
                const baseY = lines.length === 1 ? n.h / 2 + 5 : n.h / 2 - 4;
                lines.forEach((line, i) => g.appendChild(svg('text', { x: leftPad, y: baseY + i * 17 }, line)));
              }
            } else {
              g.appendChild(svg('text', { x: n.w / 2 + 2, y: n.h / 2 + 5, 'text-anchor': 'middle' }, '·  ·  ·'));
            }
            if (n.ends) {
              g.appendChild(svg('line', { class: 'endmark', x1: n.w / 2, y1: n.h, x2: n.w / 2, y2: n.h + 11 }));
              g.appendChild(svg('circle', { class: 'endmark', cx: n.w / 2, cy: n.h + 15, r: 3.8 }));
            }
            const opensDream = (n.opens && n.opens.length) || (n.opensNeed && n.opensNeed.length);
            const opensGuest = n.guests && n.guests.length;
            if (opensDream && (seen || prefs.hints)) {
              g.appendChild(svg('circle', { class: 'opensmark' + (seen ? '' : ' soft'), cx: n.w - 11, cy: 11, r: 4.2 }));
            }
            if (opensGuest && (seen || prefs.hints)) {
              const gy = opensDream ? 24 : 11;
              g.appendChild(svg('rect', { class: 'guestmark' + (seen ? '' : ' soft'), x: n.w - 14.2, y: gy - 3.2, width: 6.4, height: 6.4, transform: 'rotate(45 ' + (n.w - 11) + ' ' + gy + ')' }));
            }
          }
          if (n.id === t.current) g.appendChild(svg('rect', { class: 'ring', x: -6, y: -6, width: n.w + 12, height: n.h + 12, rx: 5 }));
          gNodes.appendChild(g);
          nodeEls.set(n.id, g);
        }
        world.appendChild(root);
        view.appendChild(world);
        body.appendChild(view);

        // Hover tooltip (full untruncated scene title when zoomed out; suppressed on touch/drag)
        const tip = el('div', 'fc-tip');
        view.appendChild(tip);
        let hoveredId = null;

        // pan and zoom
        const VW = this.SW, VH = index === 0 ? 698 : 750;
        view.style.height = VH + 'px';
        const CARD_W = 420;
        const fitZ = Math.min(VW / chart.width, VH / chart.height);
        const minZ = Math.min(fitZ, 1), maxZ = Math.max(document.documentElement.classList.contains('phone') ? 3.6 : 1.9, minZ);
        z = 0.92;
        // the card that is up was put up by the page as it opened (on where the story is), not by the
        // reader: Esc then leaves the page at once, as it does with no card, and does not close that first
        let ownCard = false;
        let zoomReadout = null;
        let drawMiniViewport = null;
        let syncBandPills = null;

        const apply = () => {
          const w = chart.width * z, hgt = chart.height * z;
          // Expand left pan slack when the card is open so leftmost School nodes are never trapped behind it
          const leftSlack = selected ? CARD_W + 44 : 120;
          const rightSlack = 120;
          if (w <= VW - (selected ? CARD_W + 24 : 0)) {
            tx = selected ? CARD_W + (VW - CARD_W - w) / 2 : (VW - w) / 2;
          } else {
            tx = Math.min(leftSlack, Math.max(VW - w - rightSlack, tx));
          }
          const vSlack = z > minZ * 1.15 ? 240 : 110;
          ty = hgt <= VH ? (VH - hgt) / 2 : Math.min(vSlack, Math.max(VH - hgt - vSlack, ty));
          world.style.transform = 'translate(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px) scale(' + z.toFixed(4) + ')';
          world.classList.toggle('zoom-in', z >= 1.15);
          if (zoomReadout) zoomReadout.textContent = Math.round(z * 100) + '%';
          if (drawMiniViewport) drawMiniViewport();
          if (syncBandPills) syncBandPills();
        };
        const clearCenterX = () => (selected ? CARD_W + (VW - CARD_W) / 2 : VW / 2);
        const centre = (n, zoom) => {
          if (zoom) z = Math.min(maxZ, Math.max(minZ, zoom));
          tx = clearCenterX() - n.x * z;
          ty = VH / 2 - (n.y + (n.h || 24) / 2) * z;
          apply();
        };
        const ensureVisible = (n) => {
          const sx = tx + n.x * z, sy = ty + (n.y + (n.h || 24) / 2) * z;
          const minX = selected ? CARD_W + 50 : 60, maxX = VW - 60, minY = 70, maxY = VH - 70;
          if (sx < minX || sx > maxX || sy < minY || sy > maxY) centre(n);
          else apply();
        };
        const fitRect = (x0, y0, x1, y1, maxScale = 1.15, minScale = 0) => {
          const padL = selected ? CARD_W + 40 : 60;
          const availW = Math.max(240, VW - padL - 60);
          const availH = VH - 110;
          z = Math.max(minZ, minScale, Math.min(maxScale, availW / Math.max(1, x1 - x0), availH / Math.max(1, y1 - y0)));
          tx = padL + availW / 2 - ((x0 + x1) / 2) * z;
          ty = VH / 2 - ((y0 + y1) / 2) * z;
          apply();
        };
        // bring everything that is drawn into view
        const fit = () => {
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          for (const id of vis) {
            const n = chart.byId.get(id);
            x0 = Math.min(x0, n.x - n.w / 2); x1 = Math.max(x1, n.x + n.w / 2);
            y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y + n.h + 24);
          }
          if (!Number.isFinite(x0)) { z = minZ; apply(); return; }
          fitRect(x0, y0, x1, y1, 1.05);
        };
        const zoomAt = (factor, px, py) => {
          const nz = Math.min(maxZ, Math.max(minZ, z * factor));
          tx = px - ((px - tx) / z) * nz;
          ty = py - ((py - ty) / z) * nz;
          z = nz;
          apply();
        };
        const local = (e) => {
          const r = view.getBoundingClientRect();
          return [(e.clientX - r.left) / this.scale, (e.clientY - r.top) / this.scale];
        };

        // ---- Top floating bar inside viewport: band quick-jumps (Day tab) + IME-safe search
        const topBar = el('div', 'fc-topbar');
        const bandBtns = [];
        if (chart.bands && chart.bands.length) {
          const bGroup = el('div', 'fc-bands-nav');
          bGroup.setAttribute('role', 'group');
          bGroup.setAttribute('aria-label', tr('Regions'));
          for (const b of chart.bands) {
            const bb = mkBtn('fc-band-pill z-' + b.key, b.label);
            bb.addEventListener('click', () => {
              // Frame the actual nodes inside this band (Morning and Night span the full chart width
              // as backgrounds, while their nodes occupy a focused center slice).
              let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
              for (const n of chart.nodes) {
                if (!vis.has(n.id)) continue;
                if (n.x >= b.x && n.x <= b.x + b.w && n.y >= b.y && n.y <= b.y + b.h) {
                  x0 = Math.min(x0, n.x - n.w / 2); x1 = Math.max(x1, n.x + n.w / 2);
                  y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y + n.h + 20);
                }
              }
              const floor = b.key === 'morning' ? 0.72 : b.key === 'night' ? 0.58 : 0.34;
              if (Number.isFinite(x0)) fitRect(x0 - 40, Math.min(b.y, y0 - 40), x1 + 40, y1 + 30, 1.0, floor);
              else fitRect(b.x, b.y, b.x + b.w, b.y + b.h, 1.0, floor);
              announce(tr(b.label));
            });
            bGroup.appendChild(bb);
            bandBtns.push([b, bb]);
          }
          topBar.appendChild(bGroup);
          syncBandPills = () => {
            const cx = (clearCenterX() - tx) / z, cy = (VH / 2 - ty) / z;
            for (const [b, bb] of bandBtns) {
              const inB = cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h;
              bb.classList.toggle('cur', inB);
            }
          };
        }

        // Compact search bar (IME-safe Enter per modern-web-guidance `ime-safe-enter-submit`)
        const searchForm = el('form', 'fc-search');
        searchForm.setAttribute('role', 'search');
        const searchId = 'fc-find-' + index;
        const searchLbl = el('label', 'sr-only', 'Find scene…');
        searchLbl.setAttribute('for', searchId);
        const searchIn = document.createElement('input');
        searchIn.id = searchId;
        searchIn.type = 'search';
        searchIn.className = 'fc-search-in';
        searchIn.placeholder = tr('Find scene…');
        searchIn.autocomplete = 'off';
        const searchCount = el('span', 'fc-search-count');
        const prevMatchBtn = mkBtn('fc-search-btn', '‹', { 'aria-label': tr('Previous match'), title: tr('Previous match') });
        const nextMatchBtn = mkBtn('fc-search-btn', '›', { 'aria-label': tr('Next match'), title: tr('Next match') });
        nextMatchBtn.type = 'submit';
        const clearSearchBtn = mkBtn('fc-search-btn clear', '×', { 'aria-label': tr('Clear search'), title: tr('Clear search') });
        prevMatchBtn.hidden = nextMatchBtn.hidden = clearSearchBtn.hidden = true;
        searchForm.append(searchLbl, searchIn, searchCount, prevMatchBtn, nextMatchBtn, clearSearchBtn);
        topBar.appendChild(searchForm);
        view.appendChild(topBar);

        let searchMatches = [];
        let searchIdx = -1;
        const applySearch = (jump) => {
          const q = searchIn.value.trim().toLowerCase();
          for (const [, g] of nodeEls) g.classList.remove('match');
          searchMatches = [];
          searchIdx = -1;
          clearSearchBtn.hidden = !q;
          if (!q) {
            searchCount.textContent = '';
            prevMatchBtn.hidden = nextMatchBtn.hidden = true;
            world.classList.remove('searching');
            return;
          }
          for (const n of chart.nodes) {
            if (!vis.has(n.id) || n.kind !== 'scene' || !named(n)) continue;
            const hay = (nameOf(n) + ' ' + tr(n.zone || '') + ' ' + (n.extras ? extrasBadge(n.extras) : '')).toLowerCase();
            if (hay.includes(q)) {
              searchMatches.push(n);
              nodeEls.get(n.id)?.classList.add('match');
            }
          }
          world.classList.toggle('searching', searchMatches.length > 0);
          prevMatchBtn.hidden = nextMatchBtn.hidden = searchMatches.length <= 1;
          if (!searchMatches.length) {
            searchCount.textContent = '0';
            if (jump) announce(tr('No matching scenes'));
            return;
          }
          if (jump) stepSearch(1);
          else searchCount.textContent = '0/' + searchMatches.length;
        };
        const stepSearch = (dir) => {
          if (!searchMatches.length) return;
          searchIdx = (searchIdx + dir + searchMatches.length) % searchMatches.length;
          const n = searchMatches[searchIdx];
          searchCount.textContent = (searchIdx + 1) + '/' + searchMatches.length;
          select(n.id, false);
          centre(n, Math.max(z, 0.95));
          announce((searchIdx + 1) + ' / ' + searchMatches.length + ': ' + nameOf(n));
        };
        searchIn.addEventListener('input', () => applySearch(false));
        // The box's own keys, handed to it by the page (`keys` below): a key is stopped at the window
        // before it reaches the box, so a listener on the box would never hear one. `e` is the key
        // as the browser gave it. True when the key was the box's.
        const searchKey = (e) => {
          if (e.key === 'Enter') {
            // Modern Web Guidance (ime-safe-enter-submit): block while IME is composing (including Safari keyCode 229)
            if (e.isComposing || e.keyCode === 229) return true;
            if (!searchMatches.length) applySearch(true);
            else stepSearch(e.shiftKey ? -1 : 1);
            return true;
          }
          if (e.key === 'Escape') {
            if (searchIn.value) { searchIn.value = ''; applySearch(false); }
            searchIn.blur();
            return true;
          }
          return false;
        };
        searchForm.addEventListener('submit', (e) => {
          e.preventDefault();
          if (!searchMatches.length) applySearch(true);
          else stepSearch(1);
        });
        prevMatchBtn.addEventListener('click', () => stepSearch(-1));
        clearSearchBtn.addEventListener('click', () => { searchIn.value = ''; applySearch(false); searchIn.focus(); });

        // ---- Interactive Minimap (Day tab)
        if (chart.bands && chart.bands.length) {
          const miniWrap = el('div', 'fc-mini-wrap');
          const MW = 176, MH = Math.round(MW * (chart.height / chart.width));
          const mini = document.createElement('canvas');
          mini.className = 'fc-mini';
          mini.width = MW * 2;
          mini.height = MH * 2;
          mini.style.width = MW + 'px';
          mini.style.height = MH + 'px';
          mini.setAttribute('aria-label', tr('Chart overview'));
          miniWrap.appendChild(mini);
          view.appendChild(miniWrap);

          const base = document.createElement('canvas');
          base.width = mini.width;
          base.height = mini.height;
          const bctx = base.getContext('2d');
          const mctx2 = mini.getContext('2d');
          const BAND_RGB = { morning: '199,154,60', school: '91,111,169', street: '93,148,120', mansion: '178,99,110', night: '111,90,157' };
          const sx = base.width / chart.width, sy = base.height / chart.height;
          const paintBase = () => {
            bctx.clearRect(0, 0, base.width, base.height);
            for (const b of chart.bands) {
              const rgb = BAND_RGB[b.key] || '138,138,150';
              bctx.fillStyle = 'rgba(' + rgb + ',.16)';
              bctx.strokeStyle = 'rgba(' + rgb + ',.42)';
              bctx.lineWidth = 1.5;
              bctx.fillRect(b.x * sx, b.y * sy, b.w * sx, b.h * sy);
              bctx.strokeRect(b.x * sx, b.y * sy, b.w * sx, b.h * sy);
            }
            for (const n of chart.nodes) {
              if (!vis.has(n.id) || n.kind !== 'scene') continue;
              const seen = isSeen.get(n.id);
              const isCur = n.id === t.current;
              const isGuide = onRoute.has(n.id);
              const isFr = unreadOn && frontier.has(n.id);
              bctx.fillStyle = isCur ? '#d68f1e' : isFr ? '#c9653b' : isGuide ? 'rgba(214,143,30,.85)' : seen ? 'rgba(46,53,83,.78)' : 'rgba(92,102,140,.28)';
              const rw = Math.max(3, n.w * sx), rh = Math.max(2.5, n.h * sy);
              bctx.fillRect((n.x - n.w / 2) * sx, n.y * sy, rw, rh);
            }
          };
          paintBase();
          drawMiniViewport = () => {
            mctx2.clearRect(0, 0, mini.width, mini.height);
            mctx2.drawImage(base, 0, 0);
            const vx0 = (-tx / z) * sx, vy0 = (-ty / z) * sy;
            const vw = (VW / z) * sx, vh = (VH / z) * sy;
            mctx2.fillStyle = 'rgba(46,53,83,.09)';
            mctx2.strokeStyle = 'rgba(46,53,83,.85)';
            mctx2.lineWidth = 2;
            mctx2.fillRect(vx0, vy0, vw, vh);
            mctx2.strokeRect(vx0, vy0, vw, vh);
          };
          let miniDrag = false;
          const jumpFromMini = (e) => {
            const r = mini.getBoundingClientRect();
            const wx = ((e.clientX - r.left) / r.width) * chart.width;
            const wy = ((e.clientY - r.top) / r.height) * chart.height;
            tx = clearCenterX() - wx * z;
            ty = VH / 2 - wy * z;
            apply();
          };
          mini.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            miniDrag = true;
            mini.setPointerCapture(e.pointerId);
            jumpFromMini(e);
          });
          mini.addEventListener('pointermove', (e) => { if (miniDrag) { e.stopPropagation(); jumpFromMini(e); } });
          const miniUp = (e) => { if (miniDrag) { e.stopPropagation(); miniDrag = false; } };
          mini.addEventListener('pointerup', miniUp);
          mini.addEventListener('pointercancel', miniUp);
          miniWrap.repaint = () => { paintBase(); drawMiniViewport(); };
          view._miniWrap = miniWrap;
        }

        // ---- directional route highlighting (upstream vs downstream, respecting $nextflow)
        const route = (id) => {
          world.classList.toggle('routing', !!id);
          for (const [e, lg] of edgeLabels) lg.classList.toggle('show', !!id && e.from === id);
          if (!id) {
            for (const [e, path] of edgeEls) {
              path.classList.remove('route-in', 'route-out');
              const guided = routeLinks.has(e.from + '>' + e.to);
              if (guided) path.setAttribute('marker-end', 'url(#fc-arr-guide)');
              else path.removeAttribute('marker-end');
            }
            for (const [, g] of nodeEls) g.classList.remove('dim');
            return;
          }
          const { before, after, beforeEdges, afterEdges } = reachableRoute(chart, id, vis);
          for (const [e, path] of edgeEls) {
            const isIn = beforeEdges.has(e);
            const isOut = afterEdges.has(e);
            path.classList.toggle('route-in', isIn && !isOut);
            path.classList.toggle('route-out', isOut);
            if (isOut) { path.setAttribute('marker-end', 'url(#fc-arr-out)'); gEdges.appendChild(path); }
            else if (isIn) { path.setAttribute('marker-end', 'url(#fc-arr-in)'); gEdges.appendChild(path); }
            else {
              const guided = routeLinks.has(e.from + '>' + e.to);
              if (guided) path.setAttribute('marker-end', 'url(#fc-arr-guide)');
              else path.removeAttribute('marker-end');
            }
          }
          for (const [nid, g] of nodeEls) g.classList.toggle('dim', !before.has(nid) && !after.has(nid));
        };

        select = (id, panTo = false) => {
          if (index === 0 && id) dayFocus = id;
          ownCard = false;
          if (selected && nodeEls.get(selected)) nodeEls.get(selected).classList.remove('sel');
          const wasOpen = !!selected;
          selected = id && nodeEls.has(id) ? id : null;
          if (selected) nodeEls.get(selected).classList.add('sel');
          renderCard();
          route(selected);
          if (selected) {
            const n = chart.byId.get(selected);
            if (panTo) centre(n);
            else ensureVisible(n);
          } else if (wasOpen) {
            apply();
          }
        };

        // ---- Hover tooltip & immediate-edge preview (pointer mouse/pen)
        const clearHover = () => {
          if (!hoveredId) return;
          hoveredId = null;
          tip.classList.remove('on');
          for (const [e, path] of edgeEls) {
            if (path.classList.contains('hov')) {
              path.classList.remove('hov');
              if (!selected && !routeLinks.has(e.from + '>' + e.to)) path.removeAttribute('marker-end');
            }
          }
        };
        const showHover = (g, ev) => {
          const id = g.dataset.id;
          const n = chart.byId.get(id);
          if (!n) return;
          if (hoveredId !== id) {
            clearHover();
            hoveredId = id;
            const seen = isSeen.get(id);
            const titleText = n.kind === 'gate' ? tr('A turn in the road') : named(n) ? nameOf(n) : tr('Not yet read.');
            const zoneText = n.kind === 'gate' ? '' : named(n) && n.zone ? tr(n.zone) : '';
            const extraText = named(n) && n.extras ? ' · ' + extrasBadge(n.extras) : '';
            tip.innerHTML = '';
            if (zoneText) {
              const tz = el('span', 'fc-tip-z z-' + n.zoneKey);
              tz.textContent = zoneText + extraText;
              tip.appendChild(tz);
            }
            const tn = el('span', 'fc-tip-n');
            tn.textContent = titleText;
            tip.appendChild(tn);
            tip.classList.add('on');
            if (!selected) {
              for (const [e, path] of edgeEls) {
                if (e.from === id || e.to === id) {
                  path.classList.add('hov');
                  path.setAttribute('marker-end', 'url(#fc-arr-hov)');
                }
              }
            }
          }
          const [lx, ly] = local(ev);
          const x = Math.min(VW - 290, Math.max(14, lx + 16));
          const y = ly > VH - 90 ? ly - 64 : ly + 18;
          tip.style.transform = 'translate(' + x.toFixed(0) + 'px,' + y.toFixed(0) + 'px)';
        };

        // One pointer drags the chart about, or chooses what it lets go on. Two fingers move it
        // with them and bring it closer or further as they part or meet.
        let drag = null, pinch = null;
        const down = new Map();
        const two = () => {
          const [a, b] = [...down.values()];
          return { d: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
        };
        view.addEventListener('pointerdown', (e) => {
          if (e.button !== 0) return;
          if (e.target.closest('.fc-topbar, .fc-mini-wrap, .fc-keybox')) return;
          clearHover();
          const [x, y] = local(e);
          down.set(e.pointerId, [x, y]);
          view.setPointerCapture(e.pointerId);
          if (down.size === 2) { pinch = two(); drag = null; view.classList.add('drag'); return; }
          if (down.size > 2) return;
          drag = { x, y, tx, ty, moved: false, target: e.target };
        });
        view.addEventListener('pointermove', (e) => {
          if (down.has(e.pointerId)) down.set(e.pointerId, local(e));
          if (pinch) {
            if (down.size < 2) return;
            const now = two();
            tx += now.x - pinch.x;
            ty += now.y - pinch.y;
            if (pinch.d > 8 && now.d > 8) zoomAt(now.d / pinch.d, now.x, now.y); else apply();
            pinch = now;
            return;
          }
          if (drag) {
            const [x, y] = local(e);
            if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 5) return;
            drag.moved = true;
            clearHover();
            view.classList.add('drag');
            tx = drag.tx + x - drag.x;
            ty = drag.ty + y - drag.y;
            apply();
            return;
          }
          if (e.pointerType !== 'touch') {
            const g = e.target.closest ? e.target.closest('.fc-n') : null;
            if (g) showHover(g, e);
            else clearHover();
          }
        });
        view.addEventListener('pointerleave', clearHover);
        const up = (e) => {
          down.delete(e.pointerId);
          if (pinch) {
            if (down.size >= 2) { pinch = two(); return; }
            pinch = null;
            const rest = [...down.values()][0];
            drag = rest ? { x: rest[0], y: rest[1], tx, ty, moved: true, target: view } : null;
            if (!rest) view.classList.remove('drag');
            return;
          }
          if (!drag) return;
          if (!drag.moved) {
            const g = drag.target.closest ? drag.target.closest('.fc-n') : null;
            select(g ? g.dataset.id : null, false);
          }
          drag = null;
          view.classList.remove('drag');
        };
        view.addEventListener('pointerup', up);
        view.addEventListener('pointercancel', up);
        view.addEventListener('wheel', (e) => {
          if (e.target.closest('.fc-card, .fc-keybox')) return;
          e.preventDefault();
          const [x, y] = local(e);
          zoomAt(Math.exp(-e.deltaY * 0.0016), x, y);
        }, { passive: false });

        // ---- Symbol Legend popover card (toggled by "Key")
        const keyBox = el('div', 'fc-keybox');
        keyBox.hidden = !showKey;
        const kbHead = el('div', 'fc-keybox-head');
        kbHead.appendChild(el('span', 'fc-sub', 'Key'));
        const kbClose = mkBtn('fc-card-close small', '×', { 'aria-label': tr('Close'), title: tr('Close') });
        kbHead.appendChild(kbClose);
        keyBox.appendChild(kbHead);
        const keyItems = [
          ['seen', 'Read scene'],
          ['unseen', 'Unread scene'],
          ...(index > 0 ? [['open', 'Open, not yet read']] : []),
          ...(index === 0 ? [
            ['gate', 'Turn in the road (flag check)'],
            ['ifedge', 'Branch by flags'],
            ['endmark', 'Day can end here'],
            ['dream', 'Opens a dream'],
            ['guest', 'Opens guest art'],
            ['amber', 'Where I am / Guide'],
            ['rin', 'Leads here'],
            ['rout', 'Leads on'],
          ] : []),
        ];
        const keyGrid = el('div', 'fc-keybox-grid');
        for (const [kind, label] of keyItems) {
          const item = el('div', 'fc-key-item');
          item.appendChild(el('span', 'fc-sym ' + kind));
          item.appendChild(el('span', null, label));
          keyGrid.appendChild(item);
        }
        keyBox.appendChild(keyGrid);
        body.appendChild(keyBox);

        // ---- Bottom accessible toolbar (role="toolbar", focusgroup="toolbar wrap")
        const toolbar = el('div', 'fc-toolbar');
        toolbar.setAttribute('role', 'toolbar');
        toolbar.setAttribute('aria-label', tr('Flowchart controls'));
        toolbar.setAttribute('aria-controls', 'fc-view');
        toolbar.setAttribute('focusgroup', 'toolbar wrap');

        const grpLeft = el('div', 'fc-tb-group');
        grpLeft.setAttribute('role', 'group');
        grpLeft.setAttribute('aria-label', tr('View'));
        const here = chart.byId.get(t.current);
        if (here && vis.has(here.id)) {
          const bHere = mkBtn('fc-tool', 'Where I am');
          bHere.addEventListener('click', () => { select(here.id, false); centre(here, Math.max(z, 0.92)); });
          grpLeft.appendChild(bHere);
        }
        const bFit = mkBtn('fc-tool', 'Fit');
        bFit.addEventListener('click', () => { fit(); announce(tr('Fit')); });
        grpLeft.appendChild(bFit);

        const bZoomOut = mkBtn('fc-tool icon', '−', { 'aria-label': tr('Zoom out'), title: tr('Zoom out') });
        bZoomOut.addEventListener('click', () => zoomAt(1 / 1.25, clearCenterX(), VH / 2));
        zoomReadout = el('span', 'fc-zoom-pct');
        const bZoomIn = mkBtn('fc-tool icon', '+', { 'aria-label': tr('Zoom in'), title: tr('Zoom in') });
        bZoomIn.addEventListener('click', () => zoomAt(1.25, clearCenterX(), VH / 2));
        grpLeft.append(bZoomOut, zoomReadout, bZoomIn);

        let unreadIdx = -1;
        let bUnread = null;
        let bUnreadNext = null;
        if (t.fog) {
          const unreadLabel = frontierList.length ? tr('Unread') + ' (' + frontierList.length + ')' : tr('Unread');
          bUnread = mkBtn('fc-tool fc-switch', undefined, {
            'aria-pressed': unreadOn ? 'true' : 'false',
            title: tr('Show or jump to unread scenes just ahead'),
          });
          bUnread.textContent = unreadLabel;
          world.classList.toggle('show-unread', unreadOn);
          const stepUnread = () => {
            if (!frontierList.length) {
              this.toast('All reached scenes have been read.');
              return;
            }
            if (!unreadOn) {
              unreadOn = true;
              bUnread.setAttribute('aria-pressed', 'true');
              world.classList.add('show-unread');
              if (bUnreadNext) bUnreadNext.hidden = frontierList.length <= 1;
              if (view._miniWrap) view._miniWrap.repaint();
            }
            unreadIdx = (unreadIdx + 1) % frontierList.length;
            const targetNode = frontierList[unreadIdx];
            select(targetNode.id, false);
            centre(targetNode, Math.max(z, 0.92));
            announce((unreadIdx + 1) + ' / ' + frontierList.length);
          };
          bUnread.addEventListener('click', () => {
            if (!frontierList.length) {
              this.toast('All reached scenes have been read.');
              return;
            }
            unreadOn = !unreadOn;
            bUnread.setAttribute('aria-pressed', unreadOn ? 'true' : 'false');
            world.classList.toggle('show-unread', unreadOn);
            if (bUnreadNext) bUnreadNext.hidden = !unreadOn || frontierList.length <= 1;
            if (view._miniWrap) view._miniWrap.repaint();
            if (unreadOn) {
              unreadIdx = 0;
              const targetNode = frontierList[0];
              select(targetNode.id, false);
              centre(targetNode, Math.max(z, 0.92));
              announce('1 / ' + frontierList.length);
            }
          });
          grpLeft.appendChild(bUnread);
          bUnreadNext = mkBtn('fc-tool icon', '›', { 'aria-label': tr('Next unread'), title: tr('Next unread') });
          bUnreadNext.hidden = !unreadOn || frontierList.length <= 1;
          bUnreadNext.addEventListener('click', stepUnread);
          grpLeft.appendChild(bUnreadNext);
          bUnread._step = stepUnread;
        }
        toolbar.appendChild(grpLeft);

        const grpRight = el('div', 'fc-tb-group');
        grpRight.setAttribute('role', 'group');
        grpRight.setAttribute('aria-label', tr('Options'));
        if (t.fog) {
          const bAll = mkBtn('fc-tool fc-switch', 'Everything', {
            'aria-pressed': prefs.all ? 'true' : 'false',
            title: tr('Draw the whole chart, or only what has been reached'),
          });
          bAll.addEventListener('click', () => {
            prefs.all = !prefs.all;
            if (opts.savePrefs) opts.savePrefs();
            // Preserve exact viewport (tx, ty, z) and selection when toggling Everything!
            show(index, selected, { tx, ty, z });
          });
          grpRight.appendChild(bAll);

          const bHints = mkBtn('fc-tool fc-switch', 'Hints', {
            'aria-pressed': prefs.hints ? 'true' : 'false',
            title: tr('Say in plain words what each branch needs, and how to reach scenes not yet read'),
          });
          bHints.addEventListener('click', () => {
            prefs.hints = !prefs.hints;
            bHints.setAttribute('aria-pressed', prefs.hints ? 'true' : 'false');
            if (opts.savePrefs) opts.savePrefs();
            // Toggle Hints WITHOUT rebuilding the SVG or losing pan/zoom!
            for (const [nid, g] of nodeEls) {
              const n = chart.byId.get(nid);
              if (n.kind !== 'scene' || isSeen.get(nid)) continue;
              const opensDream = (n.opens && n.opens.length) || (n.opensNeed && n.opensNeed.length);
              const opensGuest = n.guests && n.guests.length;
              g.querySelectorAll('.opensmark.soft, .guestmark.soft').forEach((m) => m.remove());
              if (prefs.hints) {
                if (opensDream) g.appendChild(svg('circle', { class: 'opensmark soft', cx: n.w - 11, cy: 11, r: 4.2 }));
                if (opensGuest) {
                  const gy = opensDream ? 24 : 11;
                  g.appendChild(svg('rect', { class: 'guestmark soft', x: n.w - 14.2, y: gy - 3.2, width: 6.4, height: 6.4, transform: 'rotate(45 ' + (n.w - 11) + ' ' + gy + ')' }));
                }
              }
            }
            renderCard();
          });
          grpRight.appendChild(bHints);
        }
        const sep = el('span', 'fc-tb-sep');
        sep.setAttribute('role', 'separator');
        sep.setAttribute('aria-orientation', 'vertical');
        if (t.fog) grpRight.appendChild(sep);
        const bKey = mkBtn('fc-tool fc-switch', 'Key', {
          'aria-pressed': showKey ? 'true' : 'false',
          title: tr('Show or hide the chart key'),
        });
        const setKeyOpen = (on) => {
          showKey = on;
          keyBox.hidden = !on;
          bKey.setAttribute('aria-pressed', on ? 'true' : 'false');
          view.classList.toggle('key-open', on);
        };
        view.classList.toggle('key-open', showKey);
        bKey.addEventListener('click', () => setKeyOpen(!showKey));
        kbClose.addEventListener('click', () => setKeyOpen(false));
        grpRight.appendChild(bKey);
        toolbar.appendChild(grpRight);
        body.appendChild(toolbar);
        const toolbarKey = wireToolbar(toolbar);
        // A button of the bar that the mouse or a finger chose does not keep the focus: with it there,
        // Left and Right would go to the bar and no longer move the chart. (A click made from the
        // keyboard has no count of clicks, and leaves the focus where it is.)
        toolbar.addEventListener('click', (e) => {
          const b = e.detail > 0 && e.target.closest ? e.target.closest('button') : null;
          if (b) b.blur();
        });

        ctl.items.push(backBtn);
        // `native` is the key as the browser gave it (`e` may be one the reader has set to stand for another)
        keys = (e, native) => {
          const active = document.activeElement;
          const inInput = active && active.tagName === 'INPUT';
          const inToolbar = active && active.closest && !!active.closest('[role="toolbar"]');
          const inTabs = active && active.closest && !!active.closest('[role="tablist"]');
          if (inInput) return active === searchIn && searchKey(native || e) ? true : 'pass';
          if (e.key === 'Escape') {
            if (showKey) { setKeyOpen(false); return true; }
            if (selected && !ownCard) { select(null); return true; }
            return false;
          }
          if (e.key === 'Tab') return 'pass';
          // On a tab, Left and Right show the chart beside it, and Home and End the first and the
          // last. (The Tab key itself, which once went from chart to chart, now goes from one part
          // of the page to the next, as it does everywhere else.)
          if (inTabs && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End')) {
            const n = tabs.length;
            const k = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (index + (e.key === 'ArrowRight' ? 1 : n - 1)) % n;
            if (k !== index) show(k);
            tabButtons[k].focus();
            return true;
          }
          // in the bar, Left, Right, Home and End go from one button to another: by the browser's own
          // doing where it has that, and by the bar's otherwise
          if (inToolbar && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End')) {
            return toolbarKey ? toolbarKey(e.key) || 'pass' : 'pass';
          }
          if (active && active.tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return 'pass';
          const step = 110;
          switch (e.key) {
            case 'ArrowLeft': tx += step; break;
            case 'ArrowRight': tx -= step; break;
            case 'ArrowUp': ty += step; break;
            case 'ArrowDown': ty -= step; break;
            case '+': case '=': zoomAt(1.2, clearCenterX(), VH / 2); return true;
            case '-': case '_': zoomAt(1 / 1.2, clearCenterX(), VH / 2); return true;
            case '0': fit(); return true;
            case '/': searchIn.focus(); searchIn.select(); return true;
            case 'h': case 'H': if (here && vis.has(here.id)) { select(here.id, false); centre(here, Math.max(z, 0.92)); return true; } return false;
            case 'u': case 'U': if (bUnread && bUnread._step) { bUnread._step(); return true; } return false;
            default: return false;
          }
          apply();
          return true;
        };

        if (keepView) {
          z = Math.min(maxZ, Math.max(minZ, keepView.z));
          tx = keepView.tx;
          ty = keepView.ty;
          if (focus && nodeEls.has(focus)) {
            selected = focus;
            nodeEls.get(selected).classList.add('sel');
            renderCard();
            route(selected);
          }
          apply();
        } else {
          const target = focus && nodeEls.has(focus) ? chart.byId.get(focus) : here && vis.has(here.id) ? here : null;
          if (target) {
            select(target.id, false);
            centre(target, Math.max(minZ, 0.92));
            ownCard = !(focus && nodeEls.has(focus));
          } else {
            fit();
          }
        }
      };

      ctl.onKey = (e, native) => (keys ? keys(e, native) : false);
      ctl.ready = () => {
        const rs = opts.restore;
        if (rs && tabs[rs.tab]) show(rs.tab, rs.selected, { tx: rs.tx, ty: rs.ty, z: rs.z });
        else show(0);
      };
    });
  }

  // ---------------------------------------------------------------- opening page
  // tabs: [{ plate, build(panel) }]; the last tab's page starts the game.
  showHome({ art, brand, title, sub, line, foot, tabs, onStart, open = -1 }) {
    const home = this.home;
    this.homeOpen = true;
    this.syncModal();
    home.innerHTML = '';
    if (art) home.style.backgroundImage = 'url("' + art + '")'; else home.classList.add('fallback');
    home.appendChild(el('div', 'hm-brand', brand));
    const strip = el('div', 'hm-strip' + (tabs.length > 4 ? ' tight' : ''));     // a fifth plate: each a little narrower
    home.appendChild(strip);
    home.appendChild(el('div', 'hm-rule'));
    const intro = el('div', 'hm-intro');
    intro.appendChild(el('h1', null, title));
    intro.appendChild(el('div', 'sub', sub));
    intro.appendChild(el('div', 'bleed'));
    intro.appendChild(el('p', null, line));
    home.appendChild(intro);
    const panel = el('div', 'hm-panel paper');
    home.appendChild(panel);
    this.homeStatus = el('div', 'hm-status');
    home.appendChild(this.homeStatus);
    home.appendChild(el('div', 'hm-foot', foot));
    // Upright, a page fills the screen and the plates are not beside it: this takes the reader back to them.
    const back = el('button', 'back hm-back', 'Back');
    home.appendChild(back);

    const plates = [];
    let tab = -1;
    const choose = (i) => {
      tab = i;
      plates.forEach((p, k) => p.classList.toggle('on', k === i));
      home.classList.toggle('tabbed', i >= 0);
      panel.inert = i < 0;
      if (i >= 0) {
        panel.innerHTML = '';
        panel.className = 'hm-panel paper';      // a tab may add a class of its own (Play's hm-play)
        panel.scrollTop = 0;
        tabs[i].build(panel);
      }
    };
    this.homeRefresh = () => { if (tab >= 0) choose(tab); };
    tabs.forEach((t, i) => {
      const p = el('button', 'hm-plate', t.plate);
      p.addEventListener('click', () => choose(tab === i ? -1 : i));
      plates.push(p);
      strip.appendChild(p);
    });
    back.addEventListener('click', () => choose(-1));
    home.addEventListener('click', (e) => { if (e.target === home || e.target === intro) choose(-1); });
    if (open >= 0 && open < tabs.length) choose(open);
    // The first page (About) stands ready in the closed panel: it is what a search engine, which
    // chooses no plate, can read of the site.
    else { tabs[0].build(panel); panel.inert = true; }
    this.fit();
    this.homeKey = (e) => {
      if (e.target && e.target.tagName === 'INPUT') return false;
      const n = tabs.length;
      if (e.key === 'ArrowRight' || e.key === 'Tab') choose(tab < 0 ? 0 : (tab + 1) % n);
      else if (e.key === 'ArrowLeft') choose(tab < 0 ? n - 1 : (tab + n - 1) % n);
      else if (e.key === 'Escape') choose(-1);
      else if ((e.key === 'Enter' || e.key === ' ') && tab === n - 1) onStart();
      else if (e.key === 'ArrowDown') panel.scrollBy({ top: 90 });
      else if (e.key === 'ArrowUp') panel.scrollBy({ top: -90 });
      else return false;
      return true;
    };
  }
  setHomeStatus(text) { if (this.homeStatus) this.homeStatus.textContent = tr(text); }
  closeHome() {
    if (!this.home.isConnected) return;
    this.home.classList.add('leaving');
    this.homeOpen = false;
    this.syncModal();
    this.fit();          // the stage is the picture's shape again
    setTimeout(() => { this.home.remove(); }, 750);
  }
}

// small builders for the opening page's panels
export const h = {
  head: (panel, text) => panel.appendChild(el('h2', null, text)),
  p: (panel, text, cls) => panel.appendChild(el('p', cls || null, text)),
  // the Controls page: [[what the mouse or a finger does, the keys' names, what it does]], a rule
  // between rows. The first two come already translated (a key's name is what is printed on it).
  controls: (panel, rows) => {
    const g = el('div', 'hm-rows hm-controls');
    for (const [how, keys, what] of rows) {
      const k = el('div', 'k');
      if (how) k.appendChild(el('span', 'hm-how')).textContent = how;
      for (const name of keys) k.appendChild(el('kbd')).textContent = name;
      if (!how && !keys.length) k.textContent = '—';
      g.appendChild(k);
      g.appendChild(el('div', 'v', what));
    }
    panel.appendChild(g);
  },
  // what is new, a line each: [[name, what it is]], set two to a row where they fit
  features: (panel, items) => {
    const g = el('div', 'hm-features');
    for (const [name, line] of items) {
      const d = el('div');
      d.appendChild(el('b', null, name));
      d.appendChild(el('span', null, line));
      g.appendChild(d);
    }
    panel.appendChild(g);
  },
  facts: (panel, facts, cls) => {
    const g = el('div', 'hm-facts' + (cls ? ' ' + cls : ''));
    for (const [big, small] of facts) { const d = el('div'); d.appendChild(el('b', null, big)); d.appendChild(document.createTextNode(tr(small))); g.appendChild(d); }
    panel.appendChild(g);
  },
  actions: (panel, actions) => {
    const g = el('div', 'hm-actions');
    for (const [label, fn, cls] of actions) { const b = el('button', 'hm-link' + (cls ? ' ' + cls : ''), label); b.addEventListener('click', fn); g.appendChild(b); }
    panel.appendChild(g);
  },
  // files to fetch: [[what it is for, the file's name, its address]]
  downloads: (panel, files) => {
    const g = el('div', 'hm-rows hm-files');
    for (const [k, name, href] of files) {
      g.appendChild(el('div', 'k', k));
      const a = document.createElement('a');
      a.className = 'hm-link';
      a.textContent = name;
      a.href = href;
      a.rel = 'noopener';
      g.appendChild(el('div', 'v')).appendChild(a);
    }
    panel.appendChild(g);
  },
  // a link that leaves the page
  link: (panel, lead, text, href) => {
    const p = el('p');
    if (lead) p.appendChild(document.createTextNode(tr(lead) + ' '));
    const a = el('a', 'hm-link', text);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    p.appendChild(a);
    panel.appendChild(p);
  },
  // one of a few: [[label, value]], the current value, and what to do when another is taken
  // its name over a row of the choices, joined, the one taken filled in (the Play page's switches)
  choice: (panel, label, options, current, fn) => {
    const g = el('div', 'hm-choice' + (label === 'Language' ? ' languages' : label === 'Aspect ratio' ? ' aspect' : ''));
    g.appendChild(el('span', 'k', label));
    const row = g.appendChild(el('div', 'hm-seg'));
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', tr(label));
    for (const [text, value] of options) {
      const b = el('button', value === current ? 'on' : null, text);
      b.setAttribute('aria-pressed', String(value === current));
      if (value !== current) b.addEventListener('click', (e) => { e.stopPropagation(); fn(value); });
      row.appendChild(b);
    }
    panel.appendChild(g);
  },
  press: (panel, label, enabled, fn) => {
    const b = el('button', 'hm-press', label);
    b.disabled = !enabled;
    if (enabled) b.addEventListener('click', fn);
    panel.appendChild(b);
    return b;
  },
  // The Play page's space under its switches, down to the panel's foot, with "press any button" in
  // the middle: a click anywhere in it starts the game. Nothing above it does, so a click that
  // misses a switch is not taken for one.
  startArea: (panel, label, enabled, fn) => {
    const area = el('div', 'hm-start' + (enabled ? ' go' : ''));
    const b = h.press(area, label, enabled, fn);
    if (enabled) area.addEventListener('click', (e) => { if (e.target === area) fn(); });
    panel.appendChild(area);
    return b;
  },
};
