import { Fault } from './cpu.js';

const C0 = 0x100, C1 = 0x200, C2 = 0x400, C3 = 0x4000;
const TWO63 = 2n ** 63n;
const scratch = new DataView(new ArrayBuffer(8));

export function roundEven(x) {
  const f = Math.floor(x), d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

export class FPU {
  constructor(cpu) {
    this.cpu = cpu;
    this.st = new Float64Array(8);
    this.exact = new Array(8).fill(null);
    this.reset();
    this.cw = 0x27f;
  }

  reset() {
    this.used = 0;
    this.top = 0;
    this.sw = 0;
    this.cw = 0x37f;
    this.exact.fill(null);
  }

  get status() { return (this.sw & ~0x3800) | this.top << 11; }
  set status(v) { this.sw = v & ~0x3800; this.top = v >> 11 & 7; }

  slot(i) { return (this.top + i) & 7; }
  empty(i) { return !(this.used >> this.slot(i) & 1); }
  invalid(overflow) {
    this.sw = (this.sw | 0x41 | (overflow ? C1 : 0)) & (overflow ? ~0 : ~C1);
  }
  get(i) {
    if (this.empty(i)) { this.invalid(false); return NaN; }
    return this.st[this.slot(i)];
  }
  set(i, v) {
    if (this.cw >> 8 & 3 ? false : Number.isFinite(v)) v = Math.fround(v);
    const s = this.slot(i);
    this.st[s] = v;
    this.exact[s] = null;
    this.used |= 1 << s;
  }
  push(v, exact = null) {
    this.top = (this.top - 1) & 7;
    if (this.used >> this.top & 1) { this.invalid(true); v = NaN; exact = null; }
    this.st[this.top] = v;
    this.exact[this.top] = exact;
    this.used |= 1 << this.top;
  }
  pop() {
    this.used &= ~(1 << this.top);
    this.top = (this.top + 1) & 7;
  }

  round(v) {
    switch (this.cw >> 10 & 3) {
      case 0: return roundEven(v);
      case 1: return Math.floor(v);
      case 2: return Math.ceil(v);
      default: return Math.trunc(v);
    }
  }

  math(op, a, b) {
    switch (op) {
      case 0: return a + b;
      case 1: return a * b;
      case 4: return a - b;
      case 5: return b - a;
      case 6: return this.div(a, b);
      default: return this.div(b, a);
    }
  }
  div(a, b) {
    if (b === 0 && a !== 0 && Number.isFinite(a)) this.sw |= 4;
    if (b === 0 && a === 0) this.sw |= 1;
    return a / b;
  }

  compare(a, b) {
    this.sw &= ~(C0 | C1 | C2 | C3);
    if (Number.isNaN(a) || Number.isNaN(b)) this.sw |= C0 | C2 | C3;
    else if (a < b) this.sw |= C0;
    else if (a === b) this.sw |= C3;
  }
  compareFlags(a, b) {
    const c = this.cpu, nan = Number.isNaN(a) || Number.isNaN(b);
    c.zf = nan || a === b ? 1 : 0;
    c.pf = nan ? 1 : 0;
    c.cf = nan || a < b ? 1 : 0;
    c.of = c.sf = c.af = 0;
  }

  storeInt(ea, bytes, truncate) {
    const v = this.get(0), s = this.slot(0), limit = 2 ** (bytes * 8 - 1);
    const r = truncate ? Math.trunc(v) : this.round(v);
    const ok = r >= -limit && r < limit;
    if (!ok) this.sw |= 1;
    if (bytes === 8) {
      const big = this.exact[s] !== null ? this.exact[s] : ok ? BigInt(r) : -TWO63;
      this.cpu.write32(ea, Number(big & 0xffffffffn));
      this.cpu.write32(ea + 4, Number(big >> 32n & 0xffffffffn));
    } else {
      this.cpu.write(ea, ok ? r : -limit, bytes);
    }
  }

  read64(ea) {
    scratch.setUint32(0, this.cpu.read32(ea), true);
    scratch.setUint32(4, this.cpu.read32(ea + 4), true);
    return scratch.getFloat64(0, true);
  }
  write64(ea, v) {
    scratch.setFloat64(0, v, true);
    this.cpu.write32(ea, scratch.getUint32(0, true));
    this.cpu.write32(ea + 4, scratch.getUint32(4, true));
  }
  read32(ea) { scratch.setUint32(0, this.cpu.read32(ea), true); return scratch.getFloat32(0, true); }
  write32(ea, v) { scratch.setFloat32(0, v, true); this.cpu.write32(ea, scratch.getUint32(0, true)); }

  read80(ea) {
    const mantissa = BigInt(this.cpu.read32(ea)) | BigInt(this.cpu.read32(ea + 4)) << 32n;
    const head = this.cpu.read16(ea + 8), sign = head >> 15 ? -1 : 1, exp = head & 0x7fff;
    if (exp === 0x7fff) return mantissa === TWO63 ? sign * Infinity : NaN;
    if (mantissa === 0n) return sign * 0;
    const e = exp - 16383 - 63;
    const m = Number(mantissa);
    return e < -1000 ? sign * m * 2 ** -500 * 2 ** (e + 500) : sign * m * 2 ** e;
  }
  write80(ea, v) {
    let head = v < 0 || Object.is(v, -0) ? 0x8000 : 0, mantissa = 0n;
    const a = Math.abs(v);
    if (Number.isNaN(v)) { head = 0xffff; mantissa = 3n << 62n; }
    else if (a === Infinity) { head |= 0x7fff; mantissa = TWO63; }
    else if (a) {
      let e = Math.floor(Math.log2(a)), m = e < -1000 ? a * 2 ** 500 * 2 ** (-e - 500) : a / 2 ** e;
      if (m >= 2) { m /= 2; e++; } else if (m < 1) { m *= 2; e--; }
      mantissa = BigInt(m * 2 ** 52) << 11n;
      head |= e + 16383;
    }
    this.cpu.write32(ea, Number(mantissa & 0xffffffffn));
    this.cpu.write32(ea + 4, Number(mantissa >> 32n));
    this.cpu.write16(ea + 8, head);
  }

  readBcd(ea) {
    let v = 0n;
    for (let i = 8; i >= 0; i--) {
      const b = this.cpu.read8(ea + i);
      v = v * 100n + BigInt((b >> 4) * 10 + (b & 15));
    }
    return this.cpu.read8(ea + 9) & 0x80 ? -v : v;
  }
  writeBcd(ea) {
    const s = this.slot(0), v = this.get(0);
    let big = this.exact[s] ?? (Number.isFinite(v) ? BigInt(this.round(v)) : 0n);
    this.cpu.write8(ea + 9, big < 0n ? 0x80 : 0);
    if (big < 0n) big = -big;
    for (let i = 0; i < 9; i++) {
      const d = Number(big % 100n);
      big /= 100n;
      this.cpu.write8(ea + i, Math.floor(d / 10) << 4 | d % 10);
    }
  }

  get tags() {
    let tags = 0;
    for (let i = 0; i < 8; i++) {
      const v = this.st[i];
      tags |= (!(this.used >> i & 1) ? 3 : v === 0 ? 1 : Number.isFinite(v) ? 0 : 2) << i * 2;
    }
    return tags;
  }
  saveEnv(ea) {
    [this.cw, this.status, this.tags, 0, 0, 0, 0].forEach((v, i) => this.cpu.write32(ea + i * 4, i < 3 ? v | 0xffff0000 : v));
  }
  loadEnv(ea) {
    this.cw = this.cpu.read16(ea);
    this.status = this.cpu.read16(ea + 4);
    const tags = this.cpu.read16(ea + 8);
    this.used = 0;
    for (let i = 0; i < 8; i++) if ((tags >> i * 2 & 3) !== 3) this.used |= 1 << i;
  }

  raise() {
    const active = this.sw & ~this.cw & 0x3f;
    if (!active) return;
    const kind = active & 4 ? 'division by zero' : active & 1 ? 'invalid operation' : 'numeric error';
    throw new Fault('float', `Floating-point exception: ${kind}`);
  }

  execute(op) {
    this.cpu.modrm();
    const { mod, reg, rm } = this.cpu;
    const waits = mod === 3
      ? !(op === 0xdb && reg === 4) && !(op === 0xdf && reg === 4)
      : !(op === 0xd9 && reg >= 6) && !(op === 0xdd && reg >= 6);
    if (waits) this.raise();
    if (this.cpu.mod === 3) this.register(op, this.cpu.reg, this.cpu.rm);
    else this.memory(op, this.cpu.reg, this.cpu.ea);
  }

  arithmetic(reg, v) {
    if (reg === 2 || reg === 3) {
      this.compare(this.get(0), v);
      if (reg === 3) this.pop();
    } else this.set(0, this.math(reg, this.get(0), v));
  }

  memory(op, reg, ea) {
    const c = this.cpu;
    switch (op) {
      case 0xd8: this.arithmetic(reg, this.read32(ea)); return;
      case 0xdc: this.arithmetic(reg, this.read64(ea)); return;
      case 0xda: this.arithmetic(reg, c.read32(ea) | 0); return;
      case 0xde: this.arithmetic(reg, c.signed(c.read16(ea), 2)); return;
      case 0xd9:
        switch (reg) {
          case 0: this.push(this.read32(ea)); return;
          case 2: this.write32(ea, this.get(0)); return;
          case 3: this.write32(ea, this.get(0)); this.pop(); return;
          case 4: this.loadEnv(ea); return;
          case 5: this.cw = c.read16(ea); return;
          case 6: this.saveEnv(ea); return;
          case 7: c.write16(ea, this.cw); return;
        }
        break;
      case 0xdb:
        switch (reg) {
          case 0: this.push(c.read32(ea) | 0); return;
          case 1: this.storeInt(ea, 4, true); this.pop(); return;
          case 2: this.storeInt(ea, 4); return;
          case 3: this.storeInt(ea, 4); this.pop(); return;
          case 5: this.push(this.read80(ea)); return;
          case 7: this.write80(ea, this.get(0)); this.pop(); return;
        }
        break;
      case 0xdd:
        switch (reg) {
          case 0: this.push(this.read64(ea)); return;
          case 1: this.storeInt(ea, 8, true); this.pop(); return;
          case 2: this.write64(ea, this.get(0)); return;
          case 3: this.write64(ea, this.get(0)); this.pop(); return;
          case 4:
            this.loadEnv(ea);
            for (let i = 0; i < 8; i++) { const s = this.slot(i); this.st[s] = this.read80(ea + 28 + i * 10); this.exact[s] = null; }
            return;
          case 6:
            this.saveEnv(ea);
            for (let i = 0; i < 8; i++) this.write80(ea + 28 + i * 10, this.st[this.slot(i)]);
            this.reset();
            return;
          case 7: c.write16(ea, this.status); return;
        }
        break;
      default:
        switch (reg) {
          case 0: this.push(c.signed(c.read16(ea), 2)); return;
          case 1: this.storeInt(ea, 2, true); this.pop(); return;
          case 2: this.storeInt(ea, 2); return;
          case 3: this.storeInt(ea, 2); this.pop(); return;
          case 4: { const v = this.readBcd(ea); this.push(Number(v), v); return; }
          case 5: { const v = BigInt.asIntN(64, BigInt(c.read32(ea)) | BigInt(c.read32(ea + 4)) << 32n); this.push(Number(v), v); return; }
          case 6: this.writeBcd(ea); this.pop(); return;
          case 7: this.storeInt(ea, 8); this.pop(); return;
        }
    }
    c.unsupported(op);
  }

  register(op, reg, i) {
    const c = this.cpu;
    const other = () => this.get(i);
    switch (op) {
      case 0xd8: this.arithmetic(reg, other()); return;
      case 0xdc: case 0xde:
        if (op === 0xde && reg === 3 && i === 1) { this.compare(this.get(0), this.get(1)); this.pop(); this.pop(); return; }
        if (reg === 2 || reg === 3) break;
        this.set(i, this.math(reg, this.get(0), other()));
        if (op === 0xde) this.pop();
        return;
      case 0xda: case 0xdb:
        if (reg < 4) {
          const take = [c.cf, c.zf, c.cf | c.zf, c.pf][reg] ^ (op === 0xdb ? 1 : 0);
          if (take) this.set(0, other());
          return;
        }
        if (op === 0xda && reg === 5 && i === 1) { this.compare(this.get(0), this.get(1)); this.pop(); this.pop(); return; }
        if (op === 0xdb && reg === 4) {
          if (i === 2) this.sw &= 0x7f00; else if (i === 3) this.reset();
          return;
        }
        if (op === 0xdb && reg > 4 && reg < 7) { this.compareFlags(this.get(0), other()); return; }
        break;
      case 0xdd:
        switch (reg) {
          case 0: this.used &= ~(1 << this.slot(i)); return;
          case 2: this.set(i, this.get(0)); return;
          case 3: this.set(i, this.get(0)); this.pop(); return;
          case 4: this.compare(this.get(0), other()); return;
          case 5: this.compare(this.get(0), other()); this.pop(); return;
        }
        break;
      case 0xdf:
        if (reg === 4 && i === 0) { c.r16[0] = this.status; return; }
        if (reg === 5 || reg === 6) { this.compareFlags(this.get(0), other()); this.pop(); return; }
        break;
      case 0xd9:
        if (reg === 0) {
          const s = this.slot(i), v = other();
          this.push(v, this.used >> s & 1 ? this.exact[s] : null);
          return;
        }
        if (reg === 1) {
          const a = this.get(0), b = other(), sa = this.slot(0), sb = this.slot(i), ea = this.exact[sa], eb = this.exact[sb];
          this.set(0, b); this.set(i, a);
          this.exact[sa] = eb; this.exact[sb] = ea;
          return;
        }
        this.special(reg << 3 | i);
        return;
    }
    c.unsupported(op, 0xc0 | reg << 3 | i);
  }

  special(code) {
    const x = () => this.get(0);
    switch (code) {
      case 0x10: return;
      case 0x20: this.set(0, -x()); return;
      case 0x21: this.set(0, Math.abs(x())); return;
      case 0x24: this.compare(x(), 0); return;
      case 0x25: {
        const v = this.st[this.top];
        this.sw &= ~(C0 | C1 | C2 | C3);
        if (v < 0 || Object.is(v, -0)) this.sw |= C1;
        if (this.empty(0)) this.sw |= C3 | C0;
        else if (Number.isNaN(v)) this.sw |= C0;
        else if (!Number.isFinite(v)) this.sw |= C2 | C0;
        else this.sw |= v === 0 ? C3 : C2;
        return;
      }
      case 0x28: this.push(1); return;
      case 0x29: this.push(Math.log2(10)); return;
      case 0x2a: this.push(Math.LOG2E); return;
      case 0x2b: this.push(Math.PI); return;
      case 0x2c: this.push(Math.log10(2)); return;
      case 0x2d: this.push(Math.LN2); return;
      case 0x2e: this.push(0); return;
      case 0x30: this.set(0, Math.expm1(x() * Math.LN2)); return;
      case 0x31: { const v = this.get(1) * Math.log2(x()); this.pop(); this.set(0, v); return; }
      case 0x32: this.set(0, Math.tan(x())); this.push(1); this.sw &= ~C2; return;
      case 0x33: { const v = Math.atan2(this.get(1), x()); this.pop(); this.set(0, v); return; }
      case 0x34: {
        const v = x();
        let e = v ? Math.floor(Math.log2(Math.abs(v))) : -Infinity;
        let m = v ? v / 2 ** e : v;
        if (Math.abs(m) >= 2) { m /= 2; e++; }
        this.set(0, e); this.push(m);
        return;
      }
      case 0x35: case 0x38: {
        const a = x(), b = this.get(1);
        let r = a % b, q = Math.trunc(a / b);
        if (code === 0x35) {
          q = roundEven(a / b);
          if (Math.abs(r) * 2 > Math.abs(b) || (Math.abs(r) * 2 === Math.abs(b) && Math.trunc(a / b) % 2)) r -= Math.sign(r) * Math.abs(b);
        }
        this.set(0, r);
        q = Math.abs(q);
        this.sw &= ~(C0 | C1 | C2 | C3);
        if (q % 2 >= 1) this.sw |= C1;
        if (q % 4 >= 2) this.sw |= C3;
        if (q % 8 >= 4) this.sw |= C0;
        return;
      }
      case 0x36: this.top = (this.top - 1) & 7; return;
      case 0x37: this.top = (this.top + 1) & 7; return;
      case 0x39: { const v = this.get(1) * Math.log1p(x()) * Math.LOG2E; this.pop(); this.set(0, v); return; }
      case 0x3a: { const v = x(); if (v < 0) this.sw |= 1; this.set(0, Math.sqrt(v)); return; }
      case 0x3b: { const v = x(); this.set(0, Math.sin(v)); this.push(Math.cos(v)); this.sw &= ~C2; return; }
      case 0x3c: { const v = x(); this.set(0, Number.isFinite(v) ? this.round(v) : v); return; }
      case 0x3d: this.set(0, x() * 2 ** Math.trunc(this.get(1))); return;
      case 0x3e: this.set(0, Math.sin(x())); this.sw &= ~C2; return;
      case 0x3f: this.set(0, Math.cos(x())); this.sw &= ~C2; return;
    }
    this.cpu.unsupported(0xd9, 0xc0 | code);
  }
}
