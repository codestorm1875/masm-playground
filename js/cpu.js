import { FPU } from './fpu.js';

export const EAX = 0, ECX = 1, EDX = 2, EBX = 3, ESP = 4, EBP = 5, ESI = 6, EDI = 7;
export const READ = 1, WRITE = 2, EXEC = 4;

const PARITY = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let bits = 0;
  for (let j = i; j; j >>= 1) bits += j & 1;
  PARITY[i] = bits & 1 ? 0 : 1;
}

export class Fault extends Error {
  constructor(kind, message, address) {
    super(message);
    this.kind = kind;
    this.address = address;
  }
}

export const hex = (value, digits = 8) =>
  (value >>> 0).toString(16).toUpperCase().padStart(digits, '0');

function mulHigh(a, b) {
  const al = a & 0xffff, ah = a >>> 16, bl = b & 0xffff, bh = b >>> 16;
  const mid = ah * bl + ((al * bl) >>> 16);
  const mid2 = al * bh + (mid % 65536);
  return (ah * bh + Math.floor(mid / 65536) + Math.floor(mid2 / 65536)) >>> 0;
}

export class CPU {
  constructor(size) {
    this.size = size;
    this.buffer = new ArrayBuffer(size);
    this.mem = new Uint8Array(this.buffer);
    this.view = new DataView(this.buffer);
    this.perm = new Uint8Array(size >>> 12);
    this.r = new Int32Array(8);
    this.r16 = new Uint16Array(this.r.buffer);
    this.r8 = new Uint8Array(this.r.buffer);
    this.seg = [0x2b, 0x23, 0x2b, 0x2b, 0x53, 0x2b];
    this.fsBase = 0;
    this.eip = 0;
    this.start = this.previous = 0;
    this.cf = this.pf = this.af = this.zf = this.sf = this.of = this.df = 0;
    this.other = 0x202;
    this.fpu = new FPU(this);
    this.count = 0;
    this.hookBase = 0xffffffff;
    this.mod = this.reg = this.rm = 0;
    this.ea = 0;
    this.opsize = 4;
    this.addr32 = true;
    this.segBase = 0;
    this.rep = 0;
  }

  map(address, length, flags) {
    const last = (address + length - 1) >>> 12;
    for (let page = address >>> 12; page <= last; page++) this.perm[page] = flags;
  }

  bad(address, bytes, flag) {
    const verb = flag === WRITE ? 'write to' : flag === EXEC ? 'execute code at' : 'read from';
    throw new Fault('access', `Access violation: tried to ${verb} address ${hex(address)}`, address);
  }

  check(a, n, flag) {
    if (!(this.perm[a >>> 12] & flag) || !(this.perm[(a + n - 1) >>> 12] & flag)) this.bad(a, n, flag);
  }

  read8(a) { a >>>= 0; if (!(this.perm[a >>> 12] & READ)) this.bad(a, 1, READ); return this.mem[a]; }
  read16(a) { a >>>= 0; this.check(a, 2, READ); return this.view.getUint16(a, true); }
  read32(a) { a >>>= 0; this.check(a, 4, READ); return this.view.getUint32(a, true); }
  write8(a, v) { a >>>= 0; if (!(this.perm[a >>> 12] & WRITE)) this.bad(a, 1, WRITE); this.mem[a] = v; }
  write16(a, v) { a >>>= 0; this.check(a, 2, WRITE); this.view.setUint16(a, v, true); }
  write32(a, v) { a >>>= 0; this.check(a, 4, WRITE); this.view.setUint32(a, v, true); }
  read(a, n) { return n === 4 ? this.read32(a) : n === 1 ? this.read8(a) : this.read16(a); }
  write(a, v, n) { if (n === 4) this.write32(a, v); else if (n === 1) this.write8(a, v); else this.write16(a, v); }

  fetch8() { this.check(this.eip, 1, EXEC); return this.mem[this.eip++]; }
  fetch16() { this.check(this.eip, 2, EXEC); const v = this.view.getUint16(this.eip, true); this.eip += 2; return v; }
  fetch32() { this.check(this.eip, 4, EXEC); const v = this.view.getInt32(this.eip, true); this.eip += 4; return v; }
  fetchS8() { return (this.fetch8() << 24) >> 24; }
  imm(n) { return n === 4 ? this.fetch32() >>> 0 : n === 1 ? this.fetch8() : this.fetch16(); }
  immS8(n) { const v = this.fetchS8(); return n === 4 ? v >>> 0 : v & 0xffff; }

