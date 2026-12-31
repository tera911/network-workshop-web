// 実習の前に読む Introduction。1 ページに 1 つのことだけを、図・文・確認の問いで見せる。
const SEEN_KEY = "network-workshop-intro-seen";

const el = (tag, properties = {}, ...children) => {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
};

export class Intro {
  constructor(container, { onClose }) {
    this.container = container;
    this.onClose = onClose;
    this.status = el("p", { className: "intro-status" });
    // Safari はボタンを押してもフォーカスを移さないので、画面全体で受ける
    addEventListener("keydown", event => {
      if (!this.isOpen || event.target.closest?.("select") || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowRight" && this.index < this.pages.length - 1) this.#show(this.index + 1);
      if (event.key === "ArrowLeft" && this.index > 0) this.#show(this.index - 1);
    });
  }

  get isOpen() { return !this.container.hidden; }

  seen(title) { return this.#seenTitles().includes(title); }

  setStatus(text) { this.status.textContent = text; }

  open(title, pages) {
    Object.assign(this, { title, pages });
    this.container.hidden = false;
    this.#show(0);
  }

  update(title, pages) {
    const { scrollTop } = this.container;
    Object.assign(this, { title, pages });
    if (!pages.length) return this.close();
    this.#show(Math.min(this.index, pages.length - 1));
    this.container.scrollTop = scrollTop;
  }

  close() {
    if (!this.isOpen) return;
    this.container.hidden = true;
    this.container.replaceChildren();
    this.onClose();
  }

  #seenTitles() { return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]"); }

  #finish() {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...new Set([...this.#seenTitles(), this.title])]));
    this.close();
  }

  #show(index) {
    this.index = index;
    const { title, figure, body, question, next, source } = this.pages[index];
    const last = index === this.pages.length - 1;
    const button = (text, className, action) => {
      const element = el("button", { type: "button", textContent: text, className });
      element.addEventListener("click", action);
      return element;
    };
    const heading = el("h2", { textContent: title, tabIndex: -1 });
    const back = button("前へ", "", () => this.#show(index - 1));
    back.disabled = index === 0;
    this.container.replaceChildren(
      el("div", { className: "intro-page" },
        el("p", { className: "intro-place", textContent: `${this.title} Introduction　${index + 1} / ${this.pages.length}` }),
        heading,
        el("div", { className: "figure", innerHTML: figure }),
        el("div", { className: "intro-body", innerHTML: body }),
        ...(question ? [this.#renderQuestion(question)] : []),
        ...(next ? [el("p", { className: "next", textContent: next })] : [])),
      el("div", { className: "intro-controls" },
        this.status,
        el("a", { className: "intro-license", href: "licenses/", target: "_blank", textContent: "ライセンス" }),
        ...(last ? [] : [button("Introduction を飛ばす", "quiet", () => this.#finish())]),
        back,
        last ? button("実習を始める", "primary", () => this.#finish()) : button("次へ", "primary", () => this.#show(index + 1))));
    this.container.firstElementChild.dataset.source = source;
    heading.focus({ preventScroll: true });
    this.container.scrollTop = 0;
  }

  #renderQuestion({ text, choices }) {
    const answer = el("p", { className: "answer" });
    answer.setAttribute("role", "status");
    const buttons = choices.map(({ label, correct, why }) => {
      const element = el("button", { type: "button", textContent: label });
      element.addEventListener("click", () => {
        for (const other of buttons) other.className = "";
        element.className = correct ? "correct" : "wrong";
        answer.textContent = `${correct ? "正解です。" : "違います。"}${why}`;
      });
      return element;
    });
    return el("div", { className: "question" }, el("p", { textContent: text }), el("div", { className: "choices" }, ...buttons), answer);
  }
}
