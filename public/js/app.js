import { loadLabs, loadTips, loadTutorial } from "./content.js";
import { LabVM } from "./vm.js";
import { Network } from "./network.js";
import { Topology } from "./topology.js";
import { Traffic } from "./traffic.js";
import { Terminal } from "./terminal.js";
import { Intro } from "./intro.js";
import { Tour } from "./tour.js";
import { BootLog } from "./boot-log.js";

const $ = id => document.getElementById(id);
const PROGRESS_KEY = "network-workshop-passed";
const MAX_ROWS = 400;
const REFRESH_MS = 1500;

const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
const vm = new LabVM({ send: bytes => worker.postMessage({ type: "input", bytes }) });
const editing = { connecting: false, first: null };
let labs = [], tips, lab, network, traffic, terminals = [], active = null, selected = null, busy = true, whenReady;

const topology = new Topology($("diagram"), {
  onSelectNode: node => (editing.connecting ? pickEnd(node) : selectNode(node.name)),
  onSelectLink: link => { if (lab.editable) edit(() => network.removeLink(link)); },
});

/* 小さな部品 */

function el(tag, properties = {}, ...children) {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
}

function setStatus(text, isError = false) {
  $("status").textContent = text;
  $("status").classList.toggle("error", isError);
}

const intro = new Intro($("intro"), { onClose: () => { for (const id of ["lesson", "stage", "console", "side"]) $(id).inert = false; $("lesson").focus(); startTour(); } });
const tour = new Tour({
  コマンド: () => $("lesson").querySelector("button.command"),
  端末: () => $("console"),
  構成図: () => $("stage"),
  観察タブ: () => $("side"),
  確認ボタン: () => $("check"),
});

// 実習を始められるようになったとき、まだ見ていなければ使い方を案内する
function startTour() {
  if (!busy && !intro.isOpen && !tour.seen && $("lesson").querySelector("button.command")) tour.start();
}
const bootLog = new BootLog($("loading"), { onStep: text => intro.setStatus(text) });

function openIntro() {
  for (const id of ["lesson", "stage", "console", "side"]) $(id).inert = true;
  intro.open(lab.title, lab.intro);
}

const passedLabs = () => new Set(JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "[]"));

/* Linux の起動とラボの切り替え */

worker.onmessage = ({ data }) => {
  if (data.type === "output") vm.receive(data.bytes);
  if (data.type === "progress") {
    const mb = bytes => (bytes / 1e6).toFixed(0);
    bootLog.update(`Linux を読み込んでいます（${mb(data.loaded)}${data.total ? ` / ${mb(data.total)}` : ""} MB）`);
  }
  if (data.type === "downloaded") bootLog.step("Linux を起動しています");
  if (data.type === "ready") { vm.clear(); whenReady(); }
  if (data.type === "error") fail(data.message);
};
worker.onerror = event => fail(event.message || "Linux を動かす処理が止まりました");
vm.onPacket = capture => traffic?.push(capture);

function fail(message) {
  bootLog.fail();
  intro.setStatus(message);
  setStatus(`${message}。ページを読み込み直してください`, true);
}

async function openLab(id, { solved = false, first = false } = {}) {
  busy = true;
  tour.close();
  $("lab").disabled = $("reset").disabled = true;
  lab = labs.find(item => item.id === id) ?? labs[0];
  $("lab").value = lab.id;
  history.replaceState(null, "", `#${lab.id}`);
  traffic?.stop();
  traffic = null;
  for (const terminal of terminals) terminal.view.dispose();
  terminals = [];
  active = selected = null;
  topology.clear();
  resetEditing();
  clearPackets();
  renderTabs();
  renderSide();
  renderLesson();
  setStatus("");
  if (lab.intro.length && !intro.seen(lab.title)) openIntro();
  else intro.close();
  if (!first) bootLog.clear();
  bootLog.step(first ? "Linux を読み込んでいます" : "Linux を最初の状態に戻しています");
  const ready = new Promise(resolve => { whenReady = resolve; });
  worker.postMessage({ type: first ? "start" : "reset" });
  await ready;
  try {
    await vm.run("", `date -s @${Math.floor(Date.now() / 1000)}`);
    network = new Network(vm);
    await network.build(lab, showBuild);
    if (solved) { bootLog.step("答えを設定しています"); await network.apply(lab.solution); await network.refresh(); }
    traffic = new Traffic(network, { onHop, onTunnel, onDrop });
    topology.show(network, { whole: lab.editable });
    bootLog.close();
    intro.setStatus("実習の準備ができました");
    setStatus(solved ? "答えを設定しました" : "");
    busy = false;
    startTour();
  } catch (error) {
    fail(error.message);
  }
  $("lab").disabled = $("reset").disabled = false;
}

