import { highlight } from './highlight.js';
import { suggest } from './complete.js';
import { lostLayout, tidy } from './tidy.js';
import { makeKey, SHIFT, CTRL, ALT } from './keys.js';
import { explainByte, explainFlag, explainInstruction, explainPanel, explainRegister, explainSlot, explainWord } from './help.js';

const $ = id => document.getElementById(id);
const SHARED = location.hash.startsWith('#code=');
const STORE = SHARED ? 'masm.shared' : 'masm.work';
const SOURCE = /\.(asm|inc)$/i;

const ui = { code: $('code'), paint: $('paint'), gutter: $('gutter'), tabs: $('tabs'), problems: $('problems'), screen: $('screen'), keys: $('keys'), status: $('status') };
let project = { files: [], active: 0, breakpoints: [] };
let state = 'loading', mark = null, listing = '', screenBase = 0, screenRows = new Map(), outputs = new Set();
let worker, restarting = false;

function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $('toast').classList.remove('show'), 3500);
}

function save() {
  try { localStorage.setItem(STORE, JSON.stringify(project)); } catch { toast('Your browser would not save this. Download a copy to keep it.'); }
}

const active = () => project.files[project.active];

function drawTabs() {
  ui.tabs.replaceChildren(...project.files.map((file, i) => {
    const tab = document.createElement('div');
    tab.className = 'tab' + (i === project.active ? ' on' : '');
    const name = document.createElement('button');
    name.textContent = file.name;
    name.setAttribute('aria-current', i === project.active);
    name.title = i === project.active ? 'Click again to rename' : file.name;
    name.onclick = () => i === project.active ? rename(i) : select(i);
    tab.append(name);
    if (project.files.length > 1) {
      const close = document.createElement('button');
      close.className = 'close';
      close.textContent = '×';
      close.setAttribute('aria-label', `Delete ${file.name}`);
      close.onclick = () => remove(i);
      tab.append(close);
    }
    return tab;
  }));
}

function select(i) {
  project.active = i;
  ui.code.value = active().text;
  drawTabs();
  drawCode();
  save();
}

function drawCode() {
  const { text, name } = active();
  ui.paint.innerHTML = SOURCE.test(name) ? highlight(text) : highlight('').trim() + text.replace(/[&<]/g, c => c === '&' ? '&amp;' : '&lt;') + '\n';
  const count = text.split('\n').length;
  const points = new Set(project.breakpoints.filter(b => b.file === name).map(b => b.line));
  if (ui.gutter.childElementCount !== count) {
    ui.gutter.replaceChildren(...Array.from({ length: count }, (_, i) => {
      const b = document.createElement('button');
      b.textContent = i + 1;
      b.tabIndex = -1;
      b.dataset.line = i + 1;
      return b;
    }));
  }
  [...ui.gutter.children].forEach((b, i) => {
    const line = i + 1, here = mark && mark.file === name && mark.line === line;
    b.className = (points.has(line) ? 'point ' : '') + (here ? mark.kind : '');
    b.title = points.has(line) ? 'Remove breakpoint' : 'Pause here when running';
  });
  const band = $('band');
  band.hidden = !(mark && mark.file === name);
  if (!band.hidden) {
    band.className = mark.kind;
    band.style.top = `calc(var(--pad) + ${mark.line - 1} * var(--line))`;
  }
  scrollSync();
}

function scrollSync() {
  const { scrollTop, scrollLeft } = ui.code;
  ui.paint.style.transform = `translate(${-scrollLeft}px, ${-scrollTop}px)`;
  ui.gutter.style.transform = `translateY(${-scrollTop}px)`;
  $('band').style.transform = `translateY(${-scrollTop}px)`;
}

function setMark(file, line, kind) {
  mark = line ? { file, line, kind } : null;
  const i = project.files.findIndex(f => f.name === file);
  if (mark && i >= 0) {
    if (i !== project.active) select(i);
    const height = parseFloat(getComputedStyle(ui.code).lineHeight), y = (line - 1) * height;
    if (y < ui.code.scrollTop + height || y > ui.code.scrollTop + ui.code.clientHeight - 3 * height) ui.code.scrollTop = y - ui.code.clientHeight / 3;
  }
  drawCode();
}

function goTo(file, line, kind = 'error') {
  openPanel('edit');
  show('code');
  const i = project.files.findIndex(f => f.name.toLowerCase() === file.toLowerCase());
  if (i < 0) return;
  if (i !== project.active) select(i);
  const start = active().text.split('\n').slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
  const end = active().text.indexOf('\n', start);
  ui.code.focus();
  ui.code.setSelectionRange(start, end < 0 ? active().text.length : end);
  setMark(file, line, kind);
}

function ask({ title, text = '', value = null, buttons }) {
  const dialog = $('ask'), input = $('ask-input');
  $('ask-title').textContent = title;
  $('ask-text').textContent = text;
  input.hidden = value === null;
  input.value = value ?? '';
  return new Promise(resolve => {
    let answer = null;
    $('ask-buttons').replaceChildren(...buttons.map(([label, result], i) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.className = i === 0 ? 'primary' : '';
      b.type = i === 0 ? 'submit' : 'button';
      b.onclick = e => { e.preventDefault(); answer = result === true ? input.value.trim() : result; dialog.close(); };
      return b;
    }));
    dialog.onclose = () => resolve(answer);
    dialog.showModal();
    if (value !== null) input.select();
  });
}

function validName(name, except = -1) {
  if (!/^[\w][\w .-]*\.\w+$/.test(name)) return 'Use a simple name with an extension, like sum.asm or data.txt.';
  if (project.files.some((f, i) => i !== except && f.name.toLowerCase() === name.toLowerCase())) return `There is already a file called ${name}.`;
  return null;
}

async function rename(i) {
  const old = project.files[i].name;
  const name = await ask({ title: 'Rename file', value: old, buttons: [['Rename', true], ['Cancel', null]] });
  if (!name || name === old) return;
  const problem = validName(name, i);
  if (problem) return toast(problem);
  project.breakpoints.forEach(b => { if (b.file === old) b.file = name; });
  project.files[i].name = name;
  drawTabs(); drawCode(); save();
}

async function add() {
  const name = await ask({ title: 'New file', text: 'All .asm files in the project are built together. Only one of them should end with "END main".', value: 'procs.asm', buttons: [['Create', true], ['Cancel', null]] });
  if (!name) return;
  const problem = validName(name);
  if (problem) return toast(problem);
  project.files.push({ name, text: /\.asm$/i.test(name) ? 'INCLUDE Irvine32.inc\n\n.code\n\nEND\n' : '' });
  select(project.files.length - 1);
}

async function remove(i) {
  const { name } = project.files[i];
  if (!await ask({ title: `Delete ${name}?`, text: 'This cannot be undone.', buttons: [['Delete', 'yes'], ['Keep it', null]] })) return;
  project.files.splice(i, 1);
  project.breakpoints = project.breakpoints.filter(b => b.file !== name);
  select(Math.max(0, project.active - (i <= project.active ? 1 : 0)));
}

