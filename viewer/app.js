// Trang xem chỉ đọc: canvas kéo, thu phóng như Figma; bấm vào màn để xem HTML thật.
const $ = (id) => document.getElementById(id);
const stage = $('stage');
const world = $('world');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const MIN_S = 0.02;
const MAX_S = 4;
const LIVE_AT = 0.7; // từ mức này, màn đang thấy dùng HTML thật thay ảnh thu nhỏ
const LIVE_MAX = 10;

const data = await (await fetch('data.json', { cache: 'no-cache' })).json();
const pagesById = new Map(data.pages.map((p) => [p.id, p]));
let page = null;
let view = { x: 0, y: 0, s: 1 };
const saved = new Map(); // vị trí xem riêng từng trang
let frameEls = [];

$('ver').textContent = `Canvas ${data.canvasVersion} · xuất ${formatDate(data.exportedAt)}`;

function formatDate(iso) {
  const [y, m, d] = String(iso).split('-');
  return d && m && y ? `${d}/${m}/${y}` : iso;
}

// ---------- Danh sách trang ----------
function renderPages() {
  const nav = $('pages');
  nav.innerHTML = '';
  const groups = new Map();
  for (const p of data.pages) {
    const [group, ...rest] = p.name.split(' · ');
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push({ p, label: rest.join(' · ') || p.name });
  }
  for (const [group, items] of groups) {
    const g = document.createElement('div');
    g.className = 'group';
    g.textContent = group;
    nav.append(g);
    for (const { p, label } of items) {
      const a = document.createElement('a');
      a.className = 'page-link';
      a.href = `#/${p.id}`;
      a.dataset.page = p.id;
      a.innerHTML = `<span></span><small>${p.frames.length}</small>`;
      a.firstChild.textContent = label;
      nav.append(a);
    }
  }
}

