// node tools/italian-check.mjs: the Italian script's accents (tools/extract.py --it reads them back
// from the signs the patch types them as), its daily messages, and the interface against the other
// languages'.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { Engine, variableText } from '../js/engine.js';
import { choiceTranslator } from '../js/guide.js';
import { IT } from '../js/i18n-it.js';
import { setLang, t, when } from '../js/i18n.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const manifest = JSON.parse(read('data/manifest.json'));
assert(manifest.files.includes('script-it.txt'), 'data/script-it.txt is not in the manifest');
const pictures = manifest.files.filter((s) => s.startsWith('it/'));
for (const f of pictures) assert(fs.existsSync(path.join(root, 'data', f)), 'missing: ' + f);

// the script: no sign left standing for a letter in the text, and none turned into one in the code
const script = read('data/script-it.txt');
const english = read('data/script.txt');
const kept = />>\d+|\[(?:v\d|H|Awakening)\]|official~nya/g;       // the staff room's extras, left in English
let accented = 0, messages = 0;
script.split('\n').forEach((l, i) => {
  const at = 'line ' + (i + 1) + ': ' + l;
  if (/^\s*;/.test(l)) return;
  const shown = [...l.matchAll(/mov\s+\$(msgline\d+|4\d\d\d)\s*,\s*"([^"]*)"/g)];
  if (shown.length) {
    for (const [, name, s] of shown) {
      assert(!/[[\]{}~+<>$#¶￠￢]/.test(s), at);
      if (!name.startsWith('msgline') || !s) continue;
      messages++;
      assert(!/\^/.test(variableText(s)), at);
    }
    return;
  }
  l.split('`').forEach((part, k) => {
    if (k % 2) {
      assert(!/[[\]{}~+<>&$¶￠￢]/.test(part.replace(kept, '')), at);
      if (/[àèéìòùÀÈÉÌÒÙ]/.test(part)) accented++;
    } else assert(!/[àèéìòùÀÈÉÌÒÙ]/.test(part), at);
  });
});
assert(accented > 8000, 'only ' + accented + ' pieces of text have an accent');

// words that meet at the full width of the window's line stand on two lines
assert.equal(variableText('x'.repeat(44) + 'due^tre'), '`' + 'x'.repeat(44) + '\ndue tre`');
assert.equal(variableText('x'.repeat(44) + '@due^tre'), '`' + 'x'.repeat(44) + '@\ndue tre`');
assert.equal(variableText('x'.repeat(44) + '^due'), '`' + 'x'.repeat(44) + ' due`');

// every scene is there, and every choice the English script offers is read through its counterpart
const host = { lang: 'it', storage: { loadGlobals: () => null }, audio: {}, onWarn: () => {} };
const engine = new Engine(script, host);
const ref = new Engine(english, { ...host, lang: 'en' });
for (const name of ref.labels.keys()) if (/^s\d+$/.test(name)) assert(engine.labels.has(name), 'missing scene: ' + name);
assert.equal(typeof choiceTranslator(script, english), 'function');

// the interface: every word the other languages translate, but the names that read the same
const i18n = read('js/i18n.js');
const table = (name) => {
  const start = i18n.indexOf('const ' + name + ' = {') + ('const ' + name + ' = ').length;
  return vm.runInNewContext('(' + i18n.slice(start, i18n.indexOf('\n};', start) + 2) + ')');
};
const same = new Set(['Kagetsu Tohya', 'Imogirisou', 'Arcueid', 'Ciel', 'Akiha', 'Hisui', 'Kohaku', 'Tsukihime fan disc',
  'Auto', 'auto', ', ', 'macOS · Apple silicon']);
for (const name of ['JA', 'PT', 'ES', 'RU']) for (const k of Object.keys(table(name))) if (!same.has(k)) assert(k in IT, 'no Italian for: ' + k);
setLang('it');
assert.equal(t('Settings'), 'Impostazioni');
assert.equal(t('Saved in No. 3.'), 'Salvato in Memoria 3.');
assert.equal(t('12 of 229 scenes read'), '12 di 229 scene lette');
assert.equal(t('Begins with “a day” on the story’s page.'), 'Comincia con “un giorno” nella pagina della storia.');
assert(when(new Date(2026, 0, 2, 3, 4).getTime()).includes('02/01'));
setLang('en');
console.log('Italian checks passed: ' + accented + ' pieces of text with accents, ' + messages + ' daily message lines; '
  + Object.keys(IT).length + ' interface words; ' + pictures.length + ' pictures.');
