import { CPU, Fault, hex, EAX, ECX, EDX, EBX, ESP, EBP, ESI, READ, WRITE, EXEC } from './cpu.js';
import { HOOK_BASE, IMAGE_BASE } from './linker.js';
import { fileKey } from './wasi.js';
import { format, scan } from './format.js';
import { SHIFT, CTRL, ALT } from './keys.js';

const WAIT = Symbol('wait');
const MEMORY = 0x4000000, STACK_TOP = 0x1a0000, STACK_SIZE = 0x100000, TEB = 0x300000, COMMAND = 0x302000;
const EXIT_HOOK = HOOK_BASE + 0x0ffffff0;
const STDIN = 3, STDOUT = 7, STDERR = 11, HEAP = 0x500000;
const INVALID = -1, EPOCH = 11644473600000n;

const MESSAGES = {
  0: 'The operation completed successfully.', 2: 'The system cannot find the file specified.',
  3: 'The system cannot find the path specified.', 5: 'Access is denied.', 6: 'The handle is invalid.',
  8: 'Not enough memory resources are available to process this command.', 80: 'The file exists.',
  87: 'The parameter is incorrect.', 183: 'Cannot create a file when that file already exists.',
};

const EXTENDED = new Map([
  [0x25, [0x4b, 0x73, 0x4b]], [0x27, [0x4d, 0x74, 0x4d]], [0x26, [0x48, 0x8d, 0x48]], [0x28, [0x50, 0x91, 0x50]],
  [0x21, [0x49, 0x84, 0x49]], [0x22, [0x51, 0x76, 0x51]], [0x24, [0x47, 0x77, 0x47]], [0x23, [0x4f, 0x75, 0x4f]],
  [0x2d, [0x52, 0x92, 0x52]], [0x2e, [0x53, 0x93, 0x53]], [0x6b, [0x4e, 0x90, 0x4e]], [0x6d, [0x4a, 0x8e, 0x4a]],
  [0x7a, [0x85, 0x85, 0x85]], [0x7b, [0x86, 0x86, 0x86]], [0xbd, [0x0c, 0x0c, 0x82]], [0xbb, [0x0d, 0x0d, 0x83]],
]);

function dosKey(key) {
  let { ascii, scan: code } = key;
  const ctrl = key.flags & CTRL, alt = key.flags & ALT, shift = key.flags & SHIFT;
  const special = EXTENDED.get(key.vk);
  if (special) {
    code = special[ctrl ? 1 : alt ? 2 : 0];
    if (ctrl || alt) ascii = 0;
  } else if (key.vk >= 0x70 && key.vk <= 0x79) {
    code += ctrl ? 0x23 : alt ? 0x2d : shift ? 0x19 : 0;
  } else if (alt && key.vk >= 0x30 && key.vk <= 0x39) {
    code += 0x76;
    ascii = 0;
  } else if (key.vk === 9 && shift) ascii = 0;
  return ascii | (code & 255) << 8;
}

export function floatText(v) {
  if (Number.isNaN(v)) return 'NaN';
  const sign = v < 0 ? '-' : '+';
  if (!Number.isFinite(v)) return sign + '∞';
  if (v === 0) return '+0.0000000E+000';
  const [mantissa, exponent] = Math.abs(v).toExponential(8).split('e');
  return `${sign}${mantissa.slice(0, 9)}E${exponent[0]}${exponent.slice(1).padStart(3, '0')}`;
}

export class Machine {
  constructor(program, { console, files, args = '', onFile = () => {}, onDialog = null, now = () => Date.now() }) {
    this.program = program;
    this.console = console;
    this.files = files;
    this.onFile = onFile;
    this.onDialog = onDialog;
    this.now = now;
    this.keys = [];
    this.lineBuffer = [];
    this.leftover = [];
    this.pending = {};
    this.dialog = null;
    this.exitCode = null;
    this.error = 0;
    this.seed = 1;
    this.crtSeed = 1;
    this.inMode = 7;
    this.outMode = 3;
    this.cursorSize = 25;
    this.handles = new Map();
    this.nextHandle = 0x40;
    this.blocks = new Map();
    this.free = [];
    this.wakeAt = 0;
    this.started = now();

    const cpu = this.cpu = new CPU(MEMORY);
    cpu.hookBase = HOOK_BASE;
    cpu.mem.set(program.image, IMAGE_BASE);
    cpu.map(IMAGE_BASE, 0x1000, READ);
    for (const r of program.regions) cpu.map(r.start, r.size, r.code ? READ | EXEC : READ | WRITE);
    cpu.map(STACK_TOP - STACK_SIZE, STACK_SIZE, READ | WRITE);
    cpu.map(TEB, 0x3000, READ | WRITE);
    cpu.fsBase = TEB;
    [[0, -1], [4, STACK_TOP], [8, STACK_TOP - STACK_SIZE], [0x18, TEB], [0x30, TEB + 0x1000]].forEach(([o, v]) => cpu.write32(TEB + o, v));
    this.putString(COMMAND, 'program.exe' + (args ? ' ' + args : ''));
    this.heapNext = Math.max(0x1000000, program.end);
    this.imports = new Map(program.imports.map(i => [i.address, i]));
    cpu.r[ESP] = STACK_TOP - 0x88;
    cpu.r[EBP] = STACK_TOP - 0x80;
    cpu.push32(EXIT_HOOK);
    cpu.r[EAX] = 0x19ffcc;
    cpu.r[EBX] = TEB + 0x1000;
    cpu.r[ECX] = cpu.r[EDX] = program.entry;
    cpu.flags = 0x246;
    cpu.eip = program.entry;
  }

