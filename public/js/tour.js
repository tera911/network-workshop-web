// 実習画面の使い方を、その場所を示しながら順に案内する。
const SEEN_KEY = "network-workshop-tour-seen";
const GAP = 14;

const el = (tag, properties = {}, ...children) => {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
};

export class Tour {
  // places: 場所の名前から、示す要素を返す関数への対応
  constructor(places) {
    this.places = places;
    this.pages = [];
    this.ring = el("div", { id: "tour-ring", hidden: true });
    this.card = el("section", { id: "tour", hidden: true });
    this.card.setAttribute("role", "dialog");
    this.card.setAttribute("aria-label", "使い方");
    this.card.addEventListener("keydown", event => { if (event.key === "Escape") this.#finish(); });
    document.body.append(this.ring, this.card);
  }

  get isOpen() { return !this.card.hidden; }
  get seen() { return localStorage.getItem(SEEN_KEY) !== null; }

  start() {
    this.steps = this.pages.filter(({ place }) => this.places[place]());
    this.ring.hidden = this.card.hidden = false;
    this.#show(0);
    this.card.querySelector("h2").focus({ preventScroll: true });
    this.#follow();
  }

  close() { this.ring.hidden = this.card.hidden = true; }

  // その場所の操作を済ませたら、次へ進む
  done(place) {
    if (this.isOpen && this.steps[this.index].place === place) this.#show(this.index + 1);
  }

  #finish() {
    localStorage.setItem(SEEN_KEY, "1");
    this.close();
  }

  #show(index) {
    this.index = index;
    const { place, title, html, source } = this.steps[index];
    const last = index === this.steps.length - 1;
    const button = (text, className, action) => {
      const element = el("button", { type: "button", textContent: text, className });
      element.addEventListener("click", action);
      return element;
    };
    const next = button(last ? "実習を始める" : "次へ", "primary", () => {
      if (last) return this.#finish();
      this.#show(index + 1);
      this.card.querySelector("h2").focus({ preventScroll: true });
    });
    const body = el("div", { innerHTML: html });
    body.dataset.source = source;
    body.setAttribute("aria-live", "polite");
    this.card.replaceChildren(
      el("p", { className: "tour-place", textContent: `使い方　${index + 1} / ${this.steps.length}` }),
      el("h2", { textContent: title, tabIndex: -1 }), body,
      el("div", { className: "tour-controls" }, ...(last ? [] : [button("案内を閉じる", "quiet", () => this.#finish())]), next));
    this.places[place]().scrollIntoView({ block: "center" });
    this.#place();
  }

  // スクロールや端末の開閉で場所が動いても付いていく
  #follow() {
    if (!this.isOpen) return;
    this.#place();
    requestAnimationFrame(() => this.#follow());
  }

  #place() {
    const target = this.places[this.steps[this.index].place]();
    if (!target) return;
    const { left, top, right, bottom } = target.getBoundingClientRect();
    Object.assign(this.ring.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
    const { offsetWidth: width, offsetHeight: height } = this.card;
    const clampX = x => Math.max(GAP, Math.min(innerWidth - width - GAP, x));
    const clampY = y => Math.max(GAP, Math.min(innerHeight - height - GAP, y));
    const [x, y] = [
      [right + GAP, clampY(top)], [left - width - GAP, clampY(top)], [clampX(left), bottom + GAP], [clampX(left), top - height - GAP],
    ].find(([x, y]) => x >= GAP && y >= GAP && x + width <= innerWidth - GAP && y + height <= innerHeight - GAP) ?? [clampX(left), innerHeight - height - GAP];
    Object.assign(this.card.style, { left: `${x}px`, top: `${y}px` });
  }
}
