// The title follows the script's permanent milestones. Only read the actual
// counters, so the optional menu unlocks cannot advance the time of day.
export function titleSky(engine) {
  const has = name => engine.nums[engine.numalias.get(name)] > 0;
  let stars = 0;
  let opened = has('yume_on');
  for (let i = 0; i < 10; i++) {
    const id = 'yume' + String(i + 1).padStart(2, '0');
    if (has(id)) opened = true;
    if (has('fin_' + id)) stars |= 1 << i;
  }
  const phase = has('finish_yume') || (has('finish_ep') && stars === 1023) ? 'dawn'
    : has('finish_ep') ? 'night'
    : opened || stars ? 'twilight'
    : has('twilight_aday') ? 'rose' : 'sunset';
  return { phase, stars };
}

// Sky overhead, middle distance, horizon, cloud light, hillside and foreground.
const tones = {
  rose:     [[127, 75,115], [224,117,121], [255,188,110], [133, 99, 69], [149, 68, 69], [ 54, 30, 56]],
  twilight: [[ 33, 34, 86], [ 94, 76,145], [253,151,118], [ 78, 53, 68], [ 85, 53, 98], [ 24, 18, 53]],
  night:    [[  7, 13, 47], [ 23, 44,101], [104,140,191], [ 30, 42, 74], [ 36, 47, 84], [  9, 12, 35]],
  dawn:     [[ 55, 83,144], [155,166,206], [255,215,156], [106, 89, 68], [121, 82,100], [ 43, 35, 72]],
};
const clamp = v => Math.max(0, Math.min(1, v));
const mix = (a, b, t) => a + (b - a) * t;

// Work on the original 640 x 480 painting once, before the sides are widened.
// The white outlines, lettering and the dark ridge are in the same image as
// the clouds. Use the blue highlights to keep the lettering luminous.
export function tintTitle(canvas, phase) {
  if (!tones[phase]) return;
  const [top, mid, horizon, cloud, hill, ground] = tones[phase];
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const image = ctx.getImageData(0, 0, width, height);
  const p = image.data;
  for (let y = 0; y < height; y++) {
    const h = y / height;
    const sky = top.map((v, c) => mix(mix(v, mid[c], clamp(h / .45)), horizon[c], clamp((h - .45) / .37)));
    const field = hill.map((v, c) => mix(v, ground[c], clamp((h - .75) / .25)));
    const base = 147 + Math.min(54, h * 120);
    for (let i = y * width * 4, end = i + width * 4; i < end; i += 4) {
      const r = p[i], g = p[i + 1], b = p[i + 2];
      const light = (g - base) / 78;
      const halo = clamp((b - 168) / 80);
      const land = clamp((h - .69) * 32) * clamp((166 - g) / 32);
      const shadow = clamp((r - 47) / 148);
      const grain = (g - 105) * .42 + (r - 201) * .18;
      for (let c = 0; c < 3; c++) {
        const air = sky[c] + light * cloud[c];
        const surface = mix(air, field[c] + grain, land);
        const dark = ground[c] * .64;
        p[i + c] = mix(mix(dark, surface, shadow), 255 - c * 3, halo);
      }
    }
  }
  ctx.putImageData(image, 0, 0);
}

// Positions are percentages, outside the emblem at both aspect ratios.
const dreamStars = [[12,28], [83,42], [20,18], [91,31], [8,48],
  [77,23], [17,55], [94,51], [5,16], [72,12]];

export function decorateTitle(layer, { phase, stars }) {
  if (phase === 'sunset') return;
  const sky = document.createElement('div');
  sky.className = 'gt-sky ' + phase;
  sky.setAttribute('aria-hidden', 'true');
  const point = (className, x, y, size, delay) => {
    const dot = document.createElement('i');
    dot.className = className;
    dot.style.cssText = 'left:' + x + '%;top:' + y + '%;width:' + size + 'px;height:' + size + 'px;animation-delay:-' + delay + 's';
    sky.append(dot);
  };
  // Repeatable positions keep the sky still when returning from Settings.
  let seed = 718;
  const random = () => {
    seed = Math.imul(seed, 1664525) + 1013904223 >>> 0;
    return seed / 4294967296;
  };
  if (phase !== 'rose') {
    const count = phase === 'night' ? 140 : phase === 'twilight' ? 75 : 25;
    for (let i = 0; i < count; i++) {
      const x = 2 + random() * 96, y = 8 + random() * 50;
      if (x > 26 && x < 74 || Math.hypot(x - 86, y - 19) < 7) continue;
      point('gt-pin', x, y, 1 + random() * 2, 0);
    }
    if (phase !== 'dawn') point('gt-moon', 86, 19, phase === 'night' ? 72 : 61, 0);
  }
  dreamStars.forEach(([x, y], i) => {
    if (stars & (1 << i)) point('gt-star', x, y, 5, i * 1.73);
  });
  for (let i = 0; i < 18; i++) {
    const x = 2 + random() * 96;
    if (x < 39 || x > 61) point('gt-light', x, 66 + random() * 17, 3 + random() * 4, i * 1.35);
  }
  layer.append(sky);
}
