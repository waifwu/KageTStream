// Use the aliases in each installed script. No save data is read or written.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { titleSky } from '../js/title-sky.js';

for (const suffix of ['', '-ja', '-pt', '-es', '-it', '-chs', '-ru']) {
  const script = readFileSync(new URL('../data/script' + suffix + '.txt', import.meta.url), 'utf8');
  const numalias = new Map();
  for (const m of script.matchAll(/^numalias\s+(\w+)\s*,\s*(\d+)/gmi)) numalias.set(m[1].toLowerCase(), +m[2]);
  const nums = {};
  const engine = { numalias, nums, getNum: () => 1 }; // temporary unlocks should have no effect
  const set = name => {
    assert.ok(numalias.has(name), suffix + ' missing ' + name);
    nums[numalias.get(name)] = 1;
  };
  const check = (phase, stars) => assert.deepEqual(titleSky(engine), { phase, stars }, suffix + ' ' + phase);
  check('sunset', 0);
  set('twilight_aday');
  check('rose', 0);
  set('yume03');
  check('twilight', 0);
  set('fin_yume03');
  check('twilight', 4);
  set('finish_ep');
  check('night', 4);
  for (let i = 1; i <= 10; i++) set('fin_yume' + String(i).padStart(2, '0'));
  check('dawn', 1023);
}
console.log('All five title skies and dream stars passed in seven scripts.');
