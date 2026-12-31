// content/ の文章と、ラボの定義・図を合わせる。
import { definitions } from "./labs.js";
import { figures } from "./figures.js";
import { drawMap } from "./figure.js";
import { parseHome, parseLab, parseTips, parseTutorial } from "./markdown.js";

const directory = new URL("../content/", import.meta.url);
async function read(file) {
  const url = new URL(file, directory);
  if (url.protocol === "file:") return (await import("node:fs/promises")).readFile(url, "utf8");
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) throw new Error(`content/${file} を読み込めません（${response.status}）`);
  return response.text();
}

function drawFigure(part, file) {
  if (typeof part === "string") return part;
  const figure = figures[part.name];
  if (!figure) throw new Error(`content/${file} の ${part.line} 行目：「${part.name}」という図はありません`);
  return typeof figure === "string" ? figure : drawMap(figure[0], { ...figure[1], label: part.label });
}

export async function loadLab(definition) {
  const file = `${definition.id}.md`;
  const { intro, ...text } = parseLab(await read(file), file, Object.keys(definition.nodes));
  return { ...definition, ...text, file, intro: intro.map(({ figures, ...page }) => ({ ...page, source: `${file}:${page.line}`, figure: figures.map(part => drawFigure(part, file)).join("") })) };
}
export const loadLabs = () => Promise.all(definitions.map(loadLab));
export const loadHome = async () => parseHome(await read("home.md"), "home.md");
export const loadTips = async () => parseTips(await read("tips.md"), "tips.md");
export const loadTutorial = async () => parseTutorial(await read("tutorial.md"), "tutorial.md");
