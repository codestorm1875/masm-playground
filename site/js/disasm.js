const R8 = ['al', 'cl', 'dl', 'bl', 'ah', 'ch', 'dh', 'bh'];
const R16 = ['ax', 'cx', 'dx', 'bx', 'sp', 'bp', 'si', 'di'];
const R32 = R16.map(r => 'e' + r);
const SEG = ['es', 'cs', 'ss', 'ds', 'fs', 'gs'];
const REGS = { 1: R8, 2: R16, 4: R32 };
const SIZES = { 1: 'BYTE PTR ', 2: 'WORD PTR ', 4: 'DWORD PTR ', 6: 'FWORD PTR ', 8: 'QWORD PTR ', 10: 'TBYTE PTR ', 0: '' };
const ALU = ['add', 'or', 'adc', 'sbb', 'and', 'sub', 'xor', 'cmp'];
const SHIFT = ['rol', 'ror', 'rcl', 'rcr', 'shl', 'shr', 'shl', 'sar'];
const CC = ['o', 'no', 'b', 'ae', 'e', 'ne', 'be', 'a', 's', 'ns', 'p', 'np', 'l', 'ge', 'le', 'g'];
const BASE16 = ['bx+si', 'bx+di', 'bp+si', 'bp+di', 'si', 'di', 'bp', 'bx'];
const STRINGS = { 0x6c: 'ins', 0x6e: 'outs', 0xa4: 'movs', 0xa6: 'cmps', 0xaa: 'stos', 0xac: 'lods', 0xae: 'scas' };
const SIMPLE = {
  0x27: 'daa', 0x2f: 'das', 0x37: 'aaa', 0x3f: 'aas', 0x90: 'nop', 0x9b: 'fwait', 0x9e: 'sahf', 0x9f: 'lahf', 0xc3: 'ret', 0xc9: 'leave', 0xcb: 'retf',
  0xcc: 'int 3', 0xce: 'into', 0xd7: 'xlat', 0xf4: 'hlt', 0xf5: 'cmc', 0xf8: 'clc', 0xf9: 'stc', 0xfa: 'cli', 0xfb: 'sti', 0xfc: 'cld', 0xfd: 'std',
};
const FOP = ['fadd', 'fmul', 'fcom', 'fcomp', 'fsub', 'fsubr', 'fdiv', 'fdivr'];
const FMEM = {
  0xd8: [FOP, 4], 0xdc: [FOP, 8], 0xda: [FOP.map(n => n.replace('f', 'fi')), 4], 0xde: [FOP.map(n => n.replace('f', 'fi')), 2],
  0xd9: [['fld', , 'fst', 'fstp', 'fldenv', 'fldcw', 'fnstenv', 'fnstcw'], [4, 4, 4, 4, 0, 2, 0, 2]],
  0xdb: [['fild', 'fisttp', 'fist', 'fistp', , 'fld', , 'fstp'], [4, 4, 4, 4, 0, 10, 0, 10]],
  0xdd: [['fld', 'fisttp', 'fst', 'fstp', 'frstor', , 'fnsave', 'fnstsw'], [8, 8, 8, 8, 0, 0, 0, 2]],
  0xdf: [['fild', 'fisttp', 'fist', 'fistp', 'fbld', 'fild', 'fbstp', 'fistp'], [2, 2, 2, 2, 10, 8, 10, 8]],
};
const FD9 = {
  0xd0: 'fnop', 0xe0: 'fchs', 0xe1: 'fabs', 0xe4: 'ftst', 0xe5: 'fxam', 0xe8: 'fld1', 0xe9: 'fldl2t', 0xea: 'fldl2e', 0xeb: 'fldpi', 0xec: 'fldlg2', 0xed: 'fldln2', 0xee: 'fldz',
  0xf0: 'f2xm1', 0xf1: 'fyl2x', 0xf2: 'fptan', 0xf3: 'fpatan', 0xf4: 'fxtract', 0xf5: 'fprem1', 0xf6: 'fdecstp', 0xf7: 'fincstp', 0xf8: 'fprem', 0xf9: 'fyl2xp1',
  0xfa: 'fsqrt', 0xfb: 'fsincos', 0xfc: 'frndint', 0xfd: 'fscale', 0xfe: 'fsin', 0xff: 'fcos',
};

