# Network Lab

https://tera911.github.io/network-workshop-web/

ブラウザの中で Linux を 1 つ動かし、その中にルーター・スイッチ・ホストを作って配線する教材です。
参加者の PC に Docker や仮想マシンは要りません。

## 概要

- 動かすもの：Alpine Linux（32bit）。機器ごとにネットワークを分けるので、`ip`・`nft`・`vtysh`・`wg`・`tcpdump` は本物が動く
- 収録：Day 1〜9、Day 10 のトラブルシューティング 5 題、自由に配線するモード
- 可視化：機器の間を流れたパケットを図の上で動かし、破棄された場所と理由を表示する
- 配り方：`public/` を静的ファイルとして置くだけ。サーバー側の処理はない
- 通信：参加者ごとにブラウザの中で完結し、外のネットワークにはつながらない

## 仕組み

ブラウザの中で PC を 1 台まね、その上で本物の Alpine Linux を 1 つだけ動かします。
ルーターやホストは、その Linux の中を区切って作ったものです。Docker は使いません。

```mermaid
flowchart TB
  subgraph tab["ブラウザのタブ"]
    ui["画面：手順、構成図、端末、パケット一覧"]
    subgraph worker["Web Worker"]
      subgraph v86["v86：PC をまねるソフト（WebAssembly、メモリ 192MB）"]
        subgraph linux["Alpine Linux（32bit）1 つ"]
          agent["中継プログラム agent"]
          h1["host1"] ---|veth| r1["router1"] ---|veth| h2["host2"]
          agent --- h1
          agent --- r1
          agent --- h2
        end
      end
    end
  end
  server["静的ファイルの置き場所"] -->|最初に 1 回だけ読み込む| tab
  ui <-->|"virtio console 1 本"| agent
```

- 機器：network・uts・mount・pid の namespace で分ける。IP アドレス、経路、ファイアウォール、プロセスが機器ごとに別になる
- 線：veth（2 つの口が対になった仮想の LAN ケーブル）
- ルーターとスイッチ：ルーターは Linux の IP 転送、スイッチは Linux のブリッジ
- コマンド：`ip`、`nft`、FRR（`vtysh`、OSPF）、dnsmasq、WireGuard、`tcpdump` は本物が動く。手順にないコマンドも使える
- 起動：起動し終えた状態を保存した `linux/state.bin` を読み込み、続きから動かす。「最初からやり直す」も同じ状態に戻す
- 画面とのやり取り：端末の入出力、コマンドの実行、流れたパケットの記録を、1 本の virtio console にまとめて送る
- パケットの表示：`agent` が線を流れたパケットを写し取り、画面側が中身を読んで図に動かす。破棄された理由は、パケットと機器の設定から画面側が判断する

画面の操作が Linux に届くまでの流れは次のとおりです。

```mermaid
sequenceDiagram
  participant UI as 画面（app.js）
  participant W as Worker（worker.js、v86）
  participant A as 中継プログラム（agent）
  participant N as 機器（namespace）
  UI->>W: 手順のコマンドを押す
  W->>A: 端末への入力
  A->>N: 機器の端末に渡す
  N-->>A: コマンドの出力、流れたパケット
  A-->>W: virtio console で返す
  W-->>UI: 端末に表示し、図の上でパケットを動かす
```

## 文章を直す

画面の文章は `public/content/` の Markdown です。`node serve.mjs` で開いておくと、保存したときに画面へ反映されます。
書き方は [public/content/README.md](public/content/README.md) にあります。

## 書体

本文は UD フォントの BIZ UDPGothic、等幅の日本語は BIZ UDGothic です。Google Fonts から読み込みます。
読み込めない環境では、PC に入っている書体で表示します。

## 使い方

```sh
node serve.mjs          # http://127.0.0.1:8000
node serve.mjs 9000     # ポートを変える
node serve.mjs 8000 "$(tailscale ip -4)"   # Tailscale でつながる端末から開けるようにする
```

`public/` の HTML をファイルとして直接開いても動きません。HTTP で配信してください。

- 手順のコマンドを押すと、対象の機器の端末に入力されて実行される
- 「できたか確かめる」で、実際に通信して達成したかを判定する
- 「最初からやり直す」で、いつでも始めの状態に戻る
- 端末は `Alt`＋`1`〜`9` で番号のタブへ、`Alt`＋`←` `→` で隣のタブへ切り替わる（Mac は `Option`）
- 「CPU とメモリ」にチェックを入れると、機器ごとの使用量が図の上に出る。1.5 秒おきに更新する
- Day 1〜9 とシナリオ 1 は、初めて開いたときに Introduction が出る。「Introduction を読み直す」でいつでも開ける
- 手順の「結果の読み方」に、出力の意味と、次の手順で何をするかの理由を書いてある

