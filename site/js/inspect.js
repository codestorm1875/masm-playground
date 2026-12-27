import { hex, READ } from './cpu.js';
import { HOOK_BASE } from './linker.js';

const NAMES = ['EAX', 'EBX', 'ECX', 'EDX', 'ESI', 'EDI', 'EBP', 'ESP'], ORDER = [0, 3, 1, 2, 6, 7, 5, 4];
const readable = (cpu, a, n) => cpu.perm[a >>> 12] & READ && cpu.perm[(a + n - 1) >>> 12] & READ;

function scalar(cpu, a, type, size) {
  const v = cpu.view;
  switch (type) {
    case 'REAL4': return String(Number(v.getFloat32(a, true).toPrecision(8)));
    case 'REAL8': return String(v.getFloat64(a, true));
    case 'REAL10': return String(cpu.fpu.read80(a));
    case 'SBYTE': return String(v.getInt8(a));
    case 'SWORD': return String(v.getInt16(a, true));
    case 'SDWORD': return String(v.getInt32(a, true));
    case 'QWORD': return String(v.getBigUint64(a, true));
    case 'SQWORD': return String(v.getBigInt64(a, true));
    case 'PTR': return hex(v.getUint32(a, true));
  }
  return String(size === 1 ? v.getUint8(a) : size === 2 ? v.getUint16(a, true) : size === 4 ? v.getUint32(a, true) : '…');
}

function show(cpu, a, item, depth = 0) {
  if (!readable(cpu, a, Math.max(1, item.size ?? 1))) return '?';
  if (item.members) {
    const one = at => `{${item.members.map(m => `${m.name}: ${depth > 2 ? '…' : show(cpu, at + m.offset, { ...m, unit: m.size, size: m.size * m.count }, depth + 1)}`).join(', ')}}`;
    return item.count > 1 ? Array.from({ length: Math.min(item.count, 4) }, (_, i) => one(a + i * item.unit)).join(' ') + (item.count > 4 ? ' …' : '') : one(a);
  }
  if (item.type === 'BYTE' && item.count > 1) {
    const bytes = cpu.mem.subarray(a, a + item.count), end = bytes.indexOf(0);
    const text = bytes.subarray(0, end < 0 ? bytes.length : end);
    if (text.length && text.every(b => b >= 32 && b < 127 || b === 13 || b === 10 || b === 9))
      return `"${String.fromCharCode(...text.subarray(0, 60)).replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}${text.length > 60 ? '…' : ''}"`;
  }
  const shown = Math.min(item.count, 12);
  return Array.from({ length: shown }, (_, i) => scalar(cpu, a + i * item.unit, item.type, item.unit)).join(', ') + (item.count > shown ? ', …' : '');
}

const describe = (cpu, address, v) => ({ name: v.name, type: v.type + (v.count > 1 ? `[${v.count}]` : ''), address, value: show(cpu, address, v) });

export function labelFor(program, address) {
  const data = program.variables.find(v => address >= v.address && address < v.address + v.size);
  if (data) return data.name + (address > data.address ? `+${address - data.address}` : '');
  const code = program.regions.some(r => r.code && address >= r.start && address < r.start + r.size);
  if (!code) return program.imports.find(i => i.address === address)?.label ?? null;
  const at = program.labels.filter(l => l.address <= address).at(-1);
  return at ? at.name + (address > at.address ? `+${address - at.address}` : '') : null;
}

export function resolveAddress(machine, query) {
  const { program, cpu } = machine, q = query.trim().replace(/^offset\s+/i, '');
  const reg = NAMES.indexOf(q.toUpperCase());
  if (reg >= 0) return cpu.r[ORDER[reg]] >>> 0;
  if (q.toUpperCase() === 'EIP') return cpu.eip;
  const named = [...program.variables, ...program.labels].find(v => v.name.toLowerCase() === q.toLowerCase());
  if (named) return named.address;
  const number = /^(?:0x)?([\da-f]{1,8})h?$/i.exec(q);
  return number ? parseInt(number[1], 16) : null;
}

export function inspect(machine, memoryAt) {
  const { cpu: c, program } = machine, esp = c.r[4] >>> 0, stackTop = c.view.getUint32(0x300004, true);
  const stack = [];
  for (let a = esp; a < esp + 128 && a < stackTop && readable(c, a, 4); a += 4) {
    const value = c.view.getUint32(a, true);
    stack.push({ address: a, value, note: value >= HOOK_BASE ? 'back to Windows' : value >= 0x401000 ? labelFor(program, value) : null, marks: [a === esp && 'ESP', a === c.r[5] && 'EBP'].filter(Boolean) });
  }
  const fpu = [];
  for (let i = 0; i < 8; i++) if (!c.fpu.empty(i)) fpu.push([`ST(${i})`, String(c.fpu.st[c.fpu.slot(i)])]);
  const variables = program.variables.slice(0, 200).map(v => describe(c, v.address, v));
  const proc = program.procedures.find(p => c.eip >= p.address && c.eip < p.address + p.size);
  const framed = proc && proc.locals.length && c.eip >= proc.address + 3 && c.r[5] >= esp;
  const locals = framed ? proc.locals.map(v => describe(c, (c.r[5] + v.offset) >>> 0, v)) : [];
  const memory = { address: memoryAt, bytes: [], label: labelFor(program, memoryAt) };
  for (let i = 0; i < 256; i++) memory.bytes.push(readable(c, memoryAt + i, 1) ? c.mem[memoryAt + i] : null);
  return {
    regs: NAMES.map((n, i) => [n, c.r[ORDER[i]] >>> 0]), eip: c.eip, eflags: c.flags,
    flags: [['CF', c.cf], ['ZF', c.zf], ['SF', c.sf], ['OF', c.of], ['PF', c.pf], ['AF', c.af], ['DF', c.df]],
    fpu, stack, variables, locals, procedure: proc?.name ?? null, memory,
  };
}
