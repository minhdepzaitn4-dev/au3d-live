#!/usr/bin/env node
/**
 * mirror-pages.mjs — clone các TRANG TĨNH của au3d.live (Hướng dẫn, Phối đồ, Sân Party, Bảng tên…)
 * về public/<slug>/index.html + tải đủ ảnh/CSS mà các trang đó dùng (look-*.webp, stage-*.webp, gifts…),
 * và trích danh sách 31 sân Party 3D (kèm màu, mô tả, lệnh) → data/stages.json + public/stages.json.
 *
 *   node scripts/mirror-pages.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
const ORIGIN = (process.env.AU3D_ORIGIN || 'https://au3d.live').replace(/\/+$/, '');
const PAGES = ['huong-dan', 'phoi-do', 'phoi-do-nu', 'phoi-do-nam', 'phoi-do-baby', 'san-party', 'bang-ten-vong-chan'];
const RPS = Math.max(0.5, Number(process.env.MIRROR_RPS || 4));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let nextSlot = 0;
async function gate() { const now = Date.now(); const at = Math.max(now, nextSlot); nextSlot = at + Math.round(1000 / RPS); if (at > now) await sleep(at - now); }
const log = (...a) => console.log('[mirror-pages]', ...a);

async function fetchBuf(url, tries = 8) {
  let last = '';
  for (let i = 0; i < tries; i++) {
    try {
      await gate();
      const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (au3d-mirror-pages)' } });
      if (r.status === 429) { const ra = Number(r.headers.get('retry-after')) || 20; log('  429 — nghỉ', ra, 's'); await sleep(ra * 1000); continue; }
      if (!r.ok) { last = 'HTTP ' + r.status; if (r.status === 404) return null; await sleep(700 * (i + 1)); continue; }
      return Buffer.from(await r.arrayBuffer());
    } catch (e) { last = e.message; await sleep(600 * (i + 1)); }
  }
  throw new Error(`fetch fail ${url}: ${last}`);
}

function refsFrom(text) {
  const out = new Set();
  for (const m of text.matchAll(/(?:href|src|poster|data-src|content)=["']([^"']+)["']/g)) {
    const u = m[1];
    if (/^\/(?!\/)/.test(u) && !/^\/api\//.test(u)) out.add(u.split('#')[0]);
  }
  for (const m of text.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) { const u = m[1]; if (/^\/(?!\/)/.test(u)) out.add(u.split('#')[0]); }
  return out;
}
const isAsset = (u) => /^\/(?:static|uploads|gifts|rings)\//.test(u) && /\.(?:css|js|json|webp|png|jpe?g|svg|ico|mp4|webm|woff2?|gif)$/i.test(u.split('?')[0]);

async function main() {
  const t0 = Date.now();
  const pageHtml = {};
  const assets = new Set();
  for (const slug of PAGES) {
    const buf = await fetchBuf(`${ORIGIN}/${slug}`);
    if (!buf) { log('bỏ qua', slug, '(404)'); continue; }
    const html = buf.toString('utf8');
    pageHtml[slug] = html;
    const dir = path.join(PUBLIC, slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), buf);
    log('trang', `/${slug}`, buf.length, 'bytes');
    for (const u of refsFrom(html)) if (isAsset(u)) assets.add(u);
  }
  // css được các trang dùng → tải & quét url(...) bên trong
  for (const u of [...assets]) {
    if (!/\.css(?:\?|$)/i.test(u)) continue;
    const clean = u.split('?')[0];
    const dest = path.join(PUBLIC, clean.replace(/^\/+/, ''));
    if (!fs.existsSync(dest) || fs.statSync(dest).size < 10) {
      const b = await fetchBuf(ORIGIN + clean);
      if (b) { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, b); log('  css', clean, b.length); }
    }
    try { const css = fs.readFileSync(dest, 'utf8'); for (const r of refsFrom(css)) { if (/^\/static\//.test(r)) assets.add(r); } } catch { /* ignore */ }
  }
  // tải các asset còn thiếu
  const todo = [...assets].map(u => ({ url: u, rel: u.split('?')[0].replace(/^\/+/, '') })).filter(a => !a.rel.endsWith('.css') && !fs.existsSync(path.join(PUBLIC, a.rel)) || (fs.existsSync(path.join(PUBLIC, a.rel)) && fs.statSync(path.join(PUBLIC, a.rel)).size === 0));
  log('asset còn thiếu:', todo.length);
  let ok = 0, fail = 0, i = 0;
  const worker = async () => {
    while (i < todo.length) {
      const a = todo[i++];
      try { const b = await fetchBuf(ORIGIN + a.url.split('?')[0]); if (!b) { fail++; continue; } const dest = path.join(PUBLIC, a.rel); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, b); ok++; if (ok % 40 === 0) log('  đã tải', ok, '/', todo.length); }
      catch (e) { fail++; log('  lỗi', a.url, e.message.slice(0, 80)); }
    }
  };
  await Promise.all(Array.from({ length: 3 }, worker));
  log('asset xong: tải mới', ok, 'lỗi', fail);

  // ── danh sách 31 sân Party + màu từ fx_catalog.js ──
  const colors = {};
  try {
    const fx = fs.readFileSync(path.join(PUBLIC, 'static', 'fx_catalog.js'), 'utf8');
    for (const m of fx.matchAll(/\["([a-z_]+)","([^"]+)","(#[0-9a-fA-F]{6})","(#[0-9a-fA-F]{6})","([^"]+)","(fall|rise)","([^"]+)"\]/g)) {
      colors[m[1]] = { color: m[3], accent: m[4], symbol: m[5], mode: m[6] };
    }
  } catch { /* ignore */ }
  const stages = [{
    id: 'mix', kind: 'mix', name: 'Sàn mix AU3D (mặc định)', desc: 'Sàn nhảy chính của phòng mix trên web au3d.live — vòm đèn, đèn chùm, sàn tròn phát sáng.',
    cmd: '', img: '/static/hero_banner.webp', color: '#ff4fa3', accent: '#7c5cff', symbol: '✦',
  }];
  const html = pageHtml['san-party'] || '';
  for (const m of html.matchAll(/<li><img src="\/static\/stage-([a-z0-9_]+)\.webp"[^>]*><h3>([^<]+)<\/h3><p>([^<]+)<\/p><code>pt ([a-z0-9_]+)<\/code><\/li>/g)) {
    const id = m[1]; const c = colors[id] || {};
    stages.push({ id, kind: 'party', name: m[2], desc: m[3], cmd: 'pt ' + m[4], img: `/static/stage-${id}.webp`, color: c.color || '#ff4fa3', accent: c.accent || '#7c5cff', symbol: c.symbol || '✦', mode: c.mode || 'fall' });
  }
  fs.mkdirSync(DATA, { recursive: true });
  // giữ lại các sàn của au06.online (do scripts/mirror-au06.mjs thêm vào) nếu đã có
  let extra = [];
  try { extra = (JSON.parse(fs.readFileSync(path.join(DATA, 'stages.json'), 'utf8')).stages || []).filter(s => s.source === 'au06'); } catch { /* chưa có */ }
  const all = [...stages, ...extra];
  const out = { updatedAt: new Date().toISOString(), count: stages.length - 1, stages: all };
  fs.writeFileSync(path.join(DATA, 'stages.json'), JSON.stringify(out, null, 1));
  fs.writeFileSync(path.join(PUBLIC, 'stages.json'), JSON.stringify(out));
  log(`stages.json: ${all.length} sàn (mix + ${stages.length - 1} sân Party au3d.live + ${extra.length} sàn au06.online)`);
  log(`XONG trong ${Math.round((Date.now() - t0) / 1000)}s`);
}
main().catch(e => { console.error(e); process.exit(1); });
