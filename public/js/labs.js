// ラボの定義。題名・Introduction・手順などの文章は content/ にある。
//   setup    開始時の設定（"*" は機器の外側で実行する）
//   checks   達成の判定。blocked: true は「通らないこと」を確かめる
//   solution 答え。画面の「答え」と自動テストの両方で使う
const host = (address, gateway) => [`ip addr add ${address}/24 dev eth1`, ...(gateway ? [`ip route add default via ${gateway}`] : [])];
const ping = (label, node, target, blocked = false) => ({ label, node, command: `ping -c 1 -W 2 ${target}`, blocked });
const ospf = (id, networks) => `vtysh -c "configure terminal" -c "router ospf" -c "ospf router-id ${id}" ${networks.map(n => `-c "network ${n} area 0"`).join(" ")}`;
// 外側から機器の中へ入って実行する。複数の機器を同時に動かすため、呼ぶ側で & を付ける。0 は「自分」で、機器の CPU とメモリに数えさせる
const enter = `enter() { echo 0 > /sys/fs/cgroup/nodes/$1/cgroup.procs; nsenter -t $(ip netns pids $1 | head -1) -n -m -u -p sh -c "$2"; }`;
const masquerade = port => `nft -f - <<'EOF'
table ip nat {
  chain postrouting {
    type nat hook postrouting priority 100
    oifname "${port}" ip saddr 192.168.1.0/24 masquerade
  }
}
EOF`;
const firewall = httpPort => `nft -f - <<'EOF'
table ip filter {
  chain forward {
    type filter hook forward priority 0; policy drop;
    ct state established,related accept
    iifname "eth1" oifname "eth3" accept
    iifname "eth1" oifname "eth2" accept
    iifname "eth3" oifname "eth2" tcp dport ${httpPort} accept
  }
}
EOF`;
const splitVlans = [
  "for port in eth1 eth2 eth3 eth4; do ip link set $port nomaster; done",
  "ip link add br-vlan10 type bridge",
  "ip link add br-vlan20 type bridge",
  "ip link set br-vlan10 up",
  "ip link set br-vlan20 up",
  "ip link set eth1 master br-vlan10",
  "ip link set eth3 master br-vlan10",
  "ip link set eth2 master br-vlan20",
  "ip link set eth4 master br-vlan20",
];
const dnsmasqConfig = `cat > /etc/dnsmasq.conf <<'EOF'
interface=eth1
bind-interfaces
no-resolv
no-hosts
dhcp-range=192.168.1.100,192.168.1.200,24h
dhcp-option=option:router,192.168.1.1
dhcp-option=option:dns-server,192.168.1.1
local=/lab/
host-record=gateway.lab,192.168.1.1
host-record=server.lab,192.168.1.50
EOF`;

const line = {
  host1: { kind: "host", x: 110, y: 260 },
  router1: { kind: "router", x: 370, y: 260 },
  router2: { kind: "router", x: 630, y: 260 },
  host2: { kind: "host", x: 890, y: 260 },
};
const lineLinks = [["host1:eth1", "router1:eth1"], ["router1:eth2", "router2:eth1"], ["router2:eth2", "host2:eth1"]];
const lineHosts = { host1: host("192.168.1.10", "192.168.1.1"), host2: host("192.168.2.10", "192.168.2.1") };

const branches = {
  "host-hq": { kind: "host", x: 500, y: 60 },
  "router-hq": { kind: "router", x: 500, y: 200 },
  "router-tokyo": { kind: "router", x: 230, y: 330 },
  "router-osaka": { kind: "router", x: 770, y: 330 },
  "host-tokyo": { kind: "host", x: 230, y: 470 },
  "host-osaka": { kind: "host", x: 770, y: 470 },
};
const branchLinks = [
  ["host-hq:eth1", "router-hq:eth1"], ["router-hq:eth2", "router-tokyo:eth1"], ["router-hq:eth3", "router-osaka:eth1"],
  ["router-tokyo:eth2", "host-tokyo:eth1"], ["router-osaka:eth2", "host-osaka:eth1"],
];
const branchHosts = {
  "host-hq": host("10.0.0.10", "10.0.0.1"),
  "host-tokyo": host("10.1.0.10", "10.1.0.1"),
  "host-osaka": host("10.2.0.10", "10.2.0.1"),
};
const branchRouters = {
  "router-hq": ["ip addr add 10.0.0.1/24 dev eth1", "ip addr add 172.16.1.1/24 dev eth2", "ip addr add 172.16.2.1/24 dev eth3"],
  "router-tokyo": ["ip addr add 172.16.1.2/24 dev eth1", "ip addr add 10.1.0.1/24 dev eth2"],
  "router-osaka": ["ip addr add 172.16.2.2/24 dev eth1", "ip addr add 10.2.0.1/24 dev eth2"],
};
const settle = check => ({ ...check, command: `for i in 1 2 3 4 5 6 7 8 9 10; do ${check.command} && exit 0; sleep 1; done; exit 1` });
const branchPings = [
  ping("本社から東京へ届く", "host-hq", "10.1.0.10"),
  ping("本社から大阪へ届く", "host-hq", "10.2.0.10"),
  ping("東京から大阪へ届く", "host-tokyo", "10.2.0.10"),
];

