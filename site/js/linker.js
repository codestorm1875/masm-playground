import { readSymbols } from './symbols.js';

export const HOOK_BASE = 0x70000000;
export const IMAGE_BASE = 0x400000;

const ALIGN = 0x1000;
const alignUp = (v, a) => Math.ceil(v / a) * a;

function parse(name, data) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const count = v.getUint16(2, true), symPtr = v.getUint32(8, true), symCount = v.getUint32(12, true);
  const strings = symPtr + symCount * 18;
  const text = (at, max) => {
    let s = '';
    for (let i = 0; i < max && data[at + i]; i++) s += String.fromCharCode(data[at + i]);
    return s;
  };
  const sections = [];
  for (let i = 0; i < count; i++) {
    const h = 20 + i * 40;
    let label = text(h, 8);
    if (label[0] === '/') label = text(strings + Number(label.slice(1)), 256);
    sections.push({
      name: label,
      size: v.getUint32(h + 16, true),
      raw: v.getUint32(h + 20, true),
      relocs: v.getUint32(h + 24, true),
      lines: v.getUint32(h + 28, true),
      relocCount: v.getUint16(h + 32, true),
      lineCount: v.getUint16(h + 34, true),
      flags: v.getUint32(h + 36, true),
    });
  }
  const symbols = [];
  for (let i = 0; i < symCount; i++) {
    const s = symPtr + i * 18;
    symbols[i] = {
      name: v.getUint32(s, true) ? text(s, 8) : text(strings + v.getUint32(s + 4, true), 1024),
      value: v.getUint32(s + 8, true),
      section: v.getInt16(s + 12, true),
      type: v.getUint16(s + 14, true),
      storage: data[s + 16],
      at: s,
    };
    i += data[s + 17];
  }
  return { name, data, view: v, sections, symbols };
}

function sourceLines(object, section) {
  const { view: v, symbols } = object;
  const out = [];
  let base = 0;
  for (let i = 0; i < section.lineCount; i++) {
    const at = section.lines + i * 6, value = v.getUint32(at, true), line = v.getUint16(at + 4, true);
    if (line === 0) {
      const fn = symbols[value];
      const bf = symbols[v.getUint32(fn.at + 18, true)];
      base = bf?.name === '.bf' ? v.getUint16(bf.at + 18 + 4, true) : 0;
      out.push({ offset: fn.value, line: base });
    } else {
      if (line < 0x7fff) out.push({ offset: value, line: base + line });
    }
  }
  return out;
}

