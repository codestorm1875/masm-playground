import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL(`../site/${name}`, import.meta.url), 'utf8');
const themes = Object.fromEntries([...read('style.css').matchAll(/^(?:(?::root, )?\[data-theme=([\w-]+)\]) \{([^}]*)\}/gm)]
  .map(([, name, body]) => [name, Object.fromEntries([...body.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(m => [m[1], m[2]]))]));
const light = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('the picker lists exactly the themes in the stylesheet', () => {
  const listed = [...read('index.html').matchAll(/<button value="([\w-]+)"><span class="swatch" data-theme="([\w-]+)"/g)];
  for (const [, value, swatch] of listed) assert.equal(value, swatch);
  assert.deepEqual(listed.map(m => m[1]).sort(), Object.keys(themes).sort());
  assert.equal(listed.length, 10);
});

for (const [name, colors] of Object.entries(themes)) test(`${name} is complete and readable`, () => {
  assert.deepEqual(Object.keys(colors).sort(), Object.keys(themes.dark).sort());
  const low = [];
  const check = (front, back, least) => {
    const ratio = contrast(colors[front], colors[back]);
    if (ratio < least) low.push(`${front} on ${back}: ${ratio.toFixed(2)}, needs ${least}`);
  };
  for (const c of ['ink', 'soft', 'string', 'number', 'directive', 'register', 'library', 'label', 'regname', 'changed', 'error', 'accent'])
    for (const back of ['bg', 'panel']) check(c, back, 4.5);
  check('comment', 'bg', 4.5);
  for (const back of ['bg', 'panel']) check('faint', back, 3);
  for (const c of ['comment', 'string', 'number', 'directive', 'register', 'library', 'label'])
    for (const back of ['here', 'error-bg', 'found']) check(c, back, 2.5);
  for (const back of ['bar', 'raised', 'error-bg', 'found']) check('ink', back, 4.5);
  check('on-accent', 'accent', 4.5);
  assert.deepEqual(low, []);
});
