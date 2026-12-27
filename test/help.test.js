import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from './masm.js';
import { Machine } from '../site/js/runtime.js';
import { Console } from '../site/js/console.js';
import { listCode } from '../site/js/disasm.js';
import { inspect } from '../site/js/inspect.js';
import { DIRECTIVES, LIBRARY, REGISTERS } from '../site/js/highlight.js';
import { explainDirective, explainFlag, explainInstruction, explainLibrary, explainNumber, explainRegister, explainSlot, explainWord } from '../site/js/help.js';

const examples = join(import.meta.dirname, '../site/examples');

test('every coloured word has an explanation', () => {
  assert.deepEqual([...REGISTERS].filter(w => !explainRegister(w)), []);
  assert.deepEqual([...LIBRARY].filter(w => !explainLibrary(w)), []);
  assert.deepEqual([...DIRECTIVES].filter(w => !explainDirective(w)), []);
});

test('every Irvine32 procedure has an explanation', () => {
  const names = [...readFileSync(join(examples, '../inc/Irvine32.inc'), 'latin1').matchAll(/^(\w+) PROTO/gm)].map(m => m[1]);
  assert.ok(names.length > 40);
  assert.deepEqual(names.filter(n => !explainLibrary(n)), []);
});

test('every instruction in the examples has an explanation', () => {
  const missing = new Set();
  for (const file of readdirSync(examples).filter(f => f.endsWith('.asm'))) {
    const machine = new Machine(compile([join(examples, file)]).program, { console: new Console(), files: new Map(), args: '' });
    for (const { text } of listCode(machine)) { const name = text.split(' ')[0]; if (name !== 'BYTE' && !explainInstruction(name)) missing.add(name); }
  }
  assert.deepEqual([...missing], []);
});

test('register cards show the current value and its parts', () => {
  const eax = explainRegister('EAX', [['EAX', 0xfffffff6]]);
  assert.equal(Object.fromEntries(eax.rows).Signed, '-10');
  assert.deepEqual(eax.parts.map(p => `${p.name} ${p.bits} ${p.value}`), ['EAX 32 FFFFFFF6h', 'AX 16 FFF6h', 'AH 8 FFh', 'AL 8 F6h']);
  assert.equal(Object.fromEntries(explainRegister('ah', [['EAX', 0x4142]]).rows).Character, "'A'");
});

test('numbers are converted from any base', () => {
  const decimal = t => Object.fromEntries(explainNumber(t).rows).Decimal;
  assert.deepEqual(['0FFh', '1010b', '17o', '25', '10d'].map(decimal), ['255', '10', '15', '25', '10']);
});

test('conditional jumps, flags and operators are explained in context', () => {
  assert.match(explainInstruction('jl').name, /less \(signed\)/);
  assert.equal(explainFlag('ZF', 1).rows[0][1], '1 (set)');
  assert.equal(explainWord('and', { first: true }).name, 'Bitwise AND');
  assert.equal(explainWord('and').name, 'Assembly-time operator');
});

test('stack slots are named from the procedure frame', () => {
  const text = 'INCLUDE Irvine32.inc\n.code\nmain PROC\n push 5\n call twice\n exit\nmain ENDP\ntwice PROC, n:DWORD\n LOCAL t:DWORD\n mov eax, n\n mov t, eax\n ret\ntwice ENDP\nEND main\n';
  const { program } = compile([{ name: 'a.asm', text }]);
  const machine = new Machine(program, { console: new Console(), files: new Map(), args: '' });
  const stop = program.lines.find(l => l.line === 12).address;
  machine.run(1000, () => machine.cpu.eip === stop);
  const s = inspect(machine, 0x402000);
  assert.deepEqual(s.stack.slice(0, 4).map(x => explainSlot(x, s).name), ['Local variable t', 'Saved EBP', 'Return address', 'Parameter n']);
});

test('register cards say how many bits the register has', () => {
  const size = name => explainRegister(name).size;
  assert.deepEqual(['eax', 'ebp', 'eip', 'ax', 'si', 'ah', 'dl', 'cs', 'st'].map(size), ['32-bit', '32-bit', '32-bit', '16-bit', '16-bit', '8-bit', '8-bit', '16-bit', '80-bit']);
  assert.deepEqual(explainRegister('ah').parts.filter(p => p.on).map(p => p.name), ['AH']);
  assert.equal(explainRegister('esi').parts.length, 2);
  assert.equal(explainRegister('eip').parts, null);
});
