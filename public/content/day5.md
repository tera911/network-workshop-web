# Day 5 NAT

社内のアドレスをルーターの外側のアドレスに書き換えて、外部サーバーと通信します。

## Introduction：社内からインターネットのサーバーへ、ping を通します

![社内の host-internal が、router-gw をはさんで外の server-external につながっている図](figure:day5-1)

これまでは、すべての機器に自由に番号を付けてきました。今日は、社内の host-internal から、インターネットにあるサーバーへ ping を送ります。

192.168 や 10 で始まる番号は、社内や家庭の中で自由に使ってよい番号で、**プライベートアドレス**と呼びます。自由に使えるので、192.168.1.10 は、よその会社にも家庭にもあります。

一方、サーバーの 203.0.113.10 は、インターネットの中で重ならないように決められた番号の役です。

### 次へ

同じ番号があちこちにあると、返事を出すときに困ります。

## Introduction：プライベートアドレスには返事が届かない

![router-gw から server-external へ矢印が伸びている図](figure:day5-2)

表：server-external のテーブル

| 宛先のネットワーク | 渡す相手 |
| --- | --- |
| 203.0.113.0/24 | 直接つながっている |

行きの宛先は 203.0.113.10 です。router-gw は直接つながっているので、サーバーまで届けられます。

サーバーは、送信元に書かれた 192.168.1.10 へ返事を出そうとします。しかしテーブルに行がありません。

Day 1 では、返事が消えた router2 に経路を書き足して直しました。今回の相手は他人のサーバーなので、書き足せません。書けたとしても、世界中にある 192.168.1.10 のうち、どれなのかを決められません。

### 次へ

相手を変えられないなら、こちらが名乗る番号を変えます。

## Introduction：NAT による送信元の書き換え

![host-internal から router-gw を通って server-external へ矢印が伸びている図](figure:day5-3)

| 区間 | 送信元 | 宛先 |
| --- | --- | --- |
| host-internal から router-gw | 192.168.1.10 | 203.0.113.10 |
| **router-gw から server-external** | 203.0.113.1 | 203.0.113.10 |

router-gw は、外側に 203.0.113.1 という番号を持っています。これなら、サーバーも返事を出せます。

そこで、社内から外へ出る通信の送信元を、router-gw が自分の番号に書き換えて送り出します。このように途中で番号を書き換える仕組みが **NAT** です。出口の番号に自動で合わせる書き換え方を、**masquerade** と呼びます。

### 確認：書き換えた後、サーバーからは誰が ping を送ってきたように見えるでしょうか。

- [ ] host-internal（192.168.1.10）
  192.168.1.10 は書き換えられて、サーバーに届いたときには残っていません。
- [x] router-gw（203.0.113.1）
  サーバーが見るのは書き換え後の送信元です。返事も router-gw 宛てに出します。

### 次へ

すると、返事は host-internal ではなく router-gw に届きます。

## Introduction：返事の宛先を元に戻す

![server-external から router-gw を通って host-internal へ、返事の矢印が戻っている図](figure:day5-4)

| 返事の区間 | 送信元 | 宛先 |
| --- | --- | --- |
| server-external から router-gw | 203.0.113.10 | 203.0.113.1 |
| **router-gw から host-internal** | 203.0.113.10 | 192.168.1.10 |

router-gw は、書き換えたときに「誰の、どの通信だったか」を控えています。返事が来ると控えを引き、宛先を 192.168.1.10 に戻して渡します。host-internal は、書き換えられたことに気づきません。

控えは、社内から送り出したときに作られます。外から突然始まった通信には控えがないので、社内の誰に渡せばよいかわかりません。これを通す方法は、実習の最後で試します。

### 次へ

実習では、書き換える前と後で、サーバーに届く送信元を見比べます。

## Introduction：実習について

| 順番 | すること | 確かめること |
| --- | --- | --- |
| 1 | NAT なしで ping を送る | 届いているのに、返事が戻らない |
| 2 | router-gw に NAT を設定する | 書き換えの条件を読む |
| 3 | サーバーで通信を見ながら ping を送る | 送信元が 203.0.113.1 になっている |
| 4 | 外から社内へ通す（発展） | 決めた番号宛てだけ、社内に届く |

サーバーに何が届いたかは、`tcpdump` で見ます。機器の口を通った通信を、1 行ずつ表示するコマンドです。先に tcpdump を始めておき、別の機器から ping を送ります。

## 要点

192.168.x.x のような社内用のアドレスは、インターネットでは返事の宛先に使えません。NAT は、送信元を外で通じるアドレスに書き換え、返事が来たら元に戻します。

## 手順：NAT なしで送り、返事が戻らない理由を見る

社内の host-internal から、外の server-external へ ping を送ります。続けて、server-external のテーブルを開きます。

```host-internal
ping -c 3 -W 1 203.0.113.10
```

```server-external
ip route
```

### 結果の読み方

途中からの知らせがなく、`100% packet loss` だけが出ました。Day 1 で返事が消えたときと同じ形です。ping は server-external に届いていますが、テーブルに 192.168.1.0/24 の行がないので、返事を出せません。他人のサーバーに経路は書けないので、送る側を変えます。

## 手順：router-gw に NAT を設定する

「外側の eth2 から出る通信は、送信元を eth2 の番号に書き換える」という設定を入れます。

```router-gw
nft -f - <<'EOF'
table ip nat {
  chain postrouting {
    type nat hook postrouting priority 100
    oifname "eth2" ip saddr 192.168.1.0/24 masquerade
  }
}
EOF
nft list ruleset
```

### 結果の読み方

`oifname "eth2"` が「eth2 から出るとき」、`ip saddr 192.168.1.0/24` が「送信元が社内なら」、`masquerade` が「出口の番号に書き換える」です。

## 手順：サーバーに届く送信元を見る

server-external で tcpdump を始めてから、host-internal で同じ ping を送ります。見終わったら、tcpdump は Ctrl+C で止めます。

```server-external
tcpdump -n -i eth1 icmp
```

```host-internal
ping -c 3 203.0.113.10
```

### 結果の読み方

今度は返事が戻りました。server-external の tcpdump では、送信元が 192.168.1.10 ではなく 203.0.113.1 になっています。返事は router-gw に届き、そこで宛先が 192.168.1.10 に戻されています。

## 手順：発展：外から中へ通す

ここまでの NAT が扱うのは、社内から始めた通信だけです。外から始まる通信は、router-gw に届いても、社内の誰に渡すかがわかりません。そこで「203.0.113.1 の 8080 番に来たら、host-internal の 80 番へ」と行き先を決めておきます。これをポートフォワーディングと呼びます。

```host-internal
web-start 80
```

```router-gw
nft add chain ip nat prerouting '{ type nat hook prerouting priority -100; }'
nft add rule ip nat prerouting iifname eth2 tcp dport 8080 dnat to 192.168.1.10:80
```

```server-external
nc -w 2 203.0.113.1 8080
```

### 結果の読み方

`Hello from host-internal` と返ってきました。server-external が指定したのは 203.0.113.1 だけで、社内の番号は知らないままです。
