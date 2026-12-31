// 小さな端末。ash・vtysh・vi・tcpdump が使う範囲の制御列を解釈する。
const SCROLLBACK = 2000;
const KEYS = { ArrowUp: "A", ArrowDown: "B", ArrowRight: "C", ArrowLeft: "D", Home: "H", End: "F" };
const TILDE_KEYS = { Delete: 3, PageUp: 5, PageDown: 6 };
const isWide = code => code >= 0x1100 && (code <= 0x115f || (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xd7a3) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe30 && code <= 0xfe6f) || (code >= 0xff00 && code <= 0xff60) || (code >= 0xffe0 && code <= 0xffe6));

export class Terminal {
  constructor(container, label) {
    this.element = document.createElement("div");
    this.element.className = "terminal";
    this.screen = document.createElement("div");
    this.screen.className = "screen";
    this.input = document.createElement("textarea");
    Object.assign(this.input, { className: "keyboard", spellcheck: false, autocapitalize: "off", autocomplete: "off" });
    this.input.setAttribute("aria-label", `${label} の端末`);
    this.element.append(this.screen, this.input);
    container.append(this.element);
    this.decoder = new TextDecoder();
    this.onInput = () => {};
    this.onResize = () => {};
    this.cols = 80;
    this.rows = 24;
    this.lines = [];
    this.top = 0;
    this.x = 0;
    this.y = 0;
    this.style = "";
    this.state = "";
    this.dirty = new Set();
    this.region = null;
    this.#ensure(this.rows - 1);
    this.#listen();
    this.observer = new ResizeObserver(() => this.fit());
    this.observer.observe(this.element);
  }

  dispose() {
    this.observer.disconnect();
    this.element.remove();
  }

  focus() { this.input.focus({ preventScroll: true }); }

  fit() {
    if (!this.element.clientWidth) return;
    const probe = document.createElement("span");
    probe.textContent = "0".repeat(50);
    this.screen.append(probe);
    const box = probe.getBoundingClientRect();
    probe.remove();
    const style = getComputedStyle(this.screen);
    const lineHeight = parseFloat(style.lineHeight);
    const cols = Math.max(20, Math.floor((this.element.clientWidth - 24) / (box.width / 50)));
    const rows = Math.max(4, Math.floor((this.element.clientHeight - 12) / lineHeight));
    if (cols === this.cols && rows === this.rows) return;
    const cursor = this.top + this.y;
    this.cols = cols;
    this.rows = rows;
    this.top = Math.max(0, Math.max(cursor - rows + 1, Math.min(this.top, cursor)));
    this.y = cursor - this.top;
    this.lines.length = Math.max(cursor + 1, Math.min(this.lines.length, this.top + rows));
    this.x = Math.min(this.x, cols - 1);
    this.region = null;
    this.#ensure(rows - 1);
    this.#redraw();
    this.onResize(cols, rows);
  }

