import { decodePacket } from "./packet.js";

const SORT_WINDOW_MS = 40;   // 機器ごとに届く記録を、時刻順に並べ直すために待つ時間
const FORWARD_WAIT_MS = 300; // 受け取ったパケットが出ていくのを待つ時間
const REASON_TTL_MS = 1500;  // 同じ通信の破棄の理由を使い回す時間
const PORT = /^eth\d+$/;

// 各機器の記録から「線を渡った」「捨てられた」という出来事を組み立てる。
export class Traffic {
  constructor(network, { onHop, onTunnel, onDrop }) {
    Object.assign(this, { network, onHop, onTunnel, onDrop });
    this.buffer = [];
    this.waiting = new Map();
    this.unanswered = new Map();
    this.reasons = new Map();
    this.stopped = false;
  }

  stop() {
    this.stopped = true;
    for (const { timer } of this.waiting.values()) clearTimeout(timer);
  }

  push(capture) {
    if (!this.buffer.length) setTimeout(() => this.#flush(), SORT_WINDOW_MS);
    this.buffer.push(capture);
  }

  #flush() {
    if (this.stopped) return;
    const captures = this.buffer.sort((a, b) => a.time - b.time);
    this.buffer = [];
    for (const capture of captures) this.#process(capture);
  }

  #process(capture) {
    const node = this.network.byIndex(capture.node);
    const { iface, direction } = capture;
    const tunnel = iface.startsWith("wg");
    if (!node || !(PORT.test(iface) || tunnel)) return;
    const packet = decodePacket(capture);
    const id = `${node.name}|${packet.key}`;

    if (direction === "out") {
      clearTimeout(this.waiting.get(id)?.timer);
      this.waiting.delete(id);
      if (tunnel) return this.onTunnel({ node, iface, packet });
      const peer = this.network.peer(node, iface);
      if (peer) this.onHop({ from: node, port: iface, to: peer.node, toPort: peer.port, packet });
      if (packet.kind === "arp") this.#trackArp(node, packet);
      return;
    }
    if (packet.kind === "arp" && !packet.request) this.unanswered.delete(`${node.name}|${packet.src}`);
    if (direction === "host" && packet.opening && this.#isLocal(node, packet.dst)) this.#explain(node, iface, packet, this.#findReplyProblem);
    if (this.#shouldForward(node, direction, packet)) {
      clearTimeout(this.waiting.get(id)?.timer);
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        this.#explain(node, iface, packet);
      }, FORWARD_WAIT_MS);
      this.waiting.set(id, { timer });
    }
  }

  #shouldForward(node, direction, packet) {
    if (node.kind === "switch") return true;
    if (direction !== "host" || !packet.ipv4) return false;
    return !this.#isLocal(node, packet.dst);
  }

  #isLocal(node, ip) {
    return [...node.addresses.values()].flat().some(address => address.split("/")[0] === ip);
  }

  // 同じ相手を 2 回探しても返事がなければ、相手がいないとみなす
  #trackArp(node, packet) {
    if (!packet.request || packet.src === packet.dst || packet.src === "0.0.0.0" || node.kind === "switch") return;
    const id = `${node.name}|${packet.dst}`;
    const count = (this.unanswered.get(id) ?? 0) + 1;
    this.unanswered.set(id, count);
    if (count === 2) setTimeout(() => {
      if (!this.stopped && this.unanswered.has(id)) this.onDrop({ node, packet, reason: `${packet.dst} を探す ARP に、誰も応答しません` });
      this.unanswered.delete(id);
    }, FORWARD_WAIT_MS);
  }

  async #explain(node, iface, packet, find = this.#findReason) {
    const id = [node.name, iface, packet.src, packet.dst, packet.kind, packet.port].join("|");
    const known = this.reasons.get(id);
    if (!known) {
      this.reasons.set(id, find.call(this, node, iface, packet));
      setTimeout(() => this.reasons.delete(id), REASON_TTL_MS);
    }
    const reason = await this.reasons.get(id);
    if (reason && !this.stopped) this.onDrop({ node, packet, reason });
  }

  // 相手には届いたのに、返事の送り先への経路がない場合
  async #findReplyProblem(node, iface, packet) {
    const { code } = await this.network.vm.run(node.name, `ip -4 route get ${packet.src}`);
    return code ? `届きましたが、${packet.src} への経路がなく返事を出せません` : null;
  }

  async #findReason(node, iface, packet) {
    if (node.kind === "switch") {
      const { output } = await this.network.vm.run(node.name, `ip -o link show ${iface}`);
      return output.includes("master") || packet.vlan ? "同じ VLAN（ブリッジ）に、ほかの出口がありません" : `${iface} がブリッジに入っていません`;
    }
    const input = packet.vlan ? `${iface}.${packet.vlan}` : iface;
    const { output } = await this.network.vm.run(node.name, [
      "cat /proc/sys/net/ipv4/ip_forward",
      `ip -4 route get ${packet.dst} from ${packet.src} iif ${input} 2>&1 | head -1`,
      "nft list ruleset 2>/dev/null | grep -c 'hook forward'",
      "ip neigh show | grep -cE 'FAILED|INCOMPLETE'",
    ].join("; "));
    const [forwarding, route, filters, failed] = output.split("\n");
    if (/^(local|broadcast)/.test(route)) return null;
    if (packet.ttl <= 1) return "TTL が尽きました";
    if (forwarding === "0") return `${packet.dst} 宛てですが、この機器は転送しません`;
    if (/unreachable|No route/i.test(route)) return `${packet.dst} への経路がありません`;
    if (/Cannot find device/.test(route)) return `VLAN ${packet.vlan} の出入口（${input}）がありません`;
    if (Number(filters)) return "ファイアウォールのルールで破棄しました";
    if (Number(failed)) return "次の機器が ARP に応答しません";
    return "転送されませんでした";
  }
}
