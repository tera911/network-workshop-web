// Linux の中の中継役（image/agent.c）と話す。transport は { send(bytes) } を持つ。
const encoder = new TextEncoder();
const HEADER = 4;

export class LabVM {
  constructor(transport) {
    this.transport = transport;
    this.onPacket = () => {};
    this.onReady = () => {};
    this.clear();
  }

  clear() {
    this.pending = new Uint8Array(0);
    this.channels = new Map();
    this.nodeCount = 0;
  }

  receive(bytes) {
    const joined = new Uint8Array(this.pending.length + bytes.length);
    joined.set(this.pending);
    joined.set(bytes, this.pending.length);
    let at = 0;
    while (joined.length - at >= HEADER) {
      const length = joined[at + 2] | (joined[at + 3] << 8);
      if (joined.length - at < HEADER + length) break;
      this.#dispatch(String.fromCharCode(joined[at]), joined[at + 1], joined.slice(at + HEADER, at + HEADER + length));
      at += HEADER + length;
    }
    this.pending = joined.slice(at);
  }

  #dispatch(type, id, body) {
    if (type === "P") return this.onPacket(decodeCapture(body));
    if (type === "B") return this.onReady();
    const channel = this.channels.get(id);
    if (!channel) return;
    if (type === "D") channel.onData(body);
    if (type === "E") {
      this.channels.delete(id);
      channel.onExit(body[0]);
    }
  }

  #open(handlers) {
    for (let id = 1; id < 256; id++) {
      if (this.channels.has(id)) continue;
      this.channels.set(id, handlers);
      return id;
    }
    throw new Error("同時に開けるチャネルの上限に達しました");
  }

  #send(type, id, body) {
    const frame = new Uint8Array(HEADER + body.length);
    frame.set([type.charCodeAt(0), id, body.length & 255, body.length >> 8]);
    frame.set(body, HEADER);
    this.transport.send(frame);
  }

  #request(type, body) {
    return new Promise(resolve => {
      const decoder = new TextDecoder();
      let output = "";
      const id = this.#open({
        onData: bytes => { output += decoder.decode(bytes, { stream: true }); },
        onExit: code => resolve({ code, output }),
      });
      this.#send(type, id, encoder.encode(body));
    });
  }

  // node が空文字なら、機器の外側（土台の Linux）で実行する
  run(node, command) {
    return this.#request("X", `${node}\0${command}`);
  }

  async createNode(name) {
    const { code } = await this.#request("N", name);
    if (code) throw new Error(`機器 ${name} を作れませんでした`);
    return this.nodeCount++;
  }

  openTerminal(node, { onData, onExit }) {
    const id = this.#open({ onData, onExit });
    this.#send("O", id, encoder.encode(`${node}\0`));
    return {
      write: text => this.#send("I", id, encoder.encode(text)),
      resize: (cols, rows) => this.#send("R", id, new Uint8Array([cols & 255, cols >> 8, rows & 255, rows >> 8])),
      close: () => this.#send("C", id, new Uint8Array(0)),
    };
  }
}

function decodeCapture(body) {
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const name = body.subarray(14, 30);
  return {
    node: body[0],
    direction: ["host", "broadcast", "multicast", "other", "out"][body[1]] ?? "other",
    vlan: view.getUint16(2, true),
    time: view.getUint32(4, true) * 1e6 + view.getUint32(8, true) / 1e3,
    length: view.getUint16(12, true),
    iface: String.fromCharCode(...name.subarray(0, name.indexOf(0))),
    bytes: body.slice(30),
  };
}
