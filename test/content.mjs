// content/ の文章に書き間違いがないかを調べる。使い方: node test/content.mjs
import { definitions } from "../public/js/labs.js";
import { loadHome, loadLab, loadTips, loadTutorial } from "../public/js/content.js";

const results = await Promise.allSettled([loadHome(), loadTips(), loadTutorial(), ...definitions.map(loadLab)]);
const errors = results.filter(result => result.status === "rejected").map(result => result.reason.message);
console.log(errors.length ? errors.join("\n") : `文章 ${results.length} 件に書き間違いはありません`);
process.exit(errors.length ? 1 : 0);