「機器の外」の CPU は、画面を更新するための処理と Linux 自身の処理です。
Safari では時刻の刻みが粗いため、CPU の値は目安になります。

## 参加者に配る

`public/` の中身を、静的ファイルを置ける場所に丸ごと置きます。

- 初回に読み込む量は約 37MB。大半は起動済みの Linux の状態（`linux/state.bin`）
- `.mjs` は `text/javascript`、`.wasm` は `application/wasm` で返す必要がある（GitHub Pages はそのまま満たす）
- `https://example.com/network-workshop/` のような、サイトの途中の場所に置いても動く

### GitHub Pages で公開する

`main` に push すると、`.github/workflows/pages.yml` が文章の書き間違いを調べてから `public/` を公開します。
リポジトリの Settings → Pages で、Source を「GitHub Actions」にしておきます。

## 制限

- メモリ：1 タブで約 1GB 使う。タブは 1 つだけ開く
- 保存：ページを閉じる、ラボを切り替える、やり直すと、設定は消える
- OSPF のラボ（Day 4、シナリオ 5）：始めるまでに 10〜15 秒かかる（Apple Silicon の Mac での実測。遅い PC ではさらにかかる）
- IPv6 と外のインターネットへの接続は使えない

## Linux を作り直す

入れるパッケージや `image/` の中身を変えたときに実行します。Docker と Node.js 22.15 以上が要ります。

```sh
docker build --platform linux/386 -o image/out image
node image/build-state.mjs
```

`public/js/machine.js` のメモリの量を変えたときも、2 行目を実行してください。
値が保存時と違うと復元できません。

## ライセンスのページとソース一式を作る

`state.bin` には GPL のソフトが入っているので、配るときはライセンス文とソースの入手先を付けます。
Linux を作り直したら、そのたびに実行します。Docker が要ります。

```sh
docker build -f image/sources.Dockerfile -o image/out/sources image
node image/licenses.mjs https://github.com/tera911/network-workshop-web/releases/download/linux-2026-12-30/network-workshop-sources.tar
```

- `public/licenses/`：公開するページ。同梱している全ソフトの版、ライセンス文、ソースの版が載る
- `image/out/network-workshop-sources.tar`：ソース一式（約 290MB）。100MB を超えるので Git には入らない。Releases に添付し、その URL を上のコマンドに渡す。タグは Linux を作った日にする
- 教材を公開している間は、ソース一式も同じ場所に置いておく

## 試験

```sh
node test/content.mjs                # 文章の書き間違い。公開の前にも自動で実行する
node test/labs.test.mjs              # 全ラボ。始めは未達成、答えを入れると全達成になることを確かめる
node test/labs.test.mjs day4 day5    # 選んだラボだけ
```

画面の試験は、配信した状態で playwright-cli から流します。手順のボタンを順に押します。

```sh
playwright-cli open "http://127.0.0.1:8000/lab.html?labs=day1,day2#free"
playwright-cli run-code --filename=test/browser.js
```

## ファイル

| 場所 | 役割 |
|---|---|
| `public/index.html`、`home.css`、`js/home.js` | 最初のページ。文章は `content/home.md` |
| `public/lab.html` | 実習の画面 |
| `public/content/` | 画面の文章（最初のページ、Introduction、手順）。直し方は `public/content/README.md` |
| `public/js/labs.js` | ラボの定義（構成、判定、答え） |
| `public/js/figures.js` | Introduction の図。部品は `figure.js`、Introduction の表示は `intro.js` |
| `public/js/markdown.js`、`content.js` | 文章を読み取り、ラボの定義と図に合わせる |
| `serve.mjs`、`dev/` | 手元での配信と、保存した文章の反映 |
| `public/js/network.js` | 機器と配線を作る |
| `public/js/traffic.js`、`packet.js` | パケットの解読、破棄の検出と理由 |
| `public/js/topology.js`、`terminal.js`、`app.js` | 図、端末、画面全体 |
| `public/js/boot-log.js` | 読み込みと配線の進み具合の表示 |
| `public/js/vm.js`、`worker.js`、`machine.js` | Linux とのやり取り |
| `image/` | Linux のイメージと、機器の端末・パケットを中継する `agent.c`、ソースを集める `sources.sh`、ライセンスのページを作る `licenses.mjs` |

## ライセンス

教材そのものは MIT です（`LICENSE`）。
次の同梱物には、それぞれのライセンスが適用されます。

v86、SeaBIOS、Alpine Linux のパッケージです。版とライセンスの一覧は `public/licenses/index.html` にあります。
