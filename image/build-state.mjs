// Linux を一度起動し、起動し終えた状態を public/linux/state.bin（zstd）に保存する。
import { writeFileSync } from "node:fs";
import { constants, zstdCompressSync } from "node:zlib";
import { connect, load, root } from "../test/machine.mjs";

const { machine, vm } = connect({
  autostart: true,
  bios: load("image/seabios.bin"), vga_bios: load("image/vgabios.bin"),
  bzimage: load("image/out/vmlinuz"), initrd: load("image/out/initramfs.gz"),
  cmdline: "console=ttyS0 rdinit=/init ipv6.disable=1 mitigations=off tsc=reliable quiet loglevel=4 random.trust_cpu=on",
});
let log = "";
machine.add_listener("serial0-output-byte", byte => { log += String.fromCharCode(byte); });
const timeout = setTimeout(() => { console.error("起動しませんでした\n" + log); process.exit(1); }, 60000);
await new Promise(resolve => { vm.onReady = resolve; });
if (log.includes("failed")) { console.error(log); process.exit(1); }

// 空きメモリを 0 で埋めると、保存する状態がよく縮む
await vm.run("", "echo 3 > /proc/sys/vm/drop_caches; mkdir /z; mount -t tmpfs -o size=100% z /z; dd if=/dev/zero of=/z/z bs=1M count=$(( $(awk '/MemAvailable/{print $2}' /proc/meminfo) / 1024 - 12 )) 2>/dev/null; umount /z; rmdir /z; sync");
console.log((await vm.run("", "free -m")).output);
machine.stop();
const state = Buffer.from(await machine.save_state());
const packed = zstdCompressSync(state, { params: { [constants.ZSTD_c_compressionLevel]: 19 } });
writeFileSync(root + "public/linux/state.bin", packed);
console.log(`状態 ${(state.length / 1e6).toFixed(1)}MB、圧縮後 ${(packed.length / 1e6).toFixed(1)}MB`);
clearTimeout(timeout);
process.exit(0);
