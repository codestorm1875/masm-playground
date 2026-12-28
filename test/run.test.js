import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile, execute } from './masm.js';

const examples = join(import.meta.dirname, '../site/examples');
const program = (body, data = '') => `INCLUDE Irvine32.inc\nINCLUDE Macros.inc\n.data\n${data}\n.code\nmain PROC\n${body}\nexit\nmain ENDP\nEND main\n`;
function run(body, { data, ...options } = {}) {
  const built = compile([{ name: 'test.asm', text: program(body, data) }]);
  assert.ok(built.program, built.messages.join('\n'));
  return execute(built.program, options);
}

const expected = {
  'hello.asm': ['', /Hello, assembly!/],
  'add-numbers.asm': ['12\n-30\n', /The sum is -18/],
  'array-sum.asm': ['', /Total: 370\r\nAverage: 74/],
  'factorial.asm': ['', /12! = 479001600/],
  'reverse.asm': ['stressed\n', /desserts/],
  'files.asm': ['', /Bytes written: 33\r\nWritten by an assembly program/],
  'floats.asm': ['2\n', /\+1\.2566370E\+001/],
};
for (const [file, [input, output]] of Object.entries(expected)) {
  test(`example ${file}`, () => {
    const result = execute(compile([join(examples, file)]).program, { input });
    assert.equal(result.state, 'exit');
    assert.match(result.output, output);
  });
}
test('every listed example builds', () => {
  for (const [file] of JSON.parse(readFileSync(join(examples, 'index.json')))) assert.ok(compile([join(examples, file)]).program, file);
});

test('ReadInt reports bad input through the overflow flag', () => {
  const r = run('call ReadInt\njno good\nmWrite "bad"\ngood:', { input: 'abc\n' });
  assert.match(r.output, /<invalid integer>\r\nbad/);
});
test('faults name the source line', () => {
  const r = run('mov ebx, 0\nmov eax, 1\ncdq\ndiv ebx');
  assert.equal(r.state, 'fault');
  assert.equal(r.fault.line, 10);
  assert.match(r.fault.message, /division by zero/);
});
test('assembler errors name the source line', () => {
  const r = compile([{ name: 'test.asm', text: program('mov edx, al') }]);
  assert.equal(r.stage, 'assemble');
  assert.match(r.messages.join(), /test\.asm\(7\)/);
});
test('missing procedures are link errors', () => {
  const r = compile([{ name: 'a.asm', text: 'INCLUDE Irvine32.inc\nFoo PROTO\n.code\nmain PROC\ncall Foo\nexit\nmain ENDP\nEND main' }]);
  assert.equal(r.stage, 'link');
  assert.match(r.messages.join(), /_Foo@0/);
});
test('projects with several files link together', () => {
  const r = compile([
    { name: 'main.asm', text: 'INCLUDE Irvine32.inc\nTwice PROTO, n:DWORD\n.code\nmain PROC\nINVOKE Twice, 21\ncall WriteDec\nexit\nmain ENDP\nEND main' },
    { name: 'twice.asm', text: 'INCLUDE Irvine32.inc\n.code\nTwice PROC, n:DWORD\nmov eax, n\nadd eax, eax\nret\nTwice ENDP\nEND' },
  ]);
  assert.equal(execute(r.program).output, '42');
});
test('$ in a structure initializer follows MASM', () => {
  const r = run('mov esi, OFFSET list\nagain:\nmov eax, [esi].Node.value\ncall WriteDec\nmov esi, [esi].Node.next\ncmp [esi].Node.next, 0\njne again',
    { data: 'Node STRUCT\nvalue DWORD ?\nnext DWORD ?\nNode ENDS\nlist LABEL Node\ni = 0\nREPT 4\ni = i + 1\nNode <i, ($ + i * SIZEOF Node)>\nENDM\nNode <0,0>' });
  assert.equal(r.output, '1234');
});
test('printf handles floats and widths', () => {
  const r = run('INVOKE printf, ADDR f, 42, x', { data: 'f BYTE "%05d|%.2f",0\nx REAL8 3.14159' });
  assert.equal(r.output, '00042|3.14');
});

test('a program may declare its own .MODEL before including Irvine32', () => {
  const source = head => [{ name: 'model.asm', text: `${head}INCLUDE Irvine32.inc\n.code\nmain PROC\n  mov eax, 30000h\n  call WriteHex\n  exit\nmain ENDP\nEND main\n` }];
  for (const head of ['', '.686\n.MODEL FLAT, STDCALL\n.STACK\n', '.386\n.model flat,stdcall\n.stack 4096\n']) {
    const built = compile(source(head));
    assert.deepEqual(built.messages, []);
    assert.equal(execute(built.program).output, '00030000');
  }
  assert.match(compile(source('.686\n.model small\n')).messages.join('\n'), /Multiple \.MODEL/);
});
