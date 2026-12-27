import { build } from './build.js';
import { Machine } from './runtime.js';
import { Console } from './console.js';
import { fileKey } from './wasi.js';
import { stepper } from './stepping.js';
import { listCode, sourceLabels } from './disasm.js';
import { inspect, resolveAddress } from './inspect.js';

const INCLUDES = ['Irvine32.inc', 'SmallWin.inc', 'VirtualKeys.inc', 'Macros.inc'];
const SLICE = 20000, FRAME = 30;

let machine = null, screen = null, mode = 'idle', breakpoints = new Set(), stops = new Set(), step = null, memoryAt = 0;
const look = () => inspect(machine, memoryAt);
let lastPaint = 0, timer = 0;
const post = (type, data = {}) => self.postMessage({ type, ...data });
const channel = new MessageChannel();
channel.port1.onmessage = () => loop();

const get = async path => {
  const response = await fetch(new URL(path, import.meta.url));
  if (!response.ok) throw new Error(`Could not load ${path} (${response.status})`);
  return response.arrayBuffer();
};
const ready = (async () => {
  const [wasm, ...includes] = await Promise.all([get('../jwasm.wasm'), ...INCLUDES.map(n => get(`../inc/${n}`))]);
  return { module: await WebAssembly.compile(wasm), includes: new Map(INCLUDES.map((n, i) => [fileKey(n), new Uint8Array(includes[i])])) };
})();
ready.then(() => post('ready'), e => post('broken', { message: e.message }));

function paint(force) {
  const now = performance.now();
  if (!force && now - lastPaint < FRAME) return;
  lastPaint = now;
  post('screen', screen.update());
}

function finish(kind, data = {}) {
  mode = 'idle';
  clearTimeout(timer);
  paint(true);
  post(kind, { ...data, snapshot: look() });
}

function pause() {
  mode = 'paused';
  const at = machine.locate();
  paint(true);
  post('paused', { file: at?.file, line: at?.line, snapshot: look() });
}

function resolveStops() {
  stops = new Set();
  if (!machine) return;
  for (const { file, line, address } of breakpoints) {
    if (address) { stops.add(address); continue; }
    const same = machine.program.lines.filter(l => l.file === file && l.line >= line);
    const nearest = Math.min(...same.map(l => l.line));
    const found = same.find(l => l.line === nearest);
    if (found) stops.add(found.address);
  }
}

function stopTest() {
  if (step) return () => step(stops);
  return stops.size ? () => stops.has(machine.cpu.eip) : null;
}

function loop() {
  if (mode !== 'running') return;
  clearTimeout(timer);
  const until = performance.now() + 12, stop = stopTest();
  let state;
  do state = machine.run(SLICE, stop); while (state === 'running' && performance.now() < until);
  if (state === 'exit') return finish('exit', { code: machine.exitCode });
  if (state === 'fault') return finish('fault', machine.fault);
  if (state === 'stopped') { step = null; return pause(); }
  if (state === 'wait') {
    paint(true);
    if (machine.wakeAt) timer = setTimeout(loop, Math.max(0, machine.wakeAt - Date.now()));
    else post('waiting');
    return;
  }
  paint(false);
  channel.port2.postMessage(0);
}

function resume(kind) {
  if (mode !== 'paused') return;
  step = kind && stepper(machine, kind);
  mode = 'running';
  post('running');
  loop();
}

const handlers = {
  async run({ sources, files, args, debug, breakpoints: marks }) {
    const { module, includes } = await ready;
    mode = 'idle';
    clearTimeout(timer);
    const data = new Map(files.map(f => [fileKey(f.name), f.data]));
    const result = build(module, sources, new Map([...includes, ...data]));
    post('built', { ok: !!result.program, stage: result.stage, messages: result.messages, listing: result.listing });
    if (!result.program) return;
    result.program.labels = sourceLabels(result.program, sources);
    screen = new Console();
    machine = new Machine(result.program, {
      console: screen, args,
      files: new Map([...data, ...sources.map(s => [fileKey(s.name), new TextEncoder().encode(s.text)])]),
      onFile: (name, bytes) => post('file', { name, data: bytes.slice() }),
      onDialog: dialog => post('dialog', dialog),
    });
    memoryAt = result.program.variables[0]?.address ?? result.program.regions.at(-1).start;
    post('code', { code: listCode(machine) });
    breakpoints = new Set(marks);
    resolveStops();
    step = null;
    if (debug) { pause(); return; }
    mode = 'running';
    post('running');
    loop();
  },
  key({ keys }) {
    if (!machine || mode !== 'running') return;
    machine.keys.push(...keys);
    loop();
  },
  answer({ value }) { if (machine) { machine.dialog = value; loop(); } },
  stop() { if (mode !== 'idle') finish('stopped'); },
  step: ({ kind }) => resume(kind),
  memory({ query, move }) {
    if (!machine) return;
    const to = query === undefined ? memoryAt + move : resolveAddress(machine, query);
    if (to === null) { post('lost', { query }); return; }
    memoryAt = Math.max(0, to) >>> 0;
    if (mode !== 'running') post('look', { snapshot: look() });
  },
  resume: () => resume(null),
  breakpoints({ breakpoints: marks }) { breakpoints = new Set(marks); resolveStops(); },
};

self.onmessage = ({ data }) => Promise.resolve(handlers[data.type](data)).catch(e => {
  mode = 'idle';
  post('broken', { message: e.message });
});
