const bits = new DataView(new ArrayBuffer(8));

function cExponent(s) { return s.replace(/e([+-])(\d)$/, 'e$10$2'); }

export function format(machine, pattern, at) {
  const { cpu } = machine;
  const next = () => { const v = cpu.read32(at); at += 4; return v; };
  return pattern.replace(/%([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d+)?)?(hh|h|ll|l|I64|L)?([a-zA-Z%])/g, (all, flags, width, precision, size, type) => {
    if (type === '%') return '%';
    if (width === '*') { width = next() | 0; if (width < 0) { flags += '-'; width = -width; } }
    const hasPrecision = /\.(\*|\d*)/.test(all.slice(1 + flags.length));
    if (precision === '*') precision = next() | 0;
    const digits = hasPrecision ? Number(precision ?? 0) : null;
    let sign = '', body;
    const wide = size === 'll' || size === 'I64';
    const signFor = negative => negative ? '-' : flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : '';
    if ('diuxXop'.includes(type)) {
      let v = BigInt(next());
      if (wide) v |= BigInt(next()) << 32n;
      if (size === 'h') v &= 0xffffn;
      if (type === 'd' || type === 'i') {
        v = BigInt.asIntN(wide ? 64 : size === 'h' ? 16 : 32, v);
        sign = signFor(v < 0n);
        if (v < 0n) v = -v;
      }
      body = v.toString('xXp'.includes(type) ? 16 : type === 'o' ? 8 : 10);
      if (type === 'X' || type === 'p') body = body.toUpperCase();
      if (type === 'p') body = body.padStart(8, '0');
      if (flags.includes('#') && v && 'xX'.includes(type)) sign = '0' + type;
      if (digits !== null) { body = body.padStart(digits, '0'); flags = flags.replace('0', ''); }
    } else if (type === 'c') body = String.fromCharCode(next() & 255);
    else if (type === 's') {
      const p = next();
      body = p ? String.fromCharCode(...cpu.cstring(p)) : '(null)';
      if (digits !== null) body = body.slice(0, digits);
    } else if ('feEgG'.includes(type)) {
      bits.setUint32(0, next(), true);
      bits.setUint32(4, next(), true);
      const v = bits.getFloat64(0, true), a = Math.abs(v), p = digits ?? 6;
      sign = signFor(v < 0 || Object.is(v, -0));
      if (!Number.isFinite(v)) body = Number.isNaN(v) ? 'nan' : 'inf';
      else if (type === 'f') body = a < 1e21 ? a.toFixed(p) : BigInt(a).toString() + (p ? '.' + '0'.repeat(p) : '');
      else if (type === 'e' || type === 'E') body = cExponent(a.toExponential(p));
      else {
        const places = p || 1, e = a ? Number(a.toExponential(places - 1).split('e')[1]) : 0;
        body = e < -4 || e >= places ? a.toExponential(places - 1) : a.toFixed(places - 1 - e);
        if (body.includes('.') && !flags.includes('#')) body = body.replace(/\.?0+(?=e|$)/, '');
        body = cExponent(body);
      }
      if (type === 'E' || type === 'G') body = body.toUpperCase();
    } else return all;
    const pad = Math.max(0, (width | 0) - sign.length - body.length);
    if (flags.includes('-')) return sign + body + ' '.repeat(pad);
    if (flags.includes('0') && type !== 's' && type !== 'c') return sign + '0'.repeat(pad) + body;
    return ' '.repeat(pad) + sign + body;
  });
}

export function scan(machine, pattern, at, text) {
  const { cpu } = machine;
  const writes = [];
  let i = 0, matched = 0;
  const done = () => { writes.forEach(w => w()); machine.leftover = [...text.slice(i)].flatMap(c => c === '\n' ? [13, 10] : [c.charCodeAt(0)]); return matched; };
  const space = () => { while (/\s/.test(text[i] ?? '')) i++; };
  for (const token of pattern.match(/%\*?\d*(?:ll|l|h|L)?[a-zA-Z%]|\s+|[^%\s]/g) ?? []) {
    if (/^\s/.test(token)) { space(); continue; }
    if (token[0] !== '%' || token.endsWith('%')) {
      if (i >= text.length) return null;
      if (text[i] !== token.at(-1)) return done();
      i++;
      continue;
    }
    const [, skip, width, size, type] = /%(\*?)(\d*)(ll|l|h|L)?(.)/.exec(token);
    if (type !== 'c') space();
    if (i >= text.length) return null;
    const rest = text.slice(i, width ? i + Number(width) : undefined);
    const match = (type === 'c' ? /^[^]/ : type === 's' ? /^\S+/ : /[feg]/i.test(type) ? /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i : /x/i.test(type) ? /^[+-]?(0x)?[\da-f]+/i : /^[+-]?\d+/).exec(rest);
    if (!match) return done();
    i += match[0].length;
    if (skip) continue;
    const ptr = cpu.read32(at);
    at += 4;
    matched++;
    const s = match[0];
    writes.push(() => {
      if (type === 'c') cpu.write8(ptr, s.charCodeAt(0));
      else if (type === 's') machine.putString(ptr, s);
      else if (/[feg]/i.test(type)) { if (size === 'l') cpu.fpu.write64(ptr, parseFloat(s)); else cpu.fpu.write32(ptr, parseFloat(s)); }
      else { const v = parseInt(s, /x/i.test(type) ? 16 : 10); if (size === 'h') cpu.write16(ptr, v); else cpu.write32(ptr, v); }
    });
  }
  return done();
}