  get(i, n) {
    if (n === 4) return this.r[i] >>> 0;
    if (n === 2) return this.r16[i * 2];
    return this.r8[i < 4 ? i * 4 : i * 4 - 15];
  }
  set(i, v, n) {
    if (n === 4) this.r[i] = v;
    else if (n === 2) this.r16[i * 2] = v;
    else this.r8[i < 4 ? i * 4 : i * 4 - 15] = v;
  }

  modrm() {
    const b = this.fetch8();
    this.mod = b >> 6;
    this.reg = (b >> 3) & 7;
    this.rm = b & 7;
    if (this.mod !== 3) this.ea = this.addr32 ? this.address32() : this.address16();
  }

  address32() {
    let base;
    if (this.rm === 4) {
      const sib = this.fetch8();
      const index = (sib >> 3) & 7;
      base = (sib & 7) === 5 && this.mod === 0 ? this.fetch32() : this.r[sib & 7];
      if (index !== 4) base += this.r[index] << (sib >> 6);
    } else if (this.rm === 5 && this.mod === 0) {
      base = this.fetch32();
    } else {
      base = this.r[this.rm];
    }
    if (this.mod === 1) base += this.fetchS8();
    else if (this.mod === 2) base += this.fetch32();
    return (base + this.segBase) >>> 0;
  }

  address16() {
    const w = i => this.r16[i * 2];
    let a;
    switch (this.rm) {
      case 0: a = w(EBX) + w(ESI); break;
      case 1: a = w(EBX) + w(EDI); break;
      case 2: a = w(EBP) + w(ESI); break;
      case 3: a = w(EBP) + w(EDI); break;
      case 4: a = w(ESI); break;
      case 5: a = w(EDI); break;
      case 6: a = this.mod === 0 ? this.fetch16() : w(EBP); break;
      default: a = w(EBX);
    }
    if (this.mod === 1) a += this.fetchS8();
    else if (this.mod === 2) a += this.fetch16();
    return ((a & 0xffff) + this.segBase) >>> 0;
  }

  rmGet(n) { return this.mod === 3 ? this.get(this.rm, n) : this.read(this.ea, n); }
  rmSet(v, n) { if (this.mod === 3) this.set(this.rm, v, n); else this.write(this.ea, v, n); }

  push32(v) { this.write32(this.r[ESP] - 4, v); this.r[ESP] -= 4; }
  pop32() { const v = this.read32(this.r[ESP]); this.r[ESP] += 4; return v; }
  push(v, n) { if (n === 4) this.push32(v); else { this.write16(this.r[ESP] - 2, v); this.r[ESP] -= 2; } }
  pop(n) { if (n === 4) return this.pop32(); const v = this.read16(this.r[ESP]); this.r[ESP] += 2; return v; }

  get flags() {
    return (this.other & ~0xcd5) | this.cf | 2 | this.pf << 2 | this.af << 4 | this.zf << 6 |
      this.sf << 7 | this.df << 10 | this.of << 11;
  }
  set flags(v) {
    this.cf = v & 1; this.pf = v >> 2 & 1; this.af = v >> 4 & 1; this.zf = v >> 6 & 1;
    this.sf = v >> 7 & 1; this.df = v >> 10 & 1; this.of = v >> 11 & 1;
    this.other = (v & 0x244000) | 0x202;
  }

  szp(r, n) {
    this.zf = r === 0 ? 1 : 0;
    this.sf = (r >>> (n * 8 - 1)) & 1;
    this.pf = PARITY[r & 255];
  }
  add(a, b, c, n) {
    const mask = n === 4 ? 0xffffffff : n === 2 ? 0xffff : 0xff;
    const sum = a + b + c, r = (sum & mask) >>> 0;
    this.cf = sum > mask ? 1 : 0;
    this.of = (((a ^ r) & (b ^ r)) >>> (n * 8 - 1)) & 1;
    this.af = ((a ^ b ^ r) >>> 4) & 1;
    this.szp(r, n);
    return r;
  }
  sub(a, b, c, n) {
    const mask = n === 4 ? 0xffffffff : n === 2 ? 0xffff : 0xff;
    const diff = a - b - c, r = (diff & mask) >>> 0;
    this.cf = diff < 0 ? 1 : 0;
    this.of = (((a ^ b) & (a ^ r)) >>> (n * 8 - 1)) & 1;
    this.af = ((a ^ b ^ r) >>> 4) & 1;
    this.szp(r, n);
    return r;
  }
  logic(r, n) {
    r >>>= 0;
    this.cf = this.of = this.af = 0;
    this.szp(r, n);
    return r;
  }
  alu(op, a, b, n) {
    switch (op) {
      case 0: return this.add(a, b, 0, n);
      case 1: return this.logic(a | b, n);
      case 2: return this.add(a, b, this.cf, n);
      case 3: return this.sub(a, b, this.cf, n);
      case 4: return this.logic(a & b, n);
      case 5: return this.sub(a, b, 0, n);
      case 6: return this.logic(a ^ b, n);
      default: this.sub(a, b, 0, n); return a;
    }
  }
  inc(a, n) { const c = this.cf, r = this.add(a, 1, 0, n); this.cf = c; return r; }
  dec(a, n) { const c = this.cf, r = this.sub(a, 1, 0, n); this.cf = c; return r; }

