const BASIC = {
  0x10: ['SBYTE', 1], 0x20: ['BYTE', 1], 0x68: ['SBYTE', 1], 0x69: ['BYTE', 1], 0x70: ['BYTE', 1], 0x11: ['SWORD', 2], 0x21: ['WORD', 2], 0x72: ['SWORD', 2], 0x73: ['WORD', 2],
  0x12: ['SDWORD', 4], 0x22: ['DWORD', 4], 0x74: ['SDWORD', 4], 0x75: ['DWORD', 4], 0x13: ['SQWORD', 8], 0x23: ['QWORD', 8], 0x76: ['SQWORD', 8], 0x77: ['QWORD', 8],
  0x40: ['REAL4', 4], 0x41: ['REAL8', 8], 0x42: ['REAL10', 10],
};

function readTypes(data, start, size) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const records = new Map();
  const numeric = at => {
    const n = v.getUint16(at, true);
    if (n < 0x8000) return [n, at + 2];
    if (n === 0x8000) return [v.getUint8(at + 2), at + 3];
    if (n <= 0x8002) return [v.getUint16(at + 2, true), at + 4];
    return [v.getUint32(at + 2, true), at + 6];
  };
  const name = at => String.fromCharCode(...data.subarray(at + 1, at + 1 + data[at]));
  let index = 0x1000;
  for (let at = start + 4; at + 4 <= start + size; index++) {
    const length = v.getUint16(at, true), leaf = v.getUint16(at + 2, true), end = at + 2 + length;
    const p = at + 4;
    if (leaf === 3) records.set(index, { kind: 'array', element: v.getUint16(p, true), size: numeric(p + 4)[0] });
    else if (leaf === 5 || leaf === 6) {
      const [bytes, after] = numeric(leaf === 5 ? p + 10 : p + 6);
      records.set(index, { kind: 'struct', fields: v.getUint16(p + 2, true), size: bytes, name: name(after) });
    } else if (leaf === 0x204) {
      const members = [];
      let q = p;
      while (q + 6 < end) {
        if (data[q] >= 0xf0) { q += data[q] & 15 || 1; continue; }
        if (v.getUint16(q, true) !== 0x406) break;
        const [offset, after] = numeric(q + 6);
        members.push({ type: v.getUint16(q + 2, true), offset, name: name(after) });
        q = after + 1 + data[after];
      }
      records.set(index, { kind: 'fields', members });
    } else if (leaf === 2) records.set(index, { kind: 'pointer' });
    at = end;
  }
  const resolve = (type, depth = 0) => {
    if (BASIC[type]) return { type: BASIC[type][0], size: BASIC[type][1], count: 1 };
    const r = records.get(type);
    if (!r || depth > 6) return { type: type >= 0x400 && type < 0x1000 || r ? 'PTR' : 'DWORD', size: 4, count: 1 };
    if (r.kind === 'array') { const e = resolve(r.element, depth + 1); return { ...e, count: Math.max(1, Math.round(r.size / e.size)) }; }
    if (r.kind === 'struct') {
      const members = (records.get(r.fields)?.members ?? []).map(m => ({ name: m.name, offset: m.offset, ...resolve(m.type, depth + 1) }));
      return { type: r.name || 'STRUCT', size: r.size, count: 1, members };
    }
    return { type: 'PTR', size: 4, count: 1 };
  };
  return resolve;
}

export function readSymbols(object) {
  const { data, view: v, sections, symbols } = object;
  const types = sections.find(s => s.name === '.debug$T'), info = sections.find(s => s.name === '.debug$S');
  if (!types || !info) return { variables: [], procedures: [] };
  const resolve = readTypes(data, types.raw, types.size);
  const relocs = new Map();
  for (let i = 0; i < info.relocCount; i++) {
    const r = info.relocs + i * 10;
    if (v.getUint16(r + 8, true) === 11) relocs.set(v.getUint32(r, true), symbols[v.getUint32(r + 4, true)].address);
  }
  const text = at => String.fromCharCode(...data.subarray(at + 1, at + 1 + data[at]));
  const variables = [], procedures = [];
  let current = null;
  for (let at = info.raw + 4; at + 4 <= info.raw + info.size;) {
    const length = v.getUint16(at, true), kind = v.getUint16(at + 2, true), p = at + 4;
    const address = o => (relocs.get(p + o - info.raw) ?? 0) + v.getUint32(p + o, true);
    if (kind === 0x201 || kind === 0x202) {
      const t = resolve(v.getUint16(p + 6, true));
      variables.push({ name: text(p + 8), address: address(0), ...t, unit: t.size, size: t.size * t.count });
    } else if (kind === 0x204 || kind === 0x205) {
      current = { name: text(p + 33), address: address(24), size: v.getUint32(p + 12, true), locals: [] };
      procedures.push(current);
    } else if (kind === 0x200 && current) {
      const t = resolve(v.getUint16(p + 4, true));
      current.locals.push({ name: text(p + 6), offset: v.getInt32(p, true), ...t, unit: t.size, size: t.size * t.count });
    } else if (kind === 6) current = null;
    if (!length) break;
    at += 2 + length;
  }
  return { variables: variables.filter(x => x.address >= 0x401000), procedures: procedures.filter(x => x.address >= 0x401000) };
}
