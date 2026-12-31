// Node.js の上で v86 を動かし、画面と同じ LabVM につなぐ。
import { readFileSync } from "node:fs";
import { V86 } from "../public/v86/libv86.mjs";
import { LabVM } from "../public/js/vm.js";
import { machineOptions, createSender } from "../public/js/machine.js";

export const root = new URL("..", import.meta.url).pathname;
export const load = file => { const b = readFileSync(root + file); return { buffer: b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; };

export function connect(options) {
  const machine = new V86({ ...machineOptions, wasm_path: root + "public/v86/v86.wasm", ...options });
  const vm = new LabVM({ send: createSender(machine) });
  machine.add_listener("virtio-console0-output-bytes", bytes => vm.receive(new Uint8Array(bytes)));
  return { machine, vm };
}

export async function restore() {
  const { machine, vm } = connect({ autostart: false });
  await new Promise(resolve => machine.add_listener("emulator-ready", resolve));
  const state = load("public/linux/state.bin").buffer;
  await machine.restore_state(state);
  machine.run();
  await vm.run("", `date -s @${Math.floor(Date.now() / 1000)}`);
  return { machine, vm };
}
