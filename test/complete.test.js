import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MACROS, PROCEDURES, suggest } from '../site/js/complete.js';
import { LIBRARY } from '../site/js/highlight.js';

const SOURCE = `INCLUDE Irvine32.inc
LIMIT = 10
.data
total DWORD 0
title1 BYTE "call me; maybe", 0
.code
main PROC
    LOCAL count:DWORD
again:
|
    exit
main ENDP
Triple PROC, amount:DWORD
    ret
Triple ENDP
END main
`;
const at = (typed, options, source = SOURCE) => { const text = source.replace('|', typed); return suggest(text, source.indexOf('|') + typed.length, options); };
const names = (...args) => at(...args).items.map(x => x.text);

test('suggested procedure names match the include files and the highlighter', () => {
  const read = f => readFileSync(new URL(`../site/inc/${f}`, import.meta.url), 'latin1');
  const declared = [...read('Irvine32.inc').matchAll(/^(\w+) PROTO/gm)].map(m => m[1]);
  assert.deepEqual(declared.filter(n => !PROCEDURES.includes(n)), []);
  assert.deepEqual(MACROS.filter(n => !new RegExp(`^${n} MACRO`, 'm').test(read('Macros.inc'))), []);
  assert.deepEqual([...PROCEDURES, ...MACROS].filter(n => !LIBRARY.has(n.toLowerCase())), []);
});

test('suggestions fit the place they are typed in', () => {
  assert.equal(names('    mo')[0], 'mov');
  assert.deepEqual(names('    call Tr'), ['Triple']);
  assert.ok(names('    call w').includes('WriteString'));
  assert.deepEqual(names('    jmp a'), ['again']);
  assert.deepEqual(names('    loop a'), ['again']);
  assert.deepEqual(names('    mov  edx, OFFSET t'), ['total', 'title1']);
  assert.equal(names('    mov  ea')[0], 'eax');
  assert.ok(names('    mov  eax, am').includes('amount'));
  assert.ok(names('    mov  eax, co').includes('count'));
  assert.ok(names('    mov  eax, LI').includes('LIMIT'));
  assert.deepEqual(names('    LOCAL x:SD'), ['SDWORD']);
  assert.ok(names('    .en').includes('.ENDIF'));
  assert.deepEqual(names('Other PR'), ['PROC', 'PROTO']);
  assert.equal(at('    WriteS').items[0].insert, 'call WriteString');
  assert.deepEqual(names('    MO').slice(0, 1), ['MOV']);
  assert.equal(names('INCLUDE I')[0], 'Irvine32.inc');
  assert.ok(names('    call He', { others: [{ name: 'b.asm', text: 'Helper PROC\nHelper ENDP' }] }).includes('Helper'));
});

test('the list stays out of the way', () => {
  for (const typed of ['    mov', '    m', '    ; mo', '    mWrite "mo', '    mov  eax, 10', '    mov  eax, eax', 'neW1', '    ']) assert.deepEqual(names(typed), [], typed);
  const data = '.data\n|\n.code\n';
  assert.deepEqual(names('mo', {}, data), []);
  assert.deepEqual(names('mo DW', {}, data), ['DWORD']);
  assert.ok(names('    ', { force: true }).length > 10);
});
