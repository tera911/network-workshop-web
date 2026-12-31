// public/ を手元で配信する。使い方: node serve.mjs [ポート] [待ち受ける IP アドレス]
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { createReadStream, readFileSync, readdirSync, statSync, watchFile } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const path = file => fileURLToPath(new URL(file, import.meta.url));
const root = path("public"), content = path("public/content/");
const port = Number(process.argv[2] ?? 8000);
const address = process.argv[3] ?? "127.0.0.1";
const types = { ".html": "text/html; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".png": "image/png" };
// エディタで開くリンクは、この PC のブラウザで見ているときだけ付ける
const editScript = `<script defer src="/dev/edit.js" data-content="${address === "127.0.0.1" ? content : ""}"></script></head>`;

/* 文章の変更を、開いている画面に知らせる */
const listeners = new Set();
let error = "";
const send = (response, changed) => response.write(`data: ${JSON.stringify({ changed, error })}\n\n`);
const check = changed => execFile(process.execPath, [path("test/content.mjs")], (failure, output, problem) => {
  error = failure ? (output || problem).trim() : "";
  if (error) console.log(error);
  for (const response of listeners) send(response, changed);
});
for (const file of readdirSync(content)) watchFile(content + file, { interval: 300 }, () => check(true));
check(false);

createServer((request, response) => {
  try {
    const pathname = normalize(decodeURIComponent(new URL(request.url, "http://localhost").pathname));
    if (pathname === "/dev/events") {
      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      send(response, false);
      listeners.add(response);
      request.on("close", () => listeners.delete(response));
      return;
    }
    const file = pathname === "/dev/edit.js" ? path("dev/edit.js") : join(root, pathname.endsWith("/") ? `${pathname}index.html` : pathname);
    const headers = { "content-type": types[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" };
    if (extname(file) === ".html") {
      const html = readFileSync(file, "utf8").replace("</head>", () => editScript);
      response.writeHead(200, headers).end(html);
      return;
    }
    const { size } = statSync(file);
    response.writeHead(200, { ...headers, "content-length": size });
    createReadStream(file).pipe(response);
  } catch {
    response.writeHead(404).end("Not found");
  }
}).listen(port, address, () => console.log(`http://${address}:${port}/`));