  arg(i) { return this.cpu.read32(this.cpu.r[ESP] + 4 + i * 4); }
  sarg(i) { return this.arg(i) | 0; }
  string(address) { return String.fromCharCode(...this.cpu.cstring(address)); }
  putBytes(address, bytes) { for (let i = 0; i < bytes.length; i++) this.cpu.write8(address + i, bytes[i]); }
  putString(address, s) { this.putBytes(address, [...s].map(c => c.charCodeAt(0) & 255).concat(0)); }
  bytes(address, count) { const out = new Uint8Array(count); for (let i = 0; i < count; i++) out[i] = this.cpu.read8(address + i); return out; }
  print(s) { this.console.text(s); }
  crlf() { this.console.write([13, 10]); }
  fail(code) { this.error = code; return 0; }

  alloc(size) {
    const need = Math.max(16, (size + 15) & ~15);
    const reuse = this.free.findIndex(b => b.size >= need);
    let address;
    if (reuse >= 0) address = this.free.splice(reuse, 1)[0].address;
    else {
      if (this.heapNext + need > MEMORY) return this.fail(8);
      address = this.heapNext;
      this.heapNext += need;
      this.cpu.map(address, need, READ | WRITE);
    }
    this.cpu.mem.fill(0, address, address + need);
    this.blocks.set(address, { size, room: need });
    return address;
  }
  release(address) {
    const block = this.blocks.get(address);
    if (!block) return false;
    this.blocks.delete(address);
    this.free.push({ address, size: block.room });
    return true;
  }

  readLine(echo = true) {
    while (this.keys.length) {
      const key = this.keys.shift();
      if (key.ascii === 13) {
        const line = this.lineBuffer;
        this.lineBuffer = [];
        if (echo) this.crlf();
        return line;
      }
      if (key.ascii === 8) { if (this.lineBuffer.length) { this.lineBuffer.pop(); if (echo) this.console.erase(); } }
      else if (key.ascii >= 32 || key.ascii === 9) { this.lineBuffer.push(key.ascii); if (echo) this.console.write([key.ascii]); }
    }
    return WAIT;
  }
  readConsole(max) {
    if (!(this.inMode & 2)) {
      if (!this.leftover.length && !this.keys.some(k => k.ascii)) { this.keys.length = 0; return WAIT; }
      const out = this.leftover.splice(0, max);
      while (out.length < max && this.keys.length) { const k = this.keys.shift(); if (k.ascii) out.push(k.ascii); }
      return out;
    }
    if (!this.leftover.length) {
      const line = this.readLine(!!(this.inMode & 4));
      if (line === WAIT) return WAIT;
      this.leftover = [...line, 13, 10];
    }
    return this.leftover.splice(0, max);
  }
  readString(max) {
    if (this.leftover.length) {
      const line = this.leftover.slice(0, Math.max(0, this.leftover.indexOf(13)));
      this.leftover = [];
      return line.slice(0, Math.max(0, max - 1));
    }
    const line = this.readLine();
    return line === WAIT ? WAIT : line.slice(0, Math.max(0, max - 1));
  }
  nextKey() { return this.keys.length ? this.keys.shift() : WAIT; }

  parseSigned(chars) {
    const c = this.cpu;
    let i = 0;
    while (i < chars.length && (chars[i] === 32 || chars[i] === 9)) i++;
    c.of = c.cf = 0;
    if (i >= chars.length) return 0;
    let sign = 1;
    if (chars[i] === 45) { sign = -1; i++; } else if (chars[i] === 43) i++;
    const digit = () => chars[i] >= 48 && chars[i] <= 57;
    const bad = message => { this.print(message); this.crlf(); c.of = 1; return 0; };
    if (!digit()) return bad(' <invalid integer>');
    let v = 0;
    for (; digit(); i++) {
      v = v * 10 + chars[i] - 48;
      if (v > 2147483647) {
        if (v === 2147483648 && sign === -1) break;
        return bad(' <32-bit integer overflow>');
      }
    }
    v = (v * sign) | 0;
    c.logic(v, 4);
    return v;
  }
  parseUnsigned(chars) {
    let i = 0, v = 0;
    while (i < chars.length && (chars[i] === 32 || chars[i] === 9)) i++;
    this.cpu.cf = 1;
    if (i >= chars.length) return 0;
    for (; chars[i] >= 48 && chars[i] <= 57; i++) {
      v = v * 10 + chars[i] - 48;
      if (v > 0xffffffff) return 0;
    }
    this.cpu.cf = 0;
    return v;
  }