const fourHosts = y => ({
  host1: { kind: "host", x: 140, y }, host2: { kind: "host", x: 380, y },
  host3: { kind: "host", x: 620, y }, host4: { kind: "host", x: 860, y },
});
const natNodes = {
  "host-internal": { kind: "host", x: 160, y: 260 },
  "router-gw": { kind: "router", x: 500, y: 260 },
  "server-external": { kind: "host", x: 840, y: 260 },
};
const natLinks = [["host-internal:eth1", "router-gw:eth1"], ["router-gw:eth2", "server-external:eth1"]];
const natHosts = { "host-internal": host("192.168.1.10", "192.168.1.1"), "server-external": host("203.0.113.10") };
const natRouter = ["ip addr add 192.168.1.1/24 dev eth1", "ip addr add 203.0.113.1/24 dev eth2"];
const fwNodes = {
  "host-internal": { kind: "host", x: 170, y: 150 },
  "router-fw": { kind: "router", x: 500, y: 260 },
  "host-dmz": { kind: "host", x: 500, y: 460 },
  "host-external": { kind: "host", x: 830, y: 150 },
};
const fwLinks = [["host-internal:eth1", "router-fw:eth1"], ["host-dmz:eth1", "router-fw:eth2"], ["host-external:eth1", "router-fw:eth3"]];
const fwBase = {
  "host-internal": host("192.168.1.10", "192.168.1.1"),
  "host-dmz": host("172.16.0.10", "172.16.0.1"),
  "host-external": host("203.0.113.10", "203.0.113.1"),
  "router-fw": ["ip addr add 192.168.1.1/24 dev eth1", "ip addr add 172.16.0.1/24 dev eth2", "ip addr add 203.0.113.1/24 dev eth3"],
};
const http = (label, port, blocked = false) => ({
  label, node: "host-external", blocked, command: `nc -w 2 172.16.0.10 ${port} </dev/null | grep -q Hello`,
});
const fwChecks = [
  ping("内部から外部へ届く", "host-internal", "203.0.113.10"),
  ping("内部から DMZ へ届く", "host-internal", "172.16.0.10"),
  http("外部から DMZ の Web（80 番）へ届く", 80),
  http("外部から DMZ の 22 番へは届かない", 22, true),
  ping("外部から内部へは届かない", "host-external", "192.168.1.10", true),
  ping("DMZ から内部へは届かない", "host-dmz", "192.168.1.10", true),
];
const wireguardKeys = `for site in a b; do
  dir=/nodes/router-site-$site/etc/wireguard
  mkdir -p $dir
  [ -s $dir/private ] || (umask 077; wg genkey > $dir/private)
  wg pubkey < $dir/private > $dir/public
done
cp /nodes/router-site-a/etc/wireguard/public /nodes/router-site-b/etc/wireguard/peer
cp /nodes/router-site-b/etc/wireguard/public /nodes/router-site-a/etc/wireguard/peer`;
const wireguard = (address, endpoint, lan, peer) => [
  "ip link add wg0 type wireguard",
  `ip addr add ${address}/24 dev wg0`,
  `wg set wg0 listen-port 51820 private-key /etc/wireguard/private peer "$(cat /etc/wireguard/peer)" allowed-ips ${lan},${peer}/32 endpoint ${endpoint}:51820`,
  "ip link set wg0 up",
  `ip route add ${lan} via ${peer}`,
];