export function link(inputs, hasImport) {
  const errors = [];
  const objects = inputs.map(o => parse(o.name, o.data));
  const groups = new Map();
  for (const object of objects) {
    for (const s of object.sections) {
      s.object = object;
      if (s.flags & 0xa00 || s.name.startsWith('.debug') || s.name === 'STACK' || !s.size) continue;
      const kind = s.flags & 0x20 ? 0 : s.flags & 0x80 ? 2 : 1;
      const key = kind + s.name.split('$')[0];
      if (!groups.has(key)) groups.set(key, { kind, sections: [] });
      groups.get(key).sections.push(s);
    }
  }
  const ordered = [...groups.values()].sort((a, b) => a.kind - b.kind);
  const regions = [];
  let address = IMAGE_BASE + ALIGN;
  for (const kind of [0, 1, 2]) {
    const start = address;
    for (const g of ordered.filter(g => g.kind === kind)) {
      for (const s of g.sections) {
        const align = 1 << Math.max(0, ((s.flags >>> 20) & 15) - 1);
        address = alignUp(address, align);
        s.address = address;
        address += s.size;
      }
    }
    if (address > start) regions.push({ start, size: address - start, code: kind === 0 });
    address = alignUp(address, ALIGN);
  }

  const publics = new Map();
  for (const object of objects) {
    for (const sym of object.symbols) {
      if (!sym) continue;
      if (sym.section > 0) sym.address = (object.sections[sym.section - 1].address ?? 0) + sym.value;
      else if (sym.section === -1) sym.address = sym.value;
      if (sym.storage !== 2) continue;
      if (sym.section !== 0) {
        const seen = publics.get(sym.name);
        if (seen) errors.push(`error LNK2005: ${sym.name} is defined in both ${seen.object.name} and ${object.name}`);
        else publics.set(sym.name, { address: sym.address, object });
      }
    }
  }

  const lower = new Map([...publics].map(([name, p]) => [name.toLowerCase(), p]));
  const commons = new Map();
  const imports = new Map();
  const slots = [];
  const importHook = decorated => {
    const match = /^_?(.*?)(?:@(\d+))?$/.exec(decorated);
    const key = match[1].toLowerCase();
    if (!hasImport(key)) return 0;
    if (!imports.has(decorated)) imports.set(decorated, { name: key, label: match[1], pop: Number(match[2] ?? 0), address: HOOK_BASE + imports.size * 16 });
    return imports.get(decorated).address;
  };

  const missing = new Map();
  for (const object of objects) {
    for (const sym of object.symbols) {
      if (!sym || sym.storage !== 2 || sym.section !== 0) continue;
      const found = publics.get(sym.name) ?? lower.get(sym.name.toLowerCase());
      if (found) sym.address = found.address;
      else if (sym.value) {
        if (!commons.has(sym.name)) {
          commons.set(sym.name, alignUp(address, 16));
          address = alignUp(address, 16) + sym.value;
        }
        sym.address = commons.get(sym.name);
      } else if (sym.name.startsWith('__imp_')) {
        const target = importHook(sym.name.slice(6));
        if (target) { sym.address = alignUp(address, 4); address = sym.address + 4; slots.push([sym.address, target]); }
      } else sym.address = importHook(sym.name) || undefined;
      if (sym.address === undefined) missing.set(sym.name, object.name);
    }
  }
  if (address > (regions.at(-1)?.start ?? 0) + (regions.at(-1)?.size ?? 0) && (commons.size || slots.length)) {
    const last = regions.at(-1);
    const start = alignUp(last.start + last.size, ALIGN);
    if (address > start) regions.push({ start, size: address - start, code: false });
    else regions.push({ start: last.start, size: address - last.start, code: last.code });
  }
  for (const [name, from] of missing) errors.push(`${from} : error LNK2019: unresolved external symbol ${name}`);

  const end = alignUp(address, ALIGN);
  if (end > 0x3000000) errors.push('error LNK1248: the program is too large (its data does not fit in memory)');
  let entryName = null;
  for (const object of objects) {
    for (const s of object.sections.filter(s => s.name === '.drectve')) {
      const raw = String.fromCharCode(...object.data.subarray(s.raw, s.raw + s.size));
      const match = /[-/]entry:"?([^\s"]+)/i.exec(raw);
      if (match) entryName ??= match[1];
    }
  }
  const entry = entryName !== null
    ? publics.get(entryName) ?? publics.get('_' + entryName) ?? lower.get('_' + entryName.toLowerCase())
    : publics.get('_mainCRTStartup') ?? publics.get('_WinMainCRTStartup') ?? publics.get('_main');
  if (!entry && !errors.length) errors.push('error LNK2001: no entry point. The last line of your main file should be "END main"');
  if (errors.length) return { errors };

  const image = new Uint8Array(end - IMAGE_BASE);
  const out = new DataView(image.buffer);
  const lines = [];
  for (const g of ordered) {
    for (const s of g.sections) {
      const { object } = s, at = s.address - IMAGE_BASE;
      if (g.kind !== 2 && s.raw) image.set(object.data.subarray(s.raw, s.raw + s.size), at);
      for (let i = 0; i < s.relocCount; i++) {
        const r = s.relocs + i * 10;
        const where = object.view.getUint32(r, true), sym = object.symbols[object.view.getUint32(r + 4, true)];
        const type = object.view.getUint16(r + 8, true), p = at + where;
        if (type === 6) out.setUint32(p, out.getUint32(p, true) + sym.address, true);
        else if (type === 7) out.setUint32(p, out.getUint32(p, true) + sym.address - IMAGE_BASE, true);
        else if (type === 0x14) out.setInt32(p, out.getInt32(p, true) + sym.address - (s.address + where + 4), true);
        else if (type === 1) out.setInt16(p, out.getInt16(p, true) + sym.address, true);
        else if (type !== 0) return { errors: [`${object.name} : error LNK2011: unsupported relocation type ${type}`] };
      }
      if (g.kind === 0) for (const l of sourceLines(object, s)) lines.push({ address: s.address + l.offset, line: l.line, file: object.name });
    }
  }
  for (const [slot, target] of slots) out.setUint32(slot - IMAGE_BASE, target, true);
  lines.sort((a, b) => a.address - b.address);
  const labels = [];
  for (const object of objects)
    for (const sym of object.symbols)
      if (sym?.section > 0 && object.sections[sym.section - 1].flags & 0x20 && sym.name[0] !== '.')
        labels.push({ address: sym.address, name: sym.name.replace(/^_/, '').replace(/@\d+$/, '') });
  labels.sort((a, b) => a.address - b.address);
  const debug = objects.map(readSymbols);
  const variables = debug.flatMap(d => d.variables).sort((a, b) => a.address - b.address), procedures = debug.flatMap(d => d.procedures);
  return { errors, variables, procedures, image, regions, entry: entry.address, end, imports: [...imports.values()], lines, labels };
}
