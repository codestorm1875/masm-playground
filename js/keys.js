import { encodeChar } from './console.js';

export const SHIFT = 0x10, CTRL = 0x08, ALT = 0x02, ENHANCED = 0x100;
const SCAN = {};
['`1234567890-=', 'qwertyuiop[]', "asdfghjkl;'", '\\zxcvbnm,./'].forEach((row, i) =>
  [...row].forEach((c, j) => { SCAN[c] = [0x29, 0x10, 0x1e, 0x2b][i] + j; }));
[...'1234567890-='].forEach((c, i) => { SCAN[c] = 2 + i; });
const SHIFTED = Object.fromEntries([...'~!@#$%^&*()_+{}:"|<>?'].map((c, i) => [c, "`1234567890-=[];'\\,./"[i]]));
const PUNCT = { ';': 0xba, '=': 0xbb, ',': 0xbc, '-': 0xbd, '.': 0xbe, '/': 0xbf, '`': 0xc0, '[': 0xdb, '\\': 0xdc, ']': 0xdd, "'": 0xde };
const NAMED = {
  Enter: [13, 0x1c, 13], Backspace: [8, 0x0e, 8], Tab: [9, 0x0f, 9], Escape: [27, 1, 27],
  ArrowLeft: [0, 0x4b, 0x25], ArrowUp: [0, 0x48, 0x26], ArrowRight: [0, 0x4d, 0x27], ArrowDown: [0, 0x50, 0x28],
  PageUp: [0, 0x49, 0x21], PageDown: [0, 0x51, 0x22], End: [0, 0x4f, 0x23], Home: [0, 0x47, 0x24],
  Insert: [0, 0x52, 0x2d], Delete: [0, 0x53, 0x2e],
};
for (let i = 1; i <= 12; i++) NAMED['F' + i] = [0, i <= 10 ? 0x3a + i : 0x4c + i, 0x6f + i];

export function makeKey(key, mods = 0) {
  if (key === '\n' || key === '\r') key = 'Enter';
  if (key === '\t') key = 'Tab';
  if (key === '\b') key = 'Backspace';
  if (NAMED[key]) {
    const [ascii, scan, vk] = NAMED[key];
    return { ascii, scan, vk, flags: mods | (vk >= 0x21 && vk <= 0x2e ? ENHANCED : 0) };
  }
  if ([...key].length !== 1) return null;
  if (key === ' ') return { ascii: 32, scan: 0x39, vk: 0x20, flags: mods };
  const base = SHIFTED[key] ?? key.toLowerCase();
  const letter = /[a-z]/.test(base) && base.length === 1;
  if (key !== base) mods |= SHIFT;
  let ascii = encodeChar(key);
  if (letter && mods & CTRL) ascii &= 31;
  if (mods & ALT) ascii = 0;
  return { ascii, scan: SCAN[base] ?? 0, vk: letter || /[0-9]/.test(base) ? base.toUpperCase().charCodeAt(0) : PUNCT[base] ?? 0, flags: mods };
}
