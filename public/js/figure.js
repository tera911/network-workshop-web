// Introduction で使う図の部品。どれも HTML の文字列を返す。
const HALF_HEIGHT = 22;
const halfWidth = name => Math.max(45, name.length * 4.9 + 12);

// 構成図。base は Day の中で共通の配置、view はページごとの見せ方。
//   base.nodes   { 機器名: [x, y] }
//   base.wires   [機器名, 機器名] の並び
//   base.nets    [色 a/b/c, x, y, 幅, 高さ, 名前, 名前の y] の並び
//   base.notes   [x, y, 文字] の並び。view.notes で足せる
//   view.here    注目する機器、view.path 矢印 [出発, 到着] の並び、view.cut 切れた線、view.tunnel 点線でつなぐ 2 台
//   view.stops   [番号, x, y] の並び
export function drawMap({ height, nodes, wires, nets = [], notes = [] }, { label, here = [], path = [], cut = [], tunnel, stops = [], notes: extra = [] }) {
  const same = ([a, b]) => ([c, d]) => (a === c && b === d) || (a === d && b === c);
  const line = ([a, b], className) => `<path class="${className}" d="M${nodes[a]} L${nodes[b]}"/>`;
  const arrow = ([from, to]) => {
    const [x1, y1] = nodes[from], [x2, y2] = nodes[to];
    const length = Math.hypot(x2 - x1, y2 - y1), dx = (x2 - x1) / length, dy = (y2 - y1) / length;
    const edge = name => Math.min(halfWidth(name) / Math.abs(dx), HALF_HEIGHT / Math.abs(dy));
    const start = edge(from) + 6, end = length - edge(to) - 4;
    const at = distance => `${x1 + dx * distance} ${y1 + dy * distance}`;
    return `<path class="trip" d="M${at(start)} L${at(end - 12)}"/><path class="trip-head" d="M0 0 l-18 -11 v22 z" transform="translate(${at(end)}) rotate(${Math.atan2(dy, dx) * 180 / Math.PI})"/>`;
  };
  const cross = ([a, b]) => {
    const [x, y] = [0, 1].map(i => (nodes[a][i] + nodes[b][i]) / 2);
    return `<path class="cross" d="M${x - 13} ${y - 13} l26 26 m0 -26 l-26 26"/>`;
  };
  const box = ([name, [x, y]]) => `<g class="box${here.includes(name) ? " here" : ""}"><rect x="${x - halfWidth(name)}" y="${y - HALF_HEIGHT}" width="${halfWidth(name) * 2}" height="${HALF_HEIGHT * 2}" rx="4"/><text x="${x}" y="${y + 5}">${name}</text></g>`;
  return `<svg viewBox="0 0 860 ${height}" role="img" aria-label="${label}">
    <g class="nets">${nets.map(([tone, x, y, w, h, name, nameY = y + 25]) => `<rect class="net-${tone}" x="${x}" y="${y}" width="${w}" height="${h}" rx="6"/><text x="${x + w / 2}" y="${nameY}">${name}</text>`).join("")}</g>
    ${wires.map(wire => line(wire, cut.some(same(wire)) ? "wire broken" : "wire")).join("")}
    ${tunnel ? line(tunnel, "tunnel") : ""}
    ${path.map(arrow).join("")}${cut.map(cross).join("")}
    ${Object.entries(nodes).map(box).join("")}
    ${[...notes, ...extra].map(([x, y, text]) => `<text x="${x}" y="${y}">${text}</text>`).join("")}
    ${stops.map(([number, x, y]) => `<g class="stop"><circle cx="${x}" cy="${y}" r="14"/><text x="${x}" y="${y + 5}">${number}</text></g>`).join("")}
  </svg>`;
}

// marked は目立たせる行の番号（0 から）
export const table = ({ caption, head, rows, marked = [] }) => `<table>${caption ? `<caption>${caption}</caption>` : ""}
  <thead><tr>${head.map(cell => `<th>${cell}</th>`).join("")}</tr></thead>
  <tbody>${rows.map((row, i) => `<tr${marked.includes(i) ? ' class="marked"' : ""}>${row.map(cell => `<td>${cell}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

// 機器どうしの会話。lines は [話す機器, 言葉]。最初に話した機器を左、ほかを右に置く
export const talk = lines => `<div class="talk">${lines.map(([name, words]) => `<p${name === lines[0][0] ? "" : ' class="reply"'}><strong>${name}</strong><span>${words}</span></p>`).join("")}</div>`;

// コマンドを部分に分けて、それぞれの意味を下に書く。parts は [部分, 意味]
export const command = parts => `<div class="parts">${parts.map(([code, meaning]) => `<div><code>${code}</code><small>${meaning}</small></div>`).join("")}</div>`;
