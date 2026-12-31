// 全ラボを v86 の上に作り、「始めは未達成」「答えを流すと全部達成」を確かめる。
// 使い方: node test/labs.test.mjs [ラボの id ...]
import { loadLabs } from "../public/js/content.js";
import { Network } from "../public/js/network.js";
import { restore } from "./machine.mjs";

const ids = process.argv.slice(2);
const targets = (await loadLabs()).filter(lab => lab.checks.length && (!ids.length || ids.includes(lab.id)));
let failures = 0;
const report = (ok, text) => { console.log(`${ok ? "OK  " : "FAIL"} ${text}`); if (!ok) failures++; };

for (const lab of targets) {
  const { machine, vm } = await restore();
  const network = new Network(vm);
  const guard = setTimeout(() => { console.log(`FAIL ${lab.id} 時間切れ`); process.exit(1); }, 100000);
  const started = performance.now();
  try {
    await network.build(lab);
    const built = ((performance.now() - started) / 1000).toFixed(1);
    const runAll = async () => { const r = []; for (const c of lab.checks) r.push({ c, ...await network.check(c) }); return r; };
    const before = await runAll();
    report(before.some(r => !r.passed), `${lab.id} 始めは未達成（作成 ${built} 秒、達成 ${before.filter(r => r.passed).length}/${before.length}）`);
    await network.apply(lab.solution);
    for (const { c, passed, output } of await runAll()) report(passed, `${lab.id} ${c.label}${passed ? "" : "\n" + output}`);
  } catch (error) { report(false, `${lab.id} ${error.message}`); }
  clearTimeout(guard);
  await machine.destroy();
}
process.exit(failures ? 1 : 0);