const BUILD_STEPS = { nodes: "機器を作っています", links: "線をつないでいます", setup: "最初の設定を入れています" };
function showBuild(kind, done, total) {
  const text = `${BUILD_STEPS[kind]}（${done} / ${total}）`;
  if (done === 0) bootLog.step(text); else bootLog.update(text);
}

// 図の IP アドレスを今の状態に合わせる
let refreshing = false;
setInterval(async () => {
  if (busy || refreshing || document.hidden) return;
  refreshing = true;
  const current = network;
  const before = snapshot(current);
  await current.refresh();
  if (current === network && !busy) {
    if (before !== snapshot(current)) topology.draw();
    await renderReport();
    if ($("show-usage").checked) await renderUsage(current);
  }
  refreshing = false;
}, REFRESH_MS);
const snapshot = net => JSON.stringify([...net.nodes.values()].map(node => [node.name, [...node.addresses], [...node.down]]));

async function renderUsage(current) {
  const usage = await current.usage();
  if (!usage || current !== network || !$("show-usage").checked) return;
  topology.showUsage(usage.nodes);
  const others = Math.max(0, usage.cpu - [...usage.nodes.values()].reduce((sum, node) => sum + node.cpu, 0));
  const mb = bytes => (bytes / 1e6).toFixed(0);
  $("usage-total").textContent = `Linux 全体：CPU ${usage.cpu.toFixed(0)}%（うち機器の外 ${others.toFixed(0)}%）、メモリ ${mb(usage.memory)} / ${mb(usage.total)}MB`;
  $("usage-total").hidden = false;
}

/* 手順 */

function renderLesson() {
  const children = [el("h2", { textContent: lab.title }), el("p", { className: "goal", textContent: lab.goal }), el("div", { className: "concept", innerHTML: lab.concept })];
  if (lab.intro.length) {
    const button = el("button", { type: "button", textContent: "Introduction を読み直す" });
    button.addEventListener("click", openIntro);
    children.push(button);
  }
  if (lab.steps.length) children.push(el("ol", {}, ...lab.steps.map(renderStep)));
  if (lab.checks.length) children.push(...renderChecks());
  if (Object.keys(lab.solution).length) children.push(renderSolution());
  $("lesson").replaceChildren(...children);
  $("lesson").scrollTop = 0;
}

function renderStep(step) {
  const item = el("li", { className: "step" }, el("h3", { textContent: step.title }), el("div", { innerHTML: step.body }));
  item.dataset.source = `${lab.file}:${step.line}`;
  let previous;
  for (const [node, command] of step.commands) {
    if (node !== previous) item.append(el("p", { className: "command-node", textContent: `${node} で実行` }));
    previous = node;
    item.append(commandButton(node, command));
  }
  if (step.after) item.append(el("div", { className: "after", innerHTML: `<h4>結果の読み方</h4>${step.after}` }));
  return item;
}

