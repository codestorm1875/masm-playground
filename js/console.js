const HIGH = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';
const LOW = ' ☺☻♥♦♣♠•◘○◙♂♀♪♫☼►◄↕‼¶§▬↨↑↓→←∟↔▲▼';
export const CP437 = Array.from({ length: 256 }, (_, i) => i < 32 ? LOW[i] : i === 127 ? '⌂' : i < 127 ? String.fromCharCode(i) : HIGH[i - 128]);
const FROM_UNICODE = new Map(CP437.map((c, i) => [c, i]).filter(([, i]) => i >= 128));
export const encodeChar = c => { const n = c.charCodeAt(0); return n < 128 ? n : FROM_UNICODE.get(c) ?? 63; };

const SCROLLBACK = 2000;

export class Console {
  constructor(cols = 80, rows = 25) {
    this.cols = cols;
    this.rows = rows;
    this.attr = 7;
    this.lines = [];
    this.dropped = 0;
    this.x = this.y = 0;
    this.visible = true;
    this.log = null;
    this.dirty = new Set();
    for (let i = 0; i < rows; i++) this.addLine();
  }

  addLine() {
    this.lines.push({ ch: new Uint8Array(this.cols).fill(32), at: new Uint8Array(this.cols).fill(this.attr) });
    this.dirty.add(this.dropped + this.lines.length - 1);
    if (this.lines.length > SCROLLBACK) { this.lines.shift(); this.dropped++; }
  }
  row(y) { return this.lines[this.lines.length - this.rows + y]; }
  touch(y) { this.dirty.add(this.dropped + this.lines.length - this.rows + y); }

  newline() {
    this.x = 0;
    if (++this.y >= this.rows) { this.y = this.rows - 1; this.addLine(); }
  }
  put(code, x = this.x, y = this.y, attr = this.attr) {
    const row = this.row(y);
    row.ch[x] = code;
    row.at[x] = attr;
    this.touch(y);
  }
  write(bytes, processed = true) {
    for (const b of bytes) {
      this.log?.push(b);
      if (processed) {
        if (b === 13) { this.x = 0; continue; }
        if (b === 10) { this.newline(); continue; }
        if (b === 8) { if (this.x) this.x--; continue; }
        if (b === 7) continue;
        if (b === 9) { do { this.put(32); this.x++; } while (this.x % 8 && this.x < this.cols); if (this.x >= this.cols) this.newline(); continue; }
      }
      this.put(b);
      if (++this.x >= this.cols) this.newline();
    }
  }
  text(s) { this.write([...s].map(encodeChar)); }
  erase() {
    if (this.x) this.x--;
    else if (this.y) { this.y--; this.x = this.cols - 1; }
    this.put(32);
  }
  clear() {
    for (let y = 0; y < this.rows; y++) {
      const row = this.row(y);
      row.ch.fill(32);
      row.at.fill(this.attr);
      this.touch(y);
    }
    this.x = this.y = 0;
  }
  move(x, y) {
    if (x >= this.cols || y >= this.rows) return false;
    this.x = x;
    this.y = y;
    return true;
  }
  fill(x, y, count, fn) {
    let done = 0;
    for (; done < count && y < this.rows; done++) {
      const row = this.row(y);
      fn(row, x, done);
      this.touch(y);
      if (++x >= this.cols) { x = 0; y++; }
    }
    return done;
  }

  update() {
    const lines = [];
    for (const n of this.dirty) {
      const row = this.lines[n - this.dropped];
      if (!row) continue;
      const runs = [];
      let last = -1;
      for (let x = 0; x < this.cols; x++) {
        if (row.at[x] !== last) { last = row.at[x]; runs.push([last, '']); }
        runs.at(-1)[1] += CP437[row.ch[x]];
      }
      lines.push([n, runs]);
    }
    this.dirty.clear();
    return { first: this.dropped, total: this.dropped + this.lines.length, lines, x: this.x, y: this.dropped + this.lines.length - this.rows + this.y, visible: this.visible };
  }
}
