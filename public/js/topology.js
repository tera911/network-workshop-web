const SVG = "http://www.w3.org/2000/svg";
const FULL = { x: 0, y: 0, width: 1000, height: 530 };
const SHAPE = { host: { w: 74, h: 50 }, router: { w: 132, h: 46 }, switch: { w: 190, h: 40 } };
const MAX_LAG = 8;            // これより多くの区間がたまったら早送りする
const NOTE_MS = 4500;

const make = (name, attributes = {}, ...children) => {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  element.append(...children);
  return element;
};

const addressesOf = (node, port) => [...node.addresses]
  .filter(([iface]) => iface === port || iface.startsWith(`${port}.`))
  .flatMap(([iface, list]) => list.map(address => iface === port ? address : `VLAN ${iface.split(".")[1]} ${address}`));

function fitView(nodes) {
  const xs = nodes.map(node => node.x), ys = nodes.map(node => node.y);
  const x = Math.min(...xs) - 100, y = Math.min(...ys) - 60;
  return { x, y, width: Math.max(...xs) + 100 - x, height: Math.max(Math.max(...ys) + 92 - y, 250) };
}

// 構成図。パケットは「前の区間に着いてから次の区間へ出る」順序を保って動かす。
export class Topology {
  constructor(container, { onSelectNode, onSelectLink }) {
    Object.assign(this, { onSelectNode, onSelectLink });
    this.svg = make("svg", { role: "group", "aria-label": "構成図" });
    this.layers = Object.fromEntries(["links", "nodes", "labels", "packets", "notes"].map(name => {
      const group = make("g", { class: name });
      this.svg.append(group);
      return [name, group];
    }));
    container.append(this.svg);
    this.hopMs = 420;
    this.paused = false;
    this.still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.clear();
    this.last = performance.now();
    requestAnimationFrame(now => this.#frame(now));
  }

  clear() {
    this.network = null;
    this.now = 0;           // 1 区間を 1 とする図の中の時刻
    this.end = 0;
    this.stopAt = null;
    this.ready = new Map(); // 機器ごとの「最後に何かが着いた時刻」
    this.events = [];
    this.moving = new Set();
    this.selected = null;
    for (const group of Object.values(this.layers)) group.replaceChildren();
  }

  show(network, { whole = false } = {}) {
    this.network = network;
    this.view = whole ? FULL : fitView([...network.nodes.values()]);
    this.svg.setAttribute("viewBox", [this.view.x, this.view.y, this.view.width, this.view.height].join(" "));
    this.draw();
  }

  draw() {
    const { links, nodes, labels } = this.layers;
    links.replaceChildren();
    nodes.replaceChildren();
    labels.replaceChildren();
    for (const link of this.network.links) this.#drawLink(link);
    for (const node of this.network.nodes.values()) this.#drawNode(node);
  }

  select(name) {
    this.selected = name;
    for (const element of this.layers.nodes.children) element.classList.toggle("selected", element.dataset.name === name);
  }

  // 機器の上に CPU とメモリを出す。null なら消す
  showUsage(usage) {
    this.usage = usage;
    this.svg.classList.toggle("with-usage", Boolean(usage));
    for (const element of this.layers.nodes.children) this.#fillUsage(element);
  }

  #fillUsage(element) {
    const { cpu, memory } = this.usage?.get(element.dataset.name) ?? {};
    const [cpuText, memoryText] = element.querySelectorAll(".usage");
    cpuText.textContent = cpu === undefined ? "" : `CPU ${cpu.toFixed(0)}%`;
    cpuText.classList.toggle("hot", cpu >= 50);
    memoryText.textContent = memory === undefined ? "" : `${(memory / 1e6).toFixed(1)}MB`;
  }