  #listen() {
    this.element.addEventListener("mouseup", () => { if (getSelection().isCollapsed) this.focus(); });
    this.input.addEventListener("focus", () => this.element.classList.add("focused"));
    this.input.addEventListener("blur", () => this.element.classList.remove("focused"));
    this.input.addEventListener("keydown", event => {
      if (event.isComposing) return;
      const text = this.#keyText(event);
      if (text === null) return;
      event.preventDefault();
      this.#type(text);
    });
    this.input.addEventListener("input", event => {
      if (event.isComposing) return;
      if (this.input.value) this.#type(this.input.value);
      this.input.value = "";
    });
    this.input.addEventListener("compositionend", () => {
      if (this.input.value) this.#type(this.input.value);
      this.input.value = "";
    });
    this.input.addEventListener("paste", event => {
      event.preventDefault();
      this.#type(event.clipboardData.getData("text").replace(/\r?\n/g, "\r"));
    });
  }

  #type(text) {
    this.element.scrollTop = this.element.scrollHeight;
    this.onInput(text);
  }

  #keyText(event) {
    if (event.metaKey) return null;
    if (event.ctrlKey) {
      if (event.key.length !== 1 || (event.shiftKey && /[cv]/i.test(event.key))) return null;
      const code = event.key.toUpperCase().charCodeAt(0);
      return code >= 64 && code < 96 ? String.fromCharCode(code - 64) : null;
    }
    if (KEYS[event.key]) return `\x1b${this.appKeys ? "O" : "["}${KEYS[event.key]}`;
    if (TILDE_KEYS[event.key]) return `\x1b[${TILDE_KEYS[event.key]}~`;
    return { Enter: "\r", Backspace: "\x7f", Escape: "\x1b", Tab: event.shiftKey ? null : "\t" }[event.key] ?? null;
  }

  write(bytes) {
    const atBottom = this.element.scrollHeight - this.element.scrollTop - this.element.clientHeight < 30;
    for (const char of this.decoder.decode(bytes, { stream: true })) this.#put(char);
    this.follow = atBottom;
    this.#schedule();
  }

  #put(char) {
    if (this.state) return this.#escape(char);
    const code = char.codePointAt(0);
    if (char === "\x1b") this.state = "\x1b";
    else if (char === "\n") this.#lineFeed();
    else if (char === "\r") this.x = 0;
    else if (char === "\b") this.x = Math.max(0, Math.min(this.x, this.cols) - 1);
    else if (char === "\t") this.x = Math.min(this.cols - 1, (this.x >> 3) + 1 << 3);
    else if (code >= 32 && code !== 127) this.#print(char, isWide(code) ? 2 : 1);
    this.#touch();
  }

  #print(char, width) {
    if (this.x + width > this.cols) { this.x = 0; this.#lineFeed(); }
    const line = this.#line();
    while (line.length < this.x) line.push([" ", ""]);
    line[this.x] = [char, this.style];
    if (width === 2) line[this.x + 1] = ["", this.style];
    this.x += width;
  }

  #lineFeed() {
    const bottom = this.region?.[1] ?? this.rows - 1;
    if (this.y !== bottom) { this.y = Math.min(this.rows - 1, this.y + 1); return; }
    if (this.region || this.saved) return this.#scroll(this.region?.[0] ?? 0, bottom, 1);
    this.top++;
    this.#ensure(this.rows - 1);
    if (this.lines.length > SCROLLBACK) {
      const extra = this.lines.length - SCROLLBACK;
      this.lines.splice(0, extra);
      this.top -= extra;
      this.#redraw();
    }
  }

  #scroll(from, to, count) {
    for (let i = 0; i < Math.abs(count); i++) {
      if (count > 0) { this.lines.splice(this.top + from, 1); this.lines.splice(this.top + to, 0, []); }
      else { this.lines.splice(this.top + to, 1); this.lines.splice(this.top + from, 0, []); }
    }
    this.#redraw();
  }

  #escape(char) {
    this.state += char;
    const kind = this.state[1];
    if (kind === "]") { if (char === "\x07" || this.state.endsWith("\x1b\\")) this.state = ""; return; }
    if (kind === "(" || kind === ")") { if (this.state.length === 3) this.state = ""; return; }
    if (kind !== "[") {
      this.state = "";
      if (char === "7") this.mark = [this.x, this.y];
      if (char === "8" && this.mark) [this.x, this.y] = this.mark;
      if (char === "M") { if (this.y === (this.region?.[0] ?? 0)) this.#scroll(this.y, this.region?.[1] ?? this.rows - 1, -1); else this.y = Math.max(0, this.y - 1); }
      return;
    }
    if (this.state.length > 2 && char >= "@" && char <= "~") {
      const [, mode, list] = this.state.match(/^\x1b\[([?>=]?)([^@-~]*)/);
      this.state = "";
      this.#control(char, mode, list.split(";").map(Number));
      this.#touch();
    }
  }

  #control(command, mode, values) {
    const count = values[0] || 1;
    const line = this.#line();
    const bottom = this.region?.[1] ?? this.rows - 1;
    switch (command) {
      case "A": this.y = Math.max(0, this.y - count); break;
      case "B": this.y = Math.min(this.rows - 1, this.y + count); break;
      case "C": this.x = Math.min(this.cols - 1, this.x + count); break;
      case "D": this.x = Math.max(0, this.x - count); break;
      case "G": this.x = Math.min(this.cols, count) - 1; break;
      case "d": this.y = Math.min(this.rows, count) - 1; break;
      case "H": case "f": this.y = Math.min(this.rows, count) - 1; this.x = Math.min(this.cols, values[1] || 1) - 1; break;
      case "J": this.#eraseDisplay(values[0]); break;
      case "K":
        if (values[0] === 0) line.length = Math.min(line.length, this.x);
        else for (let i = 0; i <= (values[0] === 1 ? this.x : line.length - 1); i++) line[i] = [" ", ""];
        break;
      case "P": line.splice(this.x, count); break;
      case "@": while (line.length < this.x) line.push([" ", ""]); line.splice(this.x, 0, ...Array.from({ length: count }, () => [" ", ""])); line.length = Math.min(line.length, this.cols); break;
      case "X": for (let i = this.x; i < Math.min(line.length, this.x + count); i++) line[i] = [" ", ""]; break;
      case "L": this.#scroll(this.y, bottom, -count); break;
      case "M": this.#scroll(this.y, bottom, count); break;
      case "r": this.region = values[1] && !(count === 1 && values[1] >= this.rows) ? [count - 1, Math.min(this.rows, values[1]) - 1] : null; this.x = this.y = 0; break;
      case "m": this.#setStyle(values); break;
      case "n": if (values[0] === 6) this.onInput(`\x1b[${this.y + 1};${this.x + 1}R`); break;
      case "c": if (!mode) this.onInput("\x1b[?1;2c"); break;
      case "h": case "l": if (mode === "?") this.#setMode(values[0], command === "h"); break;
    }
  }

  #setMode(value, on) {
    if (value === 1) this.appKeys = on;
    if (value !== 1049 && value !== 47) return;
    if (on && !this.saved) {
      this.saved = { lines: this.lines, top: this.top, x: this.x, y: this.y };
      Object.assign(this, { lines: [], top: 0, x: 0, y: 0 });
    } else if (!on && this.saved) {
      Object.assign(this, this.saved, { saved: null, region: null });
    }
    this.#ensure(this.rows - 1);
    this.#redraw();
  }

  #eraseDisplay(mode) {
    this.#ensure(this.rows - 1);
    if (mode === 0) { const line = this.#line(); line.length = Math.min(line.length, this.x); }
    const [from, to] = mode === 0 ? [this.y + 1, this.rows] : mode === 1 ? [0, this.y] : [0, this.rows];
    for (let row = from; row < to; row++) this.lines[this.top + row] = [];
    this.#redraw();
  }

  #setStyle(values) {
    const styles = new Set(this.style.split(" ").filter(Boolean));
    const color = prefix => { for (const s of styles) if (s.startsWith(prefix)) styles.delete(s); };
    for (const value of values) {
      if (value === 0) styles.clear();
      else if (value === 1) styles.add("bold");
      else if (value === 7) styles.add("reverse");
      else if (value === 22) styles.delete("bold");
      else if (value === 27) styles.delete("reverse");
      else if ((value >= 30 && value <= 37) || (value >= 90 && value <= 97)) { color("fg"); styles.add(`fg${value % 10}`); }
      else if (value === 39) color("fg");
    }
    this.style = [...styles].join(" ");
  }

  #line() { this.#ensure(this.y); return this.lines[this.top + this.y]; }
  #ensure(row) { while (this.lines.length <= this.top + row) this.lines.push([]); }
  #touch() { this.dirty.add(this.top + this.y); }
  #redraw() { this.all = true; this.#schedule(); }

  #schedule() {
    this.frame ??= requestAnimationFrame(() => { this.frame = null; this.#render(); });
  }

  #render() {
    const cursor = this.top + this.y;
    if (this.cursorRow !== undefined) this.dirty.add(this.cursorRow);
    this.dirty.add(cursor);
    while (this.screen.children.length > this.lines.length) this.screen.lastChild.remove();
    while (this.screen.children.length < this.lines.length) { this.dirty.add(this.screen.children.length); this.screen.append(document.createElement("div")); }
    const rows = this.all ? this.lines.keys() : this.dirty;
    for (const row of rows) if (this.lines[row]) this.#renderLine(row, row === cursor);
    this.dirty.clear();
    this.all = false;
    this.cursorRow = cursor;
    // 入力欄が画面の外にあると、打つたびにブラウザがそこまでスクロールする
    this.input.style.setProperty("--row", cursor);
    if (this.follow !== false) this.element.scrollTop = this.element.scrollHeight;
  }

  #renderLine(row, hasCursor) {
    const cells = this.lines[row];
    const parts = [];
    const length = hasCursor ? Math.max(cells.length, this.x + 1) : cells.length;
    for (let i = 0; i < length; i++) {
      const [char, style] = cells[i] ?? [" ", ""];
      const name = hasCursor && i === this.x ? `${style} cursor` : style;
      const last = parts.at(-1);
      if (last && last.name === name) last.text += char;
      else parts.push({ name, text: char });
    }
    this.screen.children[row].replaceChildren(...parts.map(({ name, text }) => {
      if (!name) return document.createTextNode(text);
      const span = document.createElement("span");
      span.className = name;
      span.textContent = text;
      return span;
    }));
  }
}
