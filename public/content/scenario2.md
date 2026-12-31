# シナリオ 2 中級

host1 から host2 へ ping が通りません。router1 から host2 へは通ります。

## 要点

ping が通るには、行きと帰りの両方の道が要ります。

## 手順：2 つの ping を比べる

送り始める場所を変えて、どこまでが正常かを絞ります。

```host1
ping -c 3 -W 2 192.168.2.10
```

```router1
ping -c 3 192.168.2.10
```

## 手順：行きと帰りを分けて見る

tcpdump を始めてから、host1 で ping します。行きと帰りの両方が見えるなら、その先で消えています。

```router2
tcpdump -n -i eth2 icmp
```

```host1
ping -c 3 -W 2 192.168.2.10
```

## 手順：router2 の経路を見る

tcpdump を Ctrl+C で止めてから実行します。

```router2
ip route
```

## 答えの補足

router2 に、192.168.1.0/24 への戻りの経路がありませんでした。
