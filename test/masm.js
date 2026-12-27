import { readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../site/js/build.js';
import { Machine } from '../site/js/runtime.js';
import { Console } from '../site/js/console.js';
import { makeKey } from '../site/js/keys.js';
import { fileKey } from '../site/js/wasi.js';

const site = join(dirname(fileURLToPath(import.meta.url)), '../site');
const module = new WebAssembly.Module(readFileSync(join(site, 'jwasm.wasm')));
export const includes = new Map(readdirSync(join(site, 'inc')).map(f => [fileKey(f), new Uint8Array(readFileSync(join(site, 'inc', f)))]));

export function compile(paths, extra = new Map()) {
  return build(module, paths.map(p => typeof p === 'string' ? { name: basename(p), text: readFileSync(p, 'latin1') } : p), new Map([...includes, ...extra]));
}

export function execute(program, { input = '', files = new Map(), args = '', limit = 3e7, now } = {}) {
  const console = new Console();
  console.log = [];
  let clock = Date.now();
  const machine = new Machine(program, { console, files, args, now: now ?? (() => clock) });
  const keys = [...input].map(c => makeKey(c)).filter(Boolean);
  let state;
  for (let used = 0; used < limit; used += 50000) {
    state = machine.run(50000);
    clock += 1;
    if (state === 'wait') {
      if (machine.wakeAt) { clock = Math.max(clock, machine.wakeAt); continue; }
      if (keys.length) { machine.keys.push(...keys.splice(0)); continue; }
      state = 'starved';
    }
    if (state !== 'running') break;
  }
  return { state, machine, console, output: Buffer.from(console.log).toString('latin1'), exitCode: machine.exitCode, fault: machine.fault };
}