  shift(op, a, count, n) {
    count &= 31;
    if (!count) return a;
    const bits = n * 8, mask = n === 4 ? 0xffffffff : n === 2 ? 0xffff : 0xff, top = bits - 1;
    let r = a;
    if (op < 4) {
      let cf = this.cf;
      for (let i = op < 2 ? (count - 1) % bits + 1 : count % (bits + 1); i > 0; i--) {
        if (op === 0) { cf = (r >>> top) & 1; r = ((r << 1 | cf) & mask) >>> 0; }
        else if (op === 1) { cf = r & 1; r = ((r >>> 1) | (cf << top)) >>> 0; }
        else if (op === 2) { const out = (r >>> top) & 1; r = ((r << 1 | cf) & mask) >>> 0; cf = out; }
        else { const out = r & 1; r = ((r >>> 1) | (cf << top)) >>> 0; cf = out; }
      }
      this.cf = cf;
      this.of = op === 0 || op === 2 ? ((r >>> top) & 1) ^ cf : ((r >>> top) ^ (r >>> (top - 1))) & 1;
      return r;
    }
    if (op === 5) {
      this.cf = count > bits ? 0 : (a >>> (count - 1)) & 1;
      r = a >>> count;
      this.of = (a >>> top) & 1;
    } else if (op === 7) {
      const s = n === 4 ? a | 0 : n === 2 ? (a << 16) >> 16 : (a << 24) >> 24;
      this.cf = (s >> (count - 1)) & 1;
      r = ((s >> count) & mask) >>> 0;
      this.of = 0;
    } else {
      this.cf = count > bits ? 0 : (a >>> (bits - count)) & 1;
      r = ((a << count) & mask) >>> 0;
      this.of = ((r >>> top) & 1) ^ this.cf;
    }
    this.af = 0;
    this.szp(r, n);
    return r;
  }

  doubleShift(left, a, b, count, n) {
    count &= 31;
    if (!count) return a;
    const bits = BigInt(n * 8), c = BigInt(count);
    const A = BigInt(a), B = BigInt(b), mask = (1n << bits) - 1n;
    let r;
    if (left) {
      const wide = (A << bits) | B;
      r = Number(((wide << c) >> bits) & mask);
      this.cf = Number((A >> (bits - c)) & 1n);
    } else {
      r = Number((((B << bits) | A) >> c) & mask);
      this.cf = Number((A >> (c - 1n)) & 1n);
    }
    this.of = ((r ^ a) >>> (n * 8 - 1)) & 1;
    this.af = 0;
    this.szp(r, n);
    return r;
  }

  signed(v, n) { return n === 4 ? v | 0 : n === 2 ? (v << 16) >> 16 : (v << 24) >> 24; }

  imul(a, b, n) {
    const r = this.signed(a, n) * this.signed(b, n);
    const low = Math.imul(a, b);
    const fits = r === this.signed(low, n);
    this.cf = this.of = fits ? 0 : 1;
    this.sf = (low >>> (n * 8 - 1)) & 1;
    this.pf = PARITY[low & 255];
    return low >>> 0;
  }

  group3(n) {
    this.modrm();
    const v = this.rmGet(n);
    switch (this.reg) {
      case 0: case 1: this.logic(v & this.imm(n), n); return;
      case 2: this.rmSet(~v, n); return;
      case 3: this.rmSet(this.sub(0, v, 0, n), n); return;
      case 4: case 5: this.multiply(v, n, this.reg === 5); return;
      default: this.divide(v, n, this.reg === 7);
    }
  }