  sleep(ms) {
    if (!this.pending.sleeping) {
      this.pending.sleeping = true;
      this.wakeAt = this.now() + ms;
    }
    if (this.now() < this.wakeAt) return WAIT;
    this.wakeAt = 0;
  }
  ask(text, caption, type) {
    if (!this.pending.asked) {
      this.pending.asked = true;
      this.dialog = null;
      if (this.onDialog) this.onDialog({ text, caption, style: type });
      else this.dialog = [1, 1, 3, 6, 6, 4, 2][type & 15] ?? 1;
    }
    return this.dialog === null ? WAIT : this.dialog;
  }

  openFile(name, access, creation) {
    const key = fileKey(name), exists = this.files.has(key);
    if (!key) { this.error = 3; return INVALID; }
    if (creation === 1 && exists) { this.error = 80; return INVALID; }
    if ((creation === 3 || creation === 5) && !exists) { this.error = 2; return INVALID; }
    this.error = exists && (creation === 2 || creation === 4) ? 183 : 0;
    if (!exists || creation === 2 || creation === 5) this.saveFile(key, name, new Uint8Array(0));
    const handle = this.nextHandle += 4;
    this.handles.set(handle, { key, name, pos: 0, access });
    return handle;
  }
  saveFile(key, name, data) {
    this.files.set(key, data);
    this.onFile(name.replace(/\\/g, '/').split('/').pop(), data);
  }
  writeHandle(handle, data) {
    if (handle === STDOUT || handle === STDERR) { this.console.write(data, !!(this.outMode & 1)); return data.length; }
    const f = this.handles.get(handle);
    if (!f) { this.error = 6; return -1; }
    if (!(f.access & 0x50000004)) { this.error = 5; return -1; }
    const old = this.files.get(f.key) ?? new Uint8Array(0);
    const merged = new Uint8Array(Math.max(old.length, f.pos + data.length));
    merged.set(old);
    merged.set(data, f.pos);
    f.pos += data.length;
    this.saveFile(f.key, f.name, merged);
    return data.length;
  }
  readHandle(handle, count) {
    if (handle === STDIN) return this.readConsole(count);
    const f = this.handles.get(handle);
    if (!f) { this.error = 6; return null; }
    if (!(f.access & 0x90000001)) { this.error = 5; return null; }
    const part = (this.files.get(f.key) ?? new Uint8Array(0)).subarray(f.pos, f.pos + count);
    f.pos += part.length;
    return part;
  }

  localDate() { const d = new Date(this.now()); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds())); }
  putSystemTime(address, d) {
    [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDay(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()]
      .forEach((v, i) => this.cpu.write16(address + i * 2, v));
  }
  putFileTime(address, ms) {
    const t = (BigInt(ms) + EPOCH) * 10000n;
    this.cpu.write32(address, Number(t & 0xffffffffn));
    this.cpu.write32(address + 4, Number(t >> 32n));
  }
  getFileTime(address) {
    const t = BigInt(this.cpu.read32(address)) | BigInt(this.cpu.read32(address + 4)) << 32n;
    return new Date(Number(t / 10000n - EPOCH));
  }

  locate(address = this.cpu.eip) {
    const { lines } = this.program;
    let lo = 0, hi = lines.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (lines[mid].address <= address) lo = mid + 1; else hi = mid; }
    const region = this.program.regions.find(r => r.code && address >= r.start && address < r.start + r.size);
    return lo && region ? lines[lo - 1] : null;
  }
  atLine() {
    const l = this.locate();
    return l && l.address === this.cpu.eip ? l : null;
  }

  exit(code) { this.exitCode = code >>> 0; }

  hook() {
    const c = this.cpu;
    if (c.eip === EXIT_HOOK) { this.exit(c.r[EAX]); return true; }
    const target = this.imports.get(c.eip);
    if (!target) c.bad(c.eip, 1, EXEC);
    const irvineProc = irvine[target.name];
    const result = (irvineProc ?? windows[target.name]).call(this);
    if (result === WAIT) return false;
    if (this.exitCode !== null) return true;
    this.pending = {};
    if (!irvineProc) { c.r[ECX] = 0x77a2f3c1; c.r[EDX] = 0x77a90130; }
    if (typeof result === 'boolean') c.r[EAX] = result ? 1 : 0;
    else if (result !== undefined) c.r[EAX] = result;
    c.eip = c.pop32();
    c.r[ESP] += target.pop;
    return true;
  }

  describe(fault) {
    const c = this.cpu, inHook = c.eip >= HOOK_BASE;
    let { message } = fault;
    let at = inHook ? null : c.start;
    if (inHook) {
      const target = this.imports.get(c.eip);
      if (target) {
        message += `, inside ${target.label}`;
        at = c.view.getUint32(c.r[ESP], true) - 1;
      }
    }
    if (fault.kind === 'access') {
      const a = fault.address >>> 0, limit = STACK_TOP - STACK_SIZE;
      if (a < limit && a > limit - 0x10000) message = 'Stack overflow: too many nested calls or PUSHes (check for endless recursion)';
      else if (a >= STACK_TOP && a < STACK_TOP + 0x1000) message += '. The stack is unbalanced: more was popped than pushed';
      else if (/execute/.test(message)) message += '. Check that every PUSH has a matching POP before RET';
    }
    const line = (at === null ? null : this.locate(at)) ?? this.locate(c.start) ?? this.locate(c.previous);
    return { message, line: line?.line, file: line?.file };
  }

  run(steps, stop = null) {
    const c = this.cpu;
    try {
      for (let i = 0; i < steps; i++) {
        if (c.eip >= HOOK_BASE) {
          if (!this.hook()) return 'wait';
          if (this.exitCode !== null) return 'exit';
        } else {
          c.step();
        }
        if (stop !== null && stop()) return 'stopped';
      }
      return 'running';
    } catch (e) {
      if (!(e instanceof Fault) && !(e instanceof RangeError)) throw e;
      this.fault = this.describe(e);
      return 'fault';
    }
  }
}

