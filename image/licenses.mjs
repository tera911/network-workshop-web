// image/out/sources から、公開するライセンスのページと、配布するソース一式を作る。
// 使い方: node image/licenses.mjs [ソース一式を置いた URL]
import { execFileSync } from "node:child_process";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { root } from "../test/machine.mjs";

const collected = root + "image/out/sources", published = root + "public/licenses", archive = "network-workshop-sources.tar";
const archiveUrl = process.argv[2];
const escape = text => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const link = (href, text) => `<a href="${escape(href)}">${escape(text)}</a>`;

const origins = new Map();
for (const line of readFileSync(`${collected}/packages.tsv`, "utf8").trim().split("\n")) {
  const [name, version, license, origin, commit] = line.split("\t");
  const entry = origins.get(origin) ?? { version, licenses: new Set(), names: [], commit };
  entry.names.push(name);
  entry.licenses.add(license);
  origins.set(origin, entry);
}
const row = (name, version, license, text, source) => `<tr><td>${escape(name)}</td><td>${escape(version)}</td><td>${escape(license)}</td><td>${link(`${text}.txt`, "全文")}</td><td>${source}</td></tr>`;
const rows = [
  row("v86", "0.5.494", "BSD-2-Clause（一部は MIT、BSD-3-Clause など）", "v86", link("https://github.com/copy/v86/tree/3d290f2", "GitHub")),
  row("SeaBIOS（vgabios を含む）", "1.16.2", "LGPL-3.0", "seabios", link("https://github.com/coreboot/seabios/tree/rel-1.16.2", "GitHub")),
  ...[...origins].sort(([a], [b]) => a.localeCompare(b)).map(([origin, { version, licenses, names, commit }]) =>
    row(names.join("、"), version, [...licenses].join("、"), origin, link(`https://gitlab.alpinelinux.org/alpine/aports/-/commit/${commit}`, "ビルド手順"))),
];

rmSync(published, { recursive: true, force: true });
cpSync(`${collected}/licenses`, published, { recursive: true });
cpSync(root + "LICENSE", `${published}/network-workshop.txt`);
writeFileSync(`${published}/index.html`, `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ライセンスとソース | Network Lab</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=BIZ+UDPGothic:wght@400;700&amp;display=swap" media="print" onload="this.media='all'">
<style>
body { max-width: 1000px; margin: 0 auto; padding: 24px 16px 60px; background: #f8fafa; color: #15242d; font: 15px/1.8 "BIZ UDPGothic", "Hiragino Sans", "Yu Gothic UI", "Noto Sans JP", sans-serif; }
h1 { font-size: 22px; } h2 { font-size: 17px; margin-top: 32px; }
a { color: #0a5c80; }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-size: 13px; line-height: 1.6; }
th, td { border-bottom: 1px solid #b9c6cc; padding: 6px 12px 6px 0; text-align: left; vertical-align: top; }
td:nth-child(n+4) { white-space: nowrap; }
</style>
</head>
<body>
<h1>ライセンスとソース</h1>
<p>この教材は、ブラウザの中で Linux を動かすために、次のソフトを同梱しています。それぞれのソフトは、表に書いたライセンスで配布されています。いずれも無保証です。</p>
<p>v86 は PC をまねるソフトで、<code>v86/</code> にあります。残りはすべて、起動済みの Linux の状態を保存した <code>linux/state.bin</code> に入っています。</p>
<p>教材そのもの（手順、Introduction、画面のコード、Linux の中で画面とやり取りする中継プログラム）は ${link("network-workshop.txt", "MIT ライセンス")}です。コードは${link("https://github.com/tera911/network-workshop-web", "GitHub")} にあります。</p>
<h2>ソースの入手</h2>
${archiveUrl ? `<p>${link(archiveUrl, `ソース一式（${archive}）`)}に、v86 以外の全ソフトのソース、パッチ、ビルド手順が入っています。</p>\n` : ""}<p>Linux 側のソフトは Alpine Linux 3.25 のパッケージです。使わないファイルを除いただけで、プログラムは書き換えていません。表の「ビルド手順」は、そのパッケージを作ったときの版を指します。</p>
<h2>同梱しているソフト</h2>
<div class="scroll"><table>
<thead><tr><th>ソフト</th><th>版</th><th>ライセンス</th><th>ライセンス文</th><th>ソースの版</th></tr></thead>
<tbody>
${rows.join("\n")}
</tbody>
</table></div>
</body>
</html>
`);
execFileSync("tar", ["-cf", `${root}image/out/${archive}`, "-C", collected, "."]);
console.log(`public/licenses に ${rows.length} 件、image/out/${archive} を書き出しました`);
if (!archiveUrl) console.log("ソース一式の URL がないため、ページに入手先の案内が入っていません。公開する前に URL を渡して実行し直してください");
