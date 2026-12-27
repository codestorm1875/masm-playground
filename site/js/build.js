import { runTool, fileKey } from './wasi.js';
import { link } from './linker.js';
import { hasImport } from './runtime.js';

export function build(module, sources, files) {
  const all = new Map(files);
  const encoder = new TextEncoder();
  for (const s of sources) all.set(fileKey(s.name), encoder.encode(s.text));
  const messages = [], objects = [];
  let ok = true;
  for (const s of sources.filter(s => /\.asm$/i.test(s.name))) {
    const object = s.name.replace(/\.asm$/i, '') + '.obj';
    const listing = s.name.replace(/\.asm$/i, '') + '.lst';
    const { code, text, outputs } = runTool(module,
      ['jwasm', '-nologo', '-c', '-coff', '-Zi', '-W3', '-Sn', '-Fo' + object, '-Fl=' + listing, s.name], all);
    for (const line of text.split(/\r?\n/)) if (/ : |^\s+\S|error|warning/i.test(line) && !/\d+ lines, \d+ passes/.test(line)) messages.push(line);
    if (code || !outputs.has(fileKey(object))) ok = false;
    else objects.push({ name: s.name, data: outputs.get(fileKey(object)), listing: outputs.get(fileKey(listing)) });
  }
  if (!ok) return { messages, stage: 'assemble' };
  if (!objects.length) return { messages: ['There is no .asm file to assemble.'], stage: 'assemble' };
  const program = link(objects, hasImport);
  if (program.errors.length) return { messages: messages.concat(program.errors), stage: 'link' };
  const decoder = new TextDecoder();
  return { messages, program, listing: objects.map(o => o.listing ? decoder.decode(o.listing) : '').join('\n') };
}