const irvine = {
  closefile() { return this.handles.delete(this.cpu.r[EAX]) ? 1 : this.fail(6); },
  clrscr() { this.console.clear(); },
  createoutputfile() { return this.openFile(this.string(this.cpu.r[EDX]), 0x40000000, 2); },
  crlf() { this.crlf(); },
  delay() { return this.sleep(this.cpu.r[EAX] >>> 0); },
  dumpmem() {
    const c = this.cpu, unit = c.r[EBX] === 4 ? 4 : c.r[EBX] === 2 ? 2 : 1;
    let at = c.r[ESI] >>> 0, out = `\r\nDump of offset ${hex(at)}\r\n${'-'.repeat(31)}\r\n`;
    const count = Math.min(c.r[ECX] >>> 0 || 1, 1 << 16);
    for (let i = 1; i <= count; i++, at += unit) {
      out += hex(c.read(at, unit), unit * 2) + (unit === 4 ? '  ' : ' ');
      if (unit === 1 && i % 16 === 0) out += '\r\n';
    }
    this.raw(out + '\r\n');
  },
  dumpregs() {
    const c = this.cpu, reg = (n, i) => `  ${n}=${hex(i)}`;
    const flag = (n, v) => `  ${n}=${v}`;
    this.raw('\r\n' + reg('EAX', c.r[EAX]) + reg('EBX', c.r[EBX]) + reg('ECX', c.r[ECX]) + reg('EDX', c.r[EDX]) +
      '\r\n' + reg('ESI', c.r[ESI]) + reg('EDI', c.r[7]) + reg('EBP', c.r[EBP]) + reg('ESP', c.r[ESP] + 4) +
      '\r\n' + reg('EIP', this.arg(-1)) + reg('EFL', c.flags) + flag('CF', c.cf) + flag('SF', c.sf) + flag('ZF', c.zf) +
      flag('OF', c.of) + flag('AF', c.af) + flag('PF', c.pf) + '\r\n\r\n');
  },
  getcommandtail() {
    const tail = this.string(COMMAND).split(' ').slice(1).join(' ');
    this.putString(this.cpu.r[EDX], tail);
    this.cpu.cf = tail ? 0 : 1;
  },
  getdatetime() { this.putFileTime(this.arg(0), this.localDate().getTime()); },
  getmaxxy() { this.cpu.r16[EAX * 2] = this.console.rows; this.cpu.r16[EDX * 2] = this.console.cols; },
  getmseconds() { return this.localDate().getTime() % 86400000; },
  gettextcolor() { this.cpu.r16[0] = this.console.attr; },
  gotoxy() { const d = this.cpu.r[EDX]; this.console.move(d & 255, d >> 8 & 255); },
  isdigit() { const al = this.cpu.r8[0]; this.cpu.zf = al >= 48 && al <= 57 ? 1 : 0; },
  msgbox() {
    const c = this.cpu;
    if (this.ask(this.string(c.r[EDX]), c.r[EBX] ? this.string(c.r[EBX]) : ' ', 0) === WAIT) return WAIT;
  },
  msgboxask() { const c = this.cpu; return this.ask(this.string(c.r[EDX]), c.r[EBX] ? this.string(c.r[EBX]) : ' ', 0x24); },
  openinputfile() { return this.openFile(this.string(this.cpu.r[EDX]), 0x80000000, 3); },
  parsedecimal32() { return this.parseUnsigned([...this.bytes(this.cpu.r[EDX], this.cpu.r[ECX])]); },
  parseinteger32() { return this.parseSigned([...this.bytes(this.cpu.r[EDX], this.cpu.r[ECX])]); },
  random32() {
    this.seed = (Math.imul(this.seed, 0x343fd) + 0x269ec3) | 0;
    return this.seed >>> 8 | this.seed << 24;
  },
  randomrange() {
    const n = this.cpu.r[EAX] >>> 0;
    if (!n) throw new Fault('divide', 'Divide error: EAX must be greater than 0');
    return (irvine.random32.call(this) >>> 0) % n;
  },
  randomize() { this.seed = this.now() % 1000; },
  readchar() {
    const key = this.nextKey();
    if (key === WAIT) return WAIT;
    this.cpu.r16[0] = dosKey(key);
  },
  readdec() { const line = this.readString(80); return line === WAIT ? WAIT : this.parseUnsigned(line); },
  readfloat() {
    const line = this.readString(200);
    if (line === WAIT) return WAIT;
    const match = /^[+-]?(\d+\.?\d*|\.\d*)(?:[eE][+-]?\d*)?/.exec(String.fromCharCode(...line));
    if (!match) { this.raw('\r\nFloating point error\r\n'); this.cpu.fpu.push(0); return; }
    const value = parseFloat(match[0]);
    this.cpu.fpu.push(Number.isNaN(value) ? 0 : value);
  },
  readfromfile() {
    const c = this.cpu, data = this.readHandle(c.r[EAX], c.r[ECX] >>> 0);
    if (data === WAIT) return WAIT;
    c.cf = data ? 0 : 1;
    if (!data) return this.error;
    this.putBytes(c.r[EDX], data);
    return data.length;
  },
  readhex() {
    const line = this.readString(80), c = this.cpu;
    if (line === WAIT) return WAIT;
    let i = 0, v = 0;
    while (line[i] === 32 || line[i] === 9) i++;
    c.cf = i >= line.length ? 1 : 0;
    for (; i < line.length; i++) {
      const ch = line[i] > 70 ? line[i] & 0xdf : line[i];
      const digit = ch >= 48 && ch <= 57 ? ch - 48 : ch >= 65 && ch <= 70 ? ch - 55 : ch > 57 && ch < 65 ? 255 : 0;
      v = ((v << 4) + digit) | 0;
    }
    return v;
  },
  readint() { const line = this.readString(80); return line === WAIT ? WAIT : this.parseSigned(line); },
  readkey() {
    const c = this.cpu, key = this.keys.shift();
    c.zf = key ? 0 : 1;
    if (!key) return;
    c.r[EBX] = key.flags;
    c.r16[EDX * 2] = key.vk;
    c.r16[0] = dosKey(key);
  },
  readkeyflush() { this.keys.length = 0; },
  readstring() {
    const line = this.readString(this.cpu.r[ECX] >>> 0);
    if (line === WAIT) return WAIT;
    this.putBytes(this.cpu.r[EDX], [...line, 0]);
    return line.length;
  },
  settextcolor() { this.console.attr = this.cpu.r8[0]; },
  showfpustack() {
    const f = this.cpu.fpu;
    let out = '\r\n------ FPU Stack ------\r\n';
    for (let i = 0; i < 8; i++) if (!f.empty(i) && !Number.isNaN(f.st[f.slot(i)])) out += `ST(${i}): ${floatText(f.st[f.slot(i)])}\r\n`;
    this.raw(out);
    f.sw &= 0x7f00;
  },
  strlength() { return this.cpu.cstring(this.cpu.r[EDX]).length; },
  str_compare() {
    const c = this.cpu;
    let a = this.arg(0), b = this.arg(1);
    for (;;) {
      const x = c.read8(a++), y = c.read8(b++);
      if (x !== y || !x) { c.sub(x, y, 0, 1); return; }
    }
  },
  str_copy() { this.putBytes(this.arg(1), this.cpu.cstring(this.arg(0)).concat(0)); },
  str_length() { return this.cpu.cstring(this.arg(0)).length; },
  str_trim() {
    const at = this.arg(0), ch = this.arg(1) & 255, s = this.cpu.cstring(at);
    if (!s.length) return;
    let n = s.length;
    while (n && s[n - 1] === ch) n--;
    this.cpu.write8(at + n, 0);
  },
  str_ucase() {
    const at = this.arg(0);
    this.cpu.cstring(at).forEach((b, i) => { if (b >= 97 && b <= 122) this.cpu.write8(at + i, b - 32); });
  },
  waitmsg() {
    if (!this.pending.shown) { this.pending.shown = true; this.print('Press any key to continue...'); }
    if (this.nextKey() === WAIT) return WAIT;
  },
  writebin() { this.binary(4); },
  writebinb() { const n = this.cpu.r[EBX]; this.binary(n === 1 || n === 2 ? n : 4); },
  writechar() { this.console.write([this.cpu.r8[0]]); },
  writedec() { this.print(String(this.cpu.r[EAX] >>> 0)); },
  writefloat() { this.print(floatText(this.cpu.fpu.empty(0) ? NaN : this.cpu.fpu.get(0))); },
  writehex() { this.print(hex(this.cpu.r[EAX])); },
  writehexb() {
    const n = this.cpu.r[EBX] === 1 || this.cpu.r[EBX] === 2 ? this.cpu.r[EBX] : 4;
    this.print(hex(this.cpu.get(EAX, n), n * 2));
  },
  writeint() { const v = this.cpu.r[EAX]; this.print((v < 0 ? '' : '+') + v); },
  writestackframe() { this.stackFrame(''); },
  writestackframename() { this.stackFrame(this.string(this.arg(3))); },
  writestring() { this.console.write(this.cpu.cstring(this.cpu.r[EDX])); },
  writetofile() {
    const c = this.cpu;
    return Math.max(0, this.writeHandle(c.r[EAX], this.bytes(c.r[EDX], c.r[ECX])));
  },
  writewindowsmsg() { this.raw(`Error ${this.error}: ${this.errorText(this.error)}\r\n`); },
};

