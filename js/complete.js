import { DIRECTIVES, REGISTERS } from './highlight.js';
import { explainDirective, explainInstruction, explainLibrary, explainRegister, instructionNames } from './help.js';

export const PROCEDURES = `WriteString WriteInt WriteDec Crlf ReadInt ReadDec ReadString WriteChar ReadChar WriteHex Clrscr DumpRegs WaitMsg Delay
  RandomRange Randomize Random32 WriteBin WriteHexB WriteBinB ReadHex DumpMem Gotoxy GetMaxXY SetTextColor GetTextColor GetMseconds GetDateTime
  ReadKey ReadKeyFlush ReadFloat WriteFloat ShowFPUStack StrLength Str_length Str_compare Str_copy Str_trim Str_ucase IsDigit ParseInteger32
  ParseDecimal32 MsgBox MsgBoxAsk OpenInputFile CreateOutputFile ReadFromFile WriteToFile CloseFile GetCommandTail WriteStackFrame
  WriteStackFrameName WriteWindowsMsg ExitProcess`.split(/\s+/);
export const MACROS = 'mWrite mWriteLn mWriteString mWriteSpace mReadString mGotoxy mDump mDumpMem mShow mShowRegister'.split(' ');
const COMMON = 'mov add sub call cmp jmp je jne jl jg jle jge ja jb jae jbe jz jnz loop inc dec push pop lea mul imul div idiv xor and or not test neg shl shr sar cdq movzx movsx ret xchg nop'.split(' ');
const TYPES = 'BYTE DWORD WORD SDWORD SBYTE SWORD QWORD REAL8 REAL4 REAL10 TBYTE'.split(' ');
const DOTS = '.data .code .data? .const .stack .model .386 .686 .IF .ELSEIF .ELSE .ENDIF .WHILE .ENDW .REPEAT .UNTIL .BREAK .CONTINUE'.split(' ');
const OPERATORS = 'OFFSET PTR ADDR LENGTHOF SIZEOF TYPE DUP'.split(' ');
const COLOURS = 'black blue green cyan red magenta brown lightGray gray lightBlue lightGreen lightCyan lightRed lightMagenta yellow white'.split(' ');
const NAME = '[a-z_@$?][\\w@$?]*', TYPE = TYPES.join('|') + '|FWORD|SQWORD|D[BWDQT]';

const item = (kind, detail, insert) => text => ({ text, kind, detail: typeof detail === 'function' ? detail(text) ?? '' : detail, insert: insert ? insert(text) : text });
const instructions = [...new Set([...COMMON, ...instructionNames()])].map(item('op', t => explainInstruction(t)?.name));
const registers = [...REGISTERS].filter(r => !/^([c-g]s|ss)$/.test(r)).map(item('register', t => explainRegister(t)?.name));
const library = PROCEDURES.map(item('library', t => explainLibrary(t)?.name));
const calls = PROCEDURES.map(item('library', t => explainLibrary(t)?.name, t => `call ${t}`));
const macros = [...MACROS, 'exit'].map(item('library', t => explainLibrary(t)?.name));
const directive = list => list.map(item('directive', t => explainDirective(t)?.name));
const types = directive(TYPES), dots = directive(DOTS), operators = directive(OPERATORS);
const starters = directive(['INVOKE', 'LOCAL', 'INCLUDE', 'TITLE', 'END']);
const named = directive(['PROC', 'ENDP', 'PROTO', 'EQU', 'TEXTEQU', 'LABEL', 'MACRO', 'STRUCT', 'ENDS']);
const colours = COLOURS.map(item('number', 'Text colour'));