  multiply(v, n, isSigned) {
    if (n === 4) {
      const a = this.r[EAX];
      const low = Math.imul(a, v);
      let high = mulHigh(a >>> 0, v >>> 0) | 0;
      if (isSigned) high = (high - (a < 0 ? v : 0) - ((v | 0) < 0 ? a : 0)) | 0;
      this.r[EAX] = low;
      this.r[EDX] = high;
      this.cf = this.of = (isSigned ? high !== low >> 31 : high !== 0) ? 1 : 0;
      this.sf = low >>> 31;
      this.pf = PARITY[low & 255];
      return;
    }
    const a = this.get(EAX, n);
    const product = isSigned ? this.signed(a, n) * this.signed(v, n) : a * v;
    if (n === 2) {
      this.r16[0] = product;
      this.r16[EDX * 2] = product >> 16;
    } else {
      this.r16[0] = product;
    }
    const low = n === 2 ? product & 0xffff : product & 0xff;
    this.cf = this.of = (isSigned ? product !== this.signed(low, n) : product > (n === 2 ? 0xffff : 0xff)) ? 1 : 0;
    this.sf = (low >>> (n * 8 - 1)) & 1;
    this.pf = PARITY[low & 255];
  }

  divide(v, n, isSigned) {
    if (v === 0) throw new Fault('divide', 'Divide error: division by zero');
    const overflow = () => {
      const hint = n === 4 ? (isSigned ? ' (did you use CDQ before IDIV?)' : ' (did you clear EDX before DIV?)')
        : n === 2 ? (isSigned ? ' (did you use CWD before IDIV?)' : ' (did you clear DX before DIV?)')
          : (isSigned ? ' (did you use CBW before IDIV?)' : ' (did you clear AH before DIV?)');
      throw new Fault('divide', `Divide error: the quotient does not fit in ${['', 'AL', 'AX', '', 'EAX'][n]}${hint}`);
    };
    if (n === 4) {
      const low = this.r[EAX], high = this.r[EDX];
      if (!isSigned && high === 0) {
        this.r[EAX] = Math.floor((low >>> 0) / v);
        this.r[EDX] = (low >>> 0) % v;
        return;
      }
      if (isSigned && high === low >> 31) {
        const q = Math.trunc(low / (v | 0));
        if (q === 2147483648) overflow();
        this.r[EDX] = low % (v | 0);
        this.r[EAX] = q;
        return;
      }
      const wide = (BigInt(high >>> 0) << 32n) | BigInt(low >>> 0);
      const top = isSigned ? BigInt.asIntN(64, wide) : wide;
      const by = BigInt(isSigned ? v | 0 : v);
      const q = top / by, m = top % by;
      if (isSigned ? q !== BigInt.asIntN(32, q) : q > 0xffffffffn) overflow();
      this.r[EAX] = Number(BigInt.asIntN(32, q));
      this.r[EDX] = Number(BigInt.asIntN(32, m));
      return;
    }
    if (n === 2) {
      const wide = this.r16[0] | this.r16[EDX * 2] << 16;
      const top = isSigned ? wide : wide >>> 0, by = isSigned ? this.signed(v, 2) : v;
      const q = Math.trunc(top / by);
      if (isSigned ? q !== this.signed(q, 2) || Math.abs(q) > 32768 : q > 0xffff) overflow();
      this.r16[0] = q;
      this.r16[EDX * 2] = top % by;
      return;
    }
    const wide = this.r16[0];
    const top = isSigned ? this.signed(wide, 2) : wide, by = isSigned ? this.signed(v, 1) : v;
    const q = Math.trunc(top / by);
    if (isSigned ? q > 127 || q < -128 : q > 255) overflow();
    this.r8[0] = q;
    this.r8[1] = top % by;
  }

  cond(code) {
    let r;
    switch (code >> 1) {
      case 0: r = this.of; break;
      case 1: r = this.cf; break;
      case 2: r = this.zf; break;
      case 3: r = this.cf | this.zf; break;
      case 4: r = this.sf; break;
      case 5: r = this.pf; break;
      case 6: r = this.sf ^ this.of; break;
      default: r = this.zf | (this.sf ^ this.of);
    }
    return (code & 1) ? !r : !!r;
  }

  jump(target) {
    this.eip = this.opsize === 2 ? target & 0xffff : target >>> 0;
  }

  string(op, n) {
    const step = this.df ? -n : n;
    const compare = op === 0xa6 || op === 0xae;
    const wide = this.addr32;
    const at = i => wide ? this.r[i] : this.r16[i * 2];
    const move = i => { if (wide) this.r[i] += step; else this.r16[i * 2] += step; };
    if (this.rep && at(ECX) === 0) return;
    for (;;) {
      switch (op) {
        case 0xa4: this.write(at(EDI), this.read(at(ESI) + this.segBase, n), n); move(ESI); move(EDI); break;
        case 0xa6: this.sub(this.read(at(ESI) + this.segBase, n), this.read(at(EDI), n), 0, n); move(ESI); move(EDI); break;
        case 0xaa: this.write(at(EDI), this.get(EAX, n), n); move(EDI); break;
        case 0xac: this.set(EAX, this.read(at(ESI) + this.segBase, n), n); move(ESI); break;
        default: this.sub(this.get(EAX, n), this.read(at(EDI), n), 0, n); move(EDI);
      }
      if (!this.rep) return;
      const left = wide ? --this.r[ECX] : (this.r16[ECX * 2] -= 1, this.r16[ECX * 2]);
      if (left === 0) return;
      if (compare && (this.rep === 0xf3 ? !this.zf : this.zf)) return;
    }
  }

