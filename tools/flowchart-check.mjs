// Run from web/ with node tools/flowchart-check.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFlow, layoutFlow, choiceBranches, simulateDay } from '../js/flowchart-model.js';
import { Engine } from '../js/engine.js';

const src = readFileSync(new URL('../data/script.txt', import.meta.url), 'utf8');
const model = parseFlow(src);
const chart = layoutFlow(model, { bands: true });
const visible = new Set(chart.byId.keys());
const seen = new Map([...visible].map(id => [id, true]));
const decisions = chart.nodes.filter(n => n.outs.some(e => e.kind === 'choice'));
assert.equal(decisions.length, 57);
for (const n of decisions) {
  const branches = choiceBranches(chart, n, visible, seen);
  assert.equal(branches.length, n.outs.length);
  for (const { edge, middle, ends } of branches) {
    assert.ok(ends.length);
    assert.ok([...middle, ...ends].some(m => m.id === edge.to));
    assert.ok(middle.every(m => !decisions.includes(m)));
  }
}
const breakfast = chart.byId.get('f3');
const fog = new Set(['f3', 'f4', 'f6', 'f10', 'f15']);
const short = choiceBranches(chart, breakfast, fog, new Map([['f3', true]]));
assert.deepEqual(short.map(b => b.ends.map(n => n.id)), [['f4'], ['f10']]);
assert.deepEqual(short[1].middle.map(n => n.id), ['f6']);
const days = [];
const engine = new Engine(src, { storage: { loadGlobals: () => null }, onDayComplete: path => days.push(path) });
const walk = simulateDay(model, () => 0, () => 0);
assert.ok(walk.ended);
for (const id of walk.path) engine.markLabel(id);
const oldPath = engine.dayPath;
engine.markLabel('endofplay');
assert.deepEqual(days, [walk.path]);
assert.equal(engine.dayPath, null);
engine.markLabel('f500');
engine.markLabel('f1');
assert.deepEqual(oldPath, walk.path);
engine.resetLocal();
engine.markLabel('endofplay');
engine.replaying = true;
for (const id of walk.path) engine.markLabel(id);
engine.markLabel('endofplay');
assert.equal(days.length, 1);
console.log('Checked all 57 decisions, unread boundaries, day recording, reset and replay.');

// A rewind or a loaded slot restores the exact prefix and leaves old saves usable.
const inert = { serialize: () => ({}), restore: async () => {}, present() {} };
Object.assign(engine.host, { text: inert, gfx: inert, audio: { stopSe() {}, stopBgm() {} } });
engine.resetLocal();
engine.markLabel('f500');
engine.markLabel('f1');
const snap = engine.takeSnapshot(1, false);
engine.markLabel('f3');
await engine.applySnapshot(snap, true);
assert.deepEqual(engine.dayPath, ['f500', 'f1']);
await engine.applySnapshot({ ...snap, dayPath: undefined }, false);
assert.equal(engine.dayPath, null);
const street = choiceBranches(chart, chart.byId.get('f155'), visible, seen);
assert.deepEqual(street.find(b => b.edge.to === 'f157').ends.map(n => n.id), ['f158']);
console.log('Checked rewind, old saves and the shared street junction.');