const encoder = new TextEncoder();
const toBytes = f => f.latin ? Uint8Array.from(f.text, c => c.charCodeAt(0)) : encoder.encode(f.text);

function setState(next, message) {
  if (next === 'waiting') openPanel('output');
  state = next;
  const busy = next === 'running' || next === 'waiting', paused = next === 'paused';
  $('run').disabled = $('debug').disabled = busy || paused || next === 'loading';
  $('stop').disabled = !busy && !paused;
  for (const id of ['resume', 'step', 'over', 'out', 'instruction', 'restart']) $(id).disabled = !paused;
  ui.status.textContent = message;
  ui.status.dataset.state = next;
  document.body.dataset.state = next;
}

function run(debug = false) {
  if (state === 'loading' || state === 'running' || state === 'waiting' || state === 'paused') return;
  mark = null;
  drawCode();
  problems([]);
  ui.screen.replaceChildren(ui.keys);
  screenRows = new Map();
  screenBase = 0;
  before = null;
  codePoints = new Set();
  outputs = new Set();
  if (debug) panels(true);
  show(debug ? 'debugger' : 'console');
  setState('running', 'Building…');
  worker.postMessage({
    type: 'run', debug, args: $('args').value.trim(), breakpoints: allPoints(),
    sources: project.files.filter(f => SOURCE.test(f.name)).map(({ name, text }) => ({ name, text: text.replace(/\r?\n/g, '\r\n') })),
    files: project.files.filter(f => !SOURCE.test(f.name)).map(f => ({ name: f.name, data: toBytes(f) })),
  });
  if (!debug && !phone.matches && !showing('output')) toast('The console is closed. Open it with the Panels button.');
  if (!debug) ui.keys.focus({ preventScroll: true });
}

function problems(messages) {
  if (messages.length) openPanel('edit');
  ui.problems.hidden = !messages.length;
  $('problem-list').replaceChildren(...messages.map(text => {
    const at = /^\s*(.+?)\((\d+)\)\s*:\s*(.*)$/.exec(text);
    const item = document.createElement('li');
    item.className = /warning/i.test(text) ? 'warning' : 'error';
    if (at && project.files.some(f => f.name.toLowerCase() === at[1].toLowerCase())) {
      const b = document.createElement('button');
      const where = document.createElement('b');
      where.textContent = `${at[1]}, line ${at[2]}`;
      b.append(where, ' ' + at[3]);
      b.onclick = () => goTo(at[1], Number(at[2]));
      item.append(b);
    } else item.textContent = text;
    return item;
  }));
}

let cursor = { x: 0, y: 0, top: 0, total: 0 }, settled = 0;
function followCursor() {
  const box = ui.screen, size = parseFloat(getComputedStyle(box).fontSize), row = size * 1.3;
  box.style.paddingBottom = `${cursor.total > 25 ? Math.max(10, box.clientHeight - 10 - 25 * row) : 10}px`;
  if (cursor.total > 25 && Math.abs(box.scrollTop - settled) > row * 2) return;
  box.scrollTop = Math.max(cursor.top && cursor.top * row + 10, (cursor.y + 1) * row + 20 - box.clientHeight);
  box.scrollLeft = Math.max(0, (cursor.x + 2) * size * .6 + 20 - box.clientWidth);
  settled = box.scrollTop;
}

function drawScreen({ first, total, lines, x, y, visible }) {
  for (const [n, runs] of lines) {
    let row = screenRows.get(n);
    if (!row) {
      row = document.createElement('div');
      row.className = 'row';
      row.dataset.n = n;
      let after = null;
      for (let k = n - 1; k >= first && !after; k--) after = screenRows.get(k);
      if (after) after.after(row); else ui.screen.prepend(row);
      screenRows.set(n, row);
    }
    row.replaceChildren(...runs.map(([attr, text]) => {
      const s = document.createElement('span');
      s.textContent = text;
      if (attr !== 7) s.className = `f${attr & 15} b${attr >> 4 & 15}`;
      return s;
    }));
  }
  for (; screenBase < first; screenBase++) { screenRows.get(screenBase)?.remove(); screenRows.delete(screenBase); }
  ui.keys.style.setProperty('--x', x);
  ui.keys.style.setProperty('--y', y - first);
  ui.keys.classList.toggle('blind', !visible);
  cursor = { x, y: y - first, top: Math.max(0, total - 25 - first), total };
  followCursor();
}

let before = null, codeRows = new Map(), codePoints = new Set(), code = [];
const hex = (v, n = 8) => (v >>> 0).toString(16).toUpperCase().padStart(n, '0');
function el(tag, kind, text, props = {}) {
  const e = document.createElement(tag);
  if (kind) e.className = kind;
  if (text !== undefined) e.textContent = text;
  return Object.assign(e, props);
}
const WIDTH = { BYTE: 1, SBYTE: 1, WORD: 2, SWORD: 2, DWORD: 4, SDWORD: 4, REAL4: 4, PTR: 4, QWORD: 8, SQWORD: 8, REAL8: 8, REAL10: 10 };
function pointsTo(address) {
  for (const v of before?.variables ?? []) {
    const [, type, count = 1] = /^(\w+)(?:\[(\d+)\])?$/.exec(v.type) ?? [];
    const past = address - v.address;
    if (past >= 0 && past < (WIDTH[type] ?? 1) * count) return v.name + (past ? ` + ${past} bytes` : '');
  }
  return null;
}
const helps = (element, card) => { element.help = card; return element; };
const goMemory = query => { worker.postMessage({ type: 'memory', query }); if (matchMedia('(max-width: 860px)').matches) $('memory-panel').scrollIntoView({ block: 'start' }); };
const link = (kind, text, address, title) => el('button', 'jump ' + kind, text, { title, onclick: () => goMemory(hex(address)) });

