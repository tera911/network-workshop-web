# Day 6 DHCP と DNS

ルーターから IP アドレスを自動で配り、名前で通信できるようにします。

## Introduction：IP アドレスを自動で配ります

![router-gw とスイッチの下に PC が 3 台つながり、host-pc1 と host-pc2 には IP アドレスがない図](figure:day6-1)

Day 1 から、機器の IP アドレスは手で付けてきました。PC が 100 台あれば、重ならない番号を考えて 100 回設定することになります。

スマートフォンを Wi-Fi につなぐときは、番号を入力しません。誰かが自動で配っているからです。今日は、その配る役を router-gw に作ります。

host-pc1 と host-pc2 には、まだ番号がありません。host-pc3 だけは、手で 192.168.1.50 を付けてあります。

### 次へ

ここで困るのが、番号を持たない機器は、どうやって頼めばよいのかです。

## Introduction：DHCP のやり取り

![host-pc1 からスイッチを通って router-gw へ矢印が伸びている図](figure:day6-2)

> host-pc1：誰か、番号をください（Discover）
> router-gw：192.168.1.100 はどうですか（Offer）
> host-pc1：では、それをください（Request）
> router-gw：どうぞ（ACK）

host-pc1 は、誰が番号を配っているかも知りません。そこで、Day 3 の ARP と同じように、スイッチにつながる全員へ問い合わせます。答えるのは、配る役の router-gw だけです。

このやり取りの決まりが **DHCP** です。やり取りは 4 回あります。配る役が複数いる場合もあるので、提案を受けてから「それにします」と返事をします。

### 次へ

router-gw は、どの番号を渡すかをどうやって決めるのでしょうか。

## Introduction：貸し出す範囲と期限

表：192.168.1.0/24 の使い分け

| 番号 | 使いみち |
| --- | --- |
| 192.168.1.1 | router-gw（手で設定） |
| 192.168.1.50 | host-pc3（手で設定） |
| **192.168.1.100 から 200** | DHCP で貸し出す |

router-gw には、貸し出してよい番号の範囲を設定します。渡した番号と相手の MAC アドレスは記録しておき、次の人には別の番号を渡します。

番号には期限があり、実習では 24 時間です。帰ってしまった PC の番号も、期限が来れば別の PC に回せます。

### 確認：手で 192.168.1.50 を付けた host-pc3 があります。貸し出す範囲を 1 から 200 にすると、何が困るでしょうか。

- [ ] 範囲が広すぎて配れない
  広くても配れます。問題は、手で付けた番号まで範囲に入ることです。
- [x] 同じ番号が 2 台に付くおそれがある
  手で付けた番号は記録にないので、ほかの PC に貸してしまうおそれがあります。手で付ける番号と貸し出す番号は、範囲を分けておきます。

### 次へ

番号は自動で付くようになりました。ただ、通信するには相手の番号も知る必要があります。

## Introduction：DNS

![host-pc1 からスイッチを通って router-gw へ矢印が伸びている図](figure:day6-3)

> host-pc1：server.lab は何番ですか
> router-gw：192.168.1.50 です

Web ページを開くとき、IP アドレスは入力しません。名前を入れると、PC が裏で番号を問い合わせています。名前から番号を引く仕組みが **DNS** です。

番号がわかれば、あとは Day 1 と同じです。DNS は、通信を始める前に宛先を調べる役です。

問い合わせる相手（DNS サーバー）の番号は、DHCP が IP アドレスと一緒に配ります。外への窓口であるデフォルトゲートウェイも同じです。だから、つなぐだけで使えるようになります。

### 次へ

実習では、router-gw に両方の役を持たせます。

## Introduction：実習について

表：router-gw に書く設定の主な行

| 設定 | 意味 |
| --- | --- |
| dhcp-range | 貸し出す番号の範囲と期限 |
| dhcp-option=option:router | 一緒に伝える、外への窓口 |
| dhcp-option=option:dns-server | 一緒に伝える、DNS サーバー |
| host-record | 名前と番号の組 |

DHCP と DNS の両方を、`dnsmasq` という 1 つのソフトで動かします。

設定して起動したら、host-pc1 で `udhcpc` を実行して番号をもらいます。図で 4 回のやり取りを見てから、server.lab という名前で host-pc3 に ping を送ります。

## 要点

DHCP は IP アドレスを自動で配る仕組みです。Discover（誰かください）、Offer（これはどう）、Request（それをください）、ACK（どうぞ）の 4 回のやり取りで決まります。DNS は、名前から IP アドレスを引く仕組みです。

両方を `dnsmasq` というソフトで動かします。host-pc3 だけは手動で 192.168.1.50 を付けてあります。

## 手順：router-gw に、配る内容を書いて起動する

貸し出す番号の範囲と、覚えさせる名前を設定ファイルに書き、dnsmasq を起動します。

※ Linux をルーターとして使っているので、書き方が複雑です。専用のルーター機器なら、もっとわかりやすく設定できます。ここでは `cat` から `EOF` までが 1 つのコマンドで、押すとまとめて入力されます。

```router-gw
cat > /etc/dnsmasq.conf <<'EOF'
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
EOF
dnsmasq
```

### 結果の読み方

192.168.1.100 から 200 までを 24 時間ずつ貸し出し、gateway.lab と server.lab の 2 つの名前を登録しました。dnsmasq は、うまく起動すると何も表示しません。

## 手順：host-pc1 と host-pc2 で、番号をもらう

番号のない host-pc1 から頼みます。図で 4 回のやり取りを見てください。host-pc2 でも同じようにします。

```host-pc1
udhcpc -i eth1 -q
ip addr show eth1
```

```host-pc2
udhcpc -i eth1 -q
```

### 結果の読み方

`lease of ...` の後ろが、借りた番号です。`ip addr` でも eth1 に付いています。途中で router-gw が出す ARP は、貸す番号を誰も使っていないことの確認なので、応答がないのが正常です。

## 手順：貸し出しの記録を見る

router-gw が、誰にどの番号を貸したかを見ます。

```router-gw
cat /var/lib/misc/dnsmasq.leases
```

### 結果の読み方

左から、期限、MAC アドレス、貸した番号です。番号を持たない相手とのやり取りなので、MAC アドレスで見分けています。

## 手順：名前で通信する

番号と一緒に受け取った DNS サーバーを確かめ、server.lab という名前で host-pc3 に ping を送ります。

```host-pc1
cat /etc/resolv.conf
nslookup server.lab
ping -c 3 server.lab
```

### 結果の読み方

`nameserver 192.168.1.1` は、手で書いたものではなく DHCP で受け取ったものです。その相手に server.lab を問い合わせ、返ってきた 192.168.1.50 へ ping を送っています。

## 手順：発展：名前を増やす

router-gw の設定に 1 行足して起動し直すと、どの PC からも新しい名前を引けます。このラボはインターネットにつながっていないため、google.com などの外部の名前は引けません。

```router-gw
echo 'host-record=printer.lab,192.168.1.200' >> /etc/dnsmasq.conf
killall dnsmasq; sleep 1; dnsmasq
```

```host-pc1
nslookup printer.lab
```