Object.assign(Machine.prototype, {
  raw(s) { this.console.text(s); },
  errorText(code) { return MESSAGES[code] ?? 'Unknown error.'; },
  binary(n) {
    const bits = this.cpu.get(EAX, n).toString(2).padStart(n * 8, '0');
    this.print(bits.match(/.{4}/g).join(' '));
  },
  stackFrame(name) {
    const c = this.cpu, [params, locals, saved] = [this.arg(0), this.arg(1), this.arg(2)];
    const special = !params && !locals && saved > 0;
    let at = c.r[EBP] >>> 0;
    this.raw(`Stack Frame ${name ? 'for ' + name : ''}\r\n\r\n`);
    const above = special
      ? [...Array(saved).fill(' (saved register)'), ' (return address)']
      : [' (return address)', ...Array(params).fill(' (parameter)')];
    const below = special ? [] : [...Array(locals).fill(' (local variable)'), ...Array(saved).fill(' (saved register)')];
    const rows = [...above.map((t, i) => [i + 1, t]).reverse(), [0, ' (saved ebp) <--- ebp'], ...below.map((t, i) => [-i - 1, t])];
    rows.forEach(([i, label], n) => {
      const offset = i * 4;
      const last = n === rows.length - 1 ? ' <--- esp\r\n' : '';
      this.raw(`${hex(c.read32(at + offset))}  ebp${offset < 0 ? '' : '+'}${offset}${label}${last}\r\n`);
    });
  },
  inputRecords(remove) {
    const [handle, buffer, max, counter] = [this.arg(0), this.arg(1), this.arg(2), this.arg(3)];
    if (handle !== STDIN) return this.fail(6);
    if (remove && !this.keys.length) return WAIT;
    const keys = remove ? this.keys.splice(0, max) : this.keys.slice(0, max);
    keys.forEach((k, i) => {
      const at = buffer + i * 20, c = this.cpu;
      c.write32(at, 1); c.write32(at + 4, 1); c.write16(at + 8, 1); c.write16(at + 10, k.vk);
      c.write16(at + 12, k.scan); c.write16(at + 14, k.ascii); c.write32(at + 16, k.flags);
    });
    if (counter) this.cpu.write32(counter, keys.length);
    return 1;
  },
  output(handle, address, count, written) {
    const n = this.writeHandle(handle, this.bytes(address, count));
    if (written) this.cpu.write32(written, Math.max(0, n));
    return n < 0 ? 0 : 1;
  },
  input(handle, address, count, got) {
    const data = this.readHandle(handle, count);
    if (data === WAIT) return WAIT;
    if (got) this.cpu.write32(got, data?.length ?? 0);
    if (!data) return 0;
    this.putBytes(address, data);
    return 1;
  },
  isOutput(handle) { return handle === STDOUT || handle === STDERR; },
  tokens() {
    const line = this.readString(4096);
    return line === WAIT ? WAIT : String.fromCharCode(...line);
  },
});

