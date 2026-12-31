// 記録したフレームの先頭を読み、図と一覧に出す情報にする。
const ICMP = { 0: "Echo 応答", 3: "到達不能", 5: "リダイレクト", 8: "Echo 要求", 11: "TTL 超過" };
const UNREACHABLE = { 0: "ネットワークへの経路なし", 1: "相手が応答しない", 3: "ポートが閉じている", 13: "通信を禁止" };
const OSPF = { 1: "Hello", 2: "DB Description", 3: "LS Request", 4: "LS Update", 5: "LS Ack" };
const DHCP = { 1: "Discover", 2: "Offer", 3: "Request", 5: "ACK", 6: "NAK", 7: "Release" };
const TCP_FLAGS = [[2, "SYN"], [16, "ACK"], [8, "PSH"], [1, "FIN"], [4, "RST"]];

export function decodePacket({ bytes, vlan, length }) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const mac = at => [...bytes.subarray(at, at + 6)].map(b => b.toString(16).padStart(2, "0")).join(":");
  const ip = at => bytes.subarray(at, at + 4).join(".");
  const raw = (bytes[0] >> 4) === 4 && bytes[0] === 0x45 && view.getUint16(12) !== 0x0800; // wg0 には Ethernet の見出しがない
  const layers = [];
  let at = 0, type = 0x0800;
  if (!raw) {
    type = view.getUint16(12);
    at = 14;
    layers.push(["Ethernet", [["宛先 MAC", mac(0)], ["送信元 MAC", mac(6)], ...(vlan ? [["VLAN タグ", vlan]] : [])]]);
  }
  const base = { layers, vlan, length };
  if (type === 0x0806) return decodeArp(base, view, at, ip, mac);
  if (type !== 0x0800) return { ...base, kind: "other", label: "その他", src: raw ? "" : mac(6), dst: raw ? "" : mac(0), info: `種別 0x${type.toString(16)}`, key: `${type}/${length}` };
  return decodeIp(base, view, at, ip);
}

function decodeArp(base, view, at, ip, mac) {
  const request = view.getUint16(at + 6) === 1;
  const src = ip(at + 14), dst = ip(at + 24);
  base.layers.push(["ARP", [["種類", request ? "要求" : "応答"], ["送信元", `${src} (${mac(at + 8)})`], ["対象", dst]]]);
  return {
    ...base, kind: "arp", label: "ARP", src, dst, request,
    info: request ? `${dst} はどこですか` : `${src} は ${mac(at + 8)} です`,
    key: `arp/${request}/${src}/${dst}`,
  };
}

function decodeIp(base, view, at, ip) {
  const src = ip(at + 12), dst = ip(at + 16), ttl = view.getUint8(at + 8), protocol = view.getUint8(at + 9), id = view.getUint16(at + 4);
  const l4 = at + (view.getUint8(at) & 15) * 4;
  base.layers.push(["IPv4", [["送信元", src], ["宛先", dst], ["TTL", ttl]]]);
  const packet = { ...base, src, dst, ttl, ipv4: true };
  const has = size => view.byteLength >= l4 + size;
  const finish = (kind, label, info, signature = "") => ({ ...packet, kind, label, info, key: `${protocol}/${id}/${signature}` });

  if (protocol === 1 && has(8)) {
    const type = view.getUint8(l4), code = view.getUint8(l4 + 1), sequence = view.getUint16(l4 + 6);
    const echo = type === 0 || type === 8;
    const info = `${ICMP[type] ?? `種類 ${type}`}${echo ? ` ${sequence} 番` : type === 3 ? `（${UNREACHABLE[code] ?? `コード ${code}`}）` : ""}`;
    base.layers.push(["ICMP", [["種類", info]]]);
    return { ...finish("icmp", "ICMP", info, `${type}/${sequence}`), opening: type === 8 };
  }
  if (protocol === 6 && has(20)) {
    const from = view.getUint16(l4), to = view.getUint16(l4 + 2), sequence = view.getUint32(l4 + 4), bits = view.getUint8(l4 + 13);
    const flags = TCP_FLAGS.filter(([bit]) => bits & bit).map(([, name]) => name).join(" ");
    base.layers.push(["TCP", [["送信元ポート", from], ["宛先ポート", to], ["フラグ", flags]]]);
    return { ...finish("tcp", "TCP", `${from} から ${to} 番へ ${flags}`, `${sequence}/${bits}`), port: to, opening: (bits & 18) === 2 };
  }
  if (protocol === 17 && has(8)) {
    const from = view.getUint16(l4), to = view.getUint16(l4 + 2), size = view.getUint16(l4 + 4);
    base.layers.push(["UDP", [["送信元ポート", from], ["宛先ポート", to], ["長さ", size]]]);
    const [kind, label, info] = describeUdp(view, l4 + 8, from, to);
    if (kind !== "udp") base.layers.push([label, [["内容", info]]]);
    return { ...finish(kind, label, info, size), port: to };
  }
  if (protocol === 89 && has(8)) {
    const type = view.getUint8(l4 + 1), router = ip(l4 + 4);
    base.layers.push(["OSPF", [["種類", OSPF[type] ?? type], ["ルーター ID", router]]]);
    return { ...finish("ospf", "OSPF", OSPF[type] ?? `種類 ${type}`, type), hello: type === 1 };
  }
  if (protocol === 2) return { ...finish("other", "IGMP", "マルチキャストへの参加"), hello: true };
  return finish("other", "IPv4", `プロトコル ${protocol}`);
}

function describeUdp(view, at, from, to) {
  const ports = [from, to];
  if (ports.includes(67) || ports.includes(68)) {
    for (let i = at + 240; i + 2 < view.byteLength;) {
      const option = view.getUint8(i);
      if (option === 53) return ["dhcp", "DHCP", DHCP[view.getUint8(i + 2)] ?? "DHCP"];
      if (option === 255) break;
      i += option === 0 ? 1 : 2 + view.getUint8(i + 1);
    }
    return ["dhcp", "DHCP", "DHCP"];
  }
  if (ports.includes(53)) {
    const labels = [];
    for (let i = at + 12; i < view.byteLength && view.getUint8(i);) {
      const size = view.getUint8(i++);
      if (i + size > view.byteLength) break;
      labels.push(String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + i, size)));
      i += size;
    }
    const name = labels.join(".");
    return ["dns", "DNS", to === 53 ? `${name} の IP は` : `${name} への答え`];
  }
  if (ports.includes(51820)) return ["wireguard", "WireGuard", view.getUint8(at) === 4 ? "暗号化したデータ" : "鍵の交換"];
  return ["udp", "UDP", `${from} から ${to} 番へ`];
}
