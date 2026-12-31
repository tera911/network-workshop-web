// ラボの定義。
//   setup    開始時の設定（"*" は機器の外側で実行する）
//   steps    手順。commands は [機器名, コマンド]、after は実行した後に読む結果の説明（省略できる）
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

export const labs = [
  {
    id: "day1", group: "基礎", title: "Day 1 IP アドレスと疎通確認",
    goal: "host1 から host2 へ ping を送り、返事が戻ってくるようにします。",
    nodes: line, links: lineLinks, setup: lineHosts,
    concept: `<p>ping が往復するには、途中の機器がそれぞれ「次に誰へ渡すか」を知っている必要があります。今は 2 台のルーターが未設定なので、途中で止まります。</p><p>同じ ping を何度も送り、止まった場所を host1 に近い順に直していきます。</p>`,
    steps: [
      { title: "まず ping を送り、止まる場所を見る", body: "host1 の設定を確かめてから、host2（192.168.2.10）へ ping を送ります。図のどこで止まるかを見てください。",
        commands: [["host1", "ip addr show eth1"], ["host1", "ip route"], ["host1", "ping -c 3 192.168.2.10"]],
        after: "<code>ip route</code> の <code>default via 192.168.1.1</code> は、「別のネットワーク宛ては 192.168.1.1 に渡す」という意味です。host1 はそのとおり 192.168.1.1 を探しましたが、誰も答えませんでした。<code>From 192.168.1.10 ... Destination Host Unreachable</code> は、host1 自身が「渡す相手が見つからない」と知らせています。" },
      { title: "router1 に IP アドレスを付ける", body: "host1 が探していた 192.168.1.1 を、router1 に付けます。router1 には接続口が 2 つあり、eth1 が host1 側、eth2 が router2 側です。両方に付けてから、同じ ping を送ります。",
        commands: [["router1", "ip addr add 192.168.1.1/24 dev eth1"], ["router1", "ip addr add 10.0.0.1/24 dev eth2"], ["host1", "ping -c 3 192.168.1.1"], ["host1", "ping -c 3 192.168.2.10"]],
        after: "router1（192.168.1.1）からは <code>64 bytes from ...</code> と返事が来ました。host2 への ping はまだ失敗しますが、知らせてきたのは host1 ではなく <code>From 192.168.1.1</code>、つまり router1 です。ping は router1 まで進み、そこで <code>Destination Net Unreachable</code>（そのネットワークへの行き方を知らない）となりました。" },
      { title: "router1 に、host2 への経路を書き足す", body: "router1 の表を見ると、直接つながっている 2 つのネットワークしかありません。そこへ「192.168.2.0/24 宛ては、隣の router2（10.0.0.2）に渡す」という行を足し、もう一度 ping を送ります。",
        commands: [["router1", "ip route"], ["router1", "ip route add 192.168.2.0/24 via 10.0.0.2"], ["router1", "ip route"], ["host1", "ping -c 3 192.168.2.10"]],
        after: "表に行が増え、router1 は次に渡す相手がわかりました。ところが、今度は 10.0.0.2 を探しても誰も答えません。router1 が <code>Destination Host Unreachable</code> と知らせてきます。手順 1 の host1 と同じことが、1 つ先の区間で起きています。" },
      { title: "router2 に IP アドレスを付ける（自分で）", body: "原因が手順 1 と同じなので、直し方も手順 2 と同じです。router2 の端末を開き、router1 側の eth1 に <code>10.0.0.2/24</code>、host2 側の eth2 に <code>192.168.2.1/24</code> を付けてください。手順 2 のコマンドの、IP アドレスだけを置き換えれば使えます。", commands: [] },
      { title: "返事の帰り道を、router2 に書き足す（自分で）", body: "もう一度 ping を送り、図で行きと返事の両方を追ってください。",
        commands: [["host1", "ping -c 3 192.168.2.10"], ["router2", "ip route"]],
        after: "ping は host2 まで届き、host2 は返事を出しています。しかし、返事は router2 で消えます。router2 の表に、host1 のいる 192.168.1.0/24 の行がないためです。host1 には何も戻らないので、エラーも出ず <code>100% packet loss</code> だけが表示されます。</p><p>手順 3 と同じ形で、「192.168.1.0/24 宛ては、router1（10.0.0.1）に渡す」という行を router2 に足してください。" },
      { title: "返事が戻ることを確かめ、通った道を見る", body: "最初と同じ ping を送ります。そのあと、途中で通ったルーターを順に表示する <code>traceroute</code> を実行します。",
        commands: [["host1", "ping -c 3 192.168.2.10"], ["host1", "traceroute -n 192.168.2.10"]],
        after: "<code>64 bytes from 192.168.2.10</code> が出れば、往復できています。traceroute には 192.168.1.1（router1）、10.0.0.2（router2）、192.168.2.10（host2）の順に並びます。ここまで 1 区間ずつ直してきた道筋と同じです。" },
    ],
    checks: [ping("host1 から router1 へ届く", "host1", "192.168.1.1"), ping("host1 から host2 へ届く", "host1", "192.168.2.10"), ping("host2 から host1 へ届く", "host2", "192.168.1.10")],
    solution: {
      router1: ["ip addr add 192.168.1.1/24 dev eth1", "ip addr add 10.0.0.1/24 dev eth2", "ip route add 192.168.2.0/24 via 10.0.0.2"],
      router2: ["ip addr add 10.0.0.2/24 dev eth1", "ip addr add 192.168.2.1/24 dev eth2", "ip route add 192.168.1.0/24 via 10.0.0.1"],
    },
  },
  {
    id: "day2", group: "基礎", title: "Day 2 スタティックルーティング",
    goal: "本社・東京・大阪の 3 拠点を、手で書いた経路でつなぎます。",
    nodes: branches, links: branchLinks, setup: { ...branchHosts, ...branchRouters },
    concept: `<p>ルーターは、宛先ごとに次の渡し先を書いた表（ルーティングテーブル）を見て転送します。直接つながっているネットワークは自動で載りますが、その先は人が教える必要があります。</p>`,
    steps: [
      { title: "本社から東京へ送り、止まる場所を見る", body: "先に、渡す相手を決める router-hq の表を開きます。それから host-hq で、東京の host-tokyo（10.1.0.10）へ ping を送ります。",
        commands: [["router-hq", "ip route"], ["host-hq", "ping -c 3 10.1.0.10"]],
        after: "表の 3 行は、どれも直接つながっているネットワークです。10.1.0.0/24 の行がないので、router-hq（10.0.0.1）が <code>Destination Net Unreachable</code> と知らせてきました。Day 1 の router1 と同じ止まり方です。" },
      { title: "router-hq に、東京と大阪への経路を書き足す", body: "東京（10.1.0.0/24）宛ては 172.16.1.2 に、大阪（10.2.0.0/24）宛ては 172.16.2.2 に渡す、という 2 行を足します。足したら、同じ ping を送ります。",
        commands: [["router-hq", "ip route add 10.1.0.0/24 via 172.16.1.2"], ["router-hq", "ip route add 10.2.0.0/24 via 172.16.2.2"], ["host-hq", "ping -c 3 10.1.0.10"]],
        after: "router-hq からの知らせが消え、<code>100% packet loss</code> だけになりました。ping は host-tokyo まで届いています。図では、戻ってきた返事が router-tokyo で消えます。" },
      { title: "返事が消えた理由を見る", body: "返事を捨てた router-tokyo の表を開きます。", commands: [["router-tokyo", "ip route"]],
        after: "返事の宛先は本社の 10.0.0.10 ですが、10.0.0.0/24 の行がありません。行きと帰りは別々に表を引くので、東京の側にも経路が要ります。大阪も同じです。" },
      { title: "東京と大阪に経路を書き足す（自分で）", body: "router-tokyo には本社（10.0.0.0/24）と大阪（10.2.0.0/24）への 2 行、router-osaka には本社と東京（10.1.0.0/24）への 2 行を足してください。渡す相手は、どちらも本社のルーターです。東京から見た本社は 172.16.1.1、大阪から見た本社は 172.16.2.1 です。足したら、host-hq からもう一度 ping を送り、返事が戻ることを確かめます。", commands: [] },
      { title: "東京から大阪への道筋を見る", body: "東京と大阪をつなぐ線はありません。どこを通って届くかを見ます。", commands: [["host-tokyo", "traceroute -n 10.2.0.10"]],
        after: "172.16.1.1（router-hq）を通ってから、172.16.2.2（router-osaka）へ進んでいます。東京の表の「大阪宛ては本社へ」と、本社の表の「大阪宛ては大阪へ」が、順に使われた結果です。" },
      { title: "発展：2 行を 1 行にまとめる", body: "東京の 2 行は、宛先が違うだけで渡す相手は同じです。それなら「表にない宛先は全部本社へ」という 1 行にまとめられます。これをデフォルトルートと呼びます。2 行を消してから足し、大阪へ届くかを確かめます。",
        commands: [["router-tokyo", "ip route del 10.0.0.0/24"], ["router-tokyo", "ip route del 10.2.0.0/24"], ["router-tokyo", "ip route add default via 172.16.1.1"], ["host-tokyo", "ping -c 3 10.2.0.10"]],
        after: "1 行に減っても大阪へ届きます。host の表に初めから入っている <code>default</code> と同じ書き方です。" },
    ],
    checks: branchPings,
    solution: {
      "router-hq": ["ip route add 10.1.0.0/24 via 172.16.1.2", "ip route add 10.2.0.0/24 via 172.16.2.2"],
      "router-tokyo": ["ip route add 10.0.0.0/24 via 172.16.1.1", "ip route add 10.2.0.0/24 via 172.16.1.1"],
      "router-osaka": ["ip route add 10.0.0.0/24 via 172.16.2.1", "ip route add 10.1.0.0/24 via 172.16.2.1"],
    },
  },
  {
    id: "day3", group: "基礎", title: "Day 3 VLAN",
    goal: "1 台のスイッチを VLAN 10（営業部）と VLAN 20（開発部）に分けます。",
    nodes: { switch: { kind: "switch", x: 500, y: 150 }, ...fourHosts(390) },
    links: [1, 2, 3, 4].map(n => [`switch:eth${n}`, `host${n}:eth1`]),
    setup: { host1: host("192.168.10.1"), host2: host("192.168.20.2"), host3: host("192.168.10.3"), host4: host("192.168.20.4") },
    concept: `<p>同じスイッチにつながる機器には、宛先を探す放送（ARP など）が全員に届きます。VLAN は、1 台のスイッチを論理的に分けて、放送の届く範囲と通信できる相手を区切る技術です。</p><p>host1・host3 が営業部（192.168.10.0/24）、host2・host4 が開発部（192.168.20.0/24）です。</p>`,
    steps: [
      { title: "分ける前の、問い合わせが届く範囲を見る", body: "営業部の host1 から、同じ営業部の host3 へ ping を送ります。図で、ARP が誰に届くかを見てください。", commands: [["host1", "ping -c 2 192.168.10.3"]],
        after: "ping は通りました。ただし、host3 を探す ARP は、関係のない開発部の host2 と host4 にも届いています。4 台は、まだ 1 つの範囲にいます。" },
      { title: "開発部の番号を名乗ってみる", body: "IP アドレスの番号は、部署ごとに分けてあります。それで区切れているかを、host1 に開発部の番号を足して試します。",
        commands: [["host1", "ip addr add 192.168.20.100/24 dev eth1"], ["host1", "ping -c 2 192.168.20.2"]],
        after: "開発部の host2 から返事が来ました。番号は自分で名乗れるので、番号を分けただけでは部署を区切れません。スイッチの側で分ける必要があります。" },
      { title: "スイッチの今の構成を見る", body: "スイッチの 4 つの口が、どうまとめられているかを見ます。", commands: [["switch", "bridge link show"]],
        after: "どの口にも <code>master br0</code> とあります。4 つとも同じブリッジ br0 に入っているので、問い合わせが全員に届きます。" },
      { title: "VLAN ごとにブリッジを分ける", body: "4 つの口を br0 から外し、VLAN 10 用の br-vlan10 と VLAN 20 用の br-vlan20 を作って入れ直します。host1 と host3 がつながる eth1・eth3 が VLAN 10、host2 と host4 がつながる eth2・eth4 が VLAN 20 です。",
        commands: splitVlans.map(command => ["switch", command]) },
      { title: "同じ ping で、分かれたことを確かめる", body: "手順 1 と手順 2 で送った ping を、もう一度送ります。",
        commands: [["host1", "ping -c 2 192.168.10.3"], ["host1", "ping -c 2 -W 1 192.168.20.2"]],
        after: "host3 へは通り、ARP も host3 にだけ届きます。host2 へは通りません。host1 は開発部の番号を名乗ったままですが、問い合わせが host2 に届かないので、通信できなくなりました。" },
    ],
    checks: [
      ping("host1 から同じ VLAN の host3 へ届く", "host1", "192.168.10.3"),
      ping("host2 から同じ VLAN の host4 へ届く", "host2", "192.168.20.4"),
      { label: "host1 が開発部の IP を名乗っても host2 へ届かない", node: "host1", blocked: true,
        command: "ip addr add 192.168.20.99/24 dev eth1; ping -c 1 -W 2 -I 192.168.20.99 192.168.20.2; code=$?; ip addr del 192.168.20.99/24 dev eth1; exit $code" },
    ],
    solution: { switch: splitVlans },
  },
  {
    id: "day4", group: "応用", title: "Day 4 OSPF 入門",
    goal: "ルーターどうしに経路を教え合わせ、線が切れたら自動で迂回させます。",
    nodes: branches, links: [...branchLinks, ["router-tokyo:eth3", "router-osaka:eth3"]],
    setup: {
      ...branchHosts, "router-hq": branchRouters["router-hq"],
      "router-tokyo": [...branchRouters["router-tokyo"], "ip addr add 172.16.3.1/24 dev eth3"],
      "router-osaka": [...branchRouters["router-osaka"], "ip addr add 172.16.3.2/24 dev eth3"],
      "*": [enter, "for r in hq tokyo osaka; do enter router-$r ospf-start & done; wait"],
    },
    concept: `<p>OSPF を使うルーターは、隣（ネイバー）とあいさつ（Hello）を交わし、自分のつながりを教え合って、全員が同じ地図を持ちます。線が切れると地図を作り直し、別の道へ切り替えます。</p><p>設定には、ルーター用ソフト FRR の <code>vtysh</code> を使います。待ち時間を短くするため、Hello は 1 秒ごとにしてあります（標準は 10 秒）。</p>`,
    steps: [
      { title: "router-hq で OSPF を設定する", body: "3 台の表には、直接つながっているネットワークしかありません。今日は経路を書き足さず、OSPF に任せます。router-hq で <code>vtysh</code> に入り、名乗る番号と、参加させる 3 つのネットワークを設定します。",
        commands: [["router-hq", "vtysh"], ["router-hq", "configure terminal"], ["router-hq", "router ospf"], ["router-hq", "ospf router-id 1.1.1.1"], ["router-hq", "network 10.0.0.0/24 area 0"], ["router-hq", "network 172.16.1.0/24 area 0"], ["router-hq", "network 172.16.2.0/24 area 0"], ["router-hq", "end"], ["router-hq", "exit"]],
        after: "<code>network</code> に書いたのは、遠くの宛先ではなく、router-hq につながっているネットワークです。これで隣に教える準備ができましたが、話し相手はまだいません。" },
      { title: "東京と大阪も設定する（自分で）", body: "同じ設定を、残りの 2 台に入れてください。名乗る番号（router-id）は、東京が 2.2.2.2、大阪が 3.3.3.3 です。<code>network</code> には、それぞれのルーターにつながっている 3 つのネットワークを書きます。どの 3 つかは、図の IP アドレスから読み取れます。", commands: [] },
      { title: "隣と、増えた経路を見る", body: "話し相手が見つかったかを見てから、表がどう変わったかを見ます。",
        commands: [["router-hq", `vtysh -c "show ip ospf neighbor"`], ["router-hq", "ip route"]],
        after: "2.2.2.2（東京）と 3.3.3.3（大阪）の State が <code>Full</code> なら、情報の交換まで済んでいます。表には <code>proto ospf</code> の付いた行が増えました。東京の 10.1.0.0/24 も大阪の 10.2.0.0/24 も、Day 2 では手で書いた行です。" },
      { title: "線を切り、道が変わるのを見る", body: "東京から大阪への道筋を見てから、2 拠点を直接つなぐ線を切り、もう一度道筋を見ます。",
        commands: [["host-tokyo", "traceroute -n 10.2.0.10"], ["router-tokyo", "ip link set eth3 down"], ["host-tokyo", "traceroute -n 10.2.0.10"]],
        after: "切る前は 172.16.3.2（大阪）へ直接進み、切った後は 172.16.1.1（本社）を回っています。切れたことをルーターどうしが伝え合い、表を作り直しました。手で書いた表なら、人が直すまで止まったままです。" },
      { title: "線を戻す", body: "線をつなぎ直し、数秒待ってから道筋を見ます。", commands: [["router-tokyo", "ip link set eth3 up"], ["host-tokyo", "traceroute -n 10.2.0.10"]],
        after: "本社を通らない、近い道に戻ります。まだ本社を通っていたら、少し待ってからもう一度実行してください。" },
    ],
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
    id: "day5", group: "応用", title: "Day 5 NAT",
    goal: "社内のアドレスをルーターの外側のアドレスに書き換えて、外部サーバーと通信します。",
    nodes: natNodes, links: natLinks, setup: { ...natHosts, "router-gw": natRouter },
    concept: `<p>192.168.x.x のような社内用のアドレスは、インターネットでは返事の宛先に使えません。NAT は、送信元を外で通じるアドレスに書き換え、返事が来たら元に戻します。</p>`,
    steps: [
      { title: "NAT なしで送り、返事が戻らない理由を見る", body: "社内の host-internal から、外の server-external へ ping を送ります。続けて、server-external の表を開きます。",
        commands: [["host-internal", "ping -c 3 -W 1 203.0.113.10"], ["server-external", "ip route"]],
        after: "途中からの知らせがなく、<code>100% packet loss</code> だけが出ました。Day 1 で返事が消えたときと同じ形です。ping は server-external に届いていますが、表に 192.168.1.0/24 の行がないので、返事を出せません。他人のサーバーに経路は書けないので、送る側を変えます。" },
      { title: "router-gw に NAT を設定する", body: "「外側の eth2 から出る通信は、送信元を eth2 の番号に書き換える」という設定を入れます。", commands: [["router-gw", masquerade("eth2")], ["router-gw", "nft list ruleset"]],
        after: "<code>oifname \"eth2\"</code> が「eth2 から出るとき」、<code>ip saddr 192.168.1.0/24</code> が「送信元が社内なら」、<code>masquerade</code> が「出口の番号に書き換える」です。" },
      { title: "サーバーに届く送信元を見る", body: "server-external で tcpdump を始めてから、host-internal で同じ ping を送ります。見終わったら、tcpdump は Ctrl+C で止めます。",
        commands: [["server-external", "tcpdump -n -i eth1 icmp"], ["host-internal", "ping -c 3 203.0.113.10"]],
        after: "今度は返事が戻りました。server-external の tcpdump では、送信元が 192.168.1.10 ではなく 203.0.113.1 になっています。返事は router-gw に届き、そこで宛先が 192.168.1.10 に戻されています。" },
      { title: "発展：外から中へ通す", body: "ここまでの NAT が扱うのは、社内から始めた通信だけです。外から始まる通信は、router-gw に届いても、社内の誰に渡すかがわかりません。そこで「203.0.113.1 の 8080 番に来たら、host-internal の 80 番へ」と行き先を決めておきます。これをポートフォワーディングと呼びます。",
        commands: [["host-internal", "web-start 80"], ["router-gw", "nft add chain ip nat prerouting '{ type nat hook prerouting priority -100; }'"], ["router-gw", "nft add rule ip nat prerouting iifname eth2 tcp dport 8080 dnat to 192.168.1.10:80"], ["server-external", "nc -w 2 203.0.113.1 8080"]],
        after: "<code>Hello from host-internal</code> と返ってきました。server-external が指定したのは 203.0.113.1 だけで、社内の番号は知らないままです。" },
    ],
    checks: [
      ping("host-internal から外部サーバーへ届く", "host-internal", "203.0.113.10"),
      { label: "外部サーバーには 203.0.113.1 からの通信に見える", node: "*", command: "(sleep 1; ip netns exec host-internal ping -c 2 -W 1 203.0.113.10 >/dev/null) & timeout 4 ip netns exec server-external tcpdump -n -c 1 -i eth1 'icmp[icmptype] == icmp-echo and src host 203.0.113.1'" },
    ],
    solution: { "router-gw": [masquerade("eth2")] },
  },
  {
    id: "day6", group: "応用", title: "Day 6 DHCP と DNS",
    goal: "ルーターから IP アドレスを自動で配り、名前で通信できるようにします。",
    nodes: { "router-gw": { kind: "router", x: 500, y: 70 }, switch: { kind: "switch", x: 500, y: 240 }, "host-pc1": { kind: "host", x: 190, y: 430 }, "host-pc2": { kind: "host", x: 500, y: 430 }, "host-pc3": { kind: "host", x: 810, y: 430 } },
    links: [["router-gw:eth1", "switch:eth1"], ["switch:eth2", "host-pc1:eth1"], ["switch:eth3", "host-pc2:eth1"], ["switch:eth4", "host-pc3:eth1"]],
    setup: { "router-gw": ["ip addr add 192.168.1.1/24 dev eth1"], "host-pc3": host("192.168.1.50", "192.168.1.1") },
    concept: `<p>DHCP は IP アドレスを自動で配る仕組みです。Discover（誰かください）、Offer（これはどう）、Request（それをください）、ACK（どうぞ）の 4 回のやり取りで決まります。DNS は、名前から IP アドレスを引く仕組みです。</p><p>両方を <code>dnsmasq</code> というソフトで動かします。host-pc3 だけは手動で 192.168.1.50 を付けてあります。</p>`,
    steps: [
      { title: "router-gw に、配る内容を書いて起動する", body: "貸し出す番号の範囲と、覚えさせる名前を設定ファイルに書き、dnsmasq を起動します。", commands: [["router-gw", dnsmasqConfig], ["router-gw", "dnsmasq"]],
        after: "192.168.1.100 から 200 までを 24 時間ずつ貸し出し、gateway.lab と server.lab の 2 つの名前を登録しました。dnsmasq は、うまく起動すると何も表示しません。" },
      { title: "host-pc1 と host-pc2 で、番号をもらう", body: "番号のない host-pc1 から頼みます。図で 4 回のやり取りを見てください。host-pc2 でも同じようにします。", commands: [["host-pc1", "udhcpc -i eth1 -q"], ["host-pc1", "ip addr show eth1"], ["host-pc2", "udhcpc -i eth1 -q"]],
        after: "<code>lease of ...</code> の後ろが、借りた番号です。<code>ip addr</code> でも eth1 に付いています。途中で router-gw が出す ARP は、貸す番号を誰も使っていないことの確認なので、応答がないのが正常です。" },
      { title: "貸し出しの記録を見る", body: "router-gw が、誰にどの番号を貸したかを見ます。", commands: [["router-gw", "cat /var/lib/misc/dnsmasq.leases"]],
        after: "左から、期限、MAC アドレス、貸した番号です。番号を持たない相手とのやり取りなので、MAC アドレスで見分けています。" },
      { title: "名前で通信する", body: "番号と一緒に受け取った DNS サーバーを確かめ、server.lab という名前で host-pc3 に ping を送ります。", commands: [["host-pc1", "cat /etc/resolv.conf"], ["host-pc1", "nslookup server.lab"], ["host-pc1", "ping -c 3 server.lab"]],
        after: "<code>nameserver 192.168.1.1</code> は、手で書いたものではなく DHCP で受け取ったものです。その相手に server.lab を問い合わせ、返ってきた 192.168.1.50 へ ping を送っています。" },
      { title: "発展：名前を増やす", body: "router-gw の設定に 1 行足して起動し直すと、どの PC からも新しい名前を引けます。このラボはインターネットにつながっていないため、google.com などの外部の名前は引けません。",
        commands: [["router-gw", "echo 'host-record=printer.lab,192.168.1.200' >> /etc/dnsmasq.conf"], ["router-gw", "killall dnsmasq; sleep 1; dnsmasq"], ["host-pc1", "nslookup printer.lab"]] },
    ],
    checks: [
      { label: "host-pc1 が 192.168.1.100〜200 をもらった", node: "host-pc1", command: "ip -4 addr show eth1 | grep -Eq 'inet 192\\.168\\.1\\.(1[0-9][0-9]|200)/'" },
      { label: "host-pc2 が 192.168.1.100〜200 をもらった", node: "host-pc2", command: "ip -4 addr show eth1 | grep -Eq 'inet 192\\.168\\.1\\.(1[0-9][0-9]|200)/'" },
      ping("host-pc1 から server.lab という名前で届く", "host-pc1", "server.lab"),
    ],
    solution: { "router-gw": [dnsmasqConfig, "dnsmasq"], "host-pc1": ["udhcpc -i eth1 -q"], "host-pc2": ["udhcpc -i eth1 -q"] },
  },
  {
    id: "day7", group: "応用", title: "Day 7 ファイアウォール",
    goal: "内部・DMZ・外部の 3 つに分け、必要な通信だけを通します。",
    nodes: fwNodes, links: fwLinks, setup: { ...fwBase, "host-dmz": [...fwBase["host-dmz"], "web-start 80", "web-start 22"] },
    concept: `<p>ファイアウォールは、通信を調べて通すか止めるかを決めます。全部止めてから必要なものだけを許すのが安全な作り方です。</p>
<table><tr><th>向き</th><th>方針</th></tr><tr><td>内部から外部・DMZ</td><td>すべて許可</td></tr><tr><td>外部から DMZ</td><td>TCP 80 番だけ許可</td></tr><tr><td>それ以外</td><td>拒否</td></tr></table>
<p>host-dmz では、80 番と 22 番で教材用のサーバーが動いています。</p>`,
    steps: [
      { title: "何も止めていないと、どこまで届くかを見る", body: "外部の host-external から、社内の host-internal と、DMZ の 22 番へ通信します。", commands: [["host-external", "ping -c 2 192.168.1.10"], ["host-external", "nc -w 2 172.16.0.10 22"]],
        after: "社内の host-internal から返事が来ました。DMZ の 22 番も <code>Hello from host-dmz</code> と答えています。どちらも、外部には見せたくない通信です。" },
      { title: "方針をルールにして入れる", body: "上の方針の表を、そのままルールにして router-fw に入れます。eth1 が内部、eth2 が DMZ、eth3 が外部です。",
        commands: [["router-fw", firewall(80)], ["router-fw", "nft list ruleset"]],
        after: "<code>policy drop</code> が「どれにも当てはまらなければ捨てる」、<code>ct state established,related accept</code> が「許可した通信への返事は通す」です。残りの 3 行が、方針の表の「許可」に当たります。" },
      { title: "通るものと止まるものを比べる", body: "4 つの通信を順に試します。実行する前に、通るか止まるかを予想してください。",
        commands: [["host-internal", "ping -c 2 203.0.113.10"], ["host-external", "nc -w 2 172.16.0.10 80"], ["host-external", "nc -w 2 172.16.0.10 22"], ["host-external", "ping -c 2 -W 1 192.168.1.10"]],
        after: "通ったのは、内部から外部への ping と、外部から DMZ の 80 番です。外部から DMZ の 22 番と、外部から内部への ping は、router-fw で捨てられました。捨てたことは送り主に知らせないので、端末には何も返ってきません。図の × 印で場所がわかります。" },
      { title: "発展：DMZ への ping だけを許す", body: "外部から、サーバーが動いているかを ping で確かめられるようにします。通すものが増えたので、ルールを 1 行足します。", commands: [["router-fw", "nft add rule ip filter forward iifname eth3 oifname eth2 icmp type echo-request accept"], ["host-external", "ping -c 2 172.16.0.10"]],
        after: "DMZ への ping が通るようになりました。足したのは外部から DMZ への ping だけなので、外部から内部への ping は止まったままです。" },
    ],
    checks: fwChecks,
    solution: { "router-fw": [firewall(80)] },
  },
  {
    id: "day8", group: "応用", title: "Day 8 VLAN 間ルーティング",
    goal: "1 本の線に 2 つの VLAN を通し、ルーターで部署の間をつなぎます。",
    nodes: { "router-gw": { kind: "router", x: 500, y: 70 }, switch: { kind: "switch", x: 500, y: 240 }, ...fourHosts(430) },
    links: [...[1, 2, 3, 4].map(n => [`switch:eth${n}`, `host${n}:eth1`]), ["switch:eth5", "router-gw:eth1"]],
    setup: { host1: host("192.168.10.11", "192.168.10.1"), host2: host("192.168.20.12", "192.168.20.1"), host3: host("192.168.10.13", "192.168.10.1"), host4: host("192.168.20.14", "192.168.20.1") },
    concept: `<p>違う VLAN の間は、ルーターを通して通信します。スイッチとルーターの間は 1 本の線で済ませ、フレームに「VLAN 10」「VLAN 20」の札（802.1Q タグ）を付けて区別します。この線をトランクと呼びます。</p>`,
    steps: [
      { title: "スイッチを VLAN に分ける", body: "Day 3 と同じ手順で、営業部の VLAN 10 と開発部の VLAN 20 に分けます。この時点では、部署をまたぐ通信はできません。", commands: splitVlans.map(command => ["switch", command]) },
      { title: "スイッチの eth5 を、札で使い分ける", body: "router-gw へ向かう口は eth5 の 1 つだけです。その上に、札 10 用の eth5.10 と札 20 用の eth5.20 を作り、それぞれの VLAN のブリッジに入れます。",
        commands: ["ip link set eth5 nomaster", "ip link add link eth5 name eth5.10 type vlan id 10", "ip link add link eth5 name eth5.20 type vlan id 20", "ip link set eth5.10 master br-vlan10 up", "ip link set eth5.20 master br-vlan20 up"].map(c => ["switch", c]) },
      { title: "router-gw にも、同じ札の出入口を作る", body: "線の反対側の eth1 にも、同じ札の出入口を作ります。付ける番号は、各部署の host に窓口として設定してある 192.168.10.1 と 192.168.20.1 です。",
        commands: ["ip link add link eth1 name eth1.10 type vlan id 10", "ip link add link eth1 name eth1.20 type vlan id 20", "ip link set eth1.10 up", "ip link set eth1.20 up", "ip addr add 192.168.10.1/24 dev eth1.10", "ip addr add 192.168.20.1/24 dev eth1.20", "ip route"].map(c => ["router-gw", c]),
        after: "router-gw は、1 本の線で 2 つのネットワークに直接つながりました。どちらも自動で表に載るので、経路を書き足す必要はありません。" },
      { title: "部署をまたいで送り、札が変わるのを見る", body: "router-gw で tcpdump を始めてから、営業部の host1 から開発部の host2 へ ping を送ります。tcpdump は、4 個読むと自動で止まります。", commands: [["router-gw", "tcpdump -n -e -c 4 -i eth1 icmp"], ["host1", "ping -c 2 192.168.20.12"], ["host1", "traceroute -n 192.168.20.12"]],
        after: "tcpdump の 1 行目は <code>vlan 10</code>、2 行目は <code>vlan 20</code> です。同じ ping が、札 10 で上り、札 20 で下りています。3 行目と 4 行目は返事なので、順番が逆になります。traceroute の 1 行目には、192.168.10.1（router-gw）が出ます。" },
      { title: "発展：開発部から営業部への新しい通信だけを止める", body: "部署の間が全部つながったので、今度は絞ります。通信は必ず router-gw を通るので、Day 7 のファイアウォールで選べます。",
        commands: [["router-gw", "nft add table ip filter"], ["router-gw", "nft add chain ip filter forward '{ type filter hook forward priority 0; }'"], ["router-gw", "nft add rule ip filter forward ip saddr 192.168.20.0/24 ip daddr 192.168.10.0/24 ct state new drop"], ["host2", "ping -c 2 -W 1 192.168.10.11"], ["host1", "ping -c 2 192.168.20.12"]],
        after: "開発部の host2 から始めた ping は届かず、営業部の host1 から始めた ping は通ります。host2 からの返事は「新しい通信」ではないので、止まりません。" },
    ],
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
    id: "day9", group: "応用", title: "Day 9 VPN（WireGuard）",
    goal: "インターネットの上に暗号化したトンネルを作り、2 つの拠点をつなぎます。",
    nodes: { "host-site-a": { kind: "host", x: 90, y: 380 }, "router-site-a": { kind: "router", x: 270, y: 210 }, "router-internet": { kind: "router", x: 500, y: 100 }, "router-site-b": { kind: "router", x: 730, y: 210 }, "host-site-b": { kind: "host", x: 910, y: 380 } },
    links: [["host-site-a:eth1", "router-site-a:eth1"], ["router-site-a:eth2", "router-internet:eth1"], ["router-internet:eth2", "router-site-b:eth1"], ["router-site-b:eth2", "host-site-b:eth1"]],
    setup: {
      "host-site-a": host("10.1.0.10", "10.1.0.1"), "host-site-b": host("10.2.0.10", "10.2.0.1"),
      "router-internet": ["ip addr add 203.0.113.254/24 dev eth1", "ip addr add 198.51.100.254/24 dev eth2"],
      "router-site-a": ["ip addr add 10.1.0.1/24 dev eth1", "ip addr add 203.0.113.1/24 dev eth2", "ip route add 198.51.100.0/24 via 203.0.113.254", "mkdir -p /etc/wireguard"],
      "router-site-b": ["ip addr add 198.51.100.1/24 dev eth1", "ip addr add 10.2.0.1/24 dev eth2", "ip route add 203.0.113.0/24 via 198.51.100.254", "mkdir -p /etc/wireguard"],
    },
    concept: `<p>拠点の中のアドレス（10.1.0.0/24 と 10.2.0.0/24）は、インターネットを通れません。VPN は、元の通信を丸ごと暗号化し、外で通じるアドレスの荷物に包んで運びます。</p><p>WireGuard では、拠点ごとに秘密鍵と公開鍵を作り、公開鍵だけを相手に渡します。</p>`,
    steps: [
      { title: "トンネルなしで送り、止まる場所を見る", body: "拠点 A の host-site-a から、拠点 B の host-site-b（10.2.0.10）へ ping を送ります。", commands: [["host-site-a", "ping -c 2 10.2.0.10"]],
        after: "10.1.0.1（router-site-a）が、行き方を知らないと知らせてきました。経路を書いて router-internet に渡しても、インターネット側は 10.2.0.0/24 を知らないので、その先へは進めません。そこで、トンネルを作ります。" },
      { title: "両方の拠点で鍵を作る", body: "トンネルの両端になる 2 台で、秘密鍵を作り、そこから公開鍵を取り出します。",
        commands: ["a", "b"].flatMap(site => [[`router-site-${site}`, "(umask 077; wg genkey > /etc/wireguard/private)"], [`router-site-${site}`, "wg pubkey < /etc/wireguard/private"]]),
        after: "表示された文字列が公開鍵です。相手に渡すのはこれだけで、秘密鍵はファイルに置いたまま外に出しません。" },
      { title: "拠点 A に、トンネルの入口を作る", body: "1 行目の「拠点Bの公開鍵」を、手順 2 で router-site-b に出た文字列に置き換えてから実行します。続けて、トンネルの入口 wg0 を作ります。",
        commands: ["PEER=拠点Bの公開鍵", "ip link add wg0 type wireguard", "ip addr add 10.10.10.1/24 dev wg0", "wg set wg0 listen-port 51820 private-key /etc/wireguard/private", "wg set wg0 peer $PEER allowed-ips 10.2.0.0/24,10.10.10.2/32 endpoint 198.51.100.1:51820", "ip link set wg0 up", "ip route add 10.2.0.0/24 via 10.10.10.2"].map(c => ["router-site-a", c]),
        after: "<code>endpoint</code> が荷物の外側に書く届け先、<code>allowed-ips</code> がこの相手とやり取りする番号の範囲です。最後の行で、拠点 B 宛てをトンネルの向こうの 10.10.10.2 に渡すようにしました。相手がまだ設定されていないので、通信はできません。" },
      { title: "拠点 B にも、反対側の入口を作る（自分で）", body: "手順 3 と同じコマンドを、向きを入れ替えて router-site-b で実行してください。PEER は拠点 A の公開鍵、wg0 の番号は 10.10.10.2/24、allowed-ips は 10.1.0.0/24,10.10.10.1/32、endpoint は 203.0.113.1:51820 です。経路は、10.1.0.0/24 宛てを 10.10.10.1 に渡します。", commands: [] },
      { title: "届くことと、途中で中身が見えないことを確かめる", body: "途中の router-internet で tcpdump を始めてから、手順 1 と同じ ping を送ります。見終わったら、tcpdump は Ctrl+C で止めます。",
        commands: [["router-internet", "tcpdump -n -i eth1"], ["host-site-a", "ping -c 3 10.2.0.10"], ["router-site-a", "wg show"], ["host-site-a", "traceroute -n 10.2.0.10"]],
        after: "ping に返事が戻りました。一方、router-internet の tcpdump では、同じ通信が 203.0.113.1 と 198.51.100.1 の間の <code>UDP</code> としか出ません（ARP の行が混ざることもあります）。10.1.0.10 も 10.2.0.10 も出てきません。traceroute にも router-internet は現れず、拠点どうしが直接つながっているように見えます。" },
    ],
    checks: [
      ping("拠点 A から拠点 B へ届く", "host-site-a", "10.2.0.10"), ping("拠点 B から拠点 A へ届く", "host-site-b", "10.1.0.10"),
      { label: "途中の経路にインターネットのルーターが出てこない", node: "host-site-a", command: "traceroute -n -q 1 -w 1 -m 5 10.2.0.10 | grep -q '^ 2  10.10.10.2 '" },
    ],
    solution: {
      "*": [wireguardKeys],
      "router-site-a": wireguard("10.10.10.1", "198.51.100.1", "10.2.0.0/24", "10.10.10.2"),
      "router-site-b": wireguard("10.10.10.2", "203.0.113.1", "10.1.0.0/24", "10.10.10.1"),
    },
    solutionNote: "「機器の外側」の処理は、鍵を作って相手に渡す作業を自動にしたものです。手で行うときは、手順のとおり公開鍵を貼り付けます。",
  },
  {
    id: "scenario1", group: "Day 10 障害の切り分け", title: "シナリオ 1 初級",
    goal: "host1 から host2 へ ping が通りません。原因を見つけて直してください。",
    nodes: { host1: { kind: "host", x: 160, y: 260 }, router: { kind: "router", x: 500, y: 260 }, host2: { kind: "host", x: 840, y: 260 } },
    links: [["host1:eth1", "router:eth1"], ["router:eth2", "host2:eth1"]],
    setup: {
      host1: host("192.168.10.10", "192.168.10.1"), host2: host("192.168.2.10", "192.168.2.1"),
      router: ["ip addr add 192.168.1.1/24 dev eth1", "ip addr add 192.168.2.1/24 dev eth2"],
    },
    concept: `<p>近いところから順に確かめます。自分のアドレス、隣のルーター、その先の順です。</p>`,
    steps: [
      { title: "症状を確かめる", body: "失敗の知らせが、どの機器から来ているかを見ます。", commands: [["host1", "ping -c 3 -W 2 192.168.2.10"]] },
      { title: "host1 と router のアドレスを比べる", body: "同じ線の両端は、同じネットワークのはずです。", commands: [["host1", "ip addr show eth1"], ["router", "ip addr show eth1"]] },
    ],
    checks: [ping("host1 から host2 へ届く", "host1", "192.168.2.10")],
    solution: { host1: ["ip addr del 192.168.10.10/24 dev eth1", "ip addr add 192.168.1.10/24 dev eth1", "ip route replace default via 192.168.1.1"] },
    solutionNote: "host1 のアドレスが 192.168.10.10/24 で、router の 192.168.1.1/24 と違うネットワークでした。ルーターを探す ARP に、誰も応答しません。",
  },
  {
    id: "scenario2", group: "Day 10 障害の切り分け", title: "シナリオ 2 中級",
    goal: "host1 から host2 へ ping が通りません。router1 から host2 へは通ります。",
    nodes: line, links: lineLinks,
    setup: {
      ...lineHosts,
      router1: ["ip addr add 192.168.1.1/24 dev eth1", "ip addr add 10.0.0.1/24 dev eth2", "ip route add 192.168.2.0/24 via 10.0.0.2"],
      router2: ["ip addr add 10.0.0.2/24 dev eth1", "ip addr add 192.168.2.1/24 dev eth2"],
    },
    concept: `<p>ping が通るには、行きと帰りの両方の道が要ります。</p>`,
    steps: [
      { title: "2 つの ping を比べる", body: "送り始める場所を変えて、どこまでが正常かを絞ります。", commands: [["host1", "ping -c 3 -W 2 192.168.2.10"], ["router1", "ping -c 3 192.168.2.10"]] },
      { title: "行きと帰りを分けて見る", body: "tcpdump を始めてから、host1 で ping します。行きと帰りの両方が見えるなら、その先で消えています。", commands: [["router2", "tcpdump -n -i eth2 icmp"], ["host1", "ping -c 3 -W 2 192.168.2.10"]] },
      { title: "router2 の経路を見る", body: "tcpdump を Ctrl+C で止めてから実行します。", commands: [["router2", "ip route"]] },
    ],
    checks: [ping("host1 から host2 へ届く", "host1", "192.168.2.10")],
    solution: { router2: ["ip route add 192.168.1.0/24 via 10.0.0.1"] },
    solutionNote: "router2 に、192.168.1.0/24 への戻りの経路がありませんでした。",
  },
  {
    id: "scenario3", group: "Day 10 障害の切り分け", title: "シナリオ 3 中級",
    goal: "NAT を設定したはずなのに、host-internal から外部サーバーへ ping が通りません。",
    nodes: natNodes, links: natLinks, setup: { ...natHosts, "router-gw": [...natRouter, masquerade("eth1")] },
    concept: `<p>同じ通信でも、見る場所でアドレスが変わります。NAT の前後を見比べます。</p>`,
    steps: [
      { title: "症状を確かめる", body: "server-external に届いた通信の送信元を見ます。tcpdump は Ctrl+C で止めます。", commands: [["server-external", "tcpdump -n -i eth1 icmp"], ["host-internal", "ping -c 3 -W 2 203.0.113.10"]] },
      { title: "NAT の設定を読む", body: "どのポートから出る通信を書き換える設定でしょうか。", commands: [["router-gw", "nft list ruleset"], ["router-gw", "ip addr"]] },
    ],
    checks: [ping("host-internal から外部サーバーへ届く", "host-internal", "203.0.113.10")],
    solution: { "router-gw": ["nft delete table ip nat", masquerade("eth2")] },
    solutionNote: "書き換えの対象が、内側の eth1 から出る通信になっていました。正しくは外側の eth2 です。",
  },
  {
    id: "scenario4", group: "Day 10 障害の切り分け", title: "シナリオ 4 上級",
    goal: "内部から外部へは通りますが、外部から DMZ の Web（80 番）が見えません。",
    nodes: fwNodes, links: fwLinks,
    setup: { ...fwBase, "host-dmz": [...fwBase["host-dmz"], "web-start 80", "web-start 22"], "router-fw": [...fwBase["router-fw"], firewall(8080)] },
    concept: `<p>サーバーが動いていない場合と、途中で捨てられている場合は、症状がよく似ています。どちらなのかを先に分けます。</p>`,
    steps: [
      { title: "内部と外部で比べる", body: "同じサーバーの同じポートへ、2 か所から接続します。片方だけ通れば、サーバーは動いています。", commands: [["host-internal", "nc -w 2 172.16.0.10 80"], ["host-external", "nc -w 2 172.16.0.10 80"]] },
      { title: "ルールを読む", body: "上から順に、外部（eth3）から DMZ（eth2）の 80 番宛てが当てはまる行を探します。", commands: [["router-fw", "nft list ruleset"]] },
    ],
    checks: fwChecks,
    solution: { "router-fw": ["nft delete table ip filter", firewall(80)] },
    solutionNote: "外部から DMZ への許可が、80 番ではなく 8080 番になっていました。",
  },
  {
    id: "scenario5", group: "Day 10 障害の切り分け", title: "シナリオ 5 上級",
    goal: "OSPF を設定したはずなのに、本社から東京へ ping が通りません。",
    nodes: branches, links: branchLinks,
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
    concept: `<p>OSPF は、ネイバーになれた相手とだけ経路を交換します。まず、誰とネイバーになれていないかを見ます。</p>`,
    steps: [
      { title: "ネイバーを見る", body: "本社の相手は、東京と大阪の 2 台のはずです。", commands: [["router-hq", `vtysh -c "show ip ospf neighbor"`]] },
      { title: "東京の設定を読む", body: "OSPF に参加させたネットワークと、実際に付いている IP アドレスを見比べます。", commands: [["router-tokyo", `vtysh -c "show running-config"`], ["router-tokyo", "ip addr"], ["router-tokyo", `vtysh -c "show ip ospf interface"`]] },
    ],
    checks: [
      { label: "router-hq のネイバーが 2 台とも Full", node: "router-hq", command: `for i in 1 2 3 4 5 6 7 8 9 10; do [ $(vtysh -c "show ip ospf neighbor" | grep -c Full) -ge 2 ] && exit 0; sleep 1; done; exit 1` },
      ...branchPings.map(settle),
    ],
    solution: { "router-tokyo": [`vtysh -c "configure terminal" -c "router ospf" -c "no network 172.16.10.0/24 area 0" -c "network 172.16.1.0/24 area 0"`] },
    solutionNote: "router-tokyo の設定が、172.16.1.0/24 ではなく 172.16.10.0/24 になっていました。本社側のポートで OSPF が動かず、ネイバーになれません。",
  },
  {
    id: "free", group: "自由に作る", title: "自由に配線する",
    goal: "ホスト・ルーター・スイッチを置き、線でつないで試します。",
    nodes: {}, links: [], editable: true,
    concept: `<p>置いた機器はどれも Linux です。ルーターは転送が有効で、スイッチは全ポートが同じブリッジに入った状態で始まります。IP アドレスは自分で付けます。</p>`,
    steps: [
      { title: "機器を置いてつなぐ", body: "図の上のボタンで機器を置きます。「線をつなぐ」を押して、機器を 2 つ順に選ぶとつながります。線を選ぶと抜けます。機器はドラッグで動かせます。", commands: [] },
      { title: "よく使うコマンド", body: `<table><tr><td>IP を付ける</td><td><code>ip addr add 192.168.1.1/24 dev eth1</code></td></tr><tr><td>経路を足す</td><td><code>ip route add default via 192.168.1.1</code></td></tr><tr><td>OSPF</td><td><code>ospf-start</code> の後に <code>vtysh</code></td></tr><tr><td>簡易サーバー</td><td><code>web-start 80</code></td></tr><tr><td>パケットを見る</td><td><code>tcpdump -n -i eth1</code></td></tr></table>`, commands: [] },
    ],
    checks: [], solution: {},
  },
];
