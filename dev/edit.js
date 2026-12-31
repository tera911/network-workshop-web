// 手元で配信しているときだけ読み込む。保存した文章を画面に反映し、書き間違いと「この文を直す」を表示する。
const directory = document.currentScript.dataset.content;
const notice = Object.assign(document.createElement("pre"), { hidden: true });
notice.setAttribute("role", "alert");
notice.style.cssText = "position:fixed;inset:auto 0 0;z-index:9;margin:0;padding:12px 16px;background:#c0271c;color:#fff;font:14px/1.7 sans-serif;white-space:pre-wrap";
document.body.append(notice);

new EventSource("/dev/events").onmessage = ({ data }) => {
  const { changed, error } = JSON.parse(data);
  notice.textContent = error;
  notice.hidden = !error;
  if (changed && !error) dispatchEvent(new Event("content-changed"));
};

function addLinks() {
  for (const element of document.querySelectorAll("[data-source]:not([data-linked])")) {
    element.dataset.linked = "";
    const link = Object.assign(document.createElement("a"), { textContent: "この文を直す", href: `vscode://file${encodeURI(directory)}${element.dataset.source}` });
    link.style.cssText = "font-size:12px;color:#526771";
    element.prepend(link);
  }
}
if (directory) {
  new MutationObserver(addLinks).observe(document.body, { childList: true, subtree: true });
  addLinks();
}
