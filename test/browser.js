// 画面の手順のボタンを順に押し、学習者と同じ操作で全ラボを通す。
// 使い方: node serve.mjs を起動し、playwright-cli run-code --filename=test/browser.js
async page => {
  const BASE = page.url().split("#")[0].split("?")[0];
  const only = new URL(page.url()).searchParams.get("labs")?.split(",");
  const shots = new URL(page.url()).searchParams.get("shots");
  const labs = await page.evaluate(async () => (await (await import("./js/content.js")).loadLabs()).filter(lab => lab.checks.length));
  const targets = labs.filter(lab => !only || only.includes(lab.id));
  const report = [];
  await page.evaluate(() => localStorage.setItem("network-workshop-tour-seen", "1"));

  for (const lab of targets) {
    const errors = [];
    const onError = error => errors.push(error.message);
    page.on("pageerror", onError);
    await page.goto(`${BASE}?run=${lab.id}#${lab.id}`);
    const ready = () => page.waitForFunction(() => document.getElementById("loading").hidden && !document.getElementById("lab").disabled, null, { timeout: 60000 });
    await ready();
    const skip = page.getByRole("button", { name: "Introduction を飛ばす" });
    if (await skip.isVisible()) await skip.click();
    const screen = () => page.evaluate(() => document.querySelector(".terminal:not([hidden]) .screen")?.innerText.trimEnd() ?? "");
    const settle = async (limit = 9000) => {
      const end = Date.now() + limit;
      while (Date.now() < end) {
        await page.waitForTimeout(150);
        const last = (await screen()).split("\n").at(-1);
        if (/(#|>)$/.test(last) && !/^>$/.test(last)) return true;
      }
      return false;
    };
    const watching = new Set(), transcript = [];
    const enter = async (node, command, click) => {
      if (watching.delete(node)) { await page.locator(`[data-name="${node}"]`).click(); await page.keyboard.press("Control+c"); await settle(); }
      if (click) await click(); else { await page.locator(`[data-name="${node}"]`).click(); await settle(3000); await page.keyboard.insertText(command); }
      await page.waitForTimeout(350);
      const before = (await screen()).length;
      await page.keyboard.press("Enter");
      if (/^tcpdump(?!.*-c )/.test(command)) { watching.add(node); await page.waitForTimeout(700); }
      else if (/^tcpdump/.test(command)) watching.add(node);
      else if (!await settle(16000)) transcript.push(`${node}: 終わらない ${command}`);
      transcript.push(`${node}$ ${command.split("\n")[0]}\n${(await screen()).slice(before).trim()}`);
    };
    // 手順の中で設定し終えた機器を控え、「自分で設定する」手順では残りの機器に答えを入れる
    const setting = /^(ip addr add|ip route add|network |wg set|nft )/;
    for (const step of lab.steps) step.changes = new Set(step.commands.filter(([, command]) => setting.test(command)).map(([node]) => node));
    for (const [i, step] of lab.steps.entries()) {
      if (!step.commands.length) {
        for (const [node, commands] of Object.entries(lab.solution)) {
          if (node === "*" || lab.steps.slice(0, i).some(s => s.changes?.has(node))) continue;
          for (const command of commands) await enter(node, command.replace('"$(cat /etc/wireguard/peer)"', "$PEER"));
        }
        continue;
      }
      const buttons = page.locator("li.step").nth(i).locator(".command");
      for (const [j, [node, command]] of step.commands.entries()) {
        if (command.startsWith("PEER=")) {
          const key = async name => { await page.locator(`[data-name="${name}"]`).click(); await page.waitForTimeout(200); return (await screen()).match(/[A-Za-z0-9+/]{43}=/)[0]; };
          const [a, b] = [await key("router-site-a"), await key("router-site-b")];
          await enter("router-site-a", `PEER=${b}`);
          await enter("router-site-b", `PEER=${a}`);
          continue;
        }
        await enter(node, command, () => buttons.nth(j).click());
      }
    }
    await page.waitForTimeout(1500);
    if (shots) await page.screenshot({ path: `${shots}/lab-${lab.id}.png` });
    const drops = [...new Set(await page.locator("#packet-rows .drop td:nth-child(3)").allTextContents())];
    // 発展の手順で構成が変わるので、判定は答えを設定し直した状態で行う
    await page.locator("summary").click();
    await page.getByRole("button", { name: "最初に戻して答えを設定する" }).click();
    await page.waitForTimeout(300);
    await ready();
    await page.getByRole("button", { name: "できたか確かめる" }).click();
    await page.waitForFunction(() => /できました|項目/.test(document.querySelector(".result").textContent), null, { timeout: 60000 });
    report.push({ lab: lab.id, result: await page.locator(".result").textContent(), errors, drops, transcript });
    page.off("pageerror", onError);
  }
  return report;
}
