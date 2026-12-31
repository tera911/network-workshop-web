# シナリオ 5 上級

OSPF を設定したはずなのに、本社から東京へ ping が通りません。

## 要点

OSPF は、ネイバーになれた相手とだけ経路を交換します。まず、誰とネイバーになれていないかを見ます。

## 手順：ネイバーを見る

本社の相手は、東京と大阪の 2 台のはずです。

```router-hq
vtysh -c "show ip ospf neighbor"
```

## 手順：東京の設定を読む

OSPF に参加させたネットワークと、実際に付いている IP アドレスを見比べます。

```router-tokyo
vtysh -c "show running-config"
ip addr
vtysh -c "show ip ospf interface"
```

## 答えの補足

router-tokyo の設定が、172.16.1.0/24 ではなく 172.16.10.0/24 になっていました。本社側のポートで OSPF が動かず、ネイバーになれません。
