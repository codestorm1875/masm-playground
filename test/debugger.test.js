import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from './masm.js';
import { Machine } from '../site/js/runtime.js';
import { Console } from '../site/js/console.js';
import { listCode, sourceLabels } from '../site/js/disasm.js';
import { inspect, resolveAddress } from '../site/js/inspect.js';
import { stepper } from '../site/js/stepping.js';

const text = `INCLUDE Irvine32.inc
Point STRUCT
  x WORD ?
  y DWORD ?
Point ENDS
.data
greeting BYTE "Hi",0
list DWORD 1,2,3
small SBYTE -1
ratio REAL8 2.5
spot Point <7,9>
.code
main PROC
  mov ecx, 2
again:
  loop again
  push 5
  call twice
  exit
main ENDP
twice PROC, n:DWORD
  LOCAL total:SDWORD
  mov eax, n
  add eax, eax
  neg eax
  mov total, eax
  ret
twice ENDP
END main
`;
const sources = [{ name: 'a.asm', text }];
function load() {
  const { program, messages } = compile(sources);
  assert.ok(program, messages?.join('\n'));
  program.labels = sourceLabels(program, sources);
  return new Machine(program, { console: new Console(), files: new Map(), args: '' });
}
const address = (machine, line) => machine.program.lines.find(l => l.line === line).address;

test('variables show their declared types and values', () => {
  const { variables } = inspect(load(), 0x402000);
  assert.deepEqual(variables.map(v => [v.name, v.type, v.value]), [
    ['greeting', 'BYTE[3]', '"Hi"'], ['list', 'DWORD[3]', '1, 2, 3'], ['small', 'SBYTE', '-1'], ['ratio', 'REAL8', '2.5'], ['spot', variables[4].type, '{x: 7, y: 9}'],
  ]);
});

test('parameters and locals follow the current procedure', () => {
  const machine = load(), ret = address(machine, 27);
  assert.equal(machine.run(1000, () => machine.cpu.eip === ret), 'stopped');
  const s = inspect(machine, 0x402000);
  assert.equal(s.procedure, 'twice');
  assert.deepEqual(Object.fromEntries(s.locals.map(v => [v.name, v.value])), { n: '5', total: '-10' });
});

test('every line number exists in the source', () => {
  for (const l of load().program.lines) assert.ok(l.line <= text.split('\n').length, String(l.line));
});

test('the listing covers all code and names labels', () => {
  const machine = load(), rows = listCode(machine);
  for (let i = 1; i < rows.length; i++) assert.equal(rows[i].address, rows[i - 1].address + rows[i - 1].bytes.length);
  assert.ok(rows.some(r => r.text === 'loop again'));
  assert.ok(rows.some(r => r.text === 'call twice'));
  assert.ok(rows.some(r => r.label === 'again'));
});

test('memory can be found by variable, register or address', () => {
  const machine = load();
  assert.equal(resolveAddress(machine, 'LIST'), machine.program.variables[1].address);
  assert.equal(resolveAddress(machine, 'esp'), machine.cpu.r[4] >>> 0);
  assert.equal(resolveAddress(machine, '402000h'), 0x402000);
  assert.equal(resolveAddress(machine, 'nowhere'), null);
});

function path(machine, kinds) {
  return kinds.map(kind => {
    const step = stepper(machine, kind);
    assert.equal(machine.run(100000, () => step(new Set())), 'stopped');
    return machine.locate()?.line;
  });
}

test('next line stays in the procedure, even after a push', () => {
  assert.deepEqual(path(load(), ['over', 'over', 'over', 'over', 'over']), [16, 16, 17, 18, 19]);
});

test('step into enters a procedure and step out returns from it', () => {
  const machine = load();
  path(machine, ['over', 'over', 'over', 'over']);
  assert.deepEqual(path(machine, ['into', 'into', 'out']).slice(0, 2), [21, 23]);
  assert.equal(machine.locate().line, 19);
});

test('step out ignores returns from nested calls whose arguments are already pushed', () => {
  const { program } = compile([{ name: 'a.asm', text: `INCLUDE Irvine32.inc
.code
main PROC
  call outer
  nop
  exit
main ENDP
outer PROC
  push 1
  call inner
  nop
  ret
outer ENDP
inner PROC, n:DWORD
  mov eax, n
  ret
inner ENDP
END main
` }]);
  const machine = new Machine(program, { console: new Console(), files: new Map(), args: '' });
  path(machine, ['into', 'into']);
  assert.equal(machine.locate().line, 10);
  assert.deepEqual(path(machine, ['out']), [5]);
});

test('only the real return address is described as going back to Windows', () => {
  const machine = load();
  assert.equal(inspect(machine, 0).stack[0].note, 'back to Windows');
  machine.cpu.view.setInt32(machine.cpu.r[4], -10, true);
  assert.equal(inspect(machine, 0).stack[0].note, null);
});