function blank(line) { return line.replace(/"[^"]*"?|'[^']*'?|;.*/g, m => ' '.repeat(m.length)); }

/** Everything the source gives a name to. */
export function symbols(text) {
  const found = { variables: [], constants: [], labels: [], procedures: [], macros: [] };
  const put = (list, name, detail, kind = '') => { if (!found[list].some(x => x.text.toLowerCase() === name.toLowerCase())) found[list].push({ text: name, kind, detail, insert: name }); };
  for (const raw of text.split('\n')) {
    const line = blank(raw).trim();
    let m;
    if ((m = new RegExp(`^(${NAME})\\s*::?(?!=)`, 'i').exec(line))) put('labels', m[1], 'Label', 'label');
    else if ((m = /^local\s+(.*)/i.exec(line))) for (const v of m[1].matchAll(new RegExp(`(${NAME})(?:\\[[^\\]]*\\])?\\s*:\\s*([\\w ]+)`, 'gi'))) put('variables', v[1], `Local ${v[2].trim()}`);
    else if ((m = new RegExp(`^(${NAME})\\s+(proc|proto|macro|equ|textequ|label|${TYPE})\\b(.*)`, 'i').exec(line))) {
      const [, name, word, rest] = m;
      if (DIRECTIVES.has(name.toLowerCase())) continue;
      if (/^pro/i.test(word)) put('procedures', name, 'Your procedure', 'library');
      else if (/^macro$/i.test(word)) put('macros', name, 'Your macro', 'library');
      else if (/equ$/i.test(word)) put('constants', name, 'Constant');
      else put('variables', name, `${word.toUpperCase()} variable`);
      if (/^proc$/i.test(word)) for (const v of rest.matchAll(new RegExp(`(${NAME})\\s*:\\s*([\\w ]+)`, 'gi'))) put('variables', v[1], `Parameter ${v[2].trim()}`);
    } else if ((m = new RegExp(`^(${NAME})\\s*=`, 'i').exec(line))) put('constants', m[1], 'Constant');
  }
  return found;
}

/**
 * What could finish the word at the caret, best first.
 * `others` holds the project's other files. `force` lists everything even before a letter is typed.
 */
export function suggest(text, caret, { others = [], force = false } = {}) {
  const start = text.lastIndexOf('\n', caret - 1) + 1, line = text.slice(start, caret);
  const code = blank(line);
  const none = { from: caret, items: [] };
  if (/[\w@$?]/.test(text[caret] ?? '') || /;/.test(line.replace(/"[^"]*"|'[^']*'/g, '')) || (line.replace(/"[^"]*"|'[^']*'/g, '').match(/["']/))) return none;
  const word = /[\w@$?.]*$/.exec(code)[0], from = caret - word.length;
  if (/^\d/.test(word) || /^.+\./.test(word) && !/^\s*include\s/i.test(code)) return none;
  const lead = code.slice(0, code.length - word.length).replace(/^\s*(?:[\w@$?]+::?(?=\s))?\s*(?:rep\w*\s+)?/i, '');
  const own = symbols([text.slice(0, from) + text.slice(caret), ...others.map(f => f.text)].join('\n'));
  const above = text.slice(0, start).match(/^[ \t]*\.(?:data\??|const|code)/gim)?.at(-1) ?? '';
  const head = /^\S*/.exec(lead)[0].toLowerCase(), previous = /(\S+)\s+$/.exec(lead)?.[1].toLowerCase() ?? '';
  let pool, least = 2;
  if (word[0] === '.' && !lead) { pool = dots; least = 1; }
  else if (word[0] === '.') return none;
  else if (!lead) {
    if (/data|const/i.test(above)) return none;
    pool = [...instructions, ...macros, ...own.macros, ...starters, ...calls, ...own.procedures.map(p => ({ ...p, insert: `call ${p.text}` }))];
  } else if (head === 'include') { pool = ['Irvine32.inc', 'Macros.inc', ...others.map(f => f.name).filter(n => /\.inc$/i.test(n))].map(item('', 'Include file')); least = 1; }
  else if (head === 'title') return none;
  else if (/^(call|invoke)$/.test(head) && previous === head && !lead.includes(',')) { pool = [...own.procedures, ...library]; least = 1; }
  else if (/^(j\w+|loop\w*)$/.test(head)) { pool = own.labels; least = 1; }
  else if (head === 'end') { pool = own.procedures; least = 1; }
  else if (/:\s*$/.test(lead)) { pool = [...types, ...operators.filter(o => o.text === 'PTR')]; least = 1; }
  else if (/^(offset|addr|lengthof|sizeof|type)$/.test(previous)) { pool = [...own.variables, ...own.labels]; least = 1; }
  else if (/^\S+\s+$/.test(lead) && !lead.startsWith('.') && !DIRECTIVES.has(head) && !explainInstruction(head) && !explainLibrary(head) && !own.macros.some(m => m.text.toLowerCase() === head)) {
    pool = /data|const/i.test(above) ? [...types, ...named] : [...named, ...types];
    least = 1;
  } else if (/data|const/i.test(above)) pool = [...operators, ...own.constants, ...own.variables];
  else pool = [...registers, ...own.variables, ...own.constants, ...operators, ...types, ...own.labels, ...colours];

  if (word.length < least && !force) return none;
  const typed = word.toLowerCase(), seen = new Set();
  const items = pool.filter(x => {
    const key = x.text.toLowerCase();
    if (!key.startsWith(typed) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (word && seen.has(typed) && !force) return none;
  const loud = word.length > 1 && word === word.toUpperCase() && /[A-Z]/.test(word);
  return { from, items: items.slice(0, 40).map(x => loud && (x.kind === 'op' || x.kind === 'register') ? { ...x, text: x.text.toUpperCase(), insert: x.insert.toUpperCase() } : x) };
}