function commandButton(node, command) {
  const button = el("button", { type: "button", className: "command", textContent: command, title: `${node} の端末に入力します。Enter で実行します` });
  button.addEventListener("click", () => {
    if (busy || !network.nodes.has(node)) return;
    const terminal = terminals.find(item => item.node === node && item === active) ?? terminals.find(item => item.node === node) ?? openTerminal(node);
    activate(terminal);
    terminal.type(command.replace(/\n/g, "\r"));
    tour.done("コマンド");
  });
  return button;
}

function renderChecks() {
  const list = el("ul", { className: "checks" }, ...lab.checks.map(check => el("li", { textContent: check.label })));
  const result = el("p", { className: "result" });
  result.setAttribute("role", "status");
  const button = el("button", { type: "button", id: "check", className: "primary", textContent: "できたか確かめる" });
  button.addEventListener("click", async () => {
    if (busy) return;
    const [current, currentNetwork] = [lab, network];
    button.disabled = true;
    result.textContent = "確かめています";
    for (const item of list.children) item.className = "";
    let passed = 0;
    for (const [i, check] of current.checks.entries()) {
      list.children[i].className = "running";
      const outcome = await currentNetwork.check(check);
      if (network !== currentNetwork) return;
      list.children[i].className = outcome.passed ? "passed" : "failed";
      passed += outcome.passed;
    }
    button.disabled = false;
    const complete = passed === current.checks.length;
    result.textContent = complete ? "すべてできました" : `${current.checks.length} 項目のうち ${passed} 項目ができています`;
    if (complete) {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify([...passedLabs().add(current.id)]));
      renderLabOptions();
    }
  });
  return [el("h3", { textContent: "できたか確かめる" }), list, button, result];
}

// 1 行につないだ vtysh -c "…" -c "…" を、画面で打つ順の行に分ける
function asTyped(command) {
  if (!command.startsWith("vtysh -c")) return [command];
  return ["vtysh", ...[...command.matchAll(/-c "([^"]+)"/g)].map(([, line]) => line), "end", "exit"];
}

function renderSolution() {
  const body = el("details", {}, el("summary", { textContent: "答えを見る" }));
  if (lab.solutionNote) body.append(el("p", { textContent: lab.solutionNote }));
  for (const [node, commands] of Object.entries(lab.solution)) {
    body.append(el("p", { className: "command-node", textContent: node === "*" ? "機器の外側" : node }));
    body.append(el("pre", { className: "solution", textContent: commands.flatMap(asTyped).join("\n") }));
  }
  const button = el("button", { type: "button", textContent: "最初に戻して答えを設定する" });
  button.addEventListener("click", () => { if (!busy) openLab(lab.id, { solved: true }); });
  body.append(button);
  return body;
}

function renderLabOptions() {
  const passed = passedLabs();
  const groups = Map.groupBy(labs, item => item.group);
  $("lab").replaceChildren(...[...groups].map(([label, items]) => {
    const group = el("optgroup", { label });
    group.append(...items.map(item => el("option", { value: item.id, textContent: `${passed.has(item.id) ? "✓ " : ""}${item.title}` })));
    return group;
  }));
  if (lab) $("lab").value = lab.id;
}

/* 端末 */

const ALT = navigator.platform.startsWith("Mac") ? "⌥" : "Alt+";

// Alt+1〜9 で番号の端末へ、Alt+左右で隣の端末へ移る。Mac では Option が Alt にあたる
addEventListener("keydown", event => {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !terminals.length || intro.isOpen) return;
  const digit = event.code.match(/^(?:Digit|Numpad)([1-9])$/)?.[1];
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!digit && !step) return;
  event.preventDefault();
  event.stopPropagation();
  const target = digit ? terminals[digit - 1] : terminals.at((terminals.indexOf(active) + step) % terminals.length);
  if (target) activate(target);
}, { capture: true });

function selectNode(name) {
  if (busy) return;
  selected = name;
  topology.select(name);
  $("remove").disabled = false;
  activate(terminals.find(item => item.node === name) ?? openTerminal(name));
  renderSide();
}