const windows = {
  exitprocess() { this.exit(this.arg(0)); },
  exit() { this.exit(this.arg(0)); },
  getstdhandle() { return { [-10]: STDIN, [-11]: STDOUT, [-12]: STDERR }[this.sarg(0)] ?? INVALID; },
  writeconsolea() { return this.output(this.arg(0), this.arg(1), this.arg(2), this.arg(3)); },
  writefile() { return this.output(this.arg(0), this.arg(1), this.arg(2), this.arg(3)); },
  readconsolea() { return this.input(this.arg(0), this.arg(1), this.arg(2), this.arg(3)); },
  readfile() { return this.input(this.arg(0), this.arg(1), this.arg(2), this.arg(3)); },
  createfilea() { return this.openFile(this.string(this.arg(0)), this.arg(1), this.arg(4)); },
  closehandle() { return this.handles.delete(this.arg(0)) || this.arg(0) < 16 ? 1 : this.fail(6); },
  deletefilea() { return this.files.delete(fileKey(this.string(this.arg(0)))) ? 1 : this.fail(2); },
  setfilepointer() {
    const f = this.handles.get(this.arg(0));
    if (!f) { this.error = 6; return INVALID; }
    const pos = [0, f.pos, this.files.get(f.key)?.length ?? 0][this.arg(3)] + this.sarg(1);
    if (!(pos >= 0)) { this.error = 131; return INVALID; }
    return f.pos = pos;
  },
  getfilesize() {
    const f = this.handles.get(this.arg(0));
    if (!f) { this.error = 6; return INVALID; }
    if (this.arg(1)) this.cpu.write32(this.arg(1), 0);
    return this.files.get(f.key)?.length ?? 0;
  },
  getfiletime() {
    if (!this.handles.has(this.arg(0))) return this.fail(6);
    for (let i = 1; i < 4; i++) if (this.arg(i)) this.putFileTime(this.arg(i), this.now());
    return 1;
  },
  getlasterror() { return this.error; },
  setlasterror() { this.error = this.arg(0); },
  formatmessagea() {
    const text = this.errorText(this.arg(2)) + '\r\n';
    let at = this.arg(4);
    if (this.arg(0) & 0x100) { const block = this.alloc(text.length + 1); this.cpu.write32(at, block); at = block; }
    this.putString(at, text);
    return text.length;
  },
  getconsolemode() { this.cpu.write32(this.arg(1), this.arg(0) === STDIN ? this.inMode : this.outMode); return 1; },
  setconsolemode() { if (this.arg(0) === STDIN) this.inMode = this.arg(1); else this.outMode = this.arg(1); return 1; },
  getconsolescreenbufferinfo() {
    const t = this.console, at = this.arg(1);
    if (!this.isOutput(this.arg(0))) return this.fail(6);
    [t.cols, t.rows, t.x, t.y, t.attr, 0, 0, t.cols - 1, t.rows - 1, t.cols, t.rows].forEach((v, i) => this.cpu.write16(at + i * 2, v));
    return 1;
  },
  setconsolecursorposition() { const p = this.arg(1); return this.console.move(p & 0xffff, p >>> 16) ? 1 : this.fail(87); },
  setconsoletextattribute() { this.console.attr = this.arg(1) & 255; return 1; },
  getconsolecursorinfo() { this.cpu.write32(this.arg(1), this.cursorSize); this.cpu.write32(this.arg(1) + 4, this.console.visible ? 1 : 0); return 1; },
  setconsolecursorinfo() {
    this.cursorSize = this.cpu.read32(this.arg(1));
    this.console.visible = this.cpu.read32(this.arg(1) + 4) !== 0;
    return 1;
  },
  setconsoletitlea() { this.title = this.string(this.arg(0)); return 1; },
  setconsolescreenbuffersize() { return 1; },
  setconsolewindowinfo() { return 1; },
  writeconsoleoutputcharactera() {
    const at = this.arg(3), text = this.bytes(this.arg(1), this.arg(2));
    const n = this.console.fill(at & 0xffff, at >>> 16, text.length, (row, x, i) => { row.ch[x] = text[i]; });
    if (this.arg(4)) this.cpu.write32(this.arg(4), n);
    return 1;
  },
  writeconsoleoutputattribute() {
    const at = this.arg(3), from = this.arg(1);
    const n = this.console.fill(at & 0xffff, at >>> 16, this.arg(2), (row, x, i) => { row.at[x] = this.cpu.read16(from + i * 2); });
    if (this.arg(4)) this.cpu.write32(this.arg(4), n);
    return 1;
  },
  fillconsoleoutputcharactera() {
    const at = this.arg(3), ch = this.arg(1);
    const n = this.console.fill(at & 0xffff, at >>> 16, this.arg(2), (row, x) => { row.ch[x] = ch; });
    if (this.arg(4)) this.cpu.write32(this.arg(4), n);
    return 1;
  },
  fillconsoleoutputattribute() {
    const at = this.arg(3), value = this.arg(1);
    const n = this.console.fill(at & 0xffff, at >>> 16, this.arg(2), (row, x) => { row.at[x] = value; });
    if (this.arg(4)) this.cpu.write32(this.arg(4), n);
    return 1;
  },
  readconsoleinputa() { return this.inputRecords(true); },
  peekconsoleinputa() { return this.inputRecords(false); },
  getnumberofconsoleinputevents() { this.cpu.write32(this.arg(1), this.keys.length); return 1; },
  flushconsoleinputbuffer() { this.keys.length = 0; this.leftover = []; return 1; },
  getkeystate() { return 0; },
  getconsolecp() { return 437; },
  getconsoleoutputcp() { return 437; },
  setconsolecp() { return 1; },
  setconsoleoutputcp() { return 1; },
  sleep() { return this.sleep(this.arg(0)); },
  beep() { return this.sleep(Math.min(this.arg(1), 2000)); },
  messagebeep() { return 1; },
  gettickcount() { return this.now() - this.started + 3600000; },
  getlocaltime() { this.putSystemTime(this.arg(0), this.localDate()); },
  getsystemtime() { this.putSystemTime(this.arg(0), new Date(this.now())); },
  setlocaltime() { return this.fail(5); },
  systemtimetofiletime() {
    const f = i => this.cpu.read16(this.arg(0) + i * 2);
    this.putFileTime(this.arg(1), Date.UTC(f(0), f(1) - 1, f(3), f(4), f(5), f(6), f(7)));
    return 1;
  },
  filetimetosystemtime() { this.putSystemTime(this.arg(1), this.getFileTime(this.arg(0))); return 1; },
  filetimetodosdatetime() {
    const d = this.getFileTime(this.arg(0));
    this.cpu.write16(this.arg(1), (d.getUTCFullYear() - 1980) << 9 | (d.getUTCMonth() + 1) << 5 | d.getUTCDate());
    this.cpu.write16(this.arg(2), d.getUTCHours() << 11 | d.getUTCMinutes() << 5 | d.getUTCSeconds() >> 1);
    return 1;
  },
  getprocessheap() { return HEAP; },
  heapcreate() { return HEAP; },
  heapdestroy() { return 1; },
  heapalloc() { return this.alloc(this.arg(2)); },
  heapfree() { return this.release(this.arg(2)) ? 1 : this.fail(87); },
  heapsize() { return this.blocks.get(this.arg(2))?.size ?? INVALID; },
  localalloc() { return this.alloc(this.arg(1)); },
  localfree() { return this.release(this.arg(0)) ? 0 : this.arg(0); },
  globalalloc() { return this.alloc(this.arg(1)); },
  globalfree() { return this.release(this.arg(0)) ? 0 : this.arg(0); },
  virtualalloc() { return this.alloc(this.arg(1)); },
  virtualfree() { return this.release(this.arg(0)); },
  messageboxa() { return this.ask(this.string(this.arg(1)), this.arg(2) ? this.string(this.arg(2)) : 'Error', this.arg(3)); },
  getcommandlinea() { return COMMAND; },
  getmodulehandlea() { return IMAGE_BASE; },
  getcurrentprocess() { return -1; },
  lstrlena() { return this.cpu.cstring(this.arg(0)).length; },
  lstrcpya() { this.putBytes(this.arg(0), this.cpu.cstring(this.arg(1)).concat(0)); return this.arg(0); },
  lstrcata() { this.putBytes(this.arg(0) + this.cpu.cstring(this.arg(0)).length, this.cpu.cstring(this.arg(1)).concat(0)); return this.arg(0); },
  lstrcmpa() { const a = this.string(this.arg(0)), b = this.string(this.arg(1)); return a < b ? -1 : a > b ? 1 : 0; },
  wsprintfa() { const s = format(this, this.string(this.arg(1)), this.cpu.r[ESP] + 12); this.putString(this.arg(0), s); return s.length; },
  sprintf() { return windows.wsprintfa.call(this); },
  printf() {
    const s = format(this, this.string(this.arg(0)), this.cpu.r[ESP] + 8);
    this.console.write([...s].map(ch => ch.charCodeAt(0)));
    return s.length;
  },
  puts() { this.console.write([...this.cpu.cstring(this.arg(0)), 10]); return 0; },
  putchar() { this.console.write([this.arg(0) & 255]); return this.arg(0) & 255; },
  getchar() {
    const c = this.readConsole(1);
    if (c === WAIT) return WAIT;
    return c[0] === 13 ? windows.getchar.call(this) : c[0];
  },
  _getch() { const key = this.nextKey(); return key === WAIT ? WAIT : key.ascii; },
  scanf() {
    const s = this.pending;
    for (;;) {
      s.text ??= '';
      const result = scan(this, this.string(this.arg(0)), this.cpu.r[ESP] + 8, s.text);
      if (result !== null) return result;
      const line = this.tokens();
      if (line === WAIT) return WAIT;
      s.text += line + '\n';
    }
  },
  strlen() { return this.cpu.cstring(this.arg(0)).length; },
  malloc() { return this.alloc(this.arg(0)); },
  free() { this.release(this.arg(0)); },
  srand() { this.crtSeed = this.arg(0) | 0; },
  rand() { this.crtSeed = (Math.imul(this.crtSeed, 214013) + 2531011) | 0; return this.crtSeed >>> 16 & 0x7fff; },
  time() { const t = Math.floor(this.now() / 1000); if (this.arg(0)) this.cpu.write32(this.arg(0), t); return t; },
  getsystemtimeasfiletime() { this.putFileTime(this.arg(0), this.now()); },
};

export const hasImport = name => Object.hasOwn(irvine, name) || Object.hasOwn(windows, name);