export function number(v) {
  v >>>= 0;
  if (v < 10) return String(v);
  const s = v.toString(16).toUpperCase();
  return (/^[A-F]/.test(s) ? '0' : '') + s + 'h';
}

export function disassemble(mem, address, nameOf = () => null) {
  let at = address, size = 4, wide = true, segment = '', rep = 0, op;
  const u8 = () => mem[at++];
  const u16 = () => u8() | u8() << 8;
  const u32 = () => (u16() | u16() << 16) >>> 0;
  const s8 = () => u8() << 24 >> 24;
  const imm = n => n === 1 ? u8() : n === 2 ? u16() : u32();
  const constant = v => (v >= 0x401000 && size === 4 && nameOf(v, 'offset')) || number(v);
  const small = n => { const v = s8(); return v < 0 && n !== 1 ? '-' + number(-v) : number(v & (n === 1 ? 255 : -1)); };
  let mod, reg, rm, memory;
  const signed = v => v ? (v < 0 ? '-' : '+') + number(Math.abs(v)) : '';
  const modrm = () => {
    const b = u8();
    mod = b >> 6; reg = b >> 3 & 7; rm = b & 7;
    if (mod === 3) return;
    let parts, disp = 0, absolute = false;
    if (!wide) {
      if (mod === 0 && rm === 6) { memory = `[${number(u16())}]`; return; }
      parts = [BASE16[rm]];
      if (mod === 1) disp = s8(); else if (mod === 2) disp = u16() << 16 >> 16;
    } else {
      parts = [];
      if (rm === 4) {
        const sib = u8(), index = sib >> 3 & 7, scale = 1 << (sib >> 6);
        if ((sib & 7) === 5 && mod === 0) { disp = u32(); absolute = true; } else parts.push(R32[sib & 7]);
        if (index !== 4) parts.push(R32[index] + (scale > 1 ? '*' + scale : ''));
      } else if (rm === 5 && mod === 0) { disp = u32(); absolute = true; } else parts.push(R32[rm]);
      if (mod === 1) disp = s8(); else if (mod === 2) { disp = u32(); absolute = disp >= 0x401000 && disp < 0x4000000; if (!absolute) disp |= 0; }
    }
    if (absolute) {
      const name = nameOf(disp, 'data');
      memory = name ? name + (parts.length ? `[${parts.join('+')}]` : '') : `[${parts.length ? parts.join('+') + '+' : ''}${number(disp)}]`;
    } else memory = `[${parts.join('+')}${signed(disp)}]`;
  };
  const place = n => mod === 3 ? (REGS[n] ?? R32)[rm] : SIZES[n] + segment + memory;
  const own = n => REGS[n][reg];
  const target = d => { const to = (at + d) >>> 0; return nameOf(to, 'code') || number(to); };
  const bad = () => { at = address + 1; return 'BYTE ' + number(mem[address]); };

  const decode = () => {
    for (;;) {
      op = u8();
      if (op === 0x66) size = 2;
      else if (op === 0x67) wide = false;
      else if (op === 0xf2 || op === 0xf3) rep = op;
      else if (op === 0xf0) continue;
      else if ([0x26, 0x2e, 0x36, 0x3e].includes(op)) segment = SEG[op >> 3 & 3] + ':';
      else if (op === 0x64 || op === 0x65) segment = SEG[op - 0x60] + ':';
      else break;
      if (at - address > 14) return bad();
    }
    const n = op & 1 ? size : 1;
    if (op < 0x40 && (op & 7) < 6) {
      const name = ALU[op >> 3];
      switch (op & 7) {
        case 0: case 1: modrm(); return `${name} ${place(n)}, ${own(n)}`;
        case 2: case 3: modrm(); return `${name} ${own(n)}, ${place(n)}`;
        default: return `${name} ${REGS[n][0]}, ${constant(imm(n))}`;
      }
    }
    if (op < 0x40 && SIMPLE[op]) return SIMPLE[op];
    if (op < 0x20 && op !== 0x0f) return `${op & 1 ? 'pop' : 'push'} ${SEG[op >> 3]}`;
    const word = size === 2;
    const r = REGS[size][op & 7];
    switch (op >> 3) {
      case 8: return `inc ${r}`;
      case 9: return `dec ${r}`;
      case 10: return `push ${r}`;
      case 11: return `pop ${r}`;
      case 14: case 15: { const d = s8(); return `j${CC[op & 15]} ${target(d)}`; }
      case 18: if (op !== 0x90) return `xchg ${REGS[size][0]}, ${r}`; break;
      case 22: return `mov ${R8[op & 7]}, ${number(u8())}`;
      case 23: return `mov ${r}, ${constant(imm(size))}`;
      case 27: return float();
    }
    if (op === 0x90 && rep) return 'pause';
    if (SIMPLE[op]) return SIMPLE[op];
    const string = STRINGS[op & 0xfe];
    if (string && (op & 1 || op >= 0xa4 || op < 0x70)) {
      const prefix = rep ? (/cmps|scas/.test(string) ? (rep === 0xf3 ? 'repe ' : 'repne ') : 'rep ') : '';
      return prefix + string + { 1: 'b', 2: 'w', 4: 'd' }[n];
    }
    switch (op) {
      case 0x0f: return extended();
      case 0x60: return word ? 'pusha' : 'pushad';
      case 0x61: return word ? 'popa' : 'popad';
      case 0x68: return `push ${constant(imm(size))}`;
      case 0x6a: return `push ${small(size)}`;
      case 0x69: modrm(); { const p = place(size); return `imul ${own(size)}, ${p}, ${constant(imm(size))}`; }
      case 0x6b: modrm(); { const p = place(size); return `imul ${own(size)}, ${p}, ${small(size)}`; }
      case 0x80: case 0x81: case 0x82: case 0x83: modrm(); { const p = place(n); return `${ALU[reg]} ${p}, ${op === 0x81 ? constant(imm(n)) : small(n)}`; }
      case 0x84: case 0x85: modrm(); return `test ${place(n)}, ${own(n)}`;
      case 0x86: case 0x87: modrm(); return `xchg ${place(n)}, ${own(n)}`;
      case 0x88: case 0x89: modrm(); return `mov ${place(n)}, ${own(n)}`;
      case 0x8a: case 0x8b: modrm(); return `mov ${own(n)}, ${place(n)}`;
      case 0x8c: modrm(); return SEG[reg] ? `mov ${mod === 3 ? place(size) : place(2)}, ${SEG[reg]}` : bad();
      case 0x8d: modrm(); return mod === 3 ? bad() : `lea ${own(size)}, ${place(0)}`;
      case 0x8e: modrm(); return SEG[reg] ? `mov ${SEG[reg]}, ${place(mod === 3 ? size : 2)}` : bad();
      case 0x8f: modrm(); return reg ? bad() : `pop ${place(size)}`;
      case 0x98: return word ? 'cbw' : 'cwde';
      case 0x99: return word ? 'cwd' : 'cdq';
      case 0x9c: return word ? 'pushf' : 'pushfd';
      case 0x9d: return word ? 'popf' : 'popfd';
      case 0xa0: case 0xa1: case 0xa2: case 0xa3: {
        const v = wide ? u32() : u16(), where = segment + (nameOf(v, 'data') || `[${number(v)}]`);
        return op < 0xa2 ? `mov ${REGS[n][0]}, ${SIZES[n]}${where}` : `mov ${SIZES[n]}${where}, ${REGS[n][0]}`;
      }
      case 0xa8: case 0xa9: return `test ${REGS[n][0]}, ${number(imm(n))}`;
      case 0xc0: case 0xc1: modrm(); { const p = place(n); return `${SHIFT[reg]} ${p}, ${number(u8())}`; }
      case 0xd0: case 0xd1: modrm(); return `${SHIFT[reg]} ${place(n)}, 1`;
      case 0xd2: case 0xd3: modrm(); return `${SHIFT[reg]} ${place(n)}, cl`;
      case 0xc2: return `ret ${number(u16())}`;
      case 0xc6: case 0xc7: modrm(); if (reg) return bad(); { const p = place(n); return `mov ${p}, ${constant(imm(n))}`; }
      case 0xc8: { const a = u16(); return `enter ${number(a)}, ${number(u8())}`; }
      case 0xcd: return `int ${number(u8())}`;
      case 0xd4: case 0xd5: { const b = u8(); return (op === 0xd4 ? 'aam' : 'aad') + (b === 10 ? '' : ' ' + number(b)); }
      case 0xe0: case 0xe1: case 0xe2: case 0xe3: { const d = s8(); return `${['loopne', 'loope', 'loop', wide ? 'jecxz' : 'jcxz'][op & 3]} ${target(d)}`; }
      case 0xe4: case 0xe5: return `in ${REGS[n][0]}, ${number(u8())}`;
      case 0xe6: case 0xe7: return `out ${number(u8())}, ${REGS[n][0]}`;
      case 0xec: case 0xed: return `in ${REGS[n][0]}, dx`;
      case 0xee: case 0xef: return `out dx, ${REGS[n][0]}`;
      case 0xe8: case 0xe9: { const d = word ? u16() << 16 >> 16 : u32(); return `${op === 0xe8 ? 'call' : 'jmp'} ${target(d)}`; }
      case 0xeb: { const d = s8(); return `jmp ${target(d)}`; }
      case 0xf6: case 0xf7: {
        modrm();
        const p = place(n);
        if (reg < 2) return `test ${p}, ${number(imm(n))}`;
        return `${['', '', 'not', 'neg', 'mul', 'imul', 'div', 'idiv'][reg]} ${p}`;
      }
      case 0xfe: case 0xff:
        modrm();
        if (reg === 7 || (op === 0xfe && reg > 1) || reg === 3 || reg === 5) return bad();
        return `${['inc', 'dec', 'call', '', 'jmp', '', 'push'][reg]} ${place(n)}`;
    }
    return bad();
  };

  const extended = () => {
    op = u8();
    const n = op & 1 ? size : 1;
    if (op >> 4 === 4) { modrm(); return `cmov${CC[op & 15]} ${own(size)}, ${place(size)}`; }
    if (op >> 4 === 8) { const d = size === 2 ? u16() << 16 >> 16 : u32(); return `j${CC[op & 15]} ${target(d)}`; }
    if (op >> 4 === 9) { modrm(); return `set${CC[op & 15]} ${place(1)}`; }
    if (op >> 3 === 25) return `bswap ${R32[op & 7]}`;
    switch (op) {
      case 0x0b: return 'ud2';
      case 0x1f: modrm(); return `nop ${place(size)}`;
      case 0x31: return 'rdtsc';
      case 0xa2: return 'cpuid';
      case 0xa0: return 'push fs'; case 0xa1: return 'pop fs'; case 0xa8: return 'push gs'; case 0xa9: return 'pop gs';
      case 0xa3: case 0xab: case 0xb3: case 0xbb: modrm(); return `${['bt', 'bts', 'btr', 'btc'][op >> 3 & 3]} ${place(size)}, ${own(size)}`;
      case 0xba: modrm(); if (reg < 4) return bad(); { const p = place(size); return `${['bt', 'bts', 'btr', 'btc'][reg & 3]} ${p}, ${number(u8())}`; }
      case 0xa4: case 0xac: modrm(); { const p = place(size); return `${op === 0xa4 ? 'shld' : 'shrd'} ${p}, ${own(size)}, ${number(u8())}`; }
      case 0xa5: case 0xad: modrm(); return `${op === 0xa5 ? 'shld' : 'shrd'} ${place(size)}, ${own(size)}, cl`;
      case 0xaf: modrm(); return `imul ${own(size)}, ${place(size)}`;
      case 0xb0: case 0xb1: modrm(); return `cmpxchg ${place(n)}, ${own(n)}`;
      case 0xc0: case 0xc1: modrm(); return `xadd ${place(n)}, ${own(n)}`;
      case 0xb6: case 0xb7: case 0xbe: case 0xbf: modrm(); return `${op < 0xb8 ? 'movzx' : 'movsx'} ${own(size)}, ${place(op & 1 ? 2 : 1)}`;
      case 0xb8: modrm(); return rep === 0xf3 ? `popcnt ${own(size)}, ${place(size)}` : bad();
      case 0xbc: case 0xbd: modrm(); return `${op === 0xbc ? 'bsf' : 'bsr'} ${own(size)}, ${place(size)}`;
    }
    return bad();
  };

  const float = () => {
    modrm();
    if (mod !== 3) {
      const [names, sizes] = FMEM[op];
      return names[reg] ? `${names[reg]} ${place(sizes[reg] ?? sizes)}` : bad();
    }
    const st = `st(${rm})`, code = 0xc0 | reg << 3 | rm;
    const swap = [0, 1, 2, 3, 5, 4, 7, 6][reg];
    switch (op) {
      case 0xd8: return `${FOP[reg]} st, ${st}`;
      case 0xdc: return reg === 2 || reg === 3 ? bad() : `${FOP[swap]} ${st}, st`;
      case 0xde: return code === 0xd9 ? 'fcompp' : reg === 2 || reg === 3 ? bad() : `${FOP[swap]}p ${st}, st`;
      case 0xd9: return reg === 0 ? `fld ${st}` : reg === 1 ? `fxch ${st}` : FD9[code] ?? bad();
      case 0xda: return code === 0xe9 ? 'fucompp' : reg < 4 ? `fcmov${['b', 'e', 'be', 'u'][reg]} st, ${st}` : bad();
      case 0xdb: return code === 0xe2 ? 'fnclex' : code === 0xe3 ? 'fninit' : reg < 4 ? `fcmovn${['b', 'e', 'be', 'u'][reg]} st, ${st}` : reg === 5 ? `fucomi st, ${st}` : reg === 6 ? `fcomi st, ${st}` : bad();
      case 0xdd: return [`ffree ${st}`, , `fst ${st}`, `fstp ${st}`, `fucom ${st}`, `fucomp ${st}`][reg] ?? bad();
      default: return code === 0xe0 ? 'fnstsw ax' : reg === 5 ? `fucomip st, ${st}` : reg === 6 ? `fcomip st, ${st}` : bad();
    }
  };
  const text = decode();
  return { text, length: at - address };
}