function openTerminal(node) {
  $("terminals").querySelector(".empty")?.remove();
  const number = terminals.filter(item => item.node === node).length + 1;
  const title = number > 1 ? `${node} (${number})` : node;
  const view = new Terminal($("terminals"), title);
  const terminal = { node, title, view };
  let started = false, queued = "";
  const session = vm.openTerminal(node, {
    onData: bytes => {
      view.write(bytes);
      if (started) return;
      started = true;
      session.write(queued);
    },
    onExit: () => closeTerminal(terminal),
  });
  // シェルが起動して最初のプロンプトを出すまでの入力は、ためておく
  terminal.type = text => { if (started) session.write(text); else queued += text; };
  terminal.close = () => session.close();
  view.onInput = text => { terminal.type(text); if (text.includes("\r")) tour.done("端末"); };
  view.onResize = (cols, rows) => session.resize(cols, rows);
  session.resize(view.cols, view.rows);
  terminals.push(terminal);
  return terminal;
}

function closeTerminal(terminal) {
  if (!terminals.includes(terminal)) return;
  terminal.view.dispose();
  terminals = terminals.filter(item => item !== terminal);
  if (active === terminal) activate(terminals.at(-1) ?? null);
  else renderTabs();
}

function activate(terminal) {
  active = terminal;
  for (const item of terminals) item.view.element.hidden = item !== terminal;
  renderTabs();
  if (!terminal) return;
  terminal.view.fit();
  terminal.view.focus();
  selected = terminal.node;
  topology.select(terminal.node);
}

