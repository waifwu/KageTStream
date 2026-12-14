// Alternative day views share the full map's visibility, translated labels and scene card.
import { t as tr } from './i18n.js';
import { choiceBranches, reachableRoute } from './flowchart-model.js';

export function drawDayView({
  mode, trace, chart, t, opts, vis, isSeen, inEdges, onRoute, routeLinks, frontierList,
  body, card, el, mkBtn, named, nameOf, howEl, activeGateEdge, announce, changeMode,
  focus, setFocus, inspect, refresh,
}) {
  const prefs = opts.prefs;
  const pane = el('div', 'fc-compact fc-' + mode);
  const bar = el('div', 'fc-toolbar');
  const left = el('div', 'fc-tb-group'), right = el('div', 'fc-tb-group');
  bar.append(left, right);
  body.append(pane, bar);
  const btn = (cls, label, fn) => {
    const b = mkBtn(cls, label);
    b.onclick = fn;
    return b;
  };
  const node = id => chart.byId.get(id);
  const title = n => {
    if (n === chart.nodes[0]) return tr('The day');
    if (!n.scene) return tr('A turn in the road') + ' · ' + n.id.slice(1);
    return named(n) ? nameOf(n) : tr('Unread scene') + ' · ' + n.id.slice(1);
  };
  const choice = n => n.outs.some(e => e.kind === 'choice');
  const choices = chart.nodes.filter(n => vis.has(n.id) && choice(n) && (named(n) || prefs.all));
  const first = choices.find(n => isSeen.get(n.id));
  const current = vis.has(focus) ? node(focus) : first || chart.nodes[0];
  let opener;
  const close = () => {
    inspect(null);
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  };
  function details(n, button) {
    opener = button;
    inspect(n.id);
    card.scrollTop = 0;
    card.querySelector('button')?.focus({ preventScroll: true });
  }
  const guided = e => routeLinks.has(e.from + '>' + e.to);
  function tile(n, action) {
    const b = btn('fc-stop z-' + n.zoneKey, undefined, ev => action(n, ev.currentTarget));
    b.dataset.id = n.id;
    b.classList.toggle('unseen', !!n.scene && !isSeen.get(n.id));
    b.classList.toggle('guided', onRoute.has(n.id));
    const zone = mode !== 'history' && n.id === t.current ? 'Where I am' : n.scene && named(n) ? n.zone : '';
    if (zone) b.append(el('span', 'fc-caption', zone));
    const text = el('span', 'fc-stop-title');
    text.textContent = title(n);
    b.append(text);
    return b;
  }
  function edgeText(e) {
    const box = el('div', 'fc-out');
    if (e.kind === 'choice' && !isSeen.get(e.from)) return box;
    if (e.kind !== 'next') box.append(howEl(e));
    if (prefs.hints && activeGateEdge(node(e.from)) === e) box.append(el('span', 'fc-pill-cur', 'Current path'));
    return box;
  }
  const go = (n, next = mode, trail = []) => {
    changeMode(next, n.id, trail);
    body.querySelector('.fc-center .fc-stop')?.focus({ preventScroll: true });
  };
  function center(n) {
    const box = el('div', 'fc-center');
    const main = tile(n, details);
    main.title = tr('Scene');
    box.append(main);
    return box;
  }
  const hasBefore = n => inEdges.get(n.id).some(e => vis.has(e.from));
  function overview() {
    const index = el('div', 'fc-index');
    const all = [chart.nodes[0], ...choices];
    // Keep the origin even when Explore or the map selected a non-choice.
    if (!all.includes(current)) all.push(current);
    const entry = n => {
      const b = btn('fc-index-item z-' + n.zoneKey, undefined, () => go(n));
      b.textContent = title(n);
      if (choices.some(o => o !== n && title(o) === title(n))) b.append(' · ' + n.id.slice(1));
      if (current === n) b.setAttribute('aria-current', 'true');
      if (onRoute.has(n.id)) b.classList.add('guided');
      index.append(b);
    };
    entry(all[0]);
    const groups = new Map(chart.bands.map(b => [b.key, b.label]));
    groups.set('other', 'Scene');
    for (const [key, label] of groups) {
      const group = all.slice(1).filter(n => (groups.has(n.zoneKey) ? n.zoneKey : 'other') === key);
      if (!group.length) continue;
      const h = el('h2', 'fc-caption z-' + key, label);
      h.append('  ·  ' + group.length);
      index.append(h);
      group.sort((a, b) => a.y - b.y || a.x - b.x).forEach(entry);
    }
    const tree = el('div', 'fc-tree');
    if (all.length > 1) pane.append(index);
    pane.append(tree);
    const active = index.querySelector('[aria-current]');
    if (active && index.isConnected) index.scrollTop = Math.max(0, active.offsetTop - index.clientHeight / 2);
    tree.append(center(current));
    const branches = choiceBranches(chart, current, vis, isSeen);
    if (branches.length) {
      const row = el('div', 'fc-branches');
      row.style.setProperty('--columns', Math.min(4, branches.length));
      if (branches.length > 4) row.classList.add('many');
      for (const { edge, middle, ends } of branches) {
        const branch = el('div', 'fc-branch');
        if (guided(edge)) branch.classList.add('guided');
        const caption = edgeText(edge);
        if (!prefs.hints && !choice(current)) caption.replaceChildren();
        if (caption.textContent) branch.append(caption);
        if (middle.length) {
          const expansion = el('details', 'fc-steps');
          const summary = el('summary', '', 'Steps');
          summary.append(' · ' + middle.length);
          expansion.append(summary);
          for (const n of middle) expansion.append(tile(n, n => go(n, 'explore')));
          branch.append(expansion);
        }
        const destinations = el('div', 'fc-destinations');
        for (const n of ends) destinations.append(tile(n, n => go(n, choices.includes(n) ? 'overview' : 'explore')));
        branch.append(destinations);
        row.append(branch);
      }
      tree.append(row);
    }
    tree.append(btn('fc-trace', 'Explore', () => go(current, 'explore')));
  }

  function explore() {
    // Keep the destination fixed when stepping back. In particular, the shared
    // street junction must only admit entrances that return to this destination.
    const allowed = trace.length ? reachableRoute(chart, trace[0], vis).beforeEdges : null;
    const prev = inEdges.get(current.id).filter(e => vis.has(e.from) && (!allowed || allowed.has(e)));
    const next = current.outs.filter(e => vis.has(e.to));
    const column = (edges, incoming) => {
      const col = el('div', 'fc-neighbors ' + (incoming ? 'before' : 'after'));
      col.append(el('h2', 'fc-caption', incoming ? 'How to get here' : 'From here'));
      const list = el('div', 'fc-links');
      for (const e of edges) {
        const neighbor = node(incoming ? e.from : e.to);
        const item = el('div', 'fc-link' + (guided(e) ? ' guided' : ''));
        const b = tile(neighbor, n => go(n, 'explore', trace.length ? [...trace, n.id] : []));
        if (incoming) item.append(b, edgeText(e));
        else item.append(edgeText(e), b);
        list.append(item);
      }
      col.append(list);
      return col;
    };
    pane.classList.toggle('no-prev', !prev.length);
    const c = center(current);
    if (trace.length) {
      const path = el('div', 'fc-neighbors after');
      path.append(el('h2', 'fc-caption', 'Destination'));
      for (let i = trace.length - 2; i >= 0; i--) {
        const n = node(trace[i]);
        const link = node(trace[i + 1]).outs.find(e => e.to === n.id);
        if (link) path.append(edgeText(link));
        path.append(tile(n, n => go(n, 'explore', trace.slice(0, i + 1))));
      }
      if (trace.length === 1) {
        const label = el('p', 'fc-goal');
        label.textContent = title(current);
        path.append(label, el('p', 'fc-endnote', 'Choose a previous step to trace the route.'));
      }
      c.append(btn('fc-trace', 'Explore', () => go(node(trace[0]), 'explore')));
      pane.append(column(prev, true), c, path);
    } else {
      if (hasBefore(current)) c.append(btn('fc-trace', 'How to get here', () => go(current, 'explore', [current.id])));
      if (current.ends && isSeen.get(current.id)) c.append(el('p', 'fc-endnote', 'The day can end here.'));
      pane.append(column(prev, true), c, column(next, false));
      pane.classList.toggle('no-next', !next.length);
    }
  }
  function history() {
    const days = [...(opts.days || [])].reverse();
    if (opts.today) days.unshift({ path: opts.today });
    if (!days.length) pane.append(el('p', 'fc-empty', 'Your routes will appear here as you play.'));
    for (const day of days) {
      const col = el('section', 'fc-timeline');
      col.append(el('h2', 'fc-caption', day.n ? 'Day ' + day.n : 'Current path'));
      const list = el('ol');
      day.path.forEach((id, i) => {
        const n = node(id);
        if (!n?.scene || !vis.has(id)) return;
        const row = el('li');
        row.append(tile(n, n => go(n, 'explore')));
        const out = n.outs.find(e => e.to === day.path[i + 1]);
        if (out?.kind === 'choice') row.append(edgeText(out));
        list.append(row);
      });
      col.append(list);
      pane.append(col);
    }
  }
  setFocus(current.id);
  if (mode === 'overview') overview();
  else if (mode === 'explore') explore();
  else history();
  if (mode !== 'history') announce(title(current));
  const here = () => go(node(t.current), 'explore');
  if (vis.has(t.current)) left.append(btn('fc-tool', 'Where I am', here));
  const unread = () => {
    const i = frontierList.indexOf(current);
    if (frontierList.length) go(frontierList[(i + 1) % frontierList.length], 'explore');
  };
  if (frontierList.length) {
    const b = btn('fc-tool', 'Unread', unread);
    b.append(' (' + frontierList.length + ')');
    left.append(b);
  }
  if (mode !== 'history') {
    for (const [key, label] of [['all', 'Everything'], ['hints', 'Hints']]) {
      const b = btn('fc-tool fc-switch', label, ev => {
        prefs[key] = !prefs[key];
        if (key === 'all') trace.length = 0;
        refresh();
        if (!ev.detail) body.querySelector('[data-switch="' + key + '"]').focus();
      });
      b.dataset.switch = key;
      b.setAttribute('aria-pressed', String(prefs[key]));
      right.append(b);
    }
  }
  return {
    close,
    key(k) {
      if (k === 'h' && vis.has(t.current)) { here(); return true; }
      if (k === 'u') { unread(); return true; }
      return 'pass';
    },
  };
}
