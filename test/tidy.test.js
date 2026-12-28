import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { lostLayout, tidy } from '../site/js/tidy.js';
import { compile } from './masm.js';

const flat = `.data
time BYTE "Execution  time: ; ",0
start DWORD ? ; start execution time
.code
main PROC
call GetMseconds ; EAX = milliseconds since midnight
mov start, eax ; save starting execution time
.IF eax > 5
sub eax, start
.ELSEIF eax < 3
inc eax
.ENDIF
again:
exit
main ENDP
END main`;

test('code pasted from a PDF gets its layout back', () => {
  assert.ok(lostLayout(flat));
  assert.equal(tidy(flat), `.data
    time  BYTE  "Execution  time: ; ",0
    start DWORD ?     ; start execution time
.code
main PROC
    call GetMseconds  ; EAX = milliseconds since midnight
    mov  start, eax   ; save starting execution time
    .IF eax > 5
        sub  eax, start
    .ELSEIF eax < 3
        inc  eax
    .ENDIF
again:
    exit
main ENDP
END main`);
  assert.ok(!lostLayout(tidy(flat)));
});

test('text that must not change is left alone', () => {
  for (const text of ['COMMENT !\n  two  spaces ; here\n!\n', 'mWrite <a  b>', "x BYTE 'it  is; \"ok\"', 0"]) {
    const kept = text.match(/two  spaces ; here|<a  b>|'it  is; "ok"'/)[0];
    assert.ok(tidy(text).includes(kept));
  }
});

const folder = join(import.meta.dirname, '../site/examples');
for (const name of readdirSync(folder).filter(f => f.endsWith('.asm'))) test(`tidying ${name} never changes the program`, () => {
  const original = readFileSync(join(folder, name), 'utf8').replace(/\r\n/g, '\n');
  const squashed = original.split('\n').map(l => l.trim()).join('\n');
  const image = text => { const b = compile([{ name, text }]); assert.ok(b.program, b.messages.join('\n')); return b.listing.match(/^[0-9A-F]{8} +[0-9A-F]+\b/gm); };
  for (const text of [original, squashed]) {
    const neat = tidy(text);
    assert.equal(neat.split('\n').length, text.split('\n').length);
    assert.equal(tidy(neat), neat);
    assert.deepEqual(image(neat), image(original));
  }
});
