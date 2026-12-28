const TYPE = '(?:s?byte|s?word|s?dword|fword|s?qword|tbyte|real(?:4|8|10)|d[bwdqt])';
const DATA = new RegExp(`^(?:([a-z_@$?][\\w@$?]*) )?(${TYPE}) (?!ptr\\b)(.+)$`, 'i');
const FLUSH = /^(?:\.(?:data\??|code|const|stack|model|[1-6]86p?|mmx|xmm|fpu)\b|(?:include|includelib|title|subtitle|page|end|option|public|extern|externdef|extrn|if\w*|else\w*|endif|endm|comment)\b)/i;
const NAMED = /^[a-z_@$?][\w@$?]* ?(?:=|(?:proc|endp|macro|struct|struc|union|ends|segment|proto|equ|textequ|typedef|record|group)\b)/i;
const OPEN = /^\.(?:if|while|repeat)\b/i, MIDDLE = /^\.else(?:if)?\b/i, CLOSE = /^\.(?:endif|endw|until|untilcxz)\b/i;

function split(line) {
  let code = '', quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) { code += c; if (c === quote) quote = ''; }
    else if (c === ';') return { code: code.trim(), comment: line.slice(i).trim() };
    else if (c === '"' || c === "'") { quote = c; code += c; }
    else if (!/\s/.test(c)) code += c;
    else if (!/\s$/.test(code)) code += ' ';
  }
  return { code: code.trim(), comment: '' };
}

const spaced = code => code.replace(/^(\S{1,3}) (?=\S)/, (all, name) => /^[a-z]+$/i.test(name) ? name.padEnd(4) + ' ' : all);

/** Lays out MASM source again. Only spaces outside strings change, and every line stays on its own line. */
export function tidy(text) {
  const lines = text.split('\n').map(line => line.replace(/\r$/, ''));
  const rows = [];
  let depth = 1, inside = false, data = false, until = null, continued = false;
  for (const line of lines) {
    const raw = line.trim();
    if (until !== null) { rows.push({ fixed: line }); if (raw.includes(until)) until = null; continue; }
    const block = /^comment\s+(\S)(.*)$/i.exec(raw);
    if (block) { rows.push({ fixed: line }); if (!block[2].includes(block[1])) until = block[1]; continue; }
    if (!raw || /^(?:title|subtitle|echo)\b/i.test(raw) || (raw[0] !== '.' && /</.test(split(raw).code))) {
      const flush = !raw || /^(?:title|subtitle)\b/i.test(raw);
      rows.push({ fixed: flush ? raw : ' '.repeat(4 * depth) + raw });
      continue;
    }
    const { code, comment } = split(raw), row = { code: '', comment };
    const more = continued;
    continued = /[,\\]$/.test(code);
    if (!code) row.fixed = (inside ? ' '.repeat(4 * depth) : '') + comment;
    else if (more) row.code = ' '.repeat(4 * depth + 4) + code;
    else if (/^[a-z_@$?][\w@$?]* ?::?(?: |$)/i.test(code)) {
      const [, label, rest] = /^(\S+ ?::?) ?(.*)$/.exec(code);
      row.code = rest ? `${label} ${spaced(rest)}` : label;
    } else if (data && /^\S+ ?=|^\S+ (?:equ|textequ)\b/i.test(code)) {
      Object.assign(row, { code: '    ' + code, beside: true });
    } else if (FLUSH.test(code) || NAMED.test(code)) {
      row.code = code;
      if (/^\.(?:data|const|code)/i.test(code)) data = !/^\.code/i.test(code);
      if (/^\S+ (?:proc|macro)\b/i.test(code)) { inside = true; depth = 1; }
      if (/^\S+ endp\b|^endm\b/i.test(code)) { inside = false; depth = 1; }
    } else if (DATA.test(code)) {
      const [, name = '', type, value] = DATA.exec(code);
      Object.assign(row, { name, type, value });
    } else {
      if (CLOSE.test(code)) depth = Math.max(1, depth - 1);
      row.code = ' '.repeat(4 * (MIDDLE.test(code) ? Math.max(1, depth - 1) : depth)) + (code[0] === '.' ? code : spaced(code));
      if (OPEN.test(code)) depth++;
    }
    rows.push(row);
  }
  const runs = (belongs, apply) => {
    for (let i = 0; i < rows.length; i++) {
      let j = i;
      while (j < rows.length && belongs(rows[j])) j++;
      if (j > i) { apply(rows.slice(i, j)); i = j; }
    }
  };
  runs(row => row.type || row.beside, all => {
    const group = all.filter(r => r.type);
    if (!group.length) return;
    const name = Math.max(...group.map(r => r.name.length)), type = Math.max(...group.map(r => r.type.length));
    for (const r of group) r.code = '    ' + (name ? r.name.padEnd(name) + ' ' : '') + r.type.padEnd(type) + ' ' + r.value;
  });
  runs(row => row.fixed === undefined, group => {
    const widths = group.filter(r => r.comment).map(r => r.code.length);
    const column = Math.max(0, ...widths.filter(w => w <= 44)) + 2;
    for (const r of group) if (r.comment) r.code = r.code.padEnd(column - 1) + ' ' + r.comment;
  });
  const result = rows.map(row => row.fixed ?? row.code).join('\n');
  return result.replace(/\s/g, '') === text.replace(/\s/g, '') ? result : text;
}

/** True for pasted code with no indentation or alignment left, as happens when copying from a PDF. */
export function lostLayout(text) {
  const lines = text.split(/\r?\n/).filter(line => line.trim());
  return lines.length >= 3 && lines.every(line => !/^\s/.test(line) && !/\S(?:\t| {2,})\S/.test(line.replace(/"[^"]*"|'[^']*'/g, '""')));
}