  #drawLink(link) {
    const [a, b] = link.ends;
    const down = link.ends.some(({ node, port }) => node.down.has(port));
    const group = make("g", { class: `link${down ? " down" : ""}` });
    const position = { x1: a.node.x, y1: a.node.y, x2: b.node.x, y2: b.node.y };
    group.append(make("line", { ...position, class: "cable" }));
    if (this.onSelectLink) {
      const hit = make("line", { ...position, class: "hit", tabindex: 0, role: "button", "aria-label": `${a.node.name} と ${b.node.name} の線` });
      hit.addEventListener("click", () => this.onSelectLink(link));
      hit.addEventListener("keydown", event => { if (event.key === "Enter") this.onSelectLink(link); });
      group.append(hit);
    }
    this.layers.links.append(group);
    for (const [near, far] of [[a, b], [b, a]]) this.#drawPortLabel(near, far.node);
  }

  #drawPortLabel({ node, port }, far) {
    if (node.kind === "host" && node.ports.size === 1) return this.#drawHostAddress(node, port, far);
    const dx = far.x - node.x, dy = far.y - node.y, length = Math.hypot(dx, dy) || 1;
    const { w, h } = SHAPE[node.kind];
    const edge = Math.min(w / 2 / Math.abs(dx / length || 1e-6), h / 2 / Math.abs(dy / length || 1e-6));
    const steep = Math.abs(dy) > Math.abs(dx) * 0.45;
    const distance = Math.min(edge + (steep ? (dy > 0 ? 46 : 18) : 12), length * 0.46);
    const x = node.x + dx / length * distance, y = node.y + dy / length * distance;
    const leftward = dx < 0;
    const anchor = steep ? (leftward ? "end" : "start") : leftward ? "end" : "start";
    const shift = steep ? (leftward ? -10 : 10) : 0;
    const addresses = addressesOf(node, port);
    // 横の線では、左端の表示を線の上、右端の表示を線の下に置いて重なりを避ける
    const top = steep ? y : leftward || length > 420 ? y + 19 : y - 9 - 15 * addresses.length;
    const text = make("text", { class: "port", x: x + shift, y: top, "text-anchor": anchor });
    text.append(make("tspan", { class: "port-name" }, port + (node.down.has(port) ? " 停止中" : "")));
    for (const address of addresses) text.append(make("tspan", { x: x + shift, dy: 15 }, address));
    this.layers.labels.append(text);
  }

  // ポートが 1 つのホストは、名前の下（線が下へ出るときは右）に表示する
  #drawHostAddress(node, port, far) {
    const below = far.y - node.y <= Math.abs(far.x - node.x) * 0.45;
    const text = make("text", { class: "port", x: below ? node.x : node.x + 48, y: below ? node.y + 73 : node.y - 6, "text-anchor": below ? "middle" : "start" });
    const addresses = addressesOf(node, port);
    text.append(make("tspan", { class: "port-name" }, `${port}${node.down.has(port) ? " 停止中" : ""} `), addresses[0] ?? "");
    for (const address of addresses.slice(1)) text.append(make("tspan", { x: text.getAttribute("x"), dy: 15 }, address));
    this.layers.labels.append(text);
  }

  #drawNode(node) {
    const { w, h } = SHAPE[node.kind];
    const kindName = { host: "ホスト", router: "ルーター", switch: "スイッチ" }[node.kind];
    const group = make("g", { class: `node ${node.kind}${this.selected === node.name ? " selected" : ""}`, transform: `translate(${node.x} ${node.y})`, tabindex: 0, role: "button", "aria-label": `${kindName} ${node.name} の端末を開く` });
    group.dataset.name = node.name;
    group.append(make("rect", { class: "body", x: -w / 2, y: -h / 2, width: w, height: h, rx: node.kind === "host" ? 5 : 3 }));
    if (node.kind === "host") {
      group.append(make("rect", { class: "screen", x: -w / 2 + 5, y: -h / 2 + 5, width: w - 10, height: h - 14, rx: 2 }));
      group.append(make("path", { class: "stand", d: `M-14 ${h / 2} L-18 ${h / 2 + 8} H18 L14 ${h / 2} Z` }));
    } else {
      const ports = Math.max(node.ports.size, node.kind === "switch" ? 8 : 4);
      for (let i = 0; i < ports; i++) group.append(make("rect", { class: `jack${i < node.ports.size ? " used" : ""}`, x: -w / 2 + 12 + i * 15, y: -4, width: 10, height: 10, rx: 1 }));
      group.append(make("text", { class: "model", x: w / 2 - 8, y: -h / 2 + 13, "text-anchor": "end" }, kindName));
    }
    const usageAt = node.kind === "host" ? [[0, -5, "middle"], [0, 9, "middle"]] : [[-w / 2 + 12, -h / 2 + 13, "start"], [w / 2 - 8, -h / 2 + 13, "end"]];
    for (const [x, y, anchor] of usageAt) group.append(make("text", { class: "usage", x, y, "text-anchor": anchor }));
    this.#fillUsage(group);
    const width = node.name.length * 7.7 + 16;
    const tapeY = node.kind === "host" ? h / 2 + 12 : h / 2 + 5;
    group.append(make("rect", { class: "tape", x: -width / 2, y: tapeY, width, height: 19 }));
    group.append(make("text", { class: "name", x: 0, y: tapeY + 14, "text-anchor": "middle" }, node.name));
    this.#makeDraggable(group, node);
    this.layers.nodes.append(group);
  }

  #makeDraggable(group, node) {
    group.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); this.onSelectNode(node); }
    });
    group.addEventListener("pointerdown", event => {
      const { x, y, width, height } = this.view;
      const scale = Math.max(width / this.svg.clientWidth, height / this.svg.clientHeight);
      const start = { x: event.clientX, y: event.clientY, nodeX: node.x, nodeY: node.y };
      let moved = false;
      const move = e => {
        const dx = (e.clientX - start.x) * scale, dy = (e.clientY - start.y) * scale;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        moved = true;
        node.x = Math.max(x + 70, Math.min(x + width - 70, start.nodeX + dx));
        node.y = Math.max(y + 35, Math.min(y + height - 55, start.nodeY + dy));
        this.draw();
      };
      const up = () => {
        removeEventListener("pointermove", move);
        removeEventListener("pointerup", up);
        removeEventListener("pointercancel", up);
        if (!moved) this.onSelectNode(node);
      };
      addEventListener("pointermove", move);
      addEventListener("pointerup", up);
      addEventListener("pointercancel", up);
    });
  }

  addHop(hop, onStart) {
    const start = Math.max(this.now, this.ready.get(hop.from.name) ?? 0);
    const end = start + 1;
    this.ready.set(hop.to.name, Math.max(end, this.ready.get(hop.to.name) ?? 0));
    this.end = Math.max(this.end, end);
    this.events.push({ start, end, hop, onStart });
  }

  // 機器の上で起きたこと（破棄など）を、そこへ着いた時刻に合わせて出す
  addNote(node, text, kind, onStart) {
    const start = Math.max(this.now, this.ready.get(node.name) ?? 0);
    this.end = Math.max(this.end, start);
    this.events.push({ start, note: { node, text, kind }, onStart });
  }

  setPaused(paused) {
    this.paused = paused;
    this.stopAt = null;
  }

  step() {
    const next = Math.min(...this.events.map(event => event.start), ...[...this.moving].map(item => item.end));
    if (!Number.isFinite(next)) return;
    this.stopAt = Math.max(next, this.now) + (this.moving.size ? 0.001 : 1);
  }

  #frame(real) {
    const elapsed = Math.min(real - this.last, 100);
    this.last = real;
    if (!this.paused || this.stopAt !== null) {
      const lag = this.end - this.now;
      const rate = this.paused ? 1 : Math.max(1, lag / MAX_LAG);
      this.now += elapsed / this.hopMs * rate;
      if (this.stopAt !== null && this.now >= this.stopAt) { this.now = this.stopAt; this.stopAt = null; }
      this.#advance();
    }
    requestAnimationFrame(now => this.#frame(now));
  }

  #advance() {
    if (this.events.length) {
      const due = this.events.filter(event => event.start <= this.now).sort((a, b) => a.start - b.start);
      if (due.length) this.events = this.events.filter(event => event.start > this.now);
      for (const event of due) {
        event.onStart?.();
        if (event.note) this.#showNote(event.note);
        else this.#startHop(event);
      }
    }
    for (const item of this.moving) {
      if (this.now >= item.end) { item.element.remove(); this.moving.delete(item); continue; }
      const t = this.still ? 0.5 : (this.now - item.start) / (item.end - item.start);
      const { from, to } = item.hop;
      item.element.setAttribute("transform", `translate(${from.x + (to.x - from.x) * t} ${from.y + (to.y - from.y) * t})`);
    }
  }

  #startHop({ start, end, hop }) {
    if (this.now >= end) return;
    const { packet } = hop;
    const label = packet.vlan ? `${packet.label} VLAN ${packet.vlan}` : packet.label;
    const width = label.length * 7 + 14;
    const element = make("g", { class: `packet ${packet.kind}` },
      make("rect", { x: -width / 2, y: -10, width, height: 20, rx: 10 }),
      make("text", { y: 4, "text-anchor": "middle" }, label));
    this.layers.packets.append(element);
    this.moving.add({ start, end, hop, element });
  }

  #showNote({ node, text, kind }) {
    [...this.layers.notes.children].find(element => element.dataset.node === node.name)?.remove();
    const width = [...text].reduce((sum, c) => sum + (c.charCodeAt(0) > 255 ? 13 : 7.4), 24);
    const x = Math.max(this.view.x + width / 2 + 4, Math.min(this.view.x + this.view.width - width / 2 - 4, node.x));
    const y = Math.max(this.view.y + 16, node.y - SHAPE[node.kind].h / 2 - 22);
    const element = make("g", { class: `note ${kind}` },
      make("rect", { x: x - width / 2, y: y - 14, width, height: 26, rx: 3 }),
      make("text", { x, y: y + 4, "text-anchor": "middle" }, text));
    if (kind === "drop") element.append(make("path", { class: "cross", d: `M${node.x - 11} ${node.y - 11} l22 22 m0 -22 l-22 22` }));
    element.dataset.node = node.name;
    this.layers.notes.append(element);
    setTimeout(() => element.remove(), NOTE_MS);
  }
}
