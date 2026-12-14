// The story's flowchart, read out of the script itself.
//
// The script's flow section is a list of blocks: "*f<N>" plays one scene
// ("gosub *s<N>") and then leaves by a choice (select), by flags
// ("if ... goto *f<M>") or straight on ("goto *f<M>"); "goto *endofplay" ends
// the day. parseFlow() turns that into a graph and layoutFlow() places it in
// layers, top to bottom. No DOM here, so it can be tested under Node.

const ROOT = 'f500';

// The English and Portuguese scripts use the game font's private glyphs: "|" for an ellipsis and
// "^" for a space (text.js). Replace them everywhere the flowchart shows script text.
export function cleanGlyphs(s) {
  return String(s || '').replace(/\|/g, '…').replace(/\^/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

export function evalCond(terms, not, getVar) {
  const ok = terms.every((t) => {
    const v = getVar(t.name) | 0;
    return t.op === '>=' ? v >= t.n : t.op === '<=' ? v <= t.n : t.op === '>' ? v > t.n : t.op === '<' ? v < t.n
      : t.op === '!=' || t.op === '<>' ? v !== t.n : v === t.n;
  });
  return not ? !ok : ok;
}

export function parseFlow(src) {
  const lines = src.split('\n');
  const labelLine = new Map();
  lines.forEach((l, i) => {
    const m = /^[ \t]*\*([A-Za-z0-9_]+)/.exec(l);
    if (m && !labelLine.has(m[1].toLowerCase())) labelLine.set(m[1].toLowerCase(), i);
  });
  const sorted = [...labelLine.values()].sort((a, b) => a - b);
  const nextLabel = (i) => {
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] <= i) lo = mid + 1; else hi = mid; }
    return lo < sorted.length ? sorted[lo] : lines.length;
  };

  // each scene names itself in the question it asks before a re-read: This scene is "Place - Title."
  const titles = new Map();
  for (const [k, i] of labelLine) {
    if (!/^s\d+$/.test(k)) continue;
    for (let li = i + 1; li < i + 12 && li < lines.length; li++) {
      if (/^[ \t]*\*/.test(lines[li])) break;
      const m = /This scene is\s*["“](.*)$/.exec(lines[li]);
      if (m) { titles.set(k, cleanGlyphs(m[1].replace(/["”]\s*$/, '').replace(/\.$/, ''))); break; }
    }
  }

  // dreams unlocked globally by a point threshold (e.g. "if %gojitsudan_point>=2 mov %yume02,1")
  const dreamConds = new Map();
  for (const l of lines) {
    const m = /^[ \t]*if\s+%([a-z_0-9]+)\s*(>=|>)\s*(\d+)\s+mov\s+%(yume\d\d)\s*,\s*1\b/i.exec(l);
    if (m) {
      const need = m[2] === '>' ? parseInt(m[3], 10) + 1 : parseInt(m[3], 10);
      dreamConds.set(m[4].toLowerCase(), { var: m[1].toLowerCase(), need });
    }
  }

  // blocks that leave by "goto $nextflow" go wherever an earlier block said
  const dynamic = new Set();
  const dynPair = {};
  for (const l of lines) {
    const m = /^[ \t]*mov\s+\$nextflow\s*,\s*"\*(f\d+)"/i.exec(l);
    if (m) dynamic.add(m[1].toLowerCase());
  }

  const nodes = new Map();
  let dynNode = null;
  const specialVars = {};
  for (const [k, i] of labelLine) {
    if (!/^f\d+$/.test(k)) continue;
    const end = nextLabel(i);
    const node = {
      id: k, scene: null, outs: [], ends: false, opens: [], opensNeed: [], guests: [],
      sets: [], setWeights: {}, quiz: false, dynTo: null, isDyn: false, prog: [],
    };
    let conditional = false;
    // the same block as a little program, in order, for following a day through it (simulateDay)
    const effectsOf = (text) => {
      const list = [];
      for (const mm of text.matchAll(/\b(inc|add|mov)\s+%([a-z_0-9]+)(?:\s*,\s*(-?\d+))?/gi)) {
        const kind = mm[1].toLowerCase(), name = mm[2].toLowerCase();
        if (kind === 'mov' && mm[3] === undefined) continue;
        list.push(kind === 'mov' ? { name, set: parseInt(mm[3], 10) } : { name, add: kind === 'inc' ? 1 : parseInt(mm[3] || '1', 10) });
      }
      return list;
    };
    // collect executable lines of the block with their raw line numbers so "if ... skip N" works accurately
    const rawProgLines = [];
    for (let li = i + 1; li < end; li++) {
      let st = lines[li].trim();
      if (!st || st[0] === ';') continue;
      rawProgLines.push([li, st]);
    }
    for (let idx = 0; idx < rawProgLines.length; idx++) {
      let [li, st] = rawProgLines[idx];
      let mm;
      if (/^gosub\s+\*quiz\b/i.test(st)) { node.quiz = true; node.prog.push({ op: 'quiz', line: li }); continue; }
      if ((mm = /^mov\s+\$nextflow\s*,\s*"\*(f\d+)"/i.exec(st))) {
        node.dynTo = mm[1].toLowerCase();
        dynPair[k] = node.dynTo;
        node.prog.push({ op: 'next', to: node.dynTo, line: li });
        continue;
      }
      if ((mm = /^(if|notif)\s+(.*?)\s+skip\s+(\d+)\s*$/i.exec(st))) {
        node.prog.push({ op: 'skip', not: mm[1].toLowerCase() === 'notif', terms: parseCond(mm[2]), targetLine: li + parseInt(mm[3], 10), line: li });
        continue;
      }
      if (/^(select|selgosub)\b/i.test(st)) {
        while (/,\s*$/.test(st) && idx + 1 < rawProgLines.length) { idx++; st += ' ' + rawProgLines[idx][1]; }
        const options = [];
        for (const o of st.matchAll(/[`"]([^`"]*)[`"]\s*,\s*\*(\w+)/g)) options.push({ text: o[1].trim(), to: o[2].toLowerCase() });
        node.prog.push({ op: 'select', options, line: li });
        continue;
      }
      if ((mm = /^(if|notif)\s+(.*?)\s+goto\s+\*(\w+)\s*$/i.exec(st))) { node.prog.push({ op: 'if', not: mm[1].toLowerCase() === 'notif', terms: parseCond(mm[2]), to: mm[3].toLowerCase(), line: li }); continue; }
      if ((mm = /^goto\s+\*(\w+)/i.exec(st))) { node.prog.push({ op: 'goto', to: mm[1].toLowerCase(), line: li }); break; }
      if (/^goto\s+\$nextflow/i.test(st)) { node.isDyn = true; dynNode = k; node.prog.push({ op: 'dyn', line: li }); break; }
      if ((mm = /^(if|notif)\s+(.*?)\s+((?:inc|add|mov)\s+%.*)$/i.exec(st))) { node.prog.push({ op: 'effect', not: mm[1].toLowerCase() === 'notif', terms: parseCond(mm[2]), list: effectsOf(mm[3]), line: li }); continue; }
      if (/^(inc|add|mov)\s+%/i.test(st)) node.prog.push({ op: 'effect', terms: [], list: effectsOf(st), line: li });
    }

    scan:
    for (let li = i + 1; li < end; li++) {
      const s = lines[li].trim();
      if (!s || s[0] === ';') continue;
      let m;
      if ((m = /^gosub\s+\*(s\d+)\b/i.exec(s))) { if (!node.scene) node.scene = m[1].toLowerCase(); continue; }
      if ((m = /^(?:mov|inc)\s+%(yume\d\d)\b/i.exec(s))) {
        const y = m[1].toLowerCase();
        if (!node.opens.includes(y)) node.opens.push(y);
        continue;
      }
      if ((m = /^(?:mov|inc)\s+%(guest_image[a-z0-9_]*)\b/i.exec(s))) {
        const g = m[1].toLowerCase();
        if (!node.guests.includes(g)) node.guests.push(g);
        continue;
      }
      // flags and counts this block raises ("inc %flgA", "notif %pointflg9>=1 inc %ren_point:inc %pointflg9", "add %ren_point,2")
      for (const mm of s.matchAll(/\b(inc|add)\s+%([a-z_0-9]+)(?:\s*,\s*(-?\d+))?/gi)) {
        const v = mm[2].toLowerCase();
        if (/^(pointflg|guest_|type_|buttonno)/.test(v)) continue;
        const delta = mm[1].toLowerCase() === 'inc' ? 1 : parseInt(mm[3] || '1', 10);
        if (!node.sets.includes(v)) node.sets.push(v);
        node.setWeights[v] = (node.setWeights[v] || 0) + delta;
      }
      if (/^(inc|add|notif)\b/i.test(s)) continue;
      if (/^(select|selgosub)\b/i.test(s)) {
        let buf = s;
        while (/,\s*$/.test(buf) && li + 1 < end) { li++; buf += ' ' + lines[li].trim(); }
        const re = /[`"]([^`"]*)[`"]\s*,\s*\*(\w+)/g;
        let mm;
        while ((mm = re.exec(buf))) {
          const text = cleanGlyphs(mm[1].trim().replace(/^\d+\.\s*/, ''));
          node.outs.push({ kind: 'choice', text, to: mm[2].toLowerCase() });
        }
        break scan;
      }
      if ((m = /^if\s+(.*?)\s+goto\s+\*(\w+)\s*$/i.exec(s))) {
        node.outs.push({ kind: 'if', text: m[1].replace(/%/g, '').replace(/\s*&&\s*/g, ' and '), to: m[2].toLowerCase() });
        conditional = true;
        continue;
      }
      if ((m = /^goto\s+\*(\w+)/i.exec(s))) {
        node.outs.push({ kind: conditional ? 'else' : 'next', text: '', to: m[1].toLowerCase() });
        break scan;
      }
      if (/^goto\s+\$nextflow/i.test(s)) {
        for (const t of dynamic) node.outs.push({ kind: 'next', text: '', to: t });
        break scan;
      }
    }
    node.ends = node.outs.some((o) => o.to === 'endofplay');
    if (node.quiz) specialVars.answer_point = { kind: 'quiz', node: k };
    nodes.set(k, node);
  }
  for (const n of nodes.values()) {
    // every way out as the script asks them, in its order (the chart draws two branches to one
    // place as one line, and leaves out the ones that end the day or close a loop)
    n.branches = n.outs.map((o) => ({ kind: o.kind, text: o.text, to: o.to }));
    n.outs = n.outs.filter((o) => nodes.has(o.to));
    for (const [dream, cond] of dreamConds) {
      if (n.sets.includes(cond.var)) n.opensNeed.push({ dream, var: cond.var, need: cond.need });
    }
    if (!n.scene && n.sets.includes('flgm')) specialVars.flgm = { kind: 'night', node: n.id };
  }
  const setters = new Map();
  const setWeights = new Map();
  for (const n of nodes.values()) {
    for (const v of n.sets) {
      if (!setters.has(v)) setters.set(v, []);
      setters.get(v).push(n.id);
      if (!setWeights.has(v)) setWeights.set(v, new Map());
      setWeights.get(v).set(n.id, n.setWeights[v] || 1);
    }
  }
  // what the end of a day puts back to nothing ("*endofplay": mov %ark_point,0 ...)
  const resets = [];
  if (labelLine.has('endofplay')) {
    for (let li = labelLine.get('endofplay') + 1; li < nextLabel(labelLine.get('endofplay')); li++) {
      const m = /^[ \t]*mov\s+%([a-z_0-9]+)\s*,\s*0\b/i.exec(lines[li]);
      if (m) resets.push(m[1].toLowerCase());
    }
  }
  return {
    nodes, titles, setters, setWeights, resets, dreamConds, specialVars, dynPair, dynNode,
    root: nodes.has(ROOT) ? ROOT : null,
  };
}

export function parseCond(text) {
  const out = [];
  for (const m of text.matchAll(/([A-Za-z_][A-Za-z_0-9]*)\s*(>=|<=|==|!=|<>|=|<|>)\s*(\d+)/g)) out.push({ name: m[1].toLowerCase(), op: m[2], n: parseInt(m[3], 10) });
  return out;
}

// "School - Morning" -> zone "School", name "Morning"
export function splitTitle(title) {
  if (!title) return { zone: '', name: '' };
  const m = /^([A-Za-z' ]{3,22}?)\s*(?:-|:|–|—)\s+(.+)$/.exec(title);
  if (!m) return { zone: '', name: title };
  return { zone: m[1].trim(), name: m[2].trim() };
}
const ZONES = ['morning', 'school', 'mansion', 'street', 'night'];
export function zoneKey(zone, fullTitle = '') {
  const full = fullTitle.toLowerCase();
  // "Mansion - In the streets: What to do?" is the Street hub, not Mansion
  if (full && /\bin the streets\b|\bstreets:/.test(full)) return 'street';
  const z = zone.toLowerCase();
  for (const k of ZONES) if (z.includes(k)) return k;
  if (/festival|sports|classroom|tea room|courtyard|cafeteria|lunch|period/.test(z)) return 'school';
  if (/home|room|garden|lobby|detached|forest/.test(z)) return 'mansion';
  if (/park|alley|town|station|road|shop|hospital/.test(z)) return 'street';
  if (/evening|midnight|dream|dawn/.test(z)) return 'night';
  return 'other';
}

const SIZE = { scene: { w: 174, h: 52 }, gate: { w: 24, h: 24 }, bend: { w: 4, h: 0 } };
const GAP = { real: 20, bend: 7 };
const ROW_SCENE = 90;
const ROW_GATE = 64;
const BAND_HEAD = 70;
const BAND_GAP = 26;
const MARGIN = 60;

// Given a chart and a selected block, return the upstream and downstream blocks and edges that
// can truly reach / follow it — respecting $nextflow provenance through f179 so unrelated street
// branches never bleed into one another.
export function reachableRoute(chart, id, vis) {
  const inEdges = new Map(chart.nodes.map((n) => [n.id, []]));
  for (const e of chart.edges) inEdges.get(e.to).push(e);
  const dynNode = chart.dynNode;
  const dynPair = chart.dynPair || {};
  const dynRev = {};
  for (const [src, dst] of Object.entries(dynPair)) dynRev[dst] = src;

  // Determine which $nextflow pair(s) can reach `id` (for forward) or be reached from `id` (for backward).
  const walkSimple = (start, step) => {
    const set = new Set([start]);
    const todo = [start];
    while (todo.length) for (const nx of step(todo.pop())) if (vis.has(nx) && !set.has(nx)) { set.add(nx); todo.push(nx); }
    return set;
  };
  const ancAll = walkSimple(id, (k) => inEdges.get(k).map((e) => e.from));
  const descAll = walkSimple(id, (k) => chart.byId.get(k).outs.map((e) => e.to));

  // Active $nextflow constraints:
  // - If going forward from `id`, and an ancestor of `id` (or `id` itself) set $nextflow -> target,
  //   only that target can be exited from `dynNode`.
  // - If going backward from `id`, and `id` (or a descendant) is only reached via one target of `dynNode`,
  //   only that target's matching setter may enter `dynNode`.
  const allowedDynOuts = new Set();
  for (const [src, dst] of Object.entries(dynPair)) if (ancAll.has(src)) allowedDynOuts.add(dst);
  const allowedDynIns = new Set();
  for (const [src, dst] of Object.entries(dynPair)) if (ancAll.has(dst) && !ancAll.has(dynNode)) allowedDynIns.add(src);
  // Check which dyn targets reach `id` without crossing dynNode again
  if (id !== dynNode) {
    const reachFrom = (start) => walkSimple(start, (k) => (k === dynNode ? [] : chart.byId.get(k).outs.map((e) => e.to)));
    for (const [src, dst] of Object.entries(dynPair)) {
      if (chart.byId.has(dst) && reachFrom(dst).has(id)) allowedDynIns.add(src);
    }
  }

  // Forward walk from id
  const after = new Set([id]);
  const afterEdges = new Set();
  const fTodo = [id];
  while (fTodo.length) {
    const k = fTodo.pop();
    for (const e of chart.byId.get(k).outs) {
      if (!vis.has(e.to)) continue;
      if (k === dynNode && allowedDynOuts.size && !allowedDynOuts.has(e.to)) continue;
      afterEdges.add(e);
      if (!after.has(e.to)) { after.add(e.to); fTodo.push(e.to); }
    }
  }
  // Backward walk from id
  const before = new Set([id]);
  const beforeEdges = new Set();
  const bTodo = [id];
  while (bTodo.length) {
    const k = bTodo.pop();
    for (const e of inEdges.get(k)) {
      if (!vis.has(e.from)) continue;
      if (k === dynNode && allowedDynIns.size && !allowedDynIns.has(e.from)) continue;
      if (k === dynNode && id !== dynNode && !allowedDynIns.size) { /* allow all when id is dynNode itself */ }
      beforeEdges.add(e);
      if (!before.has(e.from)) { before.add(e.from); bTodo.push(e.from); }
    }
  }
  // If `id` is strictly downstream of a specific dyn target (like f158), prune `before` edges from dynNode to OTHER targets
  if (allowedDynIns.size && id !== dynNode) {
    for (const e of [...beforeEdges]) {
      if (e.from === dynNode && !allowedDynIns.has(dynRev[e.to])) beforeEdges.delete(e);
    }
  }
  // Also if `id` is strictly upstream of dynNode (e.g. f157), `after` only kept allowedDynOuts!
  void descAll;
  return { before, after, beforeEdges, afterEdges };
}

export function layoutFlow(model, opts = {}) {
  const { nodes, titles } = model;
  if (!model.root) return { nodes: [], edges: [], width: 0, height: 0 };

  // reachable part, with the edges that close a loop set aside; duplicate (from, to) edges are merged
  // into one visual edge while preserving every choice/condition label in `alts`
  const state = new Map();
  const order = [];
  const edges = [];
  const edgeByPair = new Map();
  const stack = [[model.root, 0]];
  const found = new Map([[model.root, 0]]);       // the order blocks are first met in, to seed each row
  state.set(model.root, 1);
  while (stack.length) {
    const top = stack[stack.length - 1];
    const outs = nodes.get(top[0]).outs;
    if (top[1] < outs.length) {
      const o = outs[top[1]++];
      const st = state.get(o.to);
      if (st === 1) continue;
      const key = top[0] + '>' + o.to;
      if (edgeByPair.has(key)) {
        const ex = edgeByPair.get(key);
        ex.alts.push({ kind: o.kind, text: o.text });
      } else {
        const e = { from: top[0], to: o.to, kind: o.kind, text: o.text, alts: [{ kind: o.kind, text: o.text }] };
        edgeByPair.set(key, e);
        edges.push(e);
      }
      if (st === undefined) { state.set(o.to, 1); found.set(o.to, found.size); stack.push([o.to, 0]); }
    } else {
      state.set(top[0], 2);
      order.push(top[0]);
      stack.pop();
    }
  }
  order.reverse();                                // topological order

  // layer = longest way down from the first block
  const layer = new Map(order.map((id) => [id, 0]));
  const outOf = new Map(order.map((id) => [id, []]));
  const inOf = new Map(order.map((id) => [id, []]));
  for (const e of edges) { outOf.get(e.from).push(e); inOf.get(e.to).push(e.from); }
  for (const id of order) for (const e of outOf.get(id)) if (layer.get(e.to) < layer.get(id) + 1) layer.set(e.to, layer.get(id) + 1);

  // ---- bands (the day's chart): morning across the top, the three places as adjacent columns
  // (School | Street | Mansion so every cross-column hop connects neighbours, never jumping over
  // an unrelated column), and night along the foot.
  const COLS = ['school', 'street', 'mansion'];
  let band = null, topMax = -1, dayFloor = 0, nightFloor = 0;
  if (opts.bands) {
    const zone = new Map();
    for (const id of order) {
      const n = nodes.get(id);
      const title = n.scene ? titles.get(n.scene) || '' : '';
      const zk = n.scene === 's1' ? 'morning'
        : n.scene ? zoneKey(splitTitle(title).zone || title, title) : 'other';
      zone.set(id, zk === 'other' ? null : zk);
    }
    // blocks without a place of their own take their neighbours'
    for (let pass = 0; pass < 6; pass++) {
      for (const id of order) {
        if (zone.get(id)) continue;
        const votes = {};
        for (const e of outOf.get(id)) { const v = zone.get(e.to); if (v) votes[v] = (votes[v] || 0) + 1; }
        for (const f of inOf.get(id)) { const v = zone.get(f); if (v) votes[v] = (votes[v] || 0) + 1; }
        const best = Object.entries(votes).sort((p, q) => q[1] - p[1])[0];
        if (best) zone.set(id, best[0]);
      }
    }
    for (const id of order) if (zone.get(id) === 'morning') topMax = Math.max(topMax, layer.get(id));
    // night proper: night scenes from which only night follows; an evening scene that leads back
    // into a place stays in that place's column
    const pure = new Map();
    for (let i = order.length - 1; i >= 0; i--) {
      const id = order[i];
      pure.set(id, zone.get(id) === 'night' && outOf.get(id).every((e) => pure.get(e.to)));
    }
    band = new Map();
    for (const id of order) {
      if (zone.get(id) === 'morning' || layer.get(id) <= topMax) band.set(id, 'top');
      else if (pure.get(id)) band.set(id, 'bottom');
      else if (COLS.includes(zone.get(id))) band.set(id, zone.get(id));
    }
    for (let pass = 0; pass < 4; pass++) {
      for (let i = order.length - 1; i >= 0; i--) {
        const id = order[i];
        if (band.get(id)) continue;
        const votes = {};
        for (const e of outOf.get(id)) { const v = band.get(e.to); if (COLS.includes(v)) votes[v] = (votes[v] || 0) + 1; }
        for (const f of inOf.get(id)) { const v = band.get(f); if (COLS.includes(v)) votes[v] = (votes[v] || 0) + 0.5; }
        const best = Object.entries(votes).sort((p, q) => q[1] - p[1])[0];
        if (best) band.set(id, best[0]);
      }
    }
    for (const id of order) if (!band.get(id)) band.set(id, 'mansion');
    // A gate whose outgoing branches all go into one column (and outnumber its inputs) belongs in
    // that column (e.g. f154 entering Street's f155/f156), while convergence gates like f222 stay
    // with their many inputs.
    for (let i = order.length - 1; i >= 0; i--) {
      const id = order[i];
      if (!COLS.includes(band.get(id)) || nodes.get(id).scene) continue;
      const outs = outOf.get(id), ins = inOf.get(id);
      if (outs.length && outs.length >= ins.length && outs.every((e) => COLS.includes(band.get(e.to)) && band.get(e.to) === band.get(outs[0].to))) {
        band.set(id, band.get(outs[0].to));
      }
    }
    // each band starts below the one before it
    const relayer = () => {
      for (const id of order) layer.set(id, 0);
      for (const id of order) {
        const b = band.get(id);
        const l = Math.max(layer.get(id), b === 'top' ? 0 : b === 'bottom' ? nightFloor : dayFloor);
        layer.set(id, l);
        for (const e of outOf.get(id)) if (layer.get(e.to) < l + 1) layer.set(e.to, l + 1);
      }
    };
    relayer();
    topMax = Math.max(0, ...order.filter((id) => band.get(id) === 'top').map((id) => layer.get(id)));
    dayFloor = topMax + 1;
    relayer();
    nightFloor = Math.max(dayFloor, ...order.filter((id) => COLS.includes(band.get(id))).map((id) => layer.get(id))) + 1;
    relayer();
  }
  const bandAt = (l, from, to) => {
    if (!band) return 'all';
    if (l <= topMax) return 'top';
    if (l >= nightFloor) return 'bottom';
    const a = band.get(from), z = band.get(to);
    return COLS.includes(a) ? a : COLS.includes(z) ? z : 'mansion';
  };
  const groupIndex = (b) => (b === 'school' ? 0 : b === 'street' ? 1 : b === 'mansion' ? 2 : 0);

  // Night "Choices" disambiguation: the 8 variants of the night hub share the same title "Choices",
  // differing only by which optional destinations (f84 Cat, f85 Stroll, f250 Dream) are unlocked.
  const nightExtrasOf = (id) => {
    const outs = outOf.get(id).map((e) => e.to);
    const hasBase = outs.includes('f72') && outs.includes('f73') && outs.includes('f74');
    if (!hasBase) return null;
    const extras = [];
    if (outs.includes('f84')) extras.push('cat');
    if (outs.includes('f85')) extras.push('stroll');
    if (outs.includes('f250')) extras.push('dream');
    return extras;
  };
  const nightHubIds = new Set();
  const nightTargetOrder = ['f72', 'f73', 'f74', 'f84', 'f85', 'f250'];
  const nightRank = new Map([['f306', -2], ['f305', -1]]);

  // boxes
  const boxes = new Map();
  for (const id of order) {
    const n = nodes.get(id);
    const title = n.scene ? titles.get(n.scene) || '' : '';
    const isS1 = n.scene === 's1' && !title;
    const st = n.name ? { zone: n.zone || '', name: n.name }
      : isS1 ? { zone: 'Morning', name: 'First waking' }
        : splitTitle(title);
    const kind = n.scene ? 'scene' : 'gate';
    const extras = opts.bands && band.get(id) === 'bottom' ? nightExtrasOf(id) : null;
    if (extras) {
      nightHubIds.add(id);
      const mask = (extras.includes('dream') ? 4 : 0) + (extras.includes('stroll') ? 2 : 0) + (extras.includes('cat') ? 1 : 0);
      nightRank.set(id, mask);
    }
    boxes.set(id, {
      id, kind, scene: n.scene, title: isS1 ? 'Morning - First waking' : title, zone: st.zone, name: st.name,
      zoneKey: n.zoneKey || (isS1 ? 'morning' : n.scene ? zoneKey(st.zone || title, title) : 'other'),
      ends: n.ends, layer: layer.get(id), w: SIZE[kind].w, h: SIZE[kind].h, x: 0, y: 0, up: [], down: [],
      band: band ? band.get(id) : 'all', extras,
    });
  }

  // Detect intra-column long convergence hubs (e.g. Mansion's 10 morning scenes -> f109 across 7+
  // empty layers) so they share one clean collector trunk instead of 70+ bend nodes fanning through
  // empty space.
  const collectorTargets = new Map();       // targetId -> { edges: Set, maxSrcLayer }
  if (band) {
    const byTarget = new Map();
    for (const e of edges) {
      const a = boxes.get(e.from), z = boxes.get(e.to);
      if (z.kind !== 'gate' || a.band !== z.band || !COLS.includes(a.band)) continue;
      if (z.layer - a.layer < 3) continue;
      if (!byTarget.has(e.to)) byTarget.set(e.to, []);
      byTarget.get(e.to).push(e);
    }
    for (const [tid, list] of byTarget) {
      if (list.length >= 5) {
        const maxSrcLayer = Math.max(...list.map((e) => boxes.get(e.from).layer));
        collectorTargets.set(tid, { edges: new Set(list), maxSrcLayer });
      }
    }
  }
  const isCollectorEdge = (e) => collectorTargets.has(e.to) && collectorTargets.get(e.to).edges.has(e);
  const isNightBusEdge = (e) => nightHubIds.has(e.from) && nightTargetOrder.includes(e.to);

  // an edge that crosses several layers gets a bend in each, so it is routed between boxes
  // (collector-trunk edges only add bends down to maxSrcLayer so higher rows never cross lower
  // boxes before joining the shared collector rail)
  const layers = [];
  const put = (b) => { (layers[b.layer] || (layers[b.layer] = [])).push(b); };
  for (const id of order) put(boxes.get(id));
  let bends = 0;
  const routed = [];
  for (const e of edges) {
    const a = boxes.get(e.from), z = boxes.get(e.to);
    const chain = [a];
    const collected = isCollectorEdge(e);
    const stopLayer = collected ? collectorTargets.get(e.to).maxSrcLayer + 1 : z.layer;
    for (let l = a.layer + 1; l < stopLayer; l++) {
      const b = { id: 'b' + bends++, kind: 'bend', layer: l, w: SIZE.bend.w, h: 0, x: 0, y: 0, up: [], down: [], seed: found.get(e.from) + 0.5, band: bandAt(l, e.from, e.to) };
      put(b);
      chain.push(b);
    }
    chain.push(z);
    if (!collected && !isNightBusEdge(e)) {
      for (let i = 0; i + 1 < chain.length; i++) { chain[i].down.push(chain[i + 1]); chain[i + 1].up.push(chain[i]); }
    } else if (collected && chain.length > 2) {
      // wire the short drop-through bends down to maxSrcLayer so they slip cleanly between boxes
      for (let i = 0; i + 2 < chain.length; i++) { chain[i].down.push(chain[i + 1]); chain[i + 1].up.push(chain[i]); }
    }
    routed.push({ from: e.from, to: e.to, kind: e.kind, text: e.text, alts: e.alts, chain, collected, nightBus: isNightBusEdge(e) });
  }

  // order within layers: start from the walk order, then pull towards neighbours
  for (let l = 0; l < layers.length; l++) if (!layers[l]) layers[l] = [];
  for (const row of layers) {
    for (const b of row) { if (b.seed === undefined) b.seed = found.get(b.id); b.g = groupIndex(b.band); }
    row.sort((p, q) => p.g - q.g || p.seed - q.seed);
    row.forEach((b, i) => { b.pos = i; });
  }
  // Keep Night's hub row and target row in clean deterministic order for the orthogonal bus
  const pinNightOrder = () => {
    if (!band || !nightHubIds.size) return;
    const hubRow = layers[nightFloor + 1];
    if (hubRow) {
      hubRow.sort((p, q) => (nightRank.get(p.id) ?? 99) - (nightRank.get(q.id) ?? 99) || p.pos - q.pos);
      hubRow.forEach((b, i) => { b.pos = i; });
    }
    const tgtRow = layers[nightFloor + 2];
    if (tgtRow) {
      const rankOf = (id) => { const idx = nightTargetOrder.indexOf(id); return idx >= 0 ? idx : 99; };
      tgtRow.sort((p, q) => rankOf(p.id) - rankOf(q.id) || p.pos - q.pos);
      tgtRow.forEach((b, i) => { b.pos = i; });
    }
  };
  pinNightOrder();

  const sweep = (rows, side) => {
    for (const row of rows) {
      for (let g = 0; g < 3; g++) {
        const slots = [], movers = [];
        row.forEach((b, i) => {
          const nb = b[side];
          if (b.g !== g || !nb.length) return;
          b.key = nb.reduce((s, o) => s + o.pos, 0) / nb.length;
          slots.push(i);
          movers.push(b);
        });
        movers.sort((p, q) => p.key - q.key || p.pos - q.pos);
        slots.forEach((slot, k) => { row[slot] = movers[k]; });
      }
      row.forEach((b, i) => { b.pos = i; });
    }
    pinNightOrder();
  };
  for (let it = 0; it < 12; it++) {
    sweep(layers.slice(1), 'up');
    sweep(layers.slice(0, -1).reverse(), 'down');
  }

  // x: pack, then relax towards neighbours while keeping the order and the gaps. With bands, each
  // place has a column of its own (as wide as its widest row) and its blocks stay inside it.
  const sep = (p, q) => (p.w + q.w) / 2 + (p.kind === 'bend' && q.kind === 'bend' ? GAP.bend : p.kind === 'bend' || q.kind === 'bend' ? 12 : GAP.real);
  const segmentsOf = (row) => {
    const segs = [];
    for (const b of row) {
      const key = band && b.band !== 'top' && b.band !== 'bottom' ? b.band : 'wide';
      if (!segs.length || segs[segs.length - 1].key !== key) segs.push({ key, items: [] });
      segs[segs.length - 1].items.push(b);
    }
    return segs;
  };
  const packed = (items) => { let w = 0; items.forEach((b, i) => { w += i ? sep(items[i - 1], b) : 0; }); return w + (items.length ? (items[0].w + items[items.length - 1].w) / 2 : 0); };
  const COL_PAD = 38, COL_GAP = 42;
  const span = {};      // key -> [x0, x1]
  if (band) {
    let x = 0;
    for (const c of COLS) {
      let w = SIZE.scene.w;
      for (const row of layers) for (const seg of segmentsOf(row)) if (seg.key === c) w = Math.max(w, packed(seg.items));
      span[c] = [x, x + w + COL_PAD * 2];
      x += w + COL_PAD * 2 + COL_GAP;
    }
    let wide = x - COL_GAP;
    for (const row of layers) for (const seg of segmentsOf(row)) if (seg.key === 'wide') wide = Math.max(wide, packed(seg.items) + COL_PAD * 2);
    const shift = (wide - (x - COL_GAP)) / 2;
    for (const c of COLS) { span[c][0] += shift; span[c][1] += shift; }
    span.wide = [0, wide];
  }
  const place = (items, lo, hi, want) => {
    const n = items.length, min = [], max = [];
    for (let i = 0; i < n; i++) min[i] = i ? min[i - 1] + sep(items[i - 1], items[i]) : lo + items[0].w / 2;
    for (let i = n - 1; i >= 0; i--) max[i] = i < n - 1 ? max[i + 1] - sep(items[i], items[i + 1]) : hi - items[n - 1].w / 2;
    const w = items.map((b, i) => Math.min(Math.max(want ? want[i] : (min[i] + max[i]) / 2, min[i]), Math.max(min[i], max[i])));
    const left = [], right = [];
    for (let i = 0; i < n; i++) left[i] = i ? Math.max(w[i], left[i - 1] + sep(items[i - 1], items[i])) : w[i];
    for (let i = n - 1; i >= 0; i--) right[i] = i < n - 1 ? Math.min(w[i], right[i + 1] - sep(items[i], items[i + 1])) : w[i];
    items.forEach((b, i) => { b.x = (left[i] + right[i]) / 2; });
  };
  const bounds = (seg) => (band ? [span[seg.key][0] + COL_PAD, span[seg.key][1] - COL_PAD] : [-1e9, 1e9]);
  for (const row of layers) {
    for (const seg of segmentsOf(row)) {
      const [lo, hi] = bounds(seg);
      if (band) place(seg.items, lo, hi, null);
      else { let x = 0; seg.items.forEach((b, i) => { x += i ? sep(seg.items[i - 1], b) : 0; b.x = x; }); const sh = x / 2; for (const b of seg.items) b.x -= sh; }
    }
  }
  const relax = (row, sides) => {
    for (const seg of segmentsOf(row)) {
      const want = seg.items.map((b) => {
        let sum = 0, n = 0;
        for (const side of sides) for (const o of b[side]) { sum += o.x; n++; }
        return n ? sum / n : b.x;
      });
      const [lo, hi] = bounds(seg);
      place(seg.items, lo, hi, want);
    }
  };
  for (let it = 0; it < 10; it++) {
    for (let l = 1; l < layers.length; l++) relax(layers[l], ['up']);
    for (let l = layers.length - 2; l >= 0; l--) relax(layers[l], ['down']);
    for (let l = 0; l < layers.length; l++) relax(layers[l], ['up', 'down']);
  }

  // Spread Night's L35 targets cleanly underneath the Night hub so the 6 bus rails look balanced
  if (band && nightHubIds.size && layers[nightFloor + 2]) {
    const tgtRow = layers[nightFloor + 2];
    const hubRow = layers[nightFloor + 1];
    const hubs = hubRow.filter((b) => nightHubIds.has(b.id));
    if (hubs.length && tgtRow.length) {
      // keep targets aligned over their own children (L36) when they have children, otherwise under their hubs
      const lo = span.wide[0] + COL_PAD, hi = span.wide[1] - COL_PAD;
      const want = tgtRow.map((b) => {
        if (b.down.length) return b.down.reduce((s, o) => s + o.x, 0) / b.down.length;
        const idx = nightTargetOrder.indexOf(b.id);
        return hubs[0].x + ((idx / Math.max(1, nightTargetOrder.length - 1)) * (hubs[hubs.length - 1].x - hubs[0].x));
      });
      place(tgtRow, lo, hi, want);
    }
  }

  // Variable row Y coordinates: gate-only rows stay compact, bands get dedicated header headroom
  // (zero watermark/node overlap, zero adjacent band seam overlap), and the Night bus gets extra
  // vertical room for its 6 parallel rails.
  const layerY = [];
  let curY = MARGIN + (band ? BAND_HEAD : 0);
  const nightBusLayer = band && nightHubIds.size ? nightFloor + 1 : -1;
  for (let l = 0; l < layers.length; l++) {
    if (band && l === dayFloor) curY += BAND_GAP + BAND_HEAD;
    if (band && l === nightFloor) curY += BAND_GAP + BAND_HEAD;
    layerY[l] = curY;
    const hasScene = layers[l].some((b) => b.kind === 'scene');
    const step = l === nightBusLayer ? 154 : hasScene ? ROW_SCENE : ROW_GATE;
    curY += step;
  }

  let minX = Infinity, maxX = -Infinity;
  for (const row of layers) for (const b of row) { minX = Math.min(minX, b.x - b.w / 2); maxX = Math.max(maxX, b.x + b.w / 2); }
  if (band) { minX = Math.min(minX, 0); maxX = Math.max(maxX, span.wide[1]); }
  for (const row of layers) for (const b of row) { b.x += MARGIN - minX; b.y = layerY[b.layer]; }

  // the bands themselves, for the page to tint and name — cleanly separated, never overlapping
  const bands = [];
  if (band) {
    const last = layers.length - 1;
    const rowBottom = (l) => layerY[l] + (layers[l].some((b) => b.kind === 'scene') ? SIZE.scene.h : 40);
    const rect = (key, label, x0, x1, l0, l1) => bands.push({
      key, label, x: x0 + MARGIN - minX, y: layerY[l0] - BAND_HEAD,
      w: x1 - x0, h: rowBottom(l1) + 28 - (layerY[l0] - BAND_HEAD),
    });
    rect('morning', 'Morning', span.wide[0], span.wide[1], 0, topMax);
    if (nightFloor - 1 >= dayFloor) for (const c of COLS) rect(c, c[0].toUpperCase() + c.slice(1), span[c][0], span[c][1], dayFloor, nightFloor - 1);
    if (last >= nightFloor) rect('night', 'Night', span.wide[0], span.wide[1], nightFloor, last);
  }

  // Compute collector trunk geometry for long intra-column convergence hubs (e.g. f93..f108 -> f109)
  const collectorGeom = new Map();
  for (const [tid, { edges: edgeSet, maxSrcLayer }] of collectorTargets) {
    const z = boxes.get(tid);
    const srcs = [...edgeSet].map((e) => boxes.get(e.from));
    const maxSrcBottom = Math.max(...srcs.map((s) => s.y + (s.kind === 'gate' ? 38 : s.h)));
    // Find a vertical trunkX in z's column that avoids every intermediate node between maxSrcLayer+1 and z.layer-1
    const colBand = bands.find((b) => b.key === z.band);
    const midNodes = [];
    for (let l = maxSrcLayer + 1; l < z.layer; l++) {
      for (const b of layers[l]) if (b.kind !== 'bend' && b.band === z.band) midNodes.push(b);
    }
    const clearAt = (tx) => midNodes.every((b) => tx < b.x - b.w / 2 - 14 || tx > b.x + b.w / 2 + 14);
    let trunkX = z.x;
    if (!clearAt(trunkX) && colBand) {
      // search outward from z.x within the column
      for (let off = 24; off < colBand.w; off += 18) {
        if (z.x + off < colBand.x + colBand.w - 20 && clearAt(z.x + off)) { trunkX = z.x + off; break; }
        if (z.x - off > colBand.x + 20 && clearAt(z.x - off)) { trunkX = z.x - off; break; }
      }
    }
    collectorGeom.set(tid, { railY: maxSrcBottom + 24, trunkX, joinY: z.y - 16 });
  }

  // Compute Night bus rail positions (one clean horizontal rail per destination in L35)
  const nightBusRails = new Map();
  if (nightBusLayer >= 0 && layers[nightBusLayer + 1]) {
    const hubBottom = layerY[nightBusLayer] + SIZE.scene.h;
    const tgtTop = layerY[nightBusLayer + 1] + 14;
    const spanY = tgtTop - hubBottom;
    const present = nightTargetOrder.filter((id) => boxes.has(id));
    present.forEach((tid, idx) => {
      const railY = hubBottom + 22 + ((spanY - 44) * idx) / Math.max(1, present.length - 1);
      nightBusRails.set(tid, { railY, idx, count: present.length });
    });
  }

  const out = [];
  for (const id of order) {
    const b = boxes.get(id);
    const src = nodes.get(id);
    out.push({
      id, kind: b.kind, scene: b.scene, title: b.title, zone: b.zone, name: b.name, zoneKey: b.zoneKey,
      ends: b.ends, x: b.x, y: b.y, w: b.w, h: b.h, outs: [], branches: src.branches || [], extras: b.extras || null,
      opens: src.opens || [], opensNeed: src.opensNeed || [], guests: src.guests || [],
      sets: src.sets || [], setWeights: src.setWeights || {}, quiz: !!src.quiz,
      flag: src.flag || null, fin: src.fin || null, openedBy: src.openedBy || [],
      openedNeed: src.openedNeed || 0, openedVar: src.openedVar || null, play: src.play || null,
      num: src.num || null,
    });
  }
  const byId = new Map(out.map((n) => [n.id, n]));
  const outEdges = routed.map((r) => {
    const a = byId.get(r.from), z = byId.get(r.to);
    let bus = null;
    if (r.nightBus && nightBusRails.has(r.to)) {
      const info = nightBusRails.get(r.to);
      // spread exit slots slightly along source bottom edge so drops stay distinct
      const outTargets = routed.filter((x) => x.from === r.from && x.nightBus);
      const slot = outTargets.indexOf(r);
      const spread = Math.min(18, (a.w - 36) / Math.max(1, outTargets.length - 1));
      const exitX = a.x + (slot - (outTargets.length - 1) / 2) * spread;
      bus = { kind: 'night', railY: info.railY, exitX };
    } else if (r.collected && collectorGeom.has(r.to)) {
      const g = collectorGeom.get(r.to);
      bus = { kind: 'collector', railY: g.railY, trunkX: g.trunkX, joinY: g.joinY };
    }
    const e = { from: r.from, to: r.to, kind: r.kind, text: r.text, alts: r.alts, points: r.chain.map((b) => [b.x, b.y]), bus };
    byId.get(r.from).outs.push(e);
    return e;
  });
  const totalH = (layers.length ? layerY[layers.length - 1] + SIZE.scene.h : 0) + MARGIN + 24;
  return {
    nodes: out, byId, edges: outEdges, bands,
    setters: model.setters || new Map(), setWeights: model.setWeights || new Map(),
    resets: new Set(model.resets || []), specialVars: model.specialVars || {},
    dynPair: model.dynPair || {}, dynNode: model.dynNode || null,
    width: maxX - minX + MARGIN * 2, height: totalH,
  };
}

// ---------------------------------------------------------------------- side stories
// The two lists on the game-start page. Each entry is a block "*yume<NN>" or
// "*summer_<who>" that plays one scene; the seventh dream ends one of three ways.
// A dream is opened by a flag (%yume<NN>) that blocks of the day set (or by two
// gojitsudan scenes for Dream 2), and counts as read once %fin_yume<NN> is set;
// the festivals open together once every dream and the epilogue have been read.
const DREAMS = ['Good luck, Ciel-sensei', 'A Story for the Evening', 'Crimson Moon', 'Red Demon God', 'Nanako-chan SOS!',
  'Imogirisou', 'Flower of Thanatos', 'Hisui-chan, Inversion Impulse!', 'The Tohno Family Con Game', 'Dawn'];
const FESTIVALS = [['summer_ark', 'Arcueid'], ['summer_ciel', 'Ciel'], ['summer_akiha', 'Akiha'], ['summer_hisui', 'Hisui'], ['summer_kohaku', 'Kohaku']];
export const SPECIAL = { label: 'yoiyumetsuki', name: 'Drinking, Dreaming Moon', zone: 'Special Story', zoneKey: 'special',
  flag: 'finish_summer', fin: 'fin_yoi', play: { label: 'yoiyumetsuki', stop: 'imagemode_post' } };

function sideBlock(lines, labelLine, label) {
  const i = labelLine.get(label);
  if (i === undefined) return null;
  const out = { scene: null, choices: [] };
  for (let li = i + 1; li < lines.length && li < i + 40; li++) {
    const s = lines[li].trim();
    if (/^\*/.test(s)) break;
    let m;
    if (!out.scene && (m = /^gosub\s+\*(s\d+)\b/i.exec(s))) { out.scene = m[1].toLowerCase(); continue; }
    if (/^(select|selgosub)\b/i.test(s)) {
      let buf = s;
      while (/,\s*$/.test(buf) && li + 1 < lines.length) { li++; buf += ' ' + lines[li].trim(); }
      const re = /[`"]([^`"]*)[`"]\s*,\s*\*(s\d+)/g;
      let mm;
      while ((mm = re.exec(buf))) out.choices.push({ text: cleanGlyphs(mm[1].trim().replace(/^\d+\.\s*/, '')), scene: mm[2].toLowerCase() });
    }
    if (/^goto\b/i.test(s)) break;
  }
  return out.scene ? out : null;
}

export function sideStories(src, flow) {
  const lines = src.split('\n');
  const labelLine = new Map();
  lines.forEach((l, i) => {
    const m = /^[ \t]*\*([A-Za-z0-9_]+)/.exec(l);
    if (m && !labelLine.has(m[1].toLowerCase())) labelLine.set(m[1].toLowerCase(), i);
  });
  const openedBy = new Map();
  const openedNeed = new Map();
  const openedVar = new Map();
  for (const n of flow.nodes.values()) {
    for (const v of n.opens) { if (!openedBy.has(v)) openedBy.set(v, []); openedBy.get(v).push(n.id); }
    for (const req of n.opensNeed || []) {
      if (!openedBy.has(req.dream)) openedBy.set(req.dream, []);
      if (!openedBy.get(req.dream).includes(n.id)) openedBy.get(req.dream).push(n.id);
      openedNeed.set(req.dream, req.need);
      openedVar.set(req.dream, req.var);
    }
  }

  // Ten Nights of Dream: clean 2 x 5 grid (no artificial root diamond), with Flower of Thanatos's
  // three endings tucked directly below dream #7.
  const buildDreams = () => {
    const out = [], edges = [];
    const W = 204, H = 60, GAP_X = 28, ROW_Y = [78, 204], END_Y = 330, PAD_X = 66;
    const cols = 5;
    const byId = new Map();
    DREAMS.forEach((name, i) => {
      const nn = String(i + 1).padStart(2, '0');
      const id = 'yume' + nn;
      const b = sideBlock(lines, labelLine, id);
      if (!b) return;
      const col = i % cols, row = Math.floor(i / cols);
      const x = PAD_X + W / 2 + col * (W + GAP_X);
      const y = ROW_Y[row];
      const node = {
        id, kind: 'scene', scene: b.scene, title: name, zone: 'Ten Nights of Dream', name, zoneKey: 'dream',
        ends: false, x, y, w: W, h: H, outs: [], opens: [], opensNeed: [], guests: [], sets: [], setWeights: {},
        flag: id, fin: 'fin_' + id, openedBy: openedBy.get(id) || [],
        openedNeed: openedNeed.get(id) || 0, openedVar: openedVar.get(id) || null, play: null, num: nn,
      };
      out.push(node);
      byId.set(id, node);
      if (b.choices.length) {
        const cw = 186, ch = 50, cgap = 20;
        const spanW = b.choices.length * cw + (b.choices.length - 1) * cgap;
        const startX = Math.max(PAD_X + cw / 2, x - spanW / 2 + cw / 2);
        b.choices.forEach((c, ci) => {
          const cid = id + ':' + c.scene;
          const cx = startX + ci * (cw + cgap);
          const cn = {
            id: cid, kind: 'scene', scene: c.scene, title: c.text, zone: name, name: c.text, zoneKey: 'dream',
            ends: false, x: cx, y: END_Y, w: cw, h: ch, outs: [], opens: [], opensNeed: [], guests: [], sets: [],
            setWeights: {}, flag: id, fin: null, openedBy: [], openedNeed: 0, openedVar: null, play: null, num: null,
          };
          out.push(cn);
          byId.set(cid, cn);
          const edge = { from: id, to: cid, kind: 'choice', text: c.text, alts: [{ kind: 'choice', text: c.text }], points: [[x, y], [cx, END_Y]], bus: null };
          node.outs.push(edge);
          edges.push(edge);
        });
      }
    });
    const width = PAD_X * 2 + cols * W + (cols - 1) * GAP_X;
    const height = END_Y + 50 + 70;
    return {
      nodes: out, byId, edges, bands: [], setters: new Map(), setWeights: new Map(), resets: new Set(),
      specialVars: {}, dynPair: {}, dynNode: null, width, height,
    };
  };

  // Summer Festivals: 5 cards in a row converging cleanly via a collector rail into Drinking, Dreaming Moon.
  const buildSummer = () => {
    const out = [], edges = [], byId = new Map();
    const W = 188, H = 58, GAP_X = 26, PAD_X = 68, TOP_Y = 84, BOT_Y = 236;
    const fests = FESTIVALS.map(([label, name]) => ({ label, name, block: sideBlock(lines, labelLine, label) })).filter((f) => f.block);
    const width = PAD_X * 2 + fests.length * W + Math.max(0, fests.length - 1) * GAP_X;
    const centerX = width / 2;
    fests.forEach((f, i) => {
      const x = PAD_X + W / 2 + i * (W + GAP_X);
      const node = {
        id: f.label, kind: 'scene', scene: f.block.scene, title: f.name, zone: 'Summer Festivals', name: f.name,
        zoneKey: 'summer', ends: false, x, y: TOP_Y, w: W, h: H, outs: [], opens: [], opensNeed: [], guests: [],
        sets: [], setWeights: {}, flag: 'finish_yume', fin: 'finish_' + f.label, openedBy: [], openedNeed: 0,
        openedVar: null, play: null, num: null,
      };
      out.push(node);
      byId.set(f.label, node);
    });
    const sp = sideBlock(lines, labelLine, SPECIAL.label);
    if (sp) {
      const sw = 276, sh = 62;
      const sn = {
        id: SPECIAL.label, kind: 'scene', scene: sp.scene, title: SPECIAL.name, zone: SPECIAL.zone, name: SPECIAL.name,
        zoneKey: SPECIAL.zoneKey, ends: false, x: centerX, y: BOT_Y, w: sw, h: sh, outs: [], opens: [], opensNeed: [],
        guests: [], sets: [], setWeights: {}, flag: SPECIAL.flag, fin: SPECIAL.fin, openedBy: [], openedNeed: 0,
        openedVar: null, play: SPECIAL.play, num: null,
      };
      out.push(sn);
      byId.set(SPECIAL.label, sn);
      const railY = TOP_Y + H + 44;
      for (const f of fests) {
        const fn = byId.get(f.label);
        const edge = {
          from: f.label, to: SPECIAL.label, kind: 'next', text: '', alts: [{ kind: 'next', text: '' }],
          points: [[fn.x, fn.y], [centerX, BOT_Y]],
          bus: { kind: 'collector', railY, trunkX: centerX, joinY: BOT_Y - 12 },
        };
        fn.outs.push(edge);
        edges.push(edge);
      }
    }
    return {
      nodes: out, byId, edges, bands: [], setters: new Map(), setWeights: new Map(), resets: new Set(),
      specialVars: {}, dynPair: {}, dynNode: null, width, height: BOT_Y + 62 + 80,
    };
  };

  return [
    { key: 'yume', label: 'Ten Nights of Dream', note: 'Each dream is opened by something that happens in the day.', chart: buildDreams() },
    { key: 'summer', label: 'Summer Festivals', note: 'These open once all ten dreams and the epilogue have been read. Any one of them opens the special story below.',
      chart: buildSummer() },
  ].filter((t) => t.chart.nodes.length > 0);
}

// ---------------------------------------------------------------------- following a day
// Walks one day through the flow: flags and counts as each block changes them, branches as
// they would fall, and `choose(optionTexts, blockId)` for each choice (-1 stops the walk there).
// `getVar(name)` gives a value as it stands when the day begins. Returns the blocks passed.
export function simulateDay(model, getVar, choose, opts = {}) {
  const vars = new Map();
  const get = (n) => (vars.has(n) ? vars.get(n) : getVar(n) | 0);
  const path = [];
  let id = model.root, next = null;
  for (let guard = 0; id && model.nodes.has(id) && guard < 400; guard++) {
    path.push(id);
    let to = null;
    const prog = model.nodes.get(id).prog;
    for (let pi = 0; pi < prog.length; pi++) {
      const op = prog[pi];
      if (op.op === 'effect') {
        if (op.terms.length && !evalCond(op.terms, op.not, get)) continue;
        for (const e of op.list) vars.set(e.name, e.set !== undefined ? e.set : get(e.name) + e.add);
      } else if (op.op === 'skip') {
        if (evalCond(op.terms, op.not, get)) {
          while (pi + 1 < prog.length && prog[pi + 1].line < op.targetLine) pi++;
        }
      } else if (op.op === 'quiz') vars.set('answer_point', opts.quizPass ? 10 : 0);
      else if (op.op === 'next') next = op.to;
      else if (op.op === 'if') { if (evalCond(op.terms, op.not, get)) { to = op.to; break; } }
      else if (op.op === 'goto') { to = op.to; break; }
      else if (op.op === 'dyn') { to = next; break; }
      else if (op.op === 'select') {
        const i = choose(op.options.map((o) => o.text), id);
        if (i < 0 || !op.options[i]) return { path, vars, stopped: id };
        to = op.options[i].to;
        break;
      }
    }
    if (!to || to === 'endofplay' || !model.nodes.has(to)) return { path, vars, ended: to === 'endofplay' };
    id = to;
  }
  return { path, vars };
}

// Compress each option independently. A reconvergence only needs one destination
// per option, but keep the intervening blocks for the expandable scene list.
export function choiceBranches(chart, node, visible, seen) {
  return node.outs.filter(e => visible.has(e.to)).map(edge => {
    const middle = [], ends = [], visited = new Set();
    const walk = (id, next) => {
      const key = id + ':' + (next || '');
      if (visited.has(key)) return;
      visited.add(key);
      const n = chart.byId.get(id);
      const dest = chart.dynPair[id] || next;
      const exits = n.outs.filter(e => visible.has(e.to) &&
        (id !== chart.dynNode || !dest || e.to === dest));
      if (!exits.length || n.outs.some(e => e.kind === 'choice') ||
          (n.scene && !seen.get(id))) {
        if (!ends.includes(n)) ends.push(n);
        return;
      }
      if (n.ends && !ends.includes(n)) ends.push(n);
      if (!middle.includes(n)) middle.push(n);
      for (const e of exits) walk(e.to, dest);
    };
    walk(edge.to, chart.dynPair[node.id]);
    return { edge, middle, ends };
  });
}
