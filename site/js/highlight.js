const words = s => new Set(s.toLowerCase().split(/\s+/));
export const DIRECTIVES = words(`include includelib proc endp end proto invoke struct ends union macro endm local uses extern externdef extrn public
  equ textequ label align byte sbyte word sword dword sdword fword qword sqword tbyte real4 real8 real10 db dw dd dq dt dup ptr offset addr
  sizeof lengthof type size length title comment option assume org segment near far flat stdcall c vararg req for forc rept repeat while
  exitm if else elseif endif ifdef ifndef ifb ifnb ifidn ifidni ifdif purge and or not xor eq ne lt gt le ge mod shl shr high low highword lowword
  typedef record this short`);
export const REGISTERS = words('eax ebx ecx edx esi edi ebp esp ax bx cx dx si di bp sp al ah bl bh cl ch dl dh cs ds es fs gs ss st');
export const LIBRARY = words(`closefile clrscr createoutputfile crlf delay dumpmem dumpregs getcommandtail getdatetime getmaxxy getmseconds gettextcolor gotoxy
  isdigit msgbox msgboxask openinputfile parsedecimal32 parseinteger32 random32 randomrange randomize readchar readdec readfloat readfromfile readhex
  readint readkey readkeyflush readstring settextcolor showfpustack strlength str_compare str_copy str_length str_trim str_ucase waitmsg writebin
  writebinb writechar writedec writefloat writehex writehexb writeint writestackframe writestackframename writestring writetofile writewindowsmsg
  exitprocess mwrite mwriteln mwritestring mwritespace mreadstring mdump mdumpmem mgotoxy mshow mshowregister exit`);
const TOKEN = /(;.*)|("[^"\n]*"?|'[^'\n]*'?)|((?<!\w)\.[a-z]\w*)|(\b\d[\da-f]*[hbodqr]?\b)|([a-z_@$?][\w@$?]*)/gi;
const escape = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const span = (kind, s) => `<span class="t-${kind}">${escape(s)}</span>`;

export function highlight(text) {
  return text.split('\n').map(line => {
    let out = '', last = 0, first = true;
    for (const m of line.matchAll(TOKEN)) {
      out += escape(line.slice(last, m.index));
      last = m.index + m[0].length;
      const [all, comment, string, dot, number, word] = m;
      if (comment) out += span('comment', all);
      else if (string) out += span('string', all);
      else if (dot) out += span('directive', all);
      else if (number) out += span('number', all);
      else {
        const w = word.toLowerCase();
        const label = first && line[last] === ':';
        if (label) out += span('label', all);
        else if (REGISTERS.has(w)) out += span('register', all);
        else if (LIBRARY.has(w)) out += span('library', all);
        else if (first && /^(and|or|xor|not|shl|shr)$/.test(w)) out += span('op', all);
        else if (DIRECTIVES.has(w)) out += span('directive', all);
        else if (first && /^\s*$/.test(line.slice(0, m.index)) && !/^\s*[=]|^\s+(byte|sbyte|s?word|s?dword|qword|real\d+|equ|textequ|proc|endp|macro|struct|ends|proto|label|d[bwdqt])\b/i.test(line.slice(last))) out += span('op', all);
        else out += escape(all);
        first = label;
        continue;
      }
      first = false;
    }
    return out + escape(line.slice(last));
  }).join('\n') + '\n';
}
