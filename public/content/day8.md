# Day 8 VLAN 間ルーティング

1 本の線に 2 つの VLAN を通し、ルーターで部署の間をつなぎます。

## Introduction：分けた部署の間で、必要な通信だけを通します

![スイッチの上に router-gw がつながり、下に営業部の host1 と host3、開発部の host2 と host4 がつながっている図](figure:day8-1)

Day 3 では、1 台のスイッチを営業部の VLAN 10 と開発部の VLAN 20 に分けました。部署をまたぐ通信は、まったくできなくなりました。

実際の会社では、営業部から開発部のサーバーを見たい、といった用事があります。分けたままで、必要な通信だけを通せるようにするのが今日の目標です。

そのために、スイッチの上に router-gw を足しました。

### 次へ

なぜルーターが要るのかは、Day 1 で見た host1 の動きから説明できます。

## Introduction：VLAN 間の通信はルーターが処理する

![host1 からスイッチを通って router-gw へ矢印が伸びている図](figure:day8-2)

| 部署 | ネットワーク | 窓口（router-gw の番号） |
| --- | --- | --- |
| 営業部 VLAN 10 | 192.168.10.0/24 | 192.168.10.1 |
| 開発部 VLAN 20 | 192.168.20.0/24 | 192.168.20.1 |

host1（192.168.10.11）から見ると、host2（192.168.20.12）は別のネットワークにいます。Day 1 と同じく、窓口のルーターに渡します。host1 には、窓口は 192.168.10.1 だと設定してあります。

router-gw が両方のネットワークに口を持っていれば、営業部から受け取って開発部へ渡せます。つまり router-gw には、VLAN 10 用と VLAN 20 用の 2 つの口が要ります。

### 次へ

ところが、スイッチと router-gw をつなぐ線は 1 本しかありません。

## Introduction：802.1Q タグとトランク

![スイッチと router-gw の間の線に、両方の VLAN が通る図](figure:day8-3)

- `VLAN 10`：札
- `host1 から host2 へのデータ`：中身はそのまま

部署ごとに線を引くと、VLAN が増えるたびに線と口が足りなくなります。そこで 1 本の線を共用し、流すデータに「VLAN 10」「VLAN 20」という札を付けます。受け取った側は、札を見てどちらの部署のものかを見分けます。

この札を **802.1Q タグ**、札付きで複数の VLAN を通す線を**トランク**と呼びます。

設定では、1 つの口の上に、札ごとの出入口を作ります。router-gw の eth1 なら、eth1.10 が札 10 用、eth1.20 が札 20 用です。反対側のスイッチの eth5 にも、同じように作ります。

### 次へ

これで router-gw は、1 本の線で 2 つのネットワークに口を持てます。host1 から host2 までを追ってみます。

## Introduction：札が付け替わる流れ

![host1 からスイッチへ上がり、router-gw で折り返して host2 へ下りる図](figure:day8-4)

| 区間 | 札 |
| --- | --- |
| host1 から switch | なし（スイッチの口で VLAN 10 と決まっている） |
| **switch から router-gw** | VLAN 10 |
| **router-gw から switch** | VLAN 20 |
| switch から host2 | なし |

router-gw は、札 10 で受け取ったデータの宛先を見て、テーブルを引きます。192.168.20.0/24 には eth1.20 で直接つながっているので、札 20 を付けて送り返します。

host1 と host2 は、札のことを知りません。札が付くのは、スイッチとルーターの間だけです。

### 確認：営業部の host1 から、同じ営業部の host3 へ送るときも、router-gw を通るでしょうか。

- [ ] 通る
  host3 は host1 と同じネットワークです。窓口に渡す必要はありません。
- [x] 通らない
  同じネットワークの相手には直接渡すので、スイッチの中だけで届きます。

### 次へ

設定する場所は、スイッチと router-gw の 2 か所です。

## Introduction：実習について

