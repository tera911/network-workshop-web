// Linux（v86）を画面とは別のスレッドで動かす。
import { V86 } from "../v86/libv86.mjs";
import { machineOptions, createSender } from "./machine.js";

let machine, send, packed;

async function download() {
  const response = await fetch(new URL("../linux/state.bin", import.meta.url));
  if (!response.ok) throw new Error(`Linux の読み込みに失敗しました（${response.status}）`);
  const total = Number(response.headers.get("content-length"));
  const chunks = [];
  let loaded = 0;
  for (const reader = response.body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    postMessage({ type: "progress", loaded, total });
  }
  return new Blob(chunks);
}

async function restore() {
  await machine.stop();
  await machine.restore_state(await packed.arrayBuffer());
  send = createSender(machine);
  postMessage({ type: "ready" });
  machine.run();
}

const actions = {
  async start() {
    packed = await download();
    postMessage({ type: "downloaded" });
    machine = new V86({ ...machineOptions, autostart: false, wasm_path: new URL("../v86/v86.wasm", import.meta.url).href });
    machine.add_listener("virtio-console0-output-bytes", bytes => postMessage({ type: "output", bytes: new Uint8Array(bytes) }));
    await new Promise(resolve => machine.add_listener("emulator-ready", resolve));
    await restore();
  },
  reset: restore,
  input: ({ bytes }) => send(bytes),
};

onmessage = async ({ data }) => {
  try {
    await actions[data.type](data);
  } catch (error) {
    postMessage({ type: "error", message: error.message });
  }
};
