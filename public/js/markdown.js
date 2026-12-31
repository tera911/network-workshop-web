// content/ の Markdown を、画面で使う形にする。書き方は content/README.md にある。
const NEEDS_ESCAPE = /[&<>"]/g;
const escape = text => text.replace(NEEDS_ESCAPE, c => `&#${c.charCodeAt(0)};`);
const plain = text => text.replace(/\*\*|`/g, "");
const inline = text => text.split(/(`[^`]+`)/).map(part => part.startsWith("`") && part.length > 1 ? `<code>${escape(part.slice(1, -1))}</code>`
  : escape(part).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')).join("");
// 文の途中の改行は、英数字どうしの間だけ空白にする
const join = lines => lines.reduce((text, line) => text + (/[\x21-\x7e]$/.test(text) && /^[\x21-\x7e]/.test(line) ? " " : "") + line, "");

const LINE_TYPES = [
  ["heading", /^(#{1,6})\s+(.+)$/],
  ["fence", /^```\s*(\S*)$/],
  ["figure", /^!\[(.*)\]\(figure:([\w-]+)\)$/],
  ["directive", /^\{\{(.+)\}\}$/],
  ["table", /^\|(.*)\|$/],
  ["talk", /^>\s?(.*)$/],
  ["choice", /^- \[([ xX])\]\s+(.+)$/],
  ["ul", /^- (.+)$/],
  ["ol", /^\d+\. (.+)$/],
];
const classify = line => {
  for (const [type, pattern] of LINE_TYPES) { const match = line.match(pattern); if (match) return { type, match }; }
  return { type: "text" };
};

// 書き間違いを { line, message } で知らせる
class ContentError extends Error {
  constructor(file, line, message) { super(`content/${file} の ${line} 行目：${message}`); this.line = line; }
}

function readBlocks(text, file) {
  const lines = text.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n").split("\n"), blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trimEnd(), line = raw.trim(), at = i + 1;
    if (!line) continue;
    const { type, match } = classify(line), last = blocks.at(-1), joined = last?.end === i;
    if (type === "fence") {
      const code = [];
      while (++i < lines.length && lines[i].trimEnd() !== "```") code.push(lines[i].trimEnd());
      if (i === lines.length) throw new ContentError(file, at, "``` が閉じられていません");
      blocks.push({ type, line: at, end: i + 1, name: match[1], code });
    } else if (type === "heading") blocks.push({ type, line: at, level: match[1].length, text: match[2] });
    else if (type === "figure") blocks.push({ type, line: at, label: match[1], name: match[2] });
    else if (type === "directive") blocks.push({ type, line: at, name: match[1] });
    else if (type === "text" && joined && ["ul", "ol", "choice", "talk"].includes(last.type)) { last.items.at(-1).lines.push(line); last.end = at; }
    else if (type === "text" && joined && last.type === "text") { last.lines.push(line); last.end = at; }
    else if (type === "text") blocks.push({ type, line: at, end: at, lines: [line] });
    else {
      const item = type === "table" ? match[1].split("|").map(cell => cell.trim())
        : type === "choice" ? { correct: match[1] !== " ", label: match[2], lines: [] } : { lines: [match[1]] };
      if (joined && last.type === type) { last.items.push(item); last.end = at; }
      else blocks.push({ type, line: at, end: at, items: [item] });
    }
  }
  return blocks;
}

function renderTable({ items: [head, rule, ...rows], line }, file, caption = "") {
  if (!rule?.every(cell => /^:?-+:?$/.test(cell))) throw new ContentError(file, line, "表の 2 行目に |---|---| の行がありません");
  const wrong = rows.findIndex(row => row.length !== head.length);
  if (wrong >= 0) throw new ContentError(file, line + 2 + wrong, `表の列が ${head.length} 個ではありません`);
  const cells = (row, tag) => row.map(cell => `<${tag}>${inline(cell)}</${tag}>`).join("");
  const body = rows.map(row => {
    const marked = row[0].match(/^\*\*(.+)\*\*$/);
    return `<tr${marked ? ' class="marked"' : ""}>${cells(marked ? [marked[1], ...row.slice(1)] : row, "td")}</tr>`;
  });
  return `<table>${caption && `<caption>${inline(caption)}</caption>`}${head.some(Boolean) ? `<thead><tr>${cells(head, "th")}</tr></thead>` : ""}<tbody>${body.join("")}</tbody></table>`;
}

const renderList = ({ type, items }) => `<${type}>${items.map(({ lines }) => `<li>${inline(join(lines))}</li>`).join("")}</${type}>`;

// 本文。段落・表・箇条書き
function renderBody(blocks, file) {
  return blocks.map(block => {
    if (block.type === "text") return `<p>${inline(join(block.lines))}</p>`;
    if (block.type === "table") return renderTable(block, file);
    if (block.type === "ul" || block.type === "ol") return renderList(block);
    throw new ContentError(file, block.line, "ここには、段落・表・箇条書きだけを書けます");
  }).join("");
}

// Introduction の図の枠に入るもの。順に { figure } か HTML を返す。それ以外は本文なので null
function renderFigurePart(block, file) {
  const { type, items, line } = block;
  if (type === "figure") return { name: block.name, label: escape(block.label), line };
  if (type === "table") return renderTable(block, file, block.caption);
  if (type === "talk") {
    const lines = items.map(({ lines }) => join(lines).match(/^(.+?)：(.+)$/));
    if (lines.includes(null)) throw new ContentError(file, line, "会話は「> 機器名：言葉」の形で書きます");
    return `<div class="talk">${lines.map(([, name, words]) => `<p${name === lines[0][1] ? "" : ' class="reply"'}><strong>${inline(name)}</strong><span>${inline(words)}</span></p>`).join("")}</div>`;
  }
  const parts = type === "ul" ? items.map(({ lines }) => join(lines).match(/^`([^`]+)`：(.+)$/)) : [null];
  if (parts.includes(null)) return null;
  return `<div class="parts">${parts.map(([, code, meaning]) => `<div><code>${escape(code)}</code><small>${inline(meaning)}</small></div>`).join("")}</div>`;
}

// 見出しごとに分ける。[{ heading, blocks }]
function sections(blocks, level) {
  const result = [{ heading: null, blocks: [] }];
  for (const block of blocks) {
    if (block.type === "heading" && block.level === level) result.push({ heading: block, blocks: [] });
    else result.at(-1).blocks.push(block);
  }
  return result;
}

function parseTitle(blocks, file) {
  if (blocks[0]?.type !== "heading" || blocks[0].level !== 1) throw new ContentError(file, 1, "1 行目に「# 題名」がありません");
  return plain(blocks[0].text);
}

function parseIntro(title, { heading, blocks }, file) {
  const [{ blocks: main }, ...rest] = sections(blocks, 3), page = { title, figures: [], body: "", line: heading.line };
  const body = [];
  for (const [i, block] of main.entries()) {
    const caption = block.type === "text" && main[i + 1]?.type === "table" && join(block.lines).match(/^表：(.+)$/);
    if (caption) { main[i + 1].caption = caption[1]; continue; }
    const figure = renderFigurePart(block, file);
    if (figure) page.figures.push(figure); else body.push(block);
  }
  page.body = renderBody(body, file);
  for (const { heading: { text, line }, blocks: inner } of rest) {
    if (text === "次へ") page.next = plain(inner.map(block => join(block.lines ?? [])).join(""));
    else if (text.startsWith("確認：")) {
      const choices = inner.filter(block => block.type === "choice").flatMap(block => block.items);
      if (choices.length !== inner.reduce((n, block) => n + (block.items?.length ?? 1), 0)) throw new ContentError(file, line, "確認の問いには「- [ ] 選択肢」だけを書けます");
      if (choices.filter(choice => choice.correct).length !== 1) throw new ContentError(file, line, "正解の選択肢（- [x]）を 1 つだけにしてください");
      if (choices.some(choice => !choice.lines.length)) throw new ContentError(file, line, "選択肢の次の行に、選んだときの説明を書いてください");
      page.question = { text: plain(text.slice(3)), choices: choices.map(({ label, correct, lines }) => ({ label: plain(label), correct, why: plain(join(lines)) })) };
    } else throw new ContentError(file, line, `「### ${text}」は使えません。「### 確認：…」か「### 次へ」にしてください`);
  }
  return page;
}

// 1 行 = 1 コマンド。<<'EOF' から EOF までは 1 つにまとめる
function readCommands({ name, code, line }, file, nodes) {
  if (!nodes.includes(name)) throw new ContentError(file, line, `このラボに「${name}」という機器はありません（${nodes.join("、")}）`);
  const commands = [];
  let until = null;
  for (const text of code) {
    if (until) { commands[commands.length - 1] += `\n${text}`; if (text === until) until = null; continue; }
    if (!text.trim()) continue;
    commands.push(text);
    until = text.match(/<<'?(\w+)'?$/)?.[1] ?? null;
  }
  if (until) throw new ContentError(file, line, `${until} だけの行で閉じられていません`);
  return commands.map(command => [name, command]);
}

function parseStep(title, { heading, blocks }, file, nodes) {
  const [{ blocks: main }, ...rest] = sections(blocks, 3), isCode = block => block.type === "fence";
  const step = { title, body: renderBody(main.filter(block => !isCode(block)), file), commands: main.filter(isCode).flatMap(block => readCommands(block, file, nodes)), line: heading.line };
  for (const { heading: { text, line }, blocks: inner } of rest) {
    if (text !== "結果の読み方") throw new ContentError(file, line, `「### ${text}」は使えません。「### 結果の読み方」にしてください`);
    step.after = renderBody(inner, file);
  }
  return step;
}

export function parseLab(text, file, nodes) {
  const blocks = readBlocks(text, file), title = parseTitle(blocks, file);
  const [{ blocks: opening }, ...rest] = sections(blocks.slice(1), 2);
  if (opening.length !== 1 || opening[0].type !== "text") throw new ContentError(file, 2, "題名の下に、このラボの目標を 1 段落で書いてください");
  const lab = { title, goal: plain(join(opening[0].lines)), concept: "", intro: [], steps: [] };
  for (const section of rest) {
    const { text: name, line } = section.heading, [, kind, rest] = name.match(/^(Introduction|手順)：(.+)$/) ?? [];
    if (kind === "Introduction") lab.intro.push(parseIntro(plain(rest), section, file));
    else if (kind === "手順") lab.steps.push(parseStep(plain(rest), section, file, nodes));
    else if (name === "要点") lab.concept = renderBody(section.blocks, file);
    else if (name === "答えの補足") lab.solutionNote = plain(section.blocks.map(block => join(block.lines ?? [])).join(""));
    else throw new ContentError(file, line, `「## ${name}」は使えません。「Introduction：…」「要点」「手順：…」「答えの補足」のどれかにしてください`);
  }
  return lab;
}

// 機器の種類ごとの Tips。{ host, router, switch }
const TIP_KINDS = { ホスト: "host", ルーター: "router", スイッチ: "switch", 共通: "common" };
export function parseTips(text, file) {
  const blocks = readBlocks(text, file), tips = {};
  parseTitle(blocks, file);
  for (const { heading, blocks: inner } of sections(blocks.slice(1), 2).slice(1)) {
    const kind = TIP_KINDS[heading.text];
    if (!kind) throw new ContentError(file, heading.line, `「## ${heading.text}」は使えません。${Object.keys(TIP_KINDS).join("、")}のどれかにしてください`);
    const groups = sections(inner, 3).slice(1).map(group => `<h3>${inline(group.heading.text)}</h3>${renderBody(group.blocks, file)}`);
    tips[kind] = `${groups.join("")}<p data-source="${file}:${heading.line}"></p>`;
  }
  const missing = Object.keys(TIP_KINDS).filter(name => !tips[TIP_KINDS[name]]);
  if (missing.length) throw new ContentError(file, 1, `「## ${missing[0]}」がありません`);
  const { common, ...kinds } = tips;
  return Object.fromEntries(Object.entries(kinds).map(([kind, html]) => [kind, html + common]));
}

// 実習画面の使い方。[{ place, title, html, source }]
const TOUR_PLACES = ["コマンド", "端末", "構成図", "観察タブ", "確認ボタン"];
export function parseTutorial(text, file) {
  const blocks = readBlocks(text, file);
  parseTitle(blocks, file);
  return sections(blocks.slice(1), 2).slice(1).map(({ heading, blocks: inner }) => {
    const [, place, title] = heading.text.match(/^(.+?)：(.+)$/) ?? [];
    if (!TOUR_PLACES.includes(place)) throw new ContentError(file, heading.line, `「## ${heading.text}」は使えません。「## 場所：題名」の形で、場所は${TOUR_PLACES.join("、")}のどれかにしてください`);
    return { place, title: plain(title), html: renderBody(inner, file), source: `${file}:${heading.line}` };
  });
}

// 最初のページ。{ title, opening, sections: [{ title, html, labs }] }
export function parseHome(text, file) {
  const blocks = readBlocks(text, file), title = parseTitle(blocks, file);
  const [{ blocks: opening }, ...rest] = sections(blocks.slice(1), 2);
  return {
    title, opening: renderBody(opening, file),
    sections: rest.map(({ heading, blocks }) => ({
      title: plain(heading.text), labs: blocks.some(block => block.type === "directive" && block.name === "ラボの一覧"),
      html: renderBody(blocks.filter(block => block.type !== "directive"), file),
    })),
  };
}
