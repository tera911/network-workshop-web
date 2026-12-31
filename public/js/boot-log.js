// 準備の進み具合を 1 行ずつ積んで見せる。終わった行には OK、止まった行には NG を付ける。
export class BootLog {
  constructor(container, { onStep }) {
    this.container = container;
    this.onStep = onStep;
    this.lines = document.createElement("ol");
    this.lines.setAttribute("role", "log");
    container.replaceChildren(this.lines);
  }

  clear() {
    this.current = null;
    this.lines.replaceChildren();
  }

  step(text) {
    this.#finish("OK");
    this.container.hidden = false;
    this.current = document.createElement("li");
    this.lines.append(this.current);
    this.update(text);
  }

  // 進んでいる行の文を差し替える
  update(text) {
    this.current.textContent = text;
    this.onStep(text);
  }

  close() {
    this.#finish("OK");
    this.container.hidden = true;
  }

  fail() { this.#finish("NG"); }

  #finish(result) {
    if (this.current) this.current.dataset.result = result;
    this.current = null;
  }
}