function drawCodeList() {
  const names = new Map(project.files.map(f => [f.name, f.text.split('\n')]));
  codeRows = new Map();
  let shown = '';
  const out = [];
  for (const c of code) {
    if (c.label) out.push(el('div', 'code-label', c.label + ':'));
    const key = c.line ? `${c.file}:${c.line}` : shown;
    if (c.line && key !== shown) {
      shown = key;
      out.push(el('button', 'code-source', `${c.line}  ${(names.get(c.file)?.[c.line - 1] ?? '').trim()}`, { title: 'Show this line in the editor', onclick: () => reveal(c.file, c.line) }));
    }
    const row = el('div', 'code-row'), [, name, rest] = /^(\S+)(.*)$/.exec(c.text);
    const text = el('span', 'ins');
    text.append(helps(el('b', '', name), () => explainInstruction(name)));
    for (const part of rest.split(/(\b(?:e?(?:[abcd]x|[sd]i|[sb]p)|[abcd][lh]|st(?:\(\d\))?)\b|\b\d[\dA-F]*h?\b)/)) {
      if (/^(e|[abcd][xlh]$|[sd]i$|[sb]p$|st)/.test(part) && part.length < 6) text.append(helps(el('span', 't-register', part), () => explainRegister(part.replace(/\(.*/, ''), before?.regs, pointsTo)));
      else if (/^\d/.test(part)) text.append(helps(el('span', 't-number', part), () => explainWord(part)));
      else if (part) text.append(part);
    }
    row.append(el('button', 'address', hex(c.address), { title: 'Pause here', onclick: () => toggleAddress(c) }), helps(el('span', 'bytes', c.bytes.map(b => hex(b, 2)).join(' ')), () => ({ title: 'Machine code', name: `${c.bytes.length} byte${c.bytes.length > 1 ? 's' : ''}`, body: 'What the processor actually reads. The assembler turned your instruction into these bytes.', rows: [] })), text);
    codeRows.set(c.address, row);
    out.push(row);
  }
  $('listing-rows').replaceChildren(...out);
  document.querySelector('#machine-code .empty').hidden = !!code.length;
  drawPoints();
}
function drawPoints() {
  for (const c of code) {
    const on = codePoints.has(c.address) || (c.line && project.breakpoints.some(b => b.file === c.file && b.line === c.line));
    codeRows.get(c.address).classList.toggle('point', !!on);
  }
}
const allPoints = () => [...project.breakpoints, ...[...codePoints].map(address => ({ address }))];
const sendPoints = () => { worker.postMessage({ type: 'breakpoints', breakpoints: allPoints() }); drawPoints(); };
function toggleAddress(c) {
  if (c.line) return toggleLine(c.file, c.line);
  if (!codePoints.delete(c.address)) codePoints.add(c.address);
  sendPoints();
}
function toggleLine(file, line) {
  const i = project.breakpoints.findIndex(b => b.file === file && b.line === line);
  if (i >= 0) project.breakpoints.splice(i, 1); else project.breakpoints.push({ file, line });
  sendPoints();
  drawCode();
  save();
}
function reveal(file, line) { show('code'); goTo(file, line, 'found'); }

function drawMachine(s) {
  const was = (kind, key) => before?.[kind].find(x => (Array.isArray(x) ? x[0] : x.address) === key);
  const pair = (name, value, changed, address) => {
    const d = helps(el('div', 'reg' + (changed ? ' changed' : '')), () => explainRegister(name.replace(/\(.*/, ''), before?.regs, pointsTo));
    d.append(el('span', 'name', name), address === undefined ? el('b', '', value) : link('', value, address, ''));
    return d;
  };
  $('regs').replaceChildren(
    ...s.regs.map(([n, v]) => pair(n, hex(v), before && was('regs', n)[1] !== v, v)),
    pair('EIP', hex(s.eip), false),
    pair('EFL', hex(s.eflags), before && before.eflags !== s.eflags));
  $('flags').replaceChildren(...s.flags.map(([n, v]) => helps(el('span', 'flag' + (v ? ' set' : '') + (before && was('flags', n)[1] !== v ? ' changed' : ''), `${n} ${v}`), () => explainFlag(n, v))));
  $('fpu').replaceChildren(...s.fpu.map(([n, v]) => pair(n, v, before && was('fpu', n)?.[1] !== v)));
  $('fpu-part').hidden = !s.fpu.length;
  const table = kind => s[kind].map(v => {
    const old = was(kind, v.address), row = el('div', 'var' + (before && before.procedure === s.procedure && old && old.value !== v.value ? ' changed' : ''));
    row.append(link('t-label', v.name, v.address, ''), helps(el('span', 'type', v.type), () => explainWord(v.type.replace(/\[.*/, ''))), el('b', '', v.value));
    helps(row, () => explainWord(v.name, { snapshot: { locals: [], variables: [v], regs: [] } }));
    return row;
  });
  $('locals').replaceChildren(...table('locals'));
  $('locals-title').textContent = `Parameters and locals in ${s.procedure}`;
  $('locals-part').hidden = !s.locals.length;
  $('variables').replaceChildren(...(s.variables.length ? table('variables') : [el('p', 'empty', 'This program has no named variables.')]));
  $('stack').replaceChildren(...s.stack.map(x => {
    const old = was('stack', x.address), row = el('div', 'slot' + (before && (!old || old.value !== x.value) ? ' changed' : ''));
    row.append(el('span', 'address', hex(x.address)), link('', hex(x.value), x.value, ''), el('span', 'note', x.note ?? (x.value < 1e6 || x.value > 0xfff00000 ? String(x.value | 0) : '')), el('span', 'marks', x.marks.length ? '← ' + x.marks.join(', ') : ''));
    helps(row, () => explainSlot(x, s));
    return row;
  }));
  drawMemory(s.memory);
  for (const row of document.querySelectorAll('.code-row.here')) row.classList.remove('here');
  const here = codeRows.get(s.eip);
  if (here && state !== 'done') { here.classList.add('here'); within(here); }
  before = s;
}
function within(row) {
  const box = row.closest('.scroll'), a = row.getBoundingClientRect(), b = box.getBoundingClientRect();
  if (a.top < b.top + 30 || a.bottom > b.bottom - 30) box.scrollTop += a.top - b.top - b.height / 3;
}
function drawMemory({ address, bytes, label }) {
  const old = before?.memory.address === address ? before.memory.bytes : null, width = 8, rows = [];
  for (let i = 0; i < bytes.length; i += width) {
    const row = el('div', 'mem'), part = bytes.slice(i, i + width);
    row.append(el('span', 'address', hex(address + i)));
    const cells = el('span', 'cells');
    part.forEach((b, k) => cells.append(helps(el('i', b === null ? 'none' : (old && old[i + k] !== b ? 'changed' : b ? '' : 'zero'), b === null ? '··' : hex(b, 2)), () => b === null ? null : explainByte(address, bytes, i + k))));
    row.append(cells, el('span', 'ascii', part.map(b => b >= 32 && b < 127 ? String.fromCharCode(b) : '·').join('')));
    rows.push(row);
  }
  $('memory').replaceChildren(...rows);
  $('memory').title = label ? `Starts at ${label}` : '';
}

function show(view) {
  document.body.dataset.view = view;
  for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.view === view);
  if (view === 'code') scrollSync();
}
function panels(on) {
  document.body.classList.toggle('debugging', on);
  arrange();
}

function addOutput({ name, data }) {
  const text = String.fromCharCode(...data.subarray(0, 200000));
  const i = project.files.findIndex(f => f.name.toLowerCase() === name.toLowerCase());
  if (i >= 0 && SOURCE.test(project.files[i].name)) return;
  if (i >= 0) Object.assign(project.files[i], { text, latin: true });
  else if (project.files.length < 40) project.files.push({ name, text, latin: true });
  outputs.add(name);
}

function ended() {
  if (outputs.size) {
    drawTabs();
    if (outputs.has(active().name)) { ui.code.value = active().text; drawCode(); }
    save();
    toast(`Your program wrote ${[...outputs].join(', ')}. Open it from the tabs.`);
  }
}

const BUTTONS = [
  [['OK', 1]], [['OK', 1], ['Cancel', 2]], [['Abort', 3], ['Retry', 4], ['Ignore', 5]],
  [['Yes', 6], ['No', 7], ['Cancel', 2]], [['Yes', 6], ['No', 7]], [['Retry', 4], ['Cancel', 2]], [['Cancel', 2], ['Try Again', 10], ['Continue', 11]],
];

const events = {
  ready() { setState('ready', 'Ready'); },
  broken({ message }) { setState('failed', 'Something went wrong'); problems([`The playground hit a problem: ${message}. Try reloading the page.`]); },
  built({ ok, stage, messages, listing: text }) {
    problems(messages);
    listing = text ?? '';
    $('listing').disabled = !listing;
    if (!ok) {
      setState('failed', stage === 'link' ? 'Could not link' : 'Could not assemble');
      const first = messages.map(m => /^\s*(.+?)\((\d+)\)/.exec(m)).find(Boolean);
      show('code');
      if (first) setMark(project.files.find(f => f.name.toLowerCase() === first[1].toLowerCase())?.name, Number(first[2]), 'error');
    }
  },
  running() { mark = null; drawCode(); setState('running', 'Running'); ui.keys.focus({ preventScroll: true }); },
  waiting() { if (matchMedia('(max-width: 860px)').matches) show('console'); setState('waiting', 'Waiting for you to type'); },
  screen: drawScreen,
  code({ code: list }) { code = list; drawCodeList(); },
  look({ snapshot }) { const keep = before; before = null; drawMemory(snapshot.memory); before = keep ? { ...keep, memory: snapshot.memory } : keep; },
  lost({ query }) { toast(`Nothing called "${query}". Try a variable name, a register or a hex address.`); },
  paused({ file, line, snapshot }) { panels(true); show('debugger'); setState('paused', line ? `Paused at line ${line}` : 'Paused'); setMark(file, line, 'here'); drawMachine(snapshot); },
  exit({ code, snapshot }) { setState('done', `Finished, exit code ${code | 0}`); drawMachine(snapshot); ended(); },
  stopped({ snapshot }) { setState('done', 'Stopped'); setMark(null); drawMachine(snapshot); ended(); if (restarting) { restarting = false; run(true); } },
  fault({ message, file, line, snapshot }) {
    setState('failed', 'Crashed');
    problems([line ? `${file}(${line}) : ${message}` : message]);
    setMark(file, line, 'error');
    drawMachine(snapshot);
    show('code');
    ended();
  },
  file: addOutput,
  async dialog({ text, caption, style }) {
    const buttons = BUTTONS[style & 15] ?? BUTTONS[0];
    const value = await ask({ title: caption.trim() || 'Message', text, buttons });
    worker.postMessage({ type: 'answer', value: value ?? buttons.at(-1)[1] });
    ui.keys.focus({ preventScroll: true });
  },
};

const send = keys => { if (keys.length) { worker.postMessage({ type: 'key', keys }); if (state === 'waiting') setState('running', 'Running'); } };

ui.keys.addEventListener('keydown', e => {
  if (e.isComposing || e.keyCode === 229) return;
  if ((e.ctrlKey || e.metaKey) && /^[cvxa]$/i.test(e.key) && !e.altKey) return;
  if (state !== 'running' && state !== 'waiting') return;
  if (e.key === 'F5' || (e.key === 'Tab' && e.shiftKey)) return;
  const key = makeKey(e.key, (e.shiftKey ? SHIFT : 0) | (e.ctrlKey ? CTRL : 0) | (e.altKey ? ALT : 0));
  if (!key) return;
  e.preventDefault();
  send([key]);
});
ui.keys.addEventListener('input', () => {
  const text = ui.keys.value;
  ui.keys.value = '';
  send([...text.replace(/\r\n/g, '\n')].map(c => makeKey(c)).filter(Boolean));
});
ui.keys.addEventListener('beforeinput', e => {
  if (e.inputType === 'deleteContentBackward') { e.preventDefault(); send([makeKey('Backspace')]); }
  if (e.inputType === 'insertLineBreak') { e.preventDefault(); send([makeKey('Enter')]); }
});
ui.screen.addEventListener('click', () => { if (!String(getSelection())) ui.keys.focus({ preventScroll: true }); });

ui.code.addEventListener('input', e => {
  active().text = ui.code.value;
  delete active().latin;
  if (mark) mark = null;
  drawCode();
  clearTimeout(save.timer);
  save.timer = setTimeout(save, 300);
  const typing = e.inputType === 'insertCompositionText' || (e.inputType === 'insertText' && e.data?.length === 1);
  if (typing || (e.inputType === 'deleteContentBackward' && !choices.hidden)) offer(); else closeChoices();
});
ui.code.addEventListener('scroll', () => { scrollSync(); if (!choices.hidden) placeChoices(); });

const choices = $('choices');
let offered = { from: 0, items: [] }, chosen = 0;
function closeChoices() {
  choices.hidden = true;
  ui.code.removeAttribute('aria-activedescendant');
}
function choose(i) {
  chosen = (i + offered.items.length) % offered.items.length;
  [...choices.children].forEach((row, n) => row.setAttribute('aria-selected', n === chosen));
  choices.children[chosen].scrollIntoView({ block: 'nearest' });
  ui.code.setAttribute('aria-activedescendant', `choice-${chosen}`);
}
function placeChoices() {
  const r = ui.code.getBoundingClientRect(), style = getComputedStyle(ui.code), pad = parseFloat(style.paddingLeft), height = parseFloat(style.lineHeight);
  const width = $('ruler').getBoundingClientRect().width * parseFloat(style.fontSize) / 100;
  const lines = ui.code.value.slice(0, offered.from).split('\n');
  let column = 0;
  for (const c of lines.at(-1)) column += c === '\t' ? 4 - column % 4 : 1;
  const left = r.left + pad + column * width - ui.code.scrollLeft, top = r.top + pad + (lines.length - 1) * height - ui.code.scrollTop;
  if (top < r.top - height || top > r.bottom) return closeChoices();
  const { offsetWidth: w, offsetHeight: h } = choices, below = top + height + h + 4 < innerHeight;
  choices.style.left = `${Math.max(8, Math.min(left - 9, innerWidth - w - 8))}px`;
  choices.style.top = `${below ? top + height + 2 : Math.max(8, top - h - 2)}px`;
}
function offer(force = false) {
  if ((layout.suggest === false && !force) || !SOURCE.test(active().name) || ui.code.selectionStart !== ui.code.selectionEnd) return closeChoices();
  offered = suggest(ui.code.value, ui.code.selectionStart, { others: project.files.filter(f => f !== active() && SOURCE.test(f.name)), force });
  if (!offered.items.length) return closeChoices();
  hideHint();
  choices.replaceChildren(...offered.items.map((x, i) => {
    const row = document.createElement('div'), name = document.createElement('b'), about = document.createElement('span');
    row.id = `choice-${i}`;
    row.setAttribute('role', 'option');
    name.className = x.kind && `t-${x.kind}`;
    name.textContent = x.text;
    about.textContent = x.detail;
    row.append(name, about);
    return row;
  }));
  choices.hidden = false;
  choose(0);
  placeChoices();
}
function accept() {
  const { insert } = offered.items[chosen];
  closeChoices();
  ui.code.focus();
  ui.code.setSelectionRange(offered.from, ui.code.selectionEnd);
  document.execCommand('insertText', false, insert);
  closeChoices();
}
/** Returns true when the open list used the key. */
function choiceKey(e) {
  if ((e.ctrlKey || e.metaKey) && e.code === 'Space') { e.preventDefault(); offer(true); return true; }
  if (choices.hidden || e.isComposing) return false;
  if (e.ctrlKey || e.metaKey || e.altKey || /^(ArrowLeft|ArrowRight|Home|End|PageUp|PageDown)$/.test(e.key)) { closeChoices(); return false; }
  if (e.key === 'ArrowDown') choose(chosen + 1);
  else if (e.key === 'ArrowUp') choose(chosen - 1);
  else if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) accept();
  else if (e.key === 'Escape') closeChoices();
  else return false;
  e.preventDefault();
  return true;
}
choices.addEventListener('pointerdown', e => e.preventDefault());
choices.addEventListener('mousedown', e => e.preventDefault());
choices.addEventListener('click', e => {
  const i = [...choices.children].indexOf(e.target.closest('[role=option]'));
  if (i >= 0) { chosen = i; accept(); }
});
ui.code.addEventListener('blur', closeChoices);
ui.code.addEventListener('pointerdown', closeChoices);
addEventListener('resize', () => { if (!choices.hidden) placeChoices(); });
ui.code.addEventListener('paste', e => {
  const text = (e.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n');
  const start = ui.code.selectionStart, line = ui.code.value.slice(0, start).split('\n').at(-1);
  if (!SOURCE.test(active().name) || line.trim() || !lostLayout(text)) return;
  const neat = tidy(text);
  if (neat === text) return;
  e.preventDefault();
  ui.code.setSelectionRange(start - line.length, ui.code.selectionEnd);
  document.execCommand('insertText', false, neat);
  toast('The pasted code had lost its spacing, so it was tidied up.');
});
function tidyFile() {
  if (!SOURCE.test(active().name)) return toast('Only .asm and .inc files can be tidied.');
  openPanel('edit');
  const old = ui.code.value, neat = tidy(old);
  if (neat === old) return toast('The spacing is already tidy.');
  const line = old.slice(0, ui.code.selectionStart).split('\n').length, { scrollTop } = ui.code;
  show('code');
  ui.code.focus();
  ui.code.select();
  document.execCommand('insertText', false, neat);
  const at = neat.split('\n').slice(0, line).join('\n').length;
  ui.code.setSelectionRange(at, at);
  ui.code.scrollTop = scrollTop;
  toast('Spacing tidied. Ctrl+Z undoes it.');
}
$('tidy').onclick = tidyFile;
let escaped = false;
ui.code.addEventListener('keydown', e => {
  if (choiceKey(e)) return;
  if (e.key === 'Tab' && !escaped && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); document.execCommand('insertText', false, '    '); }
  if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
    const line = ui.code.value.slice(0, ui.code.selectionStart).split('\n').at(-1);
    e.preventDefault();
    document.execCommand('insertText', false, '\n' + /^[ \t]*/.exec(line)[0]);
  }
  escaped = e.key === 'Escape';
});
ui.gutter.addEventListener('click', e => {
  const line = Number(e.target.dataset?.line);
  if (!line) return;
  toggleLine(active().name, line);
});

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
async function share() {
  const json = JSON.stringify(project.files.map(f => [f.name, f.text, f.latin ? 1 : 0]));
  const packed = await through(encoder.encode(json), new CompressionStream('deflate-raw'));
  let binary = '';
  for (const b of packed) binary += String.fromCharCode(b);
  const url = `${location.origin}${location.pathname}#code=${btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
  try { await navigator.clipboard.writeText(url); toast('Link copied. Anyone who opens it gets a copy of this code.'); }
  catch { await ask({ title: 'Copy this link', value: url, buttons: [['Done', null]] }); }
}
async function unpack(hash) {
  const binary = atob(hash.replace(/-/g, '+').replace(/_/g, '/'));
  const data = await through(Uint8Array.from(binary, c => c.charCodeAt(0)), new DecompressionStream('deflate-raw'));
  return JSON.parse(new TextDecoder().decode(data)).slice(0, 40).map(([name, text, latin]) => ({ name: String(name), text: String(text), ...(latin ? { latin: true } : {}) }));
}

async function loadExample(file) {
  const response = await fetch(`examples/${file}`);
  if (!response.ok) return toast('That example could not be loaded.');
  const text = (await response.text()).replace(/\r\n/g, '\n');
  const at = project.files.findIndex(f => f.name === file);
  if (at >= 0) { openPanel('edit'); select(at); return; }
  const lone = project.files.filter(f => /\.asm$/i.test(f.name));
  if (lone.length && !await ask({ title: 'Open this example?', text: `It replaces the files you have open now (${project.files.map(f => f.name).join(', ')}). Download or share them first if you want to keep them.`, buttons: [['Replace my files', 'yes'], ['Cancel', null]] })) return;
  project = { files: [{ name: file, text }], active: 0, breakpoints: [] };
  mark = null;
  problems([]);
  openPanel('edit');
  select(0);
}

$('run').onclick = () => run();
$('debug').onclick = () => run(true);
$('stop').onclick = () => worker.postMessage({ type: 'stop' });
$('resume').onclick = () => worker.postMessage({ type: 'resume' });
for (const [id, kind] of [['step', 'into'], ['over', 'over'], ['out', 'out'], ['instruction', 'instruction']]) $(id).onclick = () => worker.postMessage({ type: 'step', kind });
$('restart').onclick = () => { worker.postMessage({ type: 'stop' }); restarting = true; };
$('panels').onclick = () => {
  const on = !DEBUG.some(showing);
  if (on && DEBUG.every(id => layout.closed.includes(id))) layout.closed = layout.closed.filter(id => !DEBUG.includes(id));
  panels(on);
  show(on ? 'debugger' : 'code');
  layout.panels = on;
  keepLayout();
};
$('views').onclick = e => { if (e.target.dataset.view) show(e.target.dataset.view); };
function closeMenus() {
  for (const [button, menu] of [['more', 'tools'], ['file', 'file-menu'], ['view', 'view-menu']]) {
    $(menu).classList.remove('open');
    $(button).setAttribute('aria-expanded', false);
  }
}
for (const [button, menu] of [['more', 'tools'], ['file', 'file-menu'], ['view', 'view-menu']]) {
  $(button).onclick = () => {
    const open = !$(menu).classList.contains('open');
    closeMenus();
    $(menu).classList.toggle('open', open);
    $(button).setAttribute('aria-expanded', open);
  };
}
document.addEventListener('click', e => { if (!e.target.closest('#file, #more, #examples, #view, #view-menu, .shut')) closeMenus(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenus(); });

let layout = { panels: true, hints: true, sizes: {} };
try { layout = { ...layout, ...JSON.parse(localStorage.getItem('masm.layout')) }; } catch { layout.sizes = {}; }
const PANELS = ['edit', 'machine-code', 'output', 'state', 'stack-panel', 'memory-panel'], DEBUG = PANELS.filter(id => id !== 'edit' && id !== 'output');
if (!Array.isArray(layout.order) || [...layout.order].sort().join() !== [...PANELS].sort().join()) layout.order = [...PANELS];
layout.closed = Array.isArray(layout.closed) ? PANELS.filter(id => layout.closed.includes(id)) : [];
if (layout.closed.length === PANELS.length) layout.closed = [];
const keepLayout = () => { try { localStorage.setItem('masm.layout', JSON.stringify(layout)); } catch { return; } };
const places = [...document.querySelectorAll('.place')], phone = matchMedia('(max-width: 860px)');
const panelName = id => document.querySelector(`[data-panel="${id}"]`).textContent;
const showing = id => !layout.closed.includes(id) && (!DEBUG.includes(id) || document.body.classList.contains('debugging'));
/** Puts each panel in its place and gives the room of closed ones to the rest. Phones always use the standard order. */
function arrange() {
  const order = phone.matches ? PANELS : layout.order, focused = document.activeElement;
  const moved = order.map((id, i) => [$(id), places[i]]).filter(([panel, place]) => panel.parentElement !== place);
  const scrolled = moved.flatMap(([panel]) => [panel, ...panel.querySelectorAll('.scroll, #screen, #code, #tabs')]).map(x => [x, x.scrollTop, x.scrollLeft]);
  for (const [panel, place] of moved) place.prepend(panel);
  const full = order.map(showing), [side, top, bottom, state, stack, memory] = full;
  const mid = top || bottom, raw = stack || memory, right = state || raw, main = mid || right;
  places.forEach((place, i) => {
    place.classList.toggle('gone', !full[i]);
    const shut = place.querySelector('.shut'), label = `Close ${panelName(order[i])}`;
    shut.title = label;
    shut.setAttribute('aria-label', label);
  });
  const set = (x, name, on) => x.classList.toggle(name, on);
  set(document.body, 'bar-only', !side);
  set($('side'), 'fill', side && !main);
  set(document.querySelector('main'), 'gone', !main);
  set($('mid'), 'gone', !mid); set($('mid'), 'fill', !right);
  set($('right'), 'gone', !right); set($('raw'), 'gone', !raw);
  set(places[1], 'fill', !bottom); set(places[3], 'fill', !raw); set(places[4], 'fill', !memory);
  const lines = { '--side': side && main, '--top': top && bottom, '--mid': mid && right, '--state': state && raw, '--stack': stack && memory };
  for (const divider of document.querySelectorAll('.divider')) set(divider, 'gone', !lines[divider.dataset.size]);
  for (const button of document.querySelectorAll('[data-panel]')) button.setAttribute('aria-checked', showing(button.dataset.panel));
  const on = DEBUG.some(showing);
  $('panels').setAttribute('aria-pressed', on);
  $('panels').textContent = on ? 'Hide debugger panels' : 'Show debugger panels';
  for (const [x, y, z] of scrolled) { x.scrollTop = y; x.scrollLeft = z; }
  if (moved.length && focused !== document.activeElement && focused.isConnected) focused.focus({ preventScroll: true });
  scrollSync();
}
function openPanel(id) {
  if (phone.matches || showing(id)) return;
  if (DEBUG.includes(id) && !document.body.classList.contains('debugging')) {
    layout.closed = [...new Set([...layout.closed, ...DEBUG])];
    layout.panels = true;
    document.body.classList.add('debugging');
  }
  layout.closed = layout.closed.filter(x => x !== id);
  arrange();
  keepLayout();
}
function closePanel(id) {
  if (PANELS.filter(showing).length < 2) return toast('This is the last open panel.');
  layout.closed.push(id);
  arrange();
  keepLayout();
}
places.forEach((place, i) => { place.querySelector('.shut').onclick = () => { closePanel(layout.order[i]); $('view').focus(); }; });
$('view-menu').onclick = e => {
  const id = e.target.dataset.panel;
  if (id) showing(id) ? closePanel(id) : openPanel(id);
};
$('reset').onclick = () => {
  Object.assign(layout, { order: [...PANELS], closed: [], panels: true });
  for (const divider of document.querySelectorAll('.divider')) resize(divider, null);
  panels(true);
  keepLayout();
};
phone.addEventListener('change', arrange);

document.addEventListener('pointerdown', e => {
  const handle = e.target.closest?.('.panel h2, .tabbar'), from = handle?.closest('.place');
  if (!from || phone.matches || e.button || e.target.closest('.shut, #add, .close') || (e.pointerType === 'touch' && e.target.closest('.tab'))) return;
  const start = [e.clientX, e.clientY];
  let moving = false, target = null;
  const move = e => {
    if (!moving && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 6) return;
    if (!moving) {
      moving = true;
      handle.setPointerCapture(e.pointerId);
      document.body.classList.add('moving');
      from.classList.add('held');
    }
    hideHint();
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.place') ?? null;
    if (over === target) return;
    target?.classList.remove('target');
    target = over === from ? null : over;
    target?.classList.add('target');
  };
  const finish = drop => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', cancel);
    removeEventListener('keydown', key, true);
    document.body.classList.remove('moving');
    from.classList.remove('held');
    target?.classList.remove('target');
    if (!drop || !target) return;
    const a = places.indexOf(from), b = places.indexOf(target);
    [layout.order[a], layout.order[b]] = [layout.order[b], layout.order[a]];
    arrange();
    keepLayout();
  };
  const up = () => finish(true), cancel = () => finish(false);
  const key = e => { if (e.key === 'Escape' && moving) { e.preventDefault(); e.stopPropagation(); finish(false); } };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', cancel);
  addEventListener('keydown', key, true);
});
function resize(divider, percent) {
  const name = divider.dataset.size;
  if (percent === null) { delete layout.sizes[name]; document.body.style.removeProperty(name); }
  else {
    layout.sizes[name] = Math.round(Math.max(12, Math.min(85, percent)) * 10) / 10;
    document.body.style.setProperty(name, layout.sizes[name] + '%');
  }
}
for (const divider of document.querySelectorAll('.divider')) {
  const box = divider.parentElement, before = divider.previousElementSibling;
  const sideways = () => getComputedStyle(box).flexDirection === 'row';
  const portion = () => sideways() ? before.offsetWidth / box.clientWidth * 100 : before.offsetHeight / box.clientHeight * 100;
  const saved = layout.sizes[divider.dataset.size];
  if (Number.isFinite(saved)) resize(divider, saved);
  divider.onpointerdown = e => { e.preventDefault(); divider.setPointerCapture(e.pointerId); divider.classList.add('dragging'); };
  divider.onpointermove = e => {
    if (!divider.hasPointerCapture(e.pointerId)) return;
    const r = box.getBoundingClientRect();
    resize(divider, sideways() ? (e.clientX - r.left) / r.width * 100 : (e.clientY - r.top) / r.height * 100);
  };
  divider.onlostpointercapture = () => { divider.classList.remove('dragging'); keepLayout(); };
  divider.ondblclick = () => { resize(divider, null); keepLayout(); };
  divider.onkeydown = e => {
    const move = { ArrowLeft: -2, ArrowUp: -2, ArrowRight: 2, ArrowDown: 2 }[e.key];
    if (!move) return;
    e.preventDefault();
    resize(divider, portion() + move);
    keepLayout();
  };
}
panels(layout.panels !== false);

const hint = $('hint');
let hintTimer = 0, hintKey = null;
function hideHint() {
  clearTimeout(hintTimer);
  hintKey = null;
  hint.hidden = true;
}
function showHint(card, box) {
  if (!card) return hideHint();
  const top = el('p', 'hint-top');
  top.append(el('b', '', card.title), ' ', el('span', '', card.name));
  if (card.size) top.append(el('span', 'size', card.size));
  hint.replaceChildren(top);
  if (card.body) hint.append(el('p', '', card.body));
  if (card.parts) {
    const bits = el('div', 'bits');
    for (const part of card.parts) {
      const cell = el('div', part.on ? 'on' : '');
      cell.style.gridColumn = `${(32 - part.from - part.bits) / 8 + 1} / span ${part.bits / 8}`;
      cell.append(el('b', '', part.name), el('span', '', `${part.bits}-bit`), part.value ? el('span', '', part.value) : '');
      bits.append(cell);
    }
    hint.append(bits);
  }
  if (card.rows.length) {
    const list = el('dl');
    for (const [name, value] of card.rows) list.append(name ? el('dt', '', name) : '', el('dd', name ? '' : 'wide', value));
    hint.append(list);
  }
  hint.hidden = false;
  const { offsetWidth: w, offsetHeight: h } = hint, below = box.bottom + 8 + h < innerHeight;
  hint.style.left = `${Math.max(8, Math.min(box.left, innerWidth - w - 8))}px`;
  hint.style.top = `${Math.max(8, below ? box.bottom + 8 : box.top - h - 8)}px`;
}
function hintSoon(key, card, box, delay = 350) {
  if (key === hintKey) return;
  const open = !hint.hidden;
  hideHint();
  if (layout.hints === false || key === null || !choices.hidden) return;
  hintKey = key;
  hintTimer = setTimeout(() => showHint(card(), box), open ? 80 : delay);
}
const helped = e => { let t = e.target; while (t && !t.help) t = t.parentElement; return t; };

function wordAt(x, y) {
  const r = ui.code.getBoundingClientRect(), style = getComputedStyle(ui.code), size = parseFloat(style.fontSize);
  const pad = parseFloat(style.paddingLeft), height = parseFloat(style.lineHeight), width = $('ruler').getBoundingClientRect().width * size / 100;
  const n = Math.floor((y - r.top - pad + ui.code.scrollTop) / height), column = Math.floor((x - r.left - pad + ui.code.scrollLeft) / width);
  const line = active()?.text.split('\n')[n];
  if (line === undefined || column < 0) return null;
  const starts = [];
  let at = 0;
  for (const c of line) { starts.push(at); at += c === '\t' ? 4 - at % 4 : 1; }
  const code = line.replace(/"[^"]*"?|'[^']*'?|;.*/g, m => ' '.repeat(m.length));
  for (const m of code.matchAll(/\.?[\w@$?]+/g)) {
    const from = starts[m.index], to = from + m[0].length;
    if (column < from || column >= to) continue;
    const left = r.left + pad + from * width - ui.code.scrollLeft, top = r.top + pad + n * height - ui.code.scrollTop;
    const first = /^\s*(?:[\w@$?]+::?\s*)?(?:rep\w*\s+)?$/i.test(code.slice(0, m.index));
    return { word: m[0], first, key: `${n}:${m.index}`, box: { left, top, bottom: top + height } };
  }
  return null;
}

document.addEventListener('pointerover', e => {
  if (e.pointerType === 'touch' || e.target === ui.code) return;
  const t = helped(e);
  hintSoon(t ?? null, () => t.help(), t?.getBoundingClientRect());
});
ui.code.addEventListener('pointermove', e => {
  if (e.pointerType === 'touch' || e.buttons || !SOURCE.test(active()?.name ?? '')) return hideHint();
  const at = wordAt(e.clientX, e.clientY);
  hintSoon(at?.key ?? null, () => explainWord(at.word, { first: at.first, snapshot: before, pointsTo }), at?.box, 450);
});
document.addEventListener('pointerleave', hideHint);
document.addEventListener('click', e => {
  const t = helped(e);
  if (e.pointerType === 'touch' && t && !e.target.closest('button')) hintSoon(t, () => t.help(), t.getBoundingClientRect(), 0);
  else hideHint();
});
document.addEventListener('focusin', e => {
  const t = helped(e);
  if (t && e.target.matches(':focus-visible')) hintSoon(t, () => t.help(), t.getBoundingClientRect());
});
document.addEventListener('keydown', hideHint);
document.addEventListener('scroll', hideHint, true);
for (const heading of document.querySelectorAll('.panel h2')) if (explainPanel(heading.textContent)) helps(heading, () => explainPanel(heading.textContent));
function setHints(on) {
  layout.hints = on;
  $('hints').textContent = on ? 'Turn off explanations' : 'Turn on explanations';
  if (!on) hideHint();
}
setHints(layout.hints !== false);
function setSuggest(on) {
  layout.suggest = on;
  $('suggest').textContent = on ? 'Turn off suggestions' : 'Turn on suggestions';
  if (!on) closeChoices();
}
setSuggest(layout.suggest !== false);
$('suggest').onclick = () => { setSuggest(layout.suggest === false); keepLayout(); };
const theme = value => { document.documentElement.dataset.theme = value; };
const themes = [...$('theme-list').children];
let keptTheme = 'dark';
function placeThemes() {
  const box = $('theme-box'), phone = $('more').offsetParent !== null;
  const at = $(phone ? 'more' : 'theme').getBoundingClientRect();
  const left = phone ? at.right - box.offsetWidth : at.left;
  box.style.setProperty('--left', `${Math.max(8, Math.min(left, innerWidth - box.offsetWidth - 8))}px`);
  box.style.setProperty('--top', `${at.bottom + 4}px`);
}
addEventListener('resize', () => { if ($('theme-box').open) placeThemes(); });
$('theme').onclick = () => {
  keptTheme = document.documentElement.dataset.theme;
  for (const button of themes) button.setAttribute('aria-pressed', button.value === keptTheme);
  $('theme-box').showModal();
  placeThemes();
  (themes.find(button => button.value === keptTheme) ?? themes[0]).focus();
};
$('theme-list').addEventListener('focusin', e => theme(e.target.value));
$('theme-list').onkeydown = e => {
  const at = themes.indexOf(document.activeElement), last = themes.length - 1;
  const to = { ArrowDown: at === last ? 0 : at + 1, ArrowUp: at > 0 ? at - 1 : last, Home: 0, End: last }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  themes[to].focus();
};
$('theme-box').onclick = e => {
  const picked = e.target.closest('#theme-list button')?.value;
  if (picked) {
    keptTheme = picked;
    try { localStorage.setItem('masm.theme', picked); } catch { /* still applies until the page closes */ }
  }
  if (picked || e.target === $('theme-box')) $('theme-box').close();
};
$('theme-box').onclose = () => theme(keptTheme);
matchMedia('(prefers-color-scheme: light)').addEventListener('change', e => {
  let saved = null;
  try { saved = localStorage.getItem('masm.theme'); } catch { saved = null; }
  if (saved) return;
  keptTheme = e.matches ? 'light' : 'dark';
  if (!$('theme-box').open) theme(keptTheme);
});
$('hints').onclick = () => { setHints(layout.hints === false); keepLayout(); };

$('find').onsubmit = e => { e.preventDefault(); if ($('where').value.trim()) worker.postMessage({ type: 'memory', query: $('where').value }); };
$('back').onclick = () => worker.postMessage({ type: 'memory', move: -128 });
$('ahead').onclick = () => worker.postMessage({ type: 'memory', move: 128 });
$('pad').addEventListener('pointerdown', e => { if (e.target.dataset.key) e.preventDefault(); });
$('pad').onclick = e => { if (e.target.dataset.key && (state === 'running' || state === 'waiting')) send([makeKey(e.target.dataset.key)]); };
$('share').onclick = share;
$('add').onclick = add;
$('open').onclick = () => $('picker').click();
$('download').onclick = () => download(active().name, active().latin ? toBytes(active()) : active().text.replace(/\r?\n/g, '\r\n'));
$('listing').onclick = () => download(active().name.replace(/\.\w+$/, '') + '.lst', listing);
$('about').onclick = () => $('about-box').showModal();
$('examples').onchange = e => { closeMenus(); const { value } = e.target; e.target.value = ''; if (value) loadExample(value); };
$('picker').onchange = async e => {
  if (e.target.files.length) openPanel('edit');
  for (const file of e.target.files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let text, latin = false;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = String.fromCharCode(...bytes.subarray(0, 200000)); latin = !SOURCE.test(file.name); }
    if (!latin && SOURCE.test(file.name)) text = text.replace(/\r\n/g, '\n');
    const entry = { name: file.name, text, ...(latin || !SOURCE.test(file.name) ? { latin: true, text: String.fromCharCode(...bytes.subarray(0, 200000)) } : {}) };
    const i = project.files.findIndex(f => f.name.toLowerCase() === file.name.toLowerCase());
    if (i >= 0 && !await ask({ title: `Replace ${file.name}?`, text: 'You already have a file with this name open.', buttons: [['Replace', 'yes'], ['Skip', null]] })) continue;
    if (i >= 0) project.files[i] = entry; else project.files.push(entry);
    select(i >= 0 ? i : project.files.length - 1);
  }
  e.target.value = '';
};
document.addEventListener('keydown', e => {
  const paused = state === 'paused';
  if (e.altKey && e.shiftKey && e.code === 'KeyF' && !document.querySelector('dialog[open]')) { e.preventDefault(); tidyFile(); }
  else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); paused ? $('resume').click() : run(); }
  else if (e.key === 'F9') { e.preventDefault(); paused ? $('resume').click() : run(); }
  else if (paused && e.key === 'F10') { e.preventDefault(); $('over').click(); }
  else if (paused && e.key === 'F11') { e.preventDefault(); $(e.shiftKey ? 'out' : 'step').click(); }
  else if (paused && e.key === 'F8') { e.preventDefault(); $('instruction').click(); }
});

const fit = () => {
  const size = Math.max(12, Math.min(15, (ui.screen.clientWidth - 20) / 80 / $('ruler').getBoundingClientRect().width * 100));
  ui.screen.style.setProperty('--size', `${Math.floor(size * 10) / 10}px`);
  settled = ui.screen.scrollTop;
  followCursor();
};
new ResizeObserver(fit).observe(ui.screen);
ui.screen.addEventListener('fit', fit);

async function start() {
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem(STORE)); } catch { stored = null; }
  if (SHARED) {
    try { project.files = await unpack(location.hash.slice(6)); $('shared').hidden = false; }
    catch { toast('That shared link is damaged or incomplete.'); }
    $('mine').onclick = () => { history.replaceState(null, '', location.pathname); location.reload(); };
  } else if (stored?.files?.length) project = { breakpoints: [], active: 0, ...stored };
  if (!project.files.length) project.files = [{ name: 'hello.asm', text: (await (await fetch('examples/hello.asm')).text()).replace(/\r\n/g, '\n') }];
  select(Math.min(project.active, project.files.length - 1));
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => events[data.type](data);
  worker.onerror = e => events.broken({ message: e.message || 'this browser is too old' });
  const list = await (await fetch('examples/index.json')).json();
  $('examples').append(...list.map(([file, title]) => new Option(title, file)));
}
addEventListener('hashchange', () => location.reload());
function clearBadge() {
  const badge = document.querySelector('[id^="nl-badge"]'), box = badge?.getBoundingClientRect();
  const space = box?.height ? Math.min(72, Math.max(0, Math.ceil(innerHeight - box.top))) : 0;
  document.body.style.setProperty('--badge', `${space}px`);
}
const badgeWatch = new ResizeObserver(clearBadge);
function findBadge() {
  const badge = document.querySelector('[id^="nl-badge"]');
  badgeWatch.disconnect();
  if (badge) badgeWatch.observe(badge);
  clearBadge();
}
const pageWatch = new MutationObserver(findBadge);
for (const parent of [document.documentElement, document.body]) pageWatch.observe(parent, { childList: true });
findBadge();

document.fonts.ready.then(() => ui.screen.dispatchEvent(new Event('fit')));
start().catch(e => events.broken({ message: e.message }));
