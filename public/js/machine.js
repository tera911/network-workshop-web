// 起動済みの状態を作る側と復元する側で、同じ値を使う必要がある設定。
export const machineOptions = {
  memory_size: 192 << 20,
  vga_memory_size: 2 << 20,
  virtio_console: true,
  disable_keyboard: true,
  disable_mouse: true,
  disable_speaker: true,
};

// v86 は Linux 側の受信バッファ（4KB が 16 個ほど）を超えた分を捨てるため、小分けにして間を空ける
export function createSender(machine) {
  const CHUNK = 2048, PER_TICK = 4, TICK_MS = 4;
  const queue = [];
  let timer = null;
  const flush = () => {
    for (let i = 0; i < PER_TICK && queue.length; i++) machine.bus.send("virtio-console0-input-bytes", queue.shift());
    timer = queue.length ? setTimeout(flush, TICK_MS) : null;
  };
  return bytes => {
    for (let at = 0; at < bytes.length; at += CHUNK) queue.push(bytes.slice(at, at + CHUNK));
    timer ??= setTimeout(flush, 0);
  };
}