export function sourceLabels(program, sources) {
  const taken = new Set(program.labels.map(l => l.address)), found = [];
  for (const { name: file, text } of sources) {
    const lines = program.lines.filter(l => l.file === file).sort((a, b) => a.line - b.line || a.address - b.address);
    let at = 0;
    text.split('\n').forEach((source, i) => {
      const name = /^\s*([A-Za-z_@$?][\w@$?]*)::?(?!:)/.exec(source)?.[1];
      if (!name) return;
      while (at < lines.length && lines[at].line < i + 1) at++;
      const address = lines[at]?.address;
      if (address === undefined || taken.has(address)) return;
      taken.add(address);
      found.push({ address, name });
    });
  }
  return [...program.labels, ...found].sort((a, b) => a.address - b.address);
}

export function listCode(machine, limit = 20000) {
  const { program, cpu } = machine;
  const labels = new Map(program.labels.map(l => [l.address, l.name]));
  const lines = new Map(program.lines.map(l => [l.address, l]));
  const imports = new Map(program.imports.map(i => [i.address, i.label]));
  const data = program.variables;
  const within = v => {
    let lo = 0, hi = data.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (data[mid].address <= v) lo = mid + 1; else hi = mid; }
    const d = data[lo - 1];
    return d && v < d.address + d.size ? d.name + (v > d.address ? '+' + (v - d.address) : '') : null;
  };
  const nameOf = (v, kind) => imports.get(v) ?? (kind === 'data' ? within(v) : labels.get(v) && kind !== 'data' ? (kind === 'offset' ? 'OFFSET ' : '') + labels.get(v) : kind === 'offset' && within(v) ? 'OFFSET ' + within(v) : null);
  const stops = [...new Set([...labels.keys(), ...lines.keys()])].sort((a, b) => a - b);
  const out = [];
  for (const r of program.regions.filter(r => r.code)) {
    let at = r.start, next = stops.findIndex(s => s > at);
    while (at < r.start + r.size && out.length < limit) {
      while (next >= 0 && next < stops.length && stops[next] <= at) next++;
      let { text, length } = disassemble(cpu.mem, at, nameOf);
      if (next >= 0 && at + length > stops[next]) { length = 1; text = 'BYTE ' + number(cpu.mem[at]); }
      const line = lines.get(at);
      out.push({ address: at, bytes: [...cpu.mem.subarray(at, at + length)], text, label: labels.get(at), file: line?.file, line: line?.line });
      at += length;
    }
  }
  return out;
}