export const definitions = [
  {
    id: "day1",
    group: "基礎",
    nodes: line,
    links: lineLinks,
    setup: lineHosts,
    checks: [ping("host1 から router1 へ届く", "host1", "192.168.1.1"), ping("host1 から host2 へ届く", "host1", "192.168.2.10"), ping("host2 から host1 へ届く", "host2", "192.168.1.10")],
    solution: {
      router1: ["ip addr add 192.168.1.1/24 dev eth1", "ip addr add 10.0.0.1/24 dev eth2", "ip route add 192.168.2.0/24 via 10.0.0.2"],
      router2: ["ip addr add 10.0.0.2/24 dev eth1", "ip addr add 192.168.2.1/24 dev eth2", "ip route add 192.168.1.0/24 via 10.0.0.1"],
    },
  },
  {
    id: "day2",
    group: "基礎",
    nodes: branches,
    links: branchLinks,
    setup: { ...branchHosts, ...branchRouters },
    checks: branchPings,
    solution: {
      "router-hq": ["ip route add 10.1.0.0/24 via 172.16.1.2", "ip route add 10.2.0.0/24 via 172.16.2.2"],
      "router-tokyo": ["ip route add 10.0.0.0/24 via 172.16.1.1", "ip route add 10.2.0.0/24 via 172.16.1.1"],
      "router-osaka": ["ip route add 10.0.0.0/24 via 172.16.2.1", "ip route add 10.1.0.0/24 via 172.16.2.1"],
    },
  },
  {
    id: "day3",
    group: "基礎",
    nodes: { switch: { kind: "switch", x: 500, y: 150 }, ...fourHosts(390) },
    links: [1, 2, 3, 4].map(n => [`switch:eth${n}`, `host${n}:eth1`]),
    setup: { host1: host("192.168.10.1"), host2: host("192.168.20.2"), host3: host("192.168.10.3"), host4: host("192.168.20.4") },
    checks: [
      ping("host1 から同じ VLAN の host3 へ届く", "host1", "192.168.10.3"),
      ping("host2 から同じ VLAN の host4 へ届く", "host2", "192.168.20.4"),
      { label: "host1 が開発部の IP を名乗っても host2 へ届かない", node: "host1", blocked: true,
        command: "ip addr add 192.168.20.99/24 dev eth1; ping -c 1 -W 2 -I 192.168.20.99 192.168.20.2; code=$?; ip addr del 192.168.20.99/24 dev eth1; exit $code" },
    ],
    solution: { switch: splitVlans },
  },
  {
    id: "day4",
    group: "応用",
    nodes: branches,
    links: [...branchLinks, ["router-tokyo:eth3", "router-osaka:eth3"]],
    setup: {
      ...branchHosts, "router-hq": branchRouters["router-hq"],
      "router-tokyo": [...branchRouters["router-tokyo"], "ip addr add 172.16.3.1/24 dev eth3"],
      "router-osaka": [...branchRouters["router-osaka"], "ip addr add 172.16.3.2/24 dev eth3"],
      "*": [enter, "for r in hq tokyo osaka; do enter router-$r ospf-start & done; wait"],
    },
    checks: [
      { label: "router-hq のネイバーが 2 台とも Full", node: "router-hq", command: `for i in 1 2 3 4 5 6 7 8 9 10; do [ $(vtysh -c "show ip ospf neighbor" | grep -c Full) -ge 2 ] && exit 0; sleep 1; done; exit 1` },
      ...branchPings.map(settle),
    ],
    solution: {
      "router-hq": [ospf("1.1.1.1", ["10.0.0.0/24", "172.16.1.0/24", "172.16.2.0/24"])],
      "router-tokyo": [ospf("2.2.2.2", ["10.1.0.0/24", "172.16.1.0/24", "172.16.3.0/24"])],
      "router-osaka": [ospf("3.3.3.3", ["10.2.0.0/24", "172.16.2.0/24", "172.16.3.0/24"])],
    },
  },
  {
    id: "day5",
    group: "応用",
    nodes: natNodes,
    links: natLinks,
    setup: { ...natHosts, "router-gw": natRouter },
    checks: [
      ping("host-internal から外部サーバーへ届く", "host-internal", "203.0.113.10"),
      { label: "外部サーバーには 203.0.113.1 からの通信に見える", node: "*", command: "(sleep 1; ip netns exec host-internal ping -c 2 -W 1 203.0.113.10 >/dev/null) & timeout 4 ip netns exec server-external tcpdump -n -c 1 -i eth1 'icmp[icmptype] == icmp-echo and src host 203.0.113.1'" },
    ],
    solution: { "router-gw": [masquerade("eth2")] },
  },
  {
    id: "day6",
    group: "応用",
    nodes: { "router-gw": { kind: "router", x: 500, y: 70 }, switch: { kind: "switch", x: 500, y: 240 }, "host-pc1": { kind: "host", x: 190, y: 430 }, "host-pc2": { kind: "host", x: 500, y: 430 }, "host-pc3": { kind: "host", x: 810, y: 430 } },
    links: [["router-gw:eth1", "switch:eth1"], ["switch:eth2", "host-pc1:eth1"], ["switch:eth3", "host-pc2:eth1"], ["switch:eth4", "host-pc3:eth1"]],
    setup: { "router-gw": ["ip addr add 192.168.1.1/24 dev eth1"], "host-pc3": host("192.168.1.50", "192.168.1.1") },
    checks: [
      { label: "host-pc1 が 192.168.1.100〜200 をもらった", node: "host-pc1", command: "ip -4 addr show eth1 | grep -Eq 'inet 192\\.168\\.1\\.(1[0-9][0-9]|200)/'" },
      { label: "host-pc2 が 192.168.1.100〜200 をもらった", node: "host-pc2", command: "ip -4 addr show eth1 | grep -Eq 'inet 192\\.168\\.1\\.(1[0-9][0-9]|200)/'" },
      ping("host-pc1 から server.lab という名前で届く", "host-pc1", "server.lab"),
    ],
    solution: { "router-gw": [dnsmasqConfig, "dnsmasq"], "host-pc1": ["udhcpc -i eth1 -q"], "host-pc2": ["udhcpc -i eth1 -q"] },
  },
  {
    id: "day7",
    group: "応用",
    nodes: fwNodes,
    links: fwLinks,
    setup: { ...fwBase, "host-dmz": [...fwBase["host-dmz"], "web-start 80", "web-start 22"] },
    checks: fwChecks,
    solution: { "router-fw": [firewall(80)] },
  },
  {
    id: "day8",
    group: "応用",
    nodes: { "router-gw": { kind: "router", x: 500, y: 70 }, switch: { kind: "switch", x: 500, y: 240 }, ...fourHosts(430) },
    links: [...[1, 2, 3, 4].map(n => [`switch:eth${n}`, `host${n}:eth1`]), ["switch:eth5", "router-gw:eth1"]],
    setup: { host1: host("192.168.10.11", "192.168.10.1"), host2: host("192.168.20.12", "192.168.20.1"), host3: host("192.168.10.13", "192.168.10.1"), host4: host("192.168.20.14", "192.168.20.1") },
    checks: [
      ping("host1 から同じ VLAN の host3 へ届く", "host1", "192.168.10.13"),
      ping("host1 から VLAN 20 の host2 へ届く", "host1", "192.168.20.12"),
      { label: "host1 と host2 の間にルーターが入る", node: "host1", command: "traceroute -n -q 1 -w 1 -m 4 192.168.20.12 | grep -q '^ 1  192.168.10.1 '" },
    ],
    solution: {
      switch: [...splitVlans, "ip link set eth5 nomaster", "ip link add link eth5 name eth5.10 type vlan id 10", "ip link add link eth5 name eth5.20 type vlan id 20", "ip link set eth5.10 master br-vlan10 up", "ip link set eth5.20 master br-vlan20 up"],
      "router-gw": ["ip link add link eth1 name eth1.10 type vlan id 10", "ip link add link eth1 name eth1.20 type vlan id 20", "ip link set eth1.10 up", "ip link set eth1.20 up", "ip addr add 192.168.10.1/24 dev eth1.10", "ip addr add 192.168.20.1/24 dev eth1.20"],
    },
  },
  {
    id: "day9",
    group: "応用",
    nodes: { "host-site-a": { kind: "host", x: 90, y: 380 }, "router-site-a": { kind: "router", x: 270, y: 210 }, "router-internet": { kind: "router", x: 500, y: 100 }, "router-site-b": { kind: "router", x: 730, y: 210 }, "host-site-b": { kind: "host", x: 910, y: 380 } },
    links: [["host-site-a:eth1", "router-site-a:eth1"], ["router-site-a:eth2", "router-internet:eth1"], ["router-internet:eth2", "router-site-b:eth1"], ["router-site-b:eth2", "host-site-b:eth1"]],
    setup: {
      "host-site-a": host("10.1.0.10", "10.1.0.1"), "host-site-b": host("10.2.0.10", "10.2.0.1"),
      "router-internet": ["ip addr add 203.0.113.254/24 dev eth1", "ip addr add 198.51.100.254/24 dev eth2"],
      "router-site-a": ["ip addr add 10.1.0.1/24 dev eth1", "ip addr add 203.0.113.1/24 dev eth2", "ip route add 198.51.100.0/24 via 203.0.113.254", "mkdir -p /etc/wireguard"],
      "router-site-b": ["ip addr add 198.51.100.1/24 dev eth1", "ip addr add 10.2.0.1/24 dev eth2", "ip route add 203.0.113.0/24 via 198.51.100.254", "mkdir -p /etc/wireguard"],
    },
    checks: [
      ping("拠点 A から拠点 B へ届く", "host-site-a", "10.2.0.10"), ping("拠点 B から拠点 A へ届く", "host-site-b", "10.1.0.10"),
      { label: "途中の経路にインターネットのルーターが出てこない", node: "host-site-a", command: "traceroute -n -q 1 -w 1 -m 5 10.2.0.10 | grep -q '^ 2  10.10.10.2 '" },
    ],
    solution: {
      "*": [wireguardKeys],
      "router-site-a": wireguard("10.10.10.1", "198.51.100.1", "10.2.0.0/24", "10.10.10.2"),
      "router-site-b": wireguard("10.10.10.2", "203.0.113.1", "10.1.0.0/24", "10.10.10.1"),
    },
  },
  {
    id: "scenario1",
    group: "Day 10 障害の切り分け",
    nodes: { host1: { kind: "host", x: 160, y: 260 }, router: { kind: "router", x: 500, y: 260 }, host2: { kind: "host", x: 840, y: 260 } },
    links: [["host1:eth1", "router:eth1"], ["router:eth2", "host2:eth1"]],
    setup: {
      host1: host("192.168.10.10", "192.168.10.1"), host2: host("192.168.2.10", "192.168.2.1"),
      router: ["ip addr add 192.168.1.1/24 dev eth1", "ip addr add 192.168.2.1/24 dev eth2"],
    },
    checks: [ping("host1 から host2 へ届く", "host1", "192.168.2.10")],
    solution: { host1: ["ip addr del 192.168.10.10/24 dev eth1", "ip addr add 192.168.1.10/24 dev eth1", "ip route replace default via 192.168.1.1"] },
  },
  {
    id: "scenario2",
    group: "Day 10 障害の切り分け",
    nodes: line,
    links: lineLinks,
    setup: {
      ...lineHosts,
      router1: ["ip addr add 192.168.1.1/24 dev eth1", "ip addr add 10.0.0.1/24 dev eth2", "ip route add 192.168.2.0/24 via 10.0.0.2"],
      router2: ["ip addr add 10.0.0.2/24 dev eth1", "ip addr add 192.168.2.1/24 dev eth2"],
    },
    checks: [ping("host1 から host2 へ届く", "host1", "192.168.2.10")],
    solution: { router2: ["ip route add 192.168.1.0/24 via 10.0.0.1"] },
  },
  {
    id: "scenario3",
    group: "Day 10 障害の切り分け",
    nodes: natNodes,
    links: natLinks,
    setup: { ...natHosts, "router-gw": [...natRouter, masquerade("eth1")] },
    checks: [ping("host-internal から外部サーバーへ届く", "host-internal", "203.0.113.10")],
    solution: { "router-gw": ["nft delete table ip nat", masquerade("eth2")] },
  },
  {
    id: "scenario4",
    group: "Day 10 障害の切り分け",
    nodes: fwNodes,
    links: fwLinks,
    setup: { ...fwBase, "host-dmz": [...fwBase["host-dmz"], "web-start 80", "web-start 22"], "router-fw": [...fwBase["router-fw"], firewall(8080)] },
    checks: fwChecks,
    solution: { "router-fw": ["nft delete table ip filter", firewall(80)] },
  },
  {
    id: "scenario5",
    group: "Day 10 障害の切り分け",
    nodes: branches,
    links: branchLinks,
    setup: {
      ...branchHosts, ...branchRouters,
      "*": [
        enter,
        `enter router-hq 'ospf-start; ${ospf("1.1.1.1", ["10.0.0.0/24", "172.16.1.0/24", "172.16.2.0/24"])}' &`,
        `enter router-tokyo 'ospf-start; ${ospf("2.2.2.2", ["10.1.0.0/24", "172.16.10.0/24"])}' &`,
        `enter router-osaka 'ospf-start; ${ospf("3.3.3.3", ["10.2.0.0/24", "172.16.2.0/24"])}' &`,
        "wait",
      ],
    },
    checks: [
      { label: "router-hq のネイバーが 2 台とも Full", node: "router-hq", command: `for i in 1 2 3 4 5 6 7 8 9 10; do [ $(vtysh -c "show ip ospf neighbor" | grep -c Full) -ge 2 ] && exit 0; sleep 1; done; exit 1` },
      ...branchPings.map(settle),
    ],
    solution: { "router-tokyo": [`vtysh -c "configure terminal" -c "router ospf" -c "no network 172.16.10.0/24 area 0" -c "network 172.16.1.0/24 area 0"`] },
  },
  {
    id: "free",
    group: "自由に作る",
    nodes: {},
    links: [],
    editable: true,
    checks: [],
    solution: {},
  },
];