| 順番 | すること | Day |
| --- | --- | --- |
| 1 | スイッチを 2 つの VLAN に分ける | Day 3 と同じ |
| 2 | スイッチの eth5 に、札ごとの出入口を作る | 今日 |
| 3 | router-gw の eth1 に、札ごとの出入口と番号を作る | 今日 |
| 4 | host1 から host2 へ送り、札が変わるのを見る | 今日 |
| 5 | 開発部から営業部への通信だけを止める（発展） | Day 7 と同じ |

部署の間の通信がすべてルーターを通るので、ルーターで通信を選べます。最後に Day 7 のファイアウォールを足すと、「必要な分だけ」が完成します。

## 要点

違う VLAN の間は、ルーターを通して通信します。スイッチとルーターの間は 1 本の線で済ませ、フレームに「VLAN 10」「VLAN 20」の札（802.1Q タグ）を付けて区別します。この線をトランクと呼びます。

## 手順：スイッチを VLAN に分ける

Day 3 と同じ手順で、営業部の VLAN 10 と開発部の VLAN 20 に分けます。この時点では、部署をまたぐ通信はできません。

```switch
for port in eth1 eth2 eth3 eth4; do ip link set $port nomaster; done
ip link add br-vlan10 type bridge
ip link add br-vlan20 type bridge
ip link set br-vlan10 up
ip link set br-vlan20 up
ip link set eth1 master br-vlan10
ip link set eth3 master br-vlan10
ip link set eth2 master br-vlan20
ip link set eth4 master br-vlan20
```

## 手順：スイッチの eth5 を、札で使い分ける

router-gw へ向かう口は eth5 の 1 つだけです。その上に、札 10 用の eth5.10 と札 20 用の eth5.20 を作り、それぞれの VLAN のブリッジに入れます。

```switch
ip link set eth5 nomaster
ip link add link eth5 name eth5.10 type vlan id 10
ip link add link eth5 name eth5.20 type vlan id 20
ip link set eth5.10 master br-vlan10 up
ip link set eth5.20 master br-vlan20 up
```

## 手順：router-gw にも、同じ札の出入口を作る

線の反対側の eth1 にも、同じ札の出入口を作ります。付ける番号は、各部署の host に窓口として設定してある 192.168.10.1 と 192.168.20.1 です。

```router-gw
ip link add link eth1 name eth1.10 type vlan id 10
ip link add link eth1 name eth1.20 type vlan id 20
ip link set eth1.10 up
ip link set eth1.20 up
ip addr add 192.168.10.1/24 dev eth1.10
ip addr add 192.168.20.1/24 dev eth1.20
ip route
```

### 結果の読み方

router-gw は、1 本の線で 2 つのネットワークに直接つながりました。どちらも自動でテーブルに載るので、経路を書き足す必要はありません。

## 手順：部署をまたいで送り、札が変わるのを見る

router-gw で tcpdump を始めてから、営業部の host1 から開発部の host2 へ ping を送ります。tcpdump は、4 個読むと自動で止まります。

```router-gw
tcpdump -n -e -c 4 -i eth1 icmp
```

```host1
ping -c 2 192.168.20.12
traceroute -n 192.168.20.12
```

### 結果の読み方

tcpdump の 1 行目は `vlan 10`、2 行目は `vlan 20` です。同じ ping が、札 10 で上り、札 20 で下りています。3 行目と 4 行目は返事なので、順番が逆になります。traceroute の 1 行目には、192.168.10.1（router-gw）が出ます。

## 手順：発展：開発部から営業部への新しい通信だけを止める

部署の間が全部つながったので、今度は絞ります。通信は必ず router-gw を通るので、Day 7 のファイアウォールで選べます。

```router-gw
nft add table ip filter
nft add chain ip filter forward '{ type filter hook forward priority 0; }'
nft add rule ip filter forward ip saddr 192.168.20.0/24 ip daddr 192.168.10.0/24 ct state new drop
```

```host2
ping -c 2 -W 1 192.168.10.11
```

```host1
ping -c 2 192.168.20.12
```

### 結果の読み方

開発部の host2 から始めた ping は届かず、営業部の host1 から始めた ping は通ります。host2 からの返事は「新しい通信」ではないので、止まりません。