  decimal(op) {
    const al = this.r8[0], cf = this.cf;
    if (op === 0x27 || op === 0x2f) {
      const sign = op === 0x27 ? 1 : -1;
      let r = al, carry = 0;
      if ((al & 15) > 9 || this.af) {
        r += 6 * sign;
        carry = cf | (r > 255 || r < 0 ? 1 : 0);
        this.af = 1;
      } else this.af = 0;
      if (al > 0x99 || cf) { r += 0x60 * sign; carry = 1; }
      this.r8[0] = r;
      this.cf = carry;
      this.szp(this.r8[0], 1);
      return;
    }
    if ((al & 15) > 9 || this.af) {
      this.r16[0] += op === 0x37 ? 0x106 : -6;
      if (op === 0x3f) this.r8[1] -= 1;
      this.af = this.cf = 1;
    } else this.af = this.cf = 0;
    this.r8[0] &= 15;
  }

  privileged(name) {
    throw new Fault('privileged', `Privileged instruction: ${name} is not allowed in a 32-bit Windows program`);
  }

  unsupported(...bytes) {
    throw new Fault('instruction', `Illegal or unsupported instruction (${bytes.map(b => hex(b, 2)).join(' ')})`);
  }

  step() {
    this.previous = this.start;
    this.start = this.eip;
    this.opsize = 4;
    this.addr32 = true;
    this.segBase = 0;
    this.rep = 0;
    this.count++;
    let op;
    prefixes: for (;;) {
      op = this.fetch8();
      switch (op) {
        case 0x66: this.opsize = 2; break;
        case 0x67: this.addr32 = false; break;
        case 0xf2: case 0xf3: this.rep = op; break;
        case 0x26: case 0x2e: case 0x36: case 0x3e: case 0x65: this.segBase = 0; break;
        case 0x64: this.segBase = this.fsBase; break;
        case 0xf0: break;
        default: break prefixes;
      }
    }
    const n = op & 1 ? this.opsize : 1;
    if (op < 0x40 && (op & 7) < 6) {
      const kind = op >> 3;
      switch (op & 7) {
        case 0: case 1: {
          this.modrm();
          const r = this.alu(kind, this.rmGet(n), this.get(this.reg, n), n);
          if (kind !== 7) this.rmSet(r, n);
          return;
        }
        case 2: case 3: {
          this.modrm();
          const r = this.alu(kind, this.get(this.reg, n), this.rmGet(n), n);
          if (kind !== 7) this.set(this.reg, r, n);
          return;
        }
        default: {
          const r = this.alu(kind, this.get(EAX, n), this.imm(n), n);
          if (kind !== 7) this.set(EAX, r, n);
          return;
        }
      }
    }
    const w = this.opsize;
    switch (op >> 3) {
      case 8: this.set(op & 7, this.inc(this.get(op & 7, w), w), w); return;
      case 9: this.set(op & 7, this.dec(this.get(op & 7, w), w), w); return;
      case 10: this.push(this.get(op & 7, w), w); return;
      case 11: { const v = this.pop(w); this.set(op & 7, v, w); return; }
      case 14: case 15: {
        const d = this.fetchS8();
        if (this.cond(op & 15)) this.jump(this.eip + d);
        return;
      }
      case 18: { const t = this.get(op & 7, w); this.set(op & 7, this.get(EAX, w), w); this.set(EAX, t, w); return; }
      case 22: this.set(op & 7, this.fetch8(), 1); return;
      case 23: this.set(op & 7, this.imm(w), w); return;
      case 27: this.fpu.execute(op); return;
    }
    switch (op) {
      case 0x06: this.push(this.seg[0], w); return;
      case 0x0e: this.push(this.seg[1], w); return;
      case 0x16: this.push(this.seg[2], w); return;
      case 0x1e: this.push(this.seg[3], w); return;
      case 0x07: case 0x17: case 0x1f: this.pop(w); return;
      case 0x0f: this.extended(); return;
      case 0x27: case 0x2f: case 0x37: case 0x3f: this.decimal(op); return;
      case 0x60: {
        const sp = this.r[ESP];
        for (let i = 0; i < 8; i++) this.push(i === ESP ? sp : this.r[i], w);
        return;
      }
      case 0x61:
        for (let i = 7; i >= 0; i--) { const v = this.pop(w); if (i !== ESP) this.set(i, v, w); }
        return;
      case 0x68: this.push(this.imm(w), w); return;
      case 0x6a: this.push(this.immS8(w), w); return;
      case 0x69: { this.modrm(); const a = this.rmGet(w); this.set(this.reg, this.imul(a, this.imm(w), w), w); return; }
      case 0x6b: { this.modrm(); const a = this.rmGet(w); this.set(this.reg, this.imul(a, this.immS8(w), w), w); return; }
      case 0x6c: case 0x6d: case 0x6e: case 0x6f: this.privileged('INS/OUTS'); return;
      case 0x80: case 0x81: case 0x82: case 0x83: {
        this.modrm();
        const a = this.rmGet(n);
        const b = op === 0x81 ? this.imm(n) : op === 0x83 ? this.immS8(n) : this.fetch8();
        const r = this.alu(this.reg, a, b, n);
        if (this.reg !== 7) this.rmSet(r, n);
        return;
      }
      case 0x84: case 0x85: this.modrm(); this.logic(this.rmGet(n) & this.get(this.reg, n), n); return;
      case 0x86: case 0x87: {
        this.modrm();
        const a = this.rmGet(n), b = this.get(this.reg, n);
        this.rmSet(b, n); this.set(this.reg, a, n);
        return;
      }
      case 0x88: case 0x89: this.modrm(); this.rmSet(this.get(this.reg, n), n); return;
      case 0x8a: case 0x8b: this.modrm(); this.set(this.reg, this.rmGet(n), n); return;
      case 0x8c: this.modrm(); this.rmSet(this.seg[this.reg] ?? 0, this.mod === 3 ? w : 2); return;
      case 0x8d:
        this.segBase = 0;
        this.modrm();
        if (this.mod === 3) this.unsupported(op);
        this.set(this.reg, this.ea, w);
        return;
      case 0x8e: this.modrm(); this.rmGet(2); return;
      case 0x8f: { const v = this.pop(w); this.modrm(); this.rmSet(v, w); return; }
      case 0x98: if (w === 4) this.r[EAX] = this.signed(this.r16[0], 2); else this.r16[0] = this.signed(this.r8[0], 1); return;
      case 0x99: if (w === 4) this.r[EDX] = this.r[EAX] >> 31; else this.r16[EDX * 2] = this.signed(this.r16[0], 2) >> 15; return;
      case 0x9b: this.fpu.raise(); return;
      case 0x9c: this.push(this.flags, w); return;
      case 0x9d: this.flags = this.pop(w); return;
      case 0x9e: { const of = this.of, df = this.df; this.flags = this.r8[1]; this.of = of; this.df = df; return; }
      case 0x9f: this.r8[1] = this.flags & 0xff; return;
      case 0xa0: case 0xa1: this.set(EAX, this.read((this.addr32 ? this.fetch32() : this.fetch16()) + this.segBase, n), n); return;
      case 0xa2: case 0xa3: this.write((this.addr32 ? this.fetch32() : this.fetch16()) + this.segBase, this.get(EAX, n), n); return;
      case 0xa4: case 0xa5: case 0xa6: case 0xa7: case 0xaa: case 0xab: case 0xac: case 0xad: case 0xae: case 0xaf:
        this.string(op & 0xfe, n); return;
      case 0xa8: case 0xa9: this.logic(this.get(EAX, n) & this.imm(n), n); return;
      case 0xc0: case 0xc1: { this.modrm(); const v = this.rmGet(n); this.rmSet(this.shift(this.reg, v, this.fetch8(), n), n); return; }
      case 0xd0: case 0xd1: this.modrm(); this.rmSet(this.shift(this.reg, this.rmGet(n), 1, n), n); return;
      case 0xd2: case 0xd3: this.modrm(); this.rmSet(this.shift(this.reg, this.rmGet(n), this.r8[4], n), n); return;
      case 0xc2: { const extra = this.fetch16(); this.jump(this.pop(w)); this.r[ESP] += extra; return; }
      case 0xc3: this.jump(this.pop(w)); return;
      case 0xc6: case 0xc7: this.modrm(); this.rmSet(this.imm(n), n); return;
      case 0xc8: {
        const size = this.fetch16(), level = this.fetch8() & 31;
        this.push32(this.r[EBP]);
        const frame = this.r[ESP];
        for (let i = 1; i < level; i++) { this.r[EBP] -= 4; this.push32(this.read32(this.r[EBP])); }
        if (level) this.push32(frame);
        this.r[EBP] = frame;
        this.r[ESP] -= size;
        return;
      }
      case 0xc9: { const v = this.read32(this.r[EBP]); this.r[ESP] = this.r[EBP] + 4; this.r[EBP] = v; return; }
      case 0xcc: throw new Fault('breakpoint', 'Breakpoint: the program executed INT 3');
      case 0xcd: {
        const number = this.fetch8();
        throw new Fault('interrupt', `INT ${hex(number, 2)}h is a DOS/BIOS call. It only works in 16-bit programs, not 32-bit Windows programs`);
      }
      case 0xce: if (this.of) throw new Fault('overflow', 'Integer overflow (INTO)'); return;
      case 0xd4: {
        const base = this.fetch8(), al = this.r8[0];
        if (!base) throw new Fault('divide', 'Divide error: AAM with base 0');
        this.r8[1] = Math.floor(al / base); this.r8[0] = al % base; this.szp(this.r8[0], 1);
        return;
      }
      case 0xd5: this.r16[0] = (this.r8[0] + this.r8[1] * this.fetch8()) & 0xff; this.szp(this.r8[0], 1); return;
      case 0xd7: this.r8[0] = this.read8(this.r[EBX] + this.r8[0] + this.segBase); return;
      case 0xe0: case 0xe1: case 0xe2: case 0xe3: {
        const d = this.fetchS8();
        let left;
        if (op === 0xe3) left = this.addr32 ? this.r[ECX] : this.r16[ECX * 2];
        else if (this.addr32) left = --this.r[ECX];
        else { this.r16[ECX * 2] -= 1; left = this.r16[ECX * 2]; }
        const take = op === 0xe3 ? left === 0 : left !== 0 && (op === 0xe2 || (op === 0xe1 ? this.zf : !this.zf));
        if (take) this.jump(this.eip + d);
        return;
      }
      case 0xe4: case 0xe5: case 0xec: case 0xed: this.privileged('IN'); return;
      case 0xe6: case 0xe7: case 0xee: case 0xef: this.privileged('OUT'); return;
      case 0xe8: { const d = w === 4 ? this.fetch32() : this.signed(this.fetch16(), 2); this.push(this.eip, w); this.jump(this.eip + d); return; }
      case 0xe9: { const d = w === 4 ? this.fetch32() : this.signed(this.fetch16(), 2); this.jump(this.eip + d); return; }
      case 0xeb: { const d = this.fetchS8(); this.jump(this.eip + d); return; }
      case 0xf4: this.privileged('HLT'); return;
      case 0xf5: this.cf ^= 1; return;
      case 0xf6: case 0xf7: this.group3(n); return;
      case 0xf8: this.cf = 0; return;
      case 0xf9: this.cf = 1; return;
      case 0xfa: this.privileged('CLI'); return;
      case 0xfb: this.privileged('STI'); return;
      case 0xfc: this.df = 0; return;
      case 0xfd: this.df = 1; return;
      case 0xfe: case 0xff: {
        this.modrm();
        const v = this.rmGet(n);
        if (this.reg === 0) this.rmSet(this.inc(v, n), n);
        else if (this.reg === 1) this.rmSet(this.dec(v, n), n);
        else if (op === 0xff && this.reg === 2) { this.push(this.eip, w); this.jump(v); }
        else if (op === 0xff && this.reg === 4) this.jump(v);
        else if (op === 0xff && this.reg === 6) this.push(v, w);
        else this.unsupported(op);
        return;
      }
    }
    this.unsupported(op);
  }