function renderTabs() {
  const tabs = terminals.map((terminal, i) => {
    const tab = el("button", { type: "button", textContent: terminal.title });
    if (i < 9) tab.append(el("kbd", { textContent: `${ALT}${i + 1}` }));
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", terminal === active);
    tab.addEventListener("click", () => activate(terminal));
    return tab;
  });
  if (active) {
    const more = el("button", { type: "button", className: "quiet", textContent: "同じ機器の端末を足す" });
    more.addEventListener("click", () => activate(openTerminal(active.node)));
    const close = el("button", { type: "button", textContent: "閉じる" });
    close.addEventListener("click", () => active.close());
    tabs.push(more, close);
  } else if (!$("terminals").querySelector(".empty")) {
    $("terminals").append(el("p", { className: "empty", textContent: "図の機器を選ぶと、ここに端末が開きます。" }));
  }
  $("terminal-tabs").replaceChildren(...tabs);
  $("terminal-tabs").querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/* パケット */

const hidden = packet => (packet.kind === "arp" && !$("show-arp").checked) || (packet.hello && !$("show-hello").checked);

function onHop(hop) {
  if (hidden(hop.packet)) return;
  topology.addHop(hop, () => addRow(hop.packet, `${hop.from.name} → ${hop.to.name}`));
}

function onTunnel({ node, iface, packet }) {
  if (hidden(packet)) return;
  topology.addNote(node, `${iface}: 中身を暗号化して送ります`, "tunnel", () => addRow(packet, `${node.name} の ${iface}`));
}

function onDrop({ node, packet, reason }) {
  if (hidden(packet) && packet.kind !== "arp") return;
  topology.addNote(node, reason, "drop", () => addRow(packet, node.name, reason));
}

function addRow(packet, where, reason) {
  const scroller = $("packet-rows").closest(".scroll");
  const atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40;
  const row = el("tr", { className: reason ? "drop" : "", tabIndex: 0 },
    el("td", { textContent: where }),
    el("td", {}, el("span", { className: `badge ${packet.kind}`, textContent: packet.label })),
    el("td", { textContent: reason ? `${packet.kind === "arp" || reason.startsWith("届きました") ? "" : "破棄："}${reason}` : `${packet.vlan ? `VLAN ${packet.vlan} ` : ""}${packet.info}` }),
    el("td", { textContent: packet.src }), el("td", { textContent: packet.dst }));
  const choose = () => {
    $("packet-rows").querySelector(".chosen")?.classList.remove("chosen");
    row.classList.add("chosen");
    renderPacket(packet, where, reason);
  };
  row.addEventListener("click", choose);
  row.addEventListener("keydown", event => { if (event.key === "Enter") choose(); });
  $("packet-rows").append(row);
  while ($("packet-rows").children.length > MAX_ROWS) $("packet-rows").firstChild.remove();
  if (atBottom) scroller.scrollTop = scroller.scrollHeight;
}

function renderPacket(packet, where, reason) {
  $("packet-detail").hidden = false;
  $("packet-detail").replaceChildren(
    el("strong", { textContent: `${where}、${packet.length} バイト${reason ? `、${reason}` : ""}` }),
    ...packet.layers.map(([name, fields]) => el("div", { className: "layer" }, el("strong", { textContent: name }),
      el("dl", {}, ...fields.map(([key, value]) => el("div", {}, el("dt", { textContent: key }), el("dd", { textContent: value })))))));
}

function clearPackets() {
  $("packet-rows").replaceChildren();
  $("packet-detail").hidden = true;
}

/* 機器の状態と設定 */

const REPORTS = {
  inspector: {
    unselected: "図の機器を選ぶと、経路や NAT の設定が出ます。",
    sections: [
      ["IP アドレス", "ip -br -4 addr"], ["経路", "ip route"], ["ARP テーブル", "ip neigh"], ["ブリッジ", "bridge link"],
      ["NAT とファイアウォール", "nft list ruleset"], ["WireGuard", "wg show 2>/dev/null"], ["OSPF のネイバー", "pidof ospfd >/dev/null && vtysh -c 'show ip ospf neighbor'"],
    ],
  },
  config: {
    unselected: "図のルーターを選ぶと、vtysh で入れた設定が出ます。",
    nothing: "この機器では OSPF のソフトが動いていないので、vtysh の設定はありません。経路や NAT は「機器の状態」に出ます。",
    sections: [
      ["OSPF の設定", "config=$(pidof ospfd >/dev/null && vtysh -c 'show running-config'); printf '%s\\n' \"$config\" | sed -n '/^router ospf/,/^exit/p'"],
      ["全体（show running-config）", "printf '%s\\n' \"$config\" | sed '1,/^Current configuration/d'"],
    ],
  },
};

async function renderReport() {
  const panel = Object.keys(REPORTS).find(name => !$(name).hidden);
  if (!panel) return;
  const { unselected, nothing, sections } = REPORTS[panel];
  const note = text => el("p", { className: "empty", textContent: text });
  if (!selected) { $(panel).replaceChildren(note(unselected)); return; }
  const name = selected;
  const { output } = await vm.run(name, sections.map(([, command]) => `${command}; echo '@@'`).join("; "));
  if (name !== selected) return;
  const parts = output.split("@@\n");
  const found = sections.flatMap(([title], i) => {
    const text = parts[i]?.trim();
    return text ? [el("h3", { textContent: title }), el("pre", { textContent: text })] : [];
  });
  const content = [el("strong", { textContent: name }), ...(found.length || !nothing ? found : [note(nothing)])];
  // 変わっていなければ、選んでいる文字を消さないように差し替えない
  if (content.map(item => item.textContent).join() !== [...$(panel).children].map(item => item.textContent).join()) $(panel).replaceChildren(...content);
}

function renderTips() {
  const node = network?.nodes.get(selected);
  if (node) $("tips").innerHTML = `<strong>${node.name}</strong>${tips[node.kind]}`;
  else $("tips").replaceChildren(el("p", { className: "empty", textContent: "図の機器を選ぶと、その機器で使えるコマンドや操作のコツが出ます。" }));
}

function renderSide() {
  renderTips();
  renderReport();
}

const PANELS = ["packets", ...Object.keys(REPORTS), "tips"];
function showPanel(name) {
  for (const panel of PANELS) {
    $(panel).hidden = panel !== name;
    $(`tab-${panel}`).setAttribute("aria-selected", panel === name);
  }
  $("clear-packets").hidden = name !== "packets";
  if (!busy) renderSide();
}

/* 自由な配線 */

function resetEditing() {
  $("edit").hidden = !lab.editable;
  $("remove").disabled = true;
  setConnecting(false);
}

function setConnecting(on) {
  Object.assign(editing, { connecting: on, first: null });
  $("connect").setAttribute("aria-pressed", on);
  if (lab.editable) setStatus(on ? "つなぐ機器を 2 つ順に選んでください" : "");
}

async function edit(action) {
  if (busy) return;
  busy = true;
  try {
    await action();
    await network.refresh();
    setStatus("");
  } catch (error) {
    setStatus(error.message, true);
  }
  busy = false;
  topology.draw();
}

function pickEnd(node) {
  if (!editing.first) {
    editing.first = node;
    topology.select(node.name);
    setStatus(`${node.name} とつなぐ機器を選んでください`);
    return;
  }
  const first = editing.first;
  if (first === node) return;
  setConnecting(false);
  edit(() => network.addLink(first.name, node.name));
}

function addNode(kind) {
  edit(async () => {
    let number = 1;
    while (network.nodes.has(`${kind}${number}`)) number++;
    const count = network.nodes.size;
    await network.addNode(`${kind}${number}`, kind, { x: 150 + (count % 4) * 235, y: 90 + (Math.floor(count / 4) % 3) * 160 });
  });
}

function removeSelected() {
  const node = network.nodes.get(selected);
  if (!node) return;
  for (const terminal of terminals.filter(item => item.node === node.name)) closeTerminal(terminal);
  selected = null;
  $("remove").disabled = true;
  edit(() => network.removeNode(node));
}

/* 操作の受け付け */

$("lab").addEventListener("change", event => openLab(event.target.value));
$("reset").addEventListener("click", () => openLab(lab.id));
$("help").addEventListener("click", () => {
  if (busy) return;
  intro.close();
  if (!tour.isOpen) tour.start();
});
$("speed").addEventListener("change", event => { topology.hopMs = Number(event.target.value); });
$("pause").addEventListener("click", () => {
  topology.setPaused(!topology.paused);
  $("pause").setAttribute("aria-pressed", topology.paused);
  $("step").disabled = !topology.paused;
});
$("show-usage").addEventListener("change", event => {
  if (event.target.checked) return;
  topology.showUsage(null);
  $("usage-total").hidden = true;
});
$("step").addEventListener("click", () => topology.step());
$("clear-packets").addEventListener("click", clearPackets);
for (const name of PANELS) $(`tab-${name}`).addEventListener("click", () => showPanel(name));
for (const button of document.querySelectorAll("[data-add]")) button.addEventListener("click", () => addNode(button.dataset.add));
$("connect").addEventListener("click", () => setConnecting(!editing.connecting));
$("remove").addEventListener("click", removeSelected);

// 書体が後から届くと 1 文字の幅が変わることがある
document.fonts.addEventListener("loadingdone", () => { for (const terminal of terminals) terminal.view.fit(); });

// 手元で文章を直したとき、Linux と端末はそのままで、文章だけを差し替える
addEventListener("content-changed", async () => {
  [labs, tips, tour.pages] = await Promise.all([loadLabs(), loadTips(), loadTutorial()]);
  renderTips();
  if (tour.isOpen) tour.start();
  lab = labs.find(item => item.id === lab.id);
  const { scrollTop } = $("lesson");
  renderLabOptions();
  renderLesson();
  $("lesson").scrollTop = scrollTop;
  if (intro.isOpen) intro.update(lab.title, lab.intro);
});

try {
  bootLog.step("教材を読み込んでいます");
  [labs, tips, tour.pages] = await Promise.all([loadLabs(), loadTips(), loadTutorial()]);
  renderLabOptions();
  openLab(location.hash.slice(1), { first: true });
} catch (error) {
  fail(error.message);
}
