// 最初のページのラボ一覧を、ラボの定義から作る。
import { labs } from "./labs.js";

const el = (tag, properties = {}, ...children) => {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
};

const unit = ({ id, title, goal }) => {
  const [, label, name] = title.match(/^(Day \d+|シナリオ \d+) (.+)$/) ?? [null, "自由", title];
  return el("li", {}, el("a", { href: `lab.html#${id}` },
    el("span", { className: "tape", textContent: label }),
    el("strong", { textContent: name }),
    el("span", { textContent: goal })));
};

for (const [group, items] of Map.groupBy(labs, lab => lab.group))
  document.getElementById("labs").append(el("h3", { textContent: group }), el("ul", { className: "rack" }, ...items.map(unit)));
