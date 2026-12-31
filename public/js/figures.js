// Introduction の図。content/ から ![説明](figure:名前) で呼ぶ。
// 値は [配置, 見せ方]（figure.js の drawMap に渡す）か、HTML の文字列
const DAY1_LINE = { height: 190, nodes: { host1: [90, 100], router1: [287, 100], router2: [572, 100], host2: [770, 100] }, wires: [["host1", "router1"], ["router1", "router2"], ["router2", "host2"]] };
const DAY1 = {
  ...DAY1_LINE,
  nets: [["a", 10, 20, 270, 150, "192.168.1.0/24"], ["b", 295, 20, 270, 150, "10.0.0.0/24"], ["c", 580, 20, 270, 150, "192.168.2.0/24"]],
  notes: [[90, 146, ".10"], [215, 146, ".1"], [360, 146, ".1"], [500, 146, ".2"], [645, 146, ".1"], [770, 146, ".10"]],
};
const BRANCHES = {
  height: 356,
  nodes: { "host-hq": [430, 62], "router-hq": [430, 130], "router-tokyo": [200, 222], "router-osaka": [660, 222], "host-tokyo": [200, 290], "host-osaka": [660, 290] },
  wires: [["host-hq", "router-hq"], ["router-hq", "router-tokyo"], ["router-hq", "router-osaka"], ["router-tokyo", "host-tokyo"], ["router-osaka", "host-osaka"]],
  nets: [["b", 290, 8, 280, 122, "本社 10.0.0.0/24", 30], ["a", 60, 222, 280, 124, "東京 10.1.0.0/24", 335], ["c", 520, 222, 280, 124, "大阪 10.2.0.0/24", 335]],
  notes: [[210, 188, "172.16.1.2"], [370, 188, "172.16.1.1"], [490, 188, "172.16.2.1"], [650, 188, "172.16.2.2"]],
};
const TRIANGLE = { ...BRANCHES, wires: [...BRANCHES.wires, ["router-tokyo", "router-osaka"]] };
const departments = y => [["a", 110, "営業部", "10"], ["c", 323, "開発部", "20"], ["a", 537, "営業部", "10"], ["c", 750, "開発部", "20"]].map(([tone, x, name, vlan], i) => ({ tone, x, name, vlan, y, host: i + 1 }));
const hostNodes = y => Object.fromEntries(departments(y).map(({ host, x }) => [`host${host}`, [x, y]]));
const hostNets = (y, first) => departments(y).map(({ tone, x, name, vlan, host }) => [tone, x - 95, y - 35, 190, 96, `${name} 192.168.${vlan}.${first + host}`, y + 48]);
const OFFICE = { height: 275, nodes: { switch: [430, 60], ...hostNodes(200) }, wires: [1, 2, 3, 4].map(n => ["switch", `host${n}`]), nets: hostNets(200, 0) };
const OFFICE_SPLIT = {
  height: 275,
  nodes: { "br-vlan10": [270, 66], "br-vlan20": [590, 66], ...hostNodes(200) },
  wires: [["br-vlan10", "host1"], ["br-vlan10", "host3"], ["br-vlan20", "host2"], ["br-vlan20", "host4"]],
  nets: [["b", 150, 8, 560, 90, "1 台の switch の中", 30], ...hostNets(200, 0)],
};
const FLOORS = { height: 340, nodes: { "router-gw": [430, 36], switch: [430, 140], ...hostNodes(262) }, wires: [["router-gw", "switch"], ...[1, 2, 3, 4].map(n => ["switch", `host${n}`])], nets: hostNets(262, 10) };
const NAT = {
  height: 190,
  nodes: { "host-internal": [110, 100], "router-gw": [430, 100], "server-external": [740, 100] },
  wires: [["host-internal", "router-gw"], ["router-gw", "server-external"]],
  nets: [["a", 10, 20, 415, 150, "社内 192.168.1.0/24"], ["c", 435, 20, 415, 150, "外 203.0.113.0/24"]],
  notes: [[110, 146, "192.168.1.10"], [355, 146, "192.168.1.1"], [500, 146, "203.0.113.1"], [740, 146, "203.0.113.10"]],
};
const LAN = {
  height: 290,
  nodes: { "router-gw": [430, 36], switch: [430, 125], "host-pc1": [150, 225], "host-pc2": [430, 225], "host-pc3": [710, 225] },
  wires: [["router-gw", "switch"], ["switch", "host-pc1"], ["switch", "host-pc2"], ["switch", "host-pc3"]],
  notes: [[560, 41, "192.168.1.1"], [710, 270, "192.168.1.50"]],
};
const UNNUMBERED = [[150, 270, "番号なし"], [430, 270, "番号なし"]], LEASED = [[150, 270, "192.168.1.100"], [430, 270, "192.168.1.101"]];
const ZONES = {
  height: 325,
  nodes: { "host-internal": [130, 85], "router-fw": [430, 130], "host-dmz": [430, 250], "host-external": [730, 85] },
  wires: [["host-internal", "router-fw"], ["router-fw", "host-dmz"], ["router-fw", "host-external"]],
  nets: [["a", 20, 20, 220, 125, "内部"], ["c", 290, 205, 280, 110, "DMZ 172.16.0.10", 300], ["b", 620, 20, 220, 125, "外部"]],
  notes: [[130, 132, "192.168.1.10"], [730, 132, "203.0.113.10"]],
};
const SITES = {
  height: 305,
  nodes: { "host-site-a": [100, 232], "router-site-a": [180, 140], "router-internet": [430, 64], "router-site-b": [680, 140], "host-site-b": [760, 232] },
  wires: [["host-site-a", "router-site-a"], ["router-site-a", "router-internet"], ["router-internet", "router-site-b"], ["router-site-b", "host-site-b"]],
  nets: [["a", 10, 140, 280, 155, "拠点 A 10.1.0.0/24", 281], ["b", 300, 8, 260, 92, "インターネット", 30], ["c", 570, 140, 280, 155, "拠点 B 10.2.0.0/24", 281]],
  notes: [[170, 108, "203.0.113.1"], [690, 108, "198.51.100.1"]],
};

