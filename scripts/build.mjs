// Dựng trang xem design tĩnh từ bản chép canvas trong src/.
// 1. Ghép thành phần dùng chung (MobileHeader, Sidebar, TopNav, NavDrawer, NotifPanel) vào từng màn, bỏ bộ chạy của canvas, ghi dist/frames/<id>.html.
// 2. Chụp ảnh thu nhỏ từng màn vào dist/thumbs/<id>.jpg.
// 3. Ghi dist/data.json cho trang xem và chép trang xem (viewer/) vào dist/.
import { chromium } from 'playwright';
import { readFile, writeFile, mkdir, cp, rm, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SRC = path.join(ROOT, 'src/project');
const DIST = path.join(ROOT, 'dist');
const COMPONENTS = ['MobileHeader', 'Sidebar', 'TopNav', 'NavDrawer', 'NotifPanel'];
const THUMB_MAX_W = 720;
const only = process.argv.slice(2); // dựng thử vài màn: node scripts/build.mjs G01 S14-mobile

const canvas = JSON.parse(await readFile(path.join(SRC, 'canvas.json'), 'utf8'));
const meta = JSON.parse(await readFile(path.join(ROOT, 'src/meta.json'), 'utf8'));

await rm(DIST, { recursive: true, force: true });
await mkdir(path.join(DIST, 'frames'), { recursive: true });
await mkdir(path.join(DIST, 'thumbs'), { recursive: true });
await mkdir(path.join(DIST, 'assets'), { recursive: true });

// CSS: đổi đường dẫn ảnh /_blob/<id> của canvas sang tệp trong assets/.
for (const css of ['aquora.css', 'aquora-stage.css']) {
  let text = await readFile(path.join(SRC, css), 'utf8');
  for (const [id, file] of Object.entries(meta.blobs ?? {})) text = text.replaceAll(`/_blob/${id}`, file);
  await writeFile(path.join(DIST, 'assets', css), text);
}
await cp(path.join(ROOT, 'src/assets'), path.join(DIST, 'assets'), { recursive: true });

const components = {};
for (const name of COMPONENTS) components[name] = await readFile(path.join(SRC, `${name}.dc.html`), 'utf8');

const browser = await chromium.launch();
const ctx = await browser.newContext();
const page = await ctx.newPage();
await page.setContent('<!doctype html><html><head></head><body></body></html>');

// Chạy trong trình duyệt: dựng một màn .dc.html thành { head, body, lang, title }.
function renderInBrowser({ source, components }) {
  class DCLogic { constructor(props) { this.props = props ?? {}; } renderVals() { return {}; } }
  const parse = (html) => new DOMParser().parseFromString(html, 'text/html');
  const evalExpr = (expr, vals) => {
    const e = expr.trim();
    if (e === 'true') return true;
    if (e === 'false') return false;
    if (e === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(e)) return Number(e);
    const q = e.match(/^(['"])(.*)\1$/);
    if (q) return q[2];
    return e.split('.').reduce((o, k) => (o == null ? undefined : o[k]), vals);
  };
  const interp = (s, vals) => s.replace(/\{\{(.*?)\}\}/g, (_, e) => { const v = evalExpr(e, vals); return v == null || v === false ? '' : String(v); });
  const proc = (node, vals) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) { if (child.nodeValue.includes('{{')) child.nodeValue = interp(child.nodeValue, vals); continue; }
      if (child.nodeType !== 1) continue;
      if (child.localName === 'sc-if') {
        const raw = child.getAttribute('value') ?? '';
        const m = raw.match(/^\s*\{\{(.*)\}\}\s*$/);
        const v = m ? evalExpr(m[1], vals) : raw;
        if (v && v !== 'false') { proc(child, vals); child.replaceWith(...child.childNodes); } else child.remove();
        continue;
      }
      for (const a of [...child.attributes]) {
        if (!a.value.includes('{{')) continue;
        const m = a.value.match(/^\s*\{\{(.*)\}\}\s*$/);
        if (m) {
          const v = evalExpr(m[1], vals);
          if (v == null || v === false || typeof v === 'function') child.removeAttribute(a.name); else child.setAttribute(a.name, String(v));
        } else child.setAttribute(a.name, interp(a.value, vals));
      }
      proc(child, vals);
    }
  };
  const logicOf = (doc) => {
    const s = doc.querySelector('script[data-dc-script]');
    if (!s) return DCLogic;
    try { return new Function('DCLogic', `${s.textContent}\n;return Component;`)(DCLogic); } catch { return DCLogic; }
  };
  const valsOf = (Logic, props) => { const inst = new Logic(props); inst.props = props; return inst.renderVals() ?? {}; };

  const compDocs = {};
  for (const [name, html] of Object.entries(components)) compDocs[name] = parse(html);

  const renderComponent = (name, props) => {
    const doc = compDocs[name];
    const xdc = doc.querySelector('x-dc');
    const tpl = document.createElement('template');
    tpl.innerHTML = [...xdc.childNodes].filter((n) => n.localName !== 'helmet').map((n) => (n.nodeType === 1 ? n.outerHTML : n.textContent)).join('');
    proc(tpl.content, valsOf(logicOf(doc), props));
    return tpl.content;
  };

  const doc = parse(source);
  const xdc = doc.querySelector('x-dc');
  const helmet = xdc.querySelector(':scope > helmet');
  const headExtra = helmet ? helmet.innerHTML : '';
  helmet?.remove();
  proc(xdc, valsOf(logicOf(doc), {}));
  for (const imp of [...xdc.querySelectorAll('dc-import')]) {
    const name = imp.getAttribute('name');
    if (!compDocs[name]) continue;
    const props = {};
    for (const a of imp.attributes) if (a.name !== 'name' && !a.name.startsWith('hint-')) props[a.name] = a.value;
    imp.replaceWith(renderComponent(name, props));
  }
  const links = [...doc.head.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.getAttribute('href'));
  return {
    lang: doc.documentElement.getAttribute('lang') || 'vi',
    title: doc.title,
    links,
    headExtra,
    body: xdc.innerHTML,
  };
}

const ids = Object.keys(canvas.boards).filter((f) => !only.length || only.includes(f.replace(/\.dc\.html$/, '')));
const frames = {};
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
for (const file of ids) {
  const id = file.replace(/\.dc\.html$/, '');
  const b = canvas.boards[file];
  const source = await readFile(path.join(SRC, file), 'utf8');
  const r = await page.evaluate(renderInBrowser, { source, components });
  const css = r.links.map((h) => `<link rel="stylesheet" href="${esc(h.replace(/^\.\//, '../assets/'))}">`).join('\n');
  const html = `<!doctype html>
<html lang="${esc(r.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=${b.w}">
<title>${esc(b.title || r.title)} · Classail Design</title>
${css}
${r.headExtra.trim()}
</head>
<body>
${r.body.trim()}
</body>
</html>
`;
  await writeFile(path.join(DIST, 'frames', `${id}.html`), html);
  frames[file] = { id, html, b };
}
await page.close();

// Ảnh thu nhỏ: chiều rộng tối đa THUMB_MAX_W, giữ đúng kích thước bảng trên canvas.
const shots = [...Object.values(frames)];
let done = 0;
// Font Google chỉ tải một lần rồi dùng lại cho mọi màn, để mạng chập chờn không làm hỏng lần dựng.
const fontCache = new Map();
const getFont = (url, headers) => {
  if (!fontCache.has(url)) {
    const load = async (left) => {
      try {
        const res = await fetch(url, { headers: { 'user-agent': headers['user-agent'] }, signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error(`${res.status} ${url}`);
        return { status: 200, contentType: res.headers.get('content-type') ?? undefined, headers: { 'access-control-allow-origin': '*' }, body: Buffer.from(await res.arrayBuffer()) };
      } catch (err) {
        if (left > 0) return load(left - 1);
        throw err;
      }
    };
    fontCache.set(url, load(3));
  }
  return fontCache.get(url);
};
const shoot = async ({ id, b }) => {
  const scale = Math.min(1, THUMB_MAX_W / b.w);
  const c = await browser.newContext({ viewport: { width: b.w, height: b.h }, deviceScaleFactor: scale });
  try {
    let fontError;
    await c.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, async (route) => {
      try { await route.fulfill(await getFont(route.request().url(), route.request().headers())); } catch (err) { fontError = err; await route.abort().catch(() => {}); }
    });
    const p = await c.newPage();
    await p.goto(pathToFileURL(path.join(DIST, 'frames', `${id}.html`)).href, { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    if (fontError) throw fontError;
    await p.screenshot({ path: path.join(DIST, 'thumbs', `${id}.jpg`), type: 'jpeg', quality: 82, clip: { x: 0, y: 0, width: b.w, height: b.h } });
  } finally {
    await c.close();
  }
};
const worker = async () => {
  while (shots.length) {
    const shot = shots.shift();
    try { await shoot(shot); } catch (err) { console.warn(`  chụp lại ${shot.id}: ${err.message.split('\n')[0]}`); await shoot(shot); }
    done++;
    if (done % 25 === 0) console.log(`  đã chụp ${done}/${ids.length}`);
  }
};
await Promise.all(Array.from({ length: 6 }, worker));
await browser.close();

// data.json cho trang xem.
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 10);
const pages = canvas.pages.map((pg) => ({
  id: pg.id,
  name: pg.name,
  frames: canvas.order
    .filter((f) => canvas.boards[f]?.page === pg.id && frames[f])
    .map((f) => {
      const { id, html, b } = frames[f];
      return { id, title: b.title || id, x: b.x, y: b.y, w: b.w, h: b.h, v: hash(html) };
    }),
  notes: (canvas.noteOrder ?? Object.keys(canvas.notes))
    .map((k) => ({ k, ...canvas.notes[k] }))
    .filter((n) => n.page === pg.id && typeof n.x === 'number' && typeof n.y === 'number')
    .map((n) => ({ kind: n.kind ?? 'sticky', text: n.text, x: n.x, y: n.y, w: n.w, maxW: n.maxW, fill: n.fill, size: n.size })),
})).filter((pg) => pg.frames.length);

await writeFile(path.join(DIST, 'data.json'), JSON.stringify({
  title: 'Classail Design',
  canvasVersion: meta.canvasVersion,
  exportedAt: meta.exportedAt,
  pages,
}));
for (const f of await readdir(path.join(ROOT, 'viewer'))) await cp(path.join(ROOT, 'viewer', f), path.join(DIST, f), { recursive: true });
if (existsSync(path.join(ROOT, 'src/assets/favicon.svg'))) await cp(path.join(ROOT, 'src/assets/favicon.svg'), path.join(DIST, 'favicon.svg'));
await writeFile(path.join(DIST, '.nojekyll'), '');
console.log(`Xong: ${ids.length} màn, ${pages.length} trang → dist/`);