// ---------- Vẽ một trang ----------
function showPage(id, { frame } = {}) {
  const next = pagesById.get(id) ?? data.pages[0];
  if (page && page.id !== next.id) saved.set(page.id, { ...view });
  const changed = page?.id !== next.id;
  page = next;
  document.title = `${page.name} · Classail Design`;
  $('crumb').textContent = page.name;
  for (const a of document.querySelectorAll('.page-link')) {
    if (a.dataset.page === page.id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  if (changed) {
    buildWorld();
    renderFrameList();
    const s = saved.get(page.id);
    if (s) setView(s); else fit(false);
  }
  if (frame) {
    const f = page.frames.find((x) => x.id === frame);
    if (f) { focusFrame(f, false); openViewer(f, false); }
  }
}

function buildWorld() {
  world.innerHTML = '';
  live.clear();
  const frag = document.createDocumentFragment();
  for (const n of page.notes) {
    const el = document.createElement('div');
    if (n.kind === 'title1') {
      el.className = 'note-title';
      el.style.left = `${n.x}px`;
      el.style.top = `${n.y}px`;
    } else {
      el.className = `note-sticky ${n.fill ?? ''} ${n.size === 's' ? 's' : ''}`;
      el.style.left = `${n.x}px`;
      el.style.top = `${n.y}px`;
      el.style.width = `${n.w ?? 360}px`;
    }
    el.textContent = n.text;
    frag.append(el);
  }
  frameEls = page.frames.map((f) => {
    const el = document.createElement('div');
    el.className = 'frame';
    el.style.cssText = `left:${f.x}px;top:${f.y}px;width:${f.w}px;height:${f.h}px`;
    el.dataset.id = f.id;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', `Xem màn ${f.title}`);
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.src = `thumbs/${f.id}.jpg?v=${f.v}`;
    const cap = document.createElement('div');
    cap.className = 'cap';
    cap.textContent = f.title;
    el.append(img, cap);
    frag.append(el);
    return { f, el };
  });
  world.append(frag);
}

function renderFrameList() {
  const q = $('filter').value.trim().toLowerCase();
  const ul = $('frames');
  ul.innerHTML = '';
  const list = page.frames.filter((f) => !q || f.title.toLowerCase().includes(q) || f.id.toLowerCase().includes(q));
  $('count').textContent = `(${list.length})`;
  for (const f of list) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.dataset.id = f.id;
    const [code, ...rest] = f.title.split(' ');
    b.innerHTML = '<b></b><span></span>';
    b.firstChild.textContent = code;
    b.lastChild.textContent = rest.join(' ') || `${f.w}×${f.h}`;
    b.title = `${f.title} · ${f.w}×${f.h}`;
    b.addEventListener('click', () => { focusFrame(f, true); closeSide(); });
    b.addEventListener('dblclick', () => openViewer(f));
    li.append(b);
    ul.append(li);
  }
}
$('filter').addEventListener('input', renderFrameList);

// ---------- Biến đổi canvas ----------
function setView(v) {
  view = { x: v.x, y: v.y, s: Math.min(MAX_S, Math.max(MIN_S, v.s)) };
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.s})`;
  world.style.setProperty('--s', view.s);
  const bs = 24 * Math.max(0.5, Math.min(2, view.s * 2));
  stage.style.backgroundSize = `${bs}px ${bs}px`;
  stage.style.backgroundPosition = `${view.x}px ${view.y}px`;
  $('zoomVal').textContent = `${Math.round(view.s * 100)}%`;
  scheduleLive();
}

let anim = 0;
function animateTo(target, smooth = true) {
  cancelAnimationFrame(anim);
  if (!smooth || reduceMotion) return setView(target);
  const from = { ...view };
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / 260);
    const e = 1 - Math.pow(1 - k, 3);
    setView({ x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, s: from.s + (target.s - from.s) * e });
    if (k < 1) anim = requestAnimationFrame(step);
  };
  anim = requestAnimationFrame(step);
}

function zoomAt(factor, cx, cy, smooth = false) {
  const s = Math.min(MAX_S, Math.max(MIN_S, view.s * factor));
  const k = s / view.s;
  const target = { x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k, s };
  smooth ? animateTo(target) : setView(target);
}

function bounds(frames) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const f of frames) {
    x0 = Math.min(x0, f.x); y0 = Math.min(y0, f.y - 40);
    x1 = Math.max(x1, f.x + f.w); y1 = Math.max(y1, f.y + f.h);
  }
  for (const n of frames === page.frames ? page.notes : []) {
    x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y);
  }
  return { x0, y0, x1, y1 };
}

function fitBox(b, smooth, pad = 48, maxS = 1) {
  const r = stage.getBoundingClientRect();
  const s = Math.min(maxS, (r.width - pad * 2) / (b.x1 - b.x0), (r.height - pad * 2) / (b.y1 - b.y0));
  animateTo({ s, x: (r.width - (b.x1 - b.x0) * s) / 2 - b.x0 * s, y: (r.height - (b.y1 - b.y0) * s) / 2 - b.y0 * s }, smooth);
}
function fit(smooth = true) { fitBox(bounds(page.frames), smooth); }

function focusFrame(f, smooth = true) {
  fitBox({ x0: f.x, y0: f.y - 30, x1: f.x + f.w, y1: f.y + f.h }, smooth, 40, 1);
  for (const b of document.querySelectorAll('.frames button')) b.classList.toggle('on', b.dataset.id === f.id);
  const el = frameEls.find((x) => x.f === f)?.el;
  if (el) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 900); }
}

// ---------- Màn HTML thật khi phóng to ----------
const live = new Map();
let liveQueued = false;
function scheduleLive() {
  if (liveQueued) return;
  liveQueued = true;
  setTimeout(() => { liveQueued = false; updateLive(); }, 120);
}
function updateLive() {
  if (!page) return;
  const r = stage.getBoundingClientRect();
  const want = new Set();
  if (view.s >= LIVE_AT) {
    const vis = frameEls.filter(({ f }) => {
      const x = f.x * view.s + view.x, y = f.y * view.s + view.y;
      return x < r.width && y < r.height && x + f.w * view.s > 0 && y + f.h * view.s > 0;
    });
    for (const { f } of vis.slice(0, LIVE_MAX)) want.add(f.id);
  }
  for (const [id, ifr] of live) if (!want.has(id)) { ifr.remove(); live.delete(id); }
  for (const { f, el } of frameEls) {
    if (!want.has(f.id) || live.has(f.id)) continue;
    const ifr = document.createElement('iframe');
    ifr.src = `frames/${f.id}.html?v=${f.v}`;
    ifr.title = f.title;
    ifr.tabIndex = -1;
    ifr.loading = 'lazy';
    ifr.style.opacity = '0';
    ifr.addEventListener('load', () => { ifr.style.opacity = '1'; });
    el.insertBefore(ifr, el.querySelector('.cap'));
    live.set(f.id, ifr);
  }
}

// ---------- Kéo, cuộn, chụm ----------
const pointers = new Map();
let drag = null;
let pinch = null;
let moved = false;

stage.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  stage.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  moved = false;
  cancelAnimationFrame(anim);
  if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, target: e.target };
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: view.s, vx: view.x, vy: view.y, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
    drag = null;
  }
});
stage.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const r = stage.getBoundingClientRect();
  if (pinch && pointers.size >= 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top;
    const s = Math.min(MAX_S, Math.max(MIN_S, pinch.s * (d / pinch.d)));
    const k = s / pinch.s;
    const pcx = pinch.cx - r.left, pcy = pinch.cy - r.top;
    setView({ s, x: cx - (pcx - pinch.vx) * k, y: cy - (pcy - pinch.vy) * k });
    moved = true;
  } else if (drag) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    moved = true;
    stage.classList.add('dragging');
    setView({ s: view.s, x: drag.vx + dx, y: drag.vy + dy });
  }
});
const endPointer = (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  stage.classList.remove('dragging');
  if (pointers.size < 2) pinch = null;
  if (pointers.size === 0) {
    if (!moved && drag && e.type === 'pointerup') {
      const el = drag.target.closest?.('.frame');
      if (el) openViewer(page.frames.find((f) => f.id === el.dataset.id));
    }
    drag = null;
  }
};
stage.addEventListener('pointerup', endPointer);
stage.addEventListener('pointercancel', endPointer);

stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  hideHint();
  const r = stage.getBoundingClientRect();
  if (e.ctrlKey || e.metaKey) {
    zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.01)), e.clientX - r.left, e.clientY - r.top);
  } else {
    const m = e.deltaMode ? 16 : 1;
    setView({ s: view.s, x: view.x - e.deltaX * m, y: view.y - e.deltaY * m });
  }
}, { passive: false });

function centerZoom(f) {
  const r = stage.getBoundingClientRect();
  zoomAt(f, r.width / 2, r.height / 2, true);
}
$('zoomIn').addEventListener('click', () => centerZoom(1.25));
$('zoomOut').addEventListener('click', () => centerZoom(0.8));
$('zoomVal').addEventListener('click', () => centerZoom(1 / view.s));
$('fitBtn').addEventListener('click', () => fit());

document.addEventListener('keydown', (e) => {
  if (e.target.matches('input')) return;
  if (!$('viewer').hidden) {
    if (e.key === 'Escape') closeViewer();
    if (e.key === 'ArrowRight') stepViewer(1);
    if (e.key === 'ArrowLeft') stepViewer(-1);
    return;
  }
  if (e.shiftKey && (e.code === 'Digit1')) { e.preventDefault(); fit(); }
  else if (e.shiftKey && e.code === 'Digit0') { e.preventDefault(); centerZoom(1 / view.s); }
  else if (e.key === '+' || e.key === '=') centerZoom(1.25);
  else if (e.key === '-') centerZoom(0.8);
});

let hintTimer = setTimeout(hideHint, 6000);
function hideHint() { clearTimeout(hintTimer); $('hintBar').classList.add('gone'); }
stage.addEventListener('pointerdown', hideHint, { once: true });

// ---------- Xem một màn ----------
let current = null;
let actual = false;
function openViewer(f, push = true) {
  if (!f) return;
  current = f;
  const v = $('viewer');
  v.hidden = false;
  const i = page.frames.indexOf(f);
  $('vPos').textContent = `${i + 1} / ${page.frames.length}`;
  $('vTitle').textContent = f.title;
  $('vMeta').textContent = `${page.name} · ${f.w}×${f.h}`;
  const url = `frames/${f.id}.html?v=${f.v}`;
  const ifr = $('vIframe');
  ifr.title = f.title;
  ifr.src = url;
  $('vOpen').href = url;
  layoutViewer();
  if (push) history.replaceState(null, '', `#/${page.id}/${f.id}`);
  $('vClose').focus();
}
function layoutViewer() {
  if (!current) return;
  const body = $('vBody').getBoundingClientRect();
  const pad = innerWidth <= 860 ? 24 : 48;
  const k = actual ? 1 : Math.min(1, (body.width - pad) / current.w);
  const ifr = $('vIframe');
  ifr.style.width = `${current.w}px`;
  ifr.style.height = `${current.h}px`;
  ifr.style.transform = `scale(${k})`;
  $('vFrame').style.width = `${current.w * k}px`;
  $('vFrame').style.height = `${current.h * k}px`;
  $('vFit').setAttribute('aria-pressed', String(actual));
  $('vFit').textContent = actual ? 'Vừa khung' : 'Thực tế 100%';
}
function stepViewer(d) {
  const i = page.frames.indexOf(current);
  const f = page.frames[(i + d + page.frames.length) % page.frames.length];
  openViewer(f);
  focusFrame(f, false);
}
function closeViewer() {
  $('viewer').hidden = true;
  $('vIframe').src = 'about:blank';
  history.replaceState(null, '', `#/${page.id}`);
  const el = frameEls.find((x) => x.f === current)?.el;
  current = null;
  stage.focus();
  if (el) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 900); }
}
$('vClose').addEventListener('click', closeViewer);
$('vPrev').addEventListener('click', () => stepViewer(-1));
$('vNext').addEventListener('click', () => stepViewer(1));
$('vFit').addEventListener('click', () => { actual = !actual; layoutViewer(); });
$('vBody').addEventListener('click', (e) => { if (e.target === $('vBody')) closeViewer(); });
$('vCopy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(location.href); toast('Đã sao chép link màn này'); }
  catch { toast('Không sao chép được, hãy chép từ thanh địa chỉ'); }
});
addEventListener('resize', () => { layoutViewer(); scheduleLive(); });

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2200);
}

// ---------- Thanh bên trên điện thoại ----------
function closeSide() { $('side').classList.remove('open'); $('menuBtn').setAttribute('aria-expanded', 'false'); }
$('menuBtn').addEventListener('click', () => {
  const open = $('side').classList.toggle('open');
  $('menuBtn').setAttribute('aria-expanded', String(open));
});
$('pages').addEventListener('click', (e) => { if (e.target.closest('.page-link')) closeSide(); });

// ---------- Địa chỉ #/<trang>/<màn> ----------
function route() {
  const [, pid, fid] = location.hash.split('/');
  if (!fid && !$('viewer').hidden) { $('viewer').hidden = true; $('vIframe').src = 'about:blank'; current = null; }
  showPage(pid && pagesById.has(pid) ? pid : data.pages[0].id, { frame: fid });
}
addEventListener('hashchange', route);
renderPages();
route();
