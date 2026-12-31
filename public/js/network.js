// 機器と配線を Linux の中に作り、画面で使う構成のモデルを持つ。
export class Network {
  constructor(vm) {
    this.vm = vm;
    this.nodes = new Map();
    this.links = [];
  }

  async addNode(name, kind, position = {}) {
    const index = await this.vm.createNode(name);
    const node = { name, kind, index, ports: new Map(), addresses: new Map(), down: new Set(), ...position };
    this.nodes.set(name, node);
    if (kind === "router") await this.vm.run(name, "sysctl -qw net.ipv4.ip_forward=1");
    if (kind === "switch") await this.vm.run(name, "ip link add br0 type bridge && ip link set br0 up");
    return node;
  }

  byIndex(index) {
    for (const node of this.nodes.values()) if (node.index === index) return node;
  }

  async addLink(a, b) {
    const ends = [a, b].map(end => {
      const [name, port] = end.split(":");
      const node = this.nodes.get(name);
      return { node, port: port ?? nextPort(node) };
    });
    const [left, right] = ends;
    const mac = ({ node, port }) => `02:00:00:00:${hex(node.index + 1)}:${hex(Number(port.slice(3)))}`;
    const commands = [
      `ip link add ${left.port} address ${mac(left)} netns ${left.node.name} type veth peer name ${right.port} address ${mac(right)} netns ${right.node.name}`,
      ...ends.map(({ node, port }) =>
        `ip -n ${node.name} link set ${port} ${node.kind === "switch" ? "master br0 " : ""}up`),
    ];
    const { code, output } = await this.vm.run("", commands.join(" && "));
    if (code) throw new Error(`配線できませんでした: ${output}`);
    const link = { ends };
    for (const { node, port } of ends) node.ports.set(port, link);
    this.links.push(link);
    return link;
  }

  async removeLink(link) {
    const [{ node, port }] = link.ends;
    await this.vm.run("", `ip -n ${node.name} link del ${port}`);
    for (const end of link.ends) end.node.ports.delete(end.port);
    this.links.splice(this.links.indexOf(link), 1);
  }

  async removeNode(node) {
    for (const link of new Set(node.ports.values())) await this.removeLink(link);
    await this.vm.run("", `kill -9 $(ip netns pids ${node.name}); ip netns del ${node.name}`);
    this.nodes.delete(node.name);
  }

  peer(node, port) {
    const link = node.ports.get(port);
    return link?.ends.find(end => end.node !== node || end.port !== port);
  }

  // 図に出す IP アドレスとリンクの状態を読み直す
  async refresh() {
    const names = [...this.nodes.keys()];
    if (!names.length) return;
    const { output } = await this.vm.run("", names.map(n => `echo "# ${n}"; ip -n ${n} -br -4 addr; echo "## "; ip -n ${n} -br link`).join("; "));
    let node, section;
    for (const line of output.split("\n")) {
      if (line.startsWith("## ")) { section = "link"; node?.down.clear(); continue; }
      if (line.startsWith("# ")) { node = this.nodes.get(line.slice(2)); section = "address"; node?.addresses.clear(); continue; }
      if (!node || !line.trim()) continue;
      const [device, state, ...rest] = line.trim().split(/\s+/);
      const iface = device.split("@")[0];
      if (iface === "lo") continue;
      if (section === "address") node.addresses.set(iface, rest.filter(value => value.includes("/")));
      if (section === "link" && state === "DOWN") node.down.add(iface);
    }
  }

  // 前回呼んだときからの CPU の使用率（%）と、今のメモリ（バイト）を機器ごとに返す
  async usage() {
    const { output } = await this.vm.run("", USAGE_COMMAND);
    const sample = { cpu: new Map(), memory: new Map() };
    for (const line of output.split("\n")) {
      const [key, ...values] = line.trim().split(/[\s:]+/);
      const [name, file] = key.split("/");
      if (key === "uptime") sample.time = Number(values[0]);
      if (key === "cpu") sample.ticks = { total: sum(values), idle: Number(values[3]) + Number(values[4]), interrupt: Number(values[5]) };
      if (key === "MemTotal") sample.total = values[0] * 1024;
      if (key === "MemAvailable") sample.available = values[0] * 1024;
      if (file === "cpu.stat") sample.cpu.set(name, values[1] / 1e6);
      if (file === "memory.current") sample.memory.set(name, Number(values[0]));
    }
    const before = this.sample;
    this.sample = sample;
    if (!before) return null;
    const seconds = sample.time - before.time;
    const [ticks, idle, interrupt] = ["total", "idle", "interrupt"].map(key => sample.ticks[key] - before.ticks[key]);
    if (seconds <= 0 || ticks <= 0) return null;
    // タイマー割り込みの時間はどの機器にも数えられない（Safari では CPU 時間の半分を超える）ので、使った割合で割り振る
    const scale = (ticks - idle) / Math.max(1, ticks - idle - interrupt);
    const nodes = new Map([...this.nodes.keys()].map(name => [name, {
      cpu: Math.max(0, sample.cpu.get(name) - (before.cpu.get(name) ?? 0)) / seconds * 100 * scale,
      memory: sample.memory.get(name),
    }]));
    return { nodes, cpu: (1 - idle / ticks) * 100, memory: sample.total - sample.available, total: sample.total };
  }

  // onProgress(種類, 済んだ数, 全部の数) で進み具合を知らせる
  async build(lab, onProgress = () => {}) {
    const each = async (kind, items, work) => {
      for (const [i, item] of items.entries()) { onProgress(kind, i, items.length); await work(item); onProgress(kind, i + 1, items.length); }
    };
    await each("nodes", Object.entries(lab.nodes), ([name, { kind, x, y }]) => this.addNode(name, kind, { x, y }));
    await each("links", lab.links, ([a, b]) => this.addLink(a, b));
    await each("setup", Object.entries(lab.setup ?? {}), ([name, commands]) => this.apply({ [name]: commands }));
    await this.refresh();
  }

  async apply(commandsByNode) {
    for (const [name, commands] of Object.entries(commandsByNode)) {
      const { code, output } = await this.vm.run(name === "*" ? "" : name, `set -e\n${commands.join("\n")}`);
      if (code) throw new Error(`${name} の設定に失敗しました: ${output}`);
    }
  }

  async check(check) {
    const { code, output } = await this.vm.run(check.node === "*" ? "" : check.node, check.command);
    return { passed: (code === 0) !== Boolean(check.blocked), output };
  }
}

const USAGE_COMMAND = "read up _ </proc/uptime; echo uptime $up; head -1 /proc/stat; grep -E 'MemTotal|MemAvailable' /proc/meminfo; cd /sys/fs/cgroup/nodes; grep -H usage_usec */cpu.stat; grep -H . */memory.current";
const sum = values => values.reduce((total, value) => total + Number(value), 0);
const hex = number => number.toString(16).padStart(2, "0");

function nextPort(node) {
  let number = 1;
  while (node.ports.has(`eth${number}`)) number++;
  return `eth${number}`;
}