export const figures = {
  "day1-1": [DAY1_LINE, { here: ["host1", "host2"] }],
  "day1-2": [DAY1, { here: ["host1", "host2"] }],
  "day1-address": `<div class="address"><span class="network">192.168.2<small>どのネットワークか</small></span><span class="number">.10<small>その中の何番か</small></span><span class="prefix">/24<small>区切りの位置</small></span></div>`,
  "day1-3": [DAY1, { here: ["host1", "router1"], path: [["host1", "router1"]] }],
  "day1-4": [DAY1, { here: ["host1", "router1"] }],
  "day1-5": [DAY1, { here: ["router1", "router2"], path: [["router1", "router2"]] }],
  "day1-6": [DAY1, { here: ["host2", "router2"], path: [["host2", "router2"]] }],
  "day1-7": [DAY1, { stops: [[1, 183, 100], [2, 287, 66], [3, 430, 100], [4, 572, 66]] }],
  "day2-1": [BRANCHES, { here: ["host-hq", "host-tokyo"] }],
  "day2-2": [BRANCHES, { here: ["router-hq"], path: [["host-hq", "router-hq"]] }],
  "day2-3": [BRANCHES, { here: ["router-hq", "router-tokyo"], path: [["router-hq", "router-tokyo"]] }],
  "day2-4": [BRANCHES, { here: ["host-tokyo", "router-tokyo"], path: [["host-tokyo", "router-tokyo"]] }],
  "day3-1": [OFFICE, { here: ["switch"] }],
  "day3-2": [OFFICE, { here: ["host1"], path: [["switch", "host2"], ["switch", "host3"], ["switch", "host4"]] }],
  "day3-3": [OFFICE, { here: ["host1", "host2"] }],
  "day3-4": [OFFICE_SPLIT, { here: ["br-vlan10", "host1", "host3"], path: [["br-vlan10", "host3"]] }],
  "day4-1": [TRIANGLE, { here: ["host-tokyo", "host-osaka"], cut: [["router-tokyo", "router-osaka"]] }],
  "day4-2": [TRIANGLE, { here: ["router-hq", "router-tokyo", "router-osaka"] }],
  "day4-3": [TRIANGLE, { here: ["router-hq", "router-tokyo"], path: [["router-hq", "router-tokyo"]] }],
  "day4-4": [TRIANGLE, { here: ["router-tokyo", "router-osaka"], path: [["router-tokyo", "router-osaka"]] }],
  "day5-1": [NAT, { here: ["host-internal", "server-external"] }],
  "day5-2": [NAT, { here: ["server-external"], path: [["router-gw", "server-external"]] }],
  "day5-3": [NAT, { here: ["router-gw"], path: [["host-internal", "router-gw"], ["router-gw", "server-external"]] }],
  "day5-4": [NAT, { here: ["router-gw"], path: [["server-external", "router-gw"], ["router-gw", "host-internal"]] }],
  "day6-1": [LAN, { here: ["host-pc1", "host-pc2"], notes: UNNUMBERED }],
  "day6-2": [LAN, { here: ["host-pc1", "router-gw"], notes: UNNUMBERED, path: [["host-pc1", "switch"], ["switch", "router-gw"]] }],
  "day6-3": [LAN, { here: ["host-pc1", "router-gw"], notes: LEASED, path: [["host-pc1", "switch"], ["switch", "router-gw"]] }],
  "day7-1": [ZONES, { here: ["host-external", "host-internal"], path: [["host-external", "router-fw"], ["router-fw", "host-internal"]] }],
  "day7-2": [ZONES, { here: ["host-dmz"] }],
  "day8-1": [FLOORS, { here: ["host1", "host2"] }],
  "day8-2": [FLOORS, { here: ["host1", "router-gw"], path: [["host1", "switch"], ["switch", "router-gw"]] }],
  "day8-3": [FLOORS, { here: ["switch", "router-gw"], notes: [[580, 98, "VLAN 10 と VLAN 20 の両方が通る"]] }],
  "day8-4": [FLOORS, { here: ["router-gw"], path: [["host1", "switch"], ["switch", "host2"]], notes: [[560, 98, "札 10 で上り、札 20 で下りる"]] }],
  "day9-1": [SITES, { here: ["host-site-a", "host-site-b"] }],
  "day9-2": [SITES, { here: ["router-site-a", "router-site-b"] }],
  "day9-packet": `<div class="packet"><p>外側　203.0.113.1 から 198.51.100.1 へ</p><div><p>中身　10.1.0.10 から 10.2.0.10 へ</p></div></div>`,
  "day9-3": [SITES, { here: ["router-internet"], tunnel: ["router-site-a", "router-site-b"] }],
  "day9-packet-sealed": `<div class="packet"><p>外側　203.0.113.1 から 198.51.100.1 へ</p><div class="sealed"><p>中身　暗号化されていて読めない</p></div></div>`,
  "day9-4": [SITES, { here: ["router-site-a", "router-site-b"], tunnel: ["router-site-a", "router-site-b"], notes: [[345, 162, "10.10.10.1"], [515, 162, "10.10.10.2"]] }],
  "scenario1-1": [DAY1, { here: ["host1", "host2"] }],
  "scenario1-2": [DAY1, { stops: [[1, 90, 66], [2, 287, 66], [3, 572, 66], [4, 770, 66]] }],
};