  extended() {
    const op = this.fetch8(), w = this.opsize;
    if (op >= 0x40 && op < 0x50) {
      this.modrm();
      const v = this.rmGet(w);
      if (this.cond(op & 15)) this.set(this.reg, v, w);
      return;
    }
    if (op >= 0x80 && op < 0x90) {
      const d = w === 4 ? this.fetch32() : this.signed(this.fetch16(), 2);
      if (this.cond(op & 15)) this.jump(this.eip + d);
      return;
    }
    if (op >= 0x90 && op < 0xa0) { this.modrm(); this.rmSet(this.cond(op & 15) ? 1 : 0, 1); return; }
    if (op >= 0xc8 && op < 0xd0) {
      const v = this.r[op & 7];
      this.r[op & 7] = v << 24 | (v & 0xff00) << 8 | (v >>> 8 & 0xff00) | v >>> 24;
      return;
    }
    const n = op & 1 ? w : 1;
    switch (op) {
      case 0x0b: throw new Fault('instruction', 'Illegal instruction (UD2)');
      case 0x1f: this.modrm(); return;
      case 0x31: {
        const t = this.count * 3;
        this.r[EAX] = t % 4294967296; this.r[EDX] = Math.floor(t / 4294967296);
        return;
      }
      case 0xa0: this.push(this.seg[4], w); return;
      case 0xa8: this.push(this.seg[5], w); return;
      case 0xa1: case 0xa9: this.pop(w); return;
      case 0xa2: {
        const text = s => s.charCodeAt(0) | s.charCodeAt(1) << 8 | s.charCodeAt(2) << 16 | s.charCodeAt(3) << 24;
        if (this.r[EAX] === 0) { this.r[EAX] = 1; this.r[EBX] = text('Genu'); this.r[EDX] = text('ineI'); this.r[ECX] = text('ntel'); }
        else { this.r[EAX] = 0x633; this.r[EBX] = this.r[ECX] = 0; this.r[EDX] = 0x8111; }
        return;
      }
      case 0xa3: case 0xab: case 0xb3: case 0xbb: this.modrm(); this.bitTest((op >> 3) & 3, this.get(this.reg, w), true); return;
      case 0xba: {
        this.modrm();
        if (this.reg < 4) this.unsupported(0x0f, op);
        const kind = this.reg & 3;
        this.bitTest(kind, this.fetch8() & (w * 8 - 1), false);
        return;
      }
      case 0xa4: case 0xac: { this.modrm(); const c = this.fetch8(); this.rmSet(this.doubleShift(op === 0xa4, this.rmGet(w), this.get(this.reg, w), c, w), w); return; }
      case 0xa5: case 0xad: this.modrm(); this.rmSet(this.doubleShift(op === 0xa5, this.rmGet(w), this.get(this.reg, w), this.r8[4], w), w); return;
      case 0xaf: this.modrm(); this.set(this.reg, this.imul(this.get(this.reg, w), this.rmGet(w), w), w); return;
      case 0xb0: case 0xb1: {
        this.modrm();
        const v = this.rmGet(n);
        this.sub(this.get(EAX, n), v, 0, n);
        if (this.zf) this.rmSet(this.get(this.reg, n), n); else this.set(EAX, v, n);
        return;
      }
      case 0xb6: this.modrm(); this.set(this.reg, this.rmGet(1), w); return;
      case 0xb7: this.modrm(); this.set(this.reg, this.rmGet(2), w); return;
      case 0xb8: {
        this.modrm();
        if (this.rep !== 0xf3) this.unsupported(0x0f, op);
        let v = this.rmGet(w), c = 0;
        for (; v; v >>>= 1) c += v & 1;
        this.logic(c, w);
        this.set(this.reg, c, w);
        return;
      }
      case 0xbc: case 0xbd: {
        this.modrm();
        const v = this.rmGet(w);
        this.zf = v ? 0 : 1;
        if (v) this.set(this.reg, op === 0xbd ? 31 - Math.clz32(v) : 31 - Math.clz32(v & -v), w);
        return;
      }
      case 0xbe: this.modrm(); this.set(this.reg, this.signed(this.rmGet(1), 1), w); return;
      case 0xbf: this.modrm(); this.set(this.reg, this.signed(this.rmGet(2), 2), w); return;
      case 0xc0: case 0xc1: {
        this.modrm();
        const a = this.rmGet(n), b = this.get(this.reg, n), r = this.add(a, b, 0, n);
        this.set(this.reg, a, n); this.rmSet(r, n);
        return;
      }
    }
    if ((op >= 0x10 && op <= 0x17) || (op >= 0x28 && op <= 0x2f) || (op >= 0x50 && op <= 0x7f) || op >= 0xc2)
      throw new Fault('instruction', 'MMX/SSE instructions are not supported by this emulator');
    this.unsupported(0x0f, op);
  }

  bitTest(kind, index, fromRegister) {
    const w = this.opsize, bits = w * 8;
    if (fromRegister) {
      if (this.mod !== 3) this.ea = (this.ea + (this.signed(index, w) >> (w === 4 ? 5 : 4)) * w) >>> 0;
      index &= bits - 1;
    }
    const v = this.rmGet(w), mask = 1 << index;
    this.cf = (v >>> index) & 1;
    if (kind === 1) this.rmSet((v | mask) >>> 0, w);
    else if (kind === 2) this.rmSet((v & ~mask) >>> 0, w);
    else if (kind === 3) this.rmSet((v ^ mask) >>> 0, w);
  }

  cstring(address, limit = 1 << 20) {
    const bytes = [];
    for (let i = 0; i < limit; i++) {
      const b = this.read8(address + i);
      if (!b) break;
      bytes.push(b);
    }
    return bytes;
  }
}
