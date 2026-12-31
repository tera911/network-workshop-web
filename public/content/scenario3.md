# シナリオ 3 中級

NAT を設定したはずなのに、host-internal から外部サーバーへ ping が通りません。

## 要点

同じ通信でも、見る場所でアドレスが変わります。NAT の前後を見比べます。

## 手順：症状を確かめる

server-external に届いた通信の送信元を見ます。tcpdump は Ctrl+C で止めます。

```server-external
tcpdump -n -i eth1 icmp
```

```host-internal
ping -c 3 -W 2 203.0.113.10
```

## 手順：NAT の設定を読む

どのポートから出る通信を書き換える設定でしょうか。

```router-gw
nft list ruleset
ip addr
```

## 答えの補足

書き換えの対象が、内側の eth1 から出る通信になっていました。正しくは外側の eth2 です。
