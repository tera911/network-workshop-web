// 最初のページ。文章は content/home.md、ラボの一覧は各ラボの題名と目標から作る。
import { loadHome, loadLabs } from "./content.js";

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
const rack = labs => [...Map.groupBy(labs, lab => lab.group)].flatMap(([group, items]) => [el("h3", { textContent: group }), el("ul", { className: "rack" }, ...items.map(unit))]);

async function render() {
  const [home, labs] = await Promise.all([loadHome(), loadLabs()]);
  document.querySelector("h1").textContent = home.title;
  document.getElementById("opening").innerHTML = home.opening;
  document.getElementById("sections").replaceChildren(...home.sections.map(section => {
    const element = el("section", { id: section.labs ? "labs" : "" }, el("h2", { textContent: section.title }), el("div", { innerHTML: section.html }));
    if (section.labs) element.append(...rack(labs));
    return element;
  }));
}

addEventListener("content-changed", render);
await render();
if (location.hash === "#labs") document.getElementById("labs").scrollIntoView();
