#!/usr/bin/env node
/**
 * Tải trước tài nguyên 3D về assets-cache/ (có resume — file có rồi thì bỏ qua).
 *
 *   node scripts/mirror-assets.mjs --core     # rig nhân vật + đồ khởi đầu + ảnh thu nhỏ của chúng (nhanh, ~1–2 phút)
 *   node scripts/mirror-assets.mjs --thumbs   # toàn bộ ảnh thu nhỏ item + bộ đôi (~60–70k ảnh, ~300–500 MB)
 *   node scripts/mirror-assets.mjs --models   # toàn bộ model 3D item (rất lớn, nhiều GB — tuỳ chọn)
 *   node scripts/mirror-assets.mjs --all      # tất cả (core + thumbs + models)
 *
 * Tuỳ chọn: --limit=N  --rps=3  --force
 * Lưu ý: server vẫn tự tải bù (lazy) tài nguyên nào chưa có khi người dùng mở web, nên KHÔNG bắt buộc
 * phải chạy --all. Đĩa trống cần thiết cho --all có thể lên tới hàng chục GB.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Origin } from '../backend/lib/origin.mjs';
import { readJson } from '../backend/lib/jsonstore.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DATA = path.join(ROOT, 'data');
const CACHE = path.join(ROOT, 'assets-cache');
const ORIGIN = (process.env.AU3D_ORIGIN || readJson(path.join(ROOT, 'config.json'), {})?.origin || 'https://au3d.live').replace(/\/+$/, '');
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const optVal = (name, def) => { const a = args.find(x => x.startsWith(`--${name}=`)); return a ? a.split('=').slice(1).join('=') : def; };
const RPS = Number(optVal('rps', process.env.MIRROR_RPS || 3));
const LIMIT = Number(optVal('limit', '0')) || 0;
const CORE = has('--core'), THUMBS = has('--thumbs'), MODELS = has('--models'), ALL = has('--all');
if (!CORE && !THUMBS && !MODELS && !ALL) { console.log('Dùng: node scripts/mirror-assets.mjs --core | --thumbs | --models | --all [--limit=N] [--rps=3]'); process.exit(0); }

const log = (...a) => console.log('[mirror-assets]', ...a);
const origin = new Origin({ origin: ORIGIN, cacheDir: CACHE, enabled: true, minIntervalMs: Math.round(1000 / Math.max(0.5, RPS)) });
const cfg = readJson(path.join(DATA, 'config.json'), {}) || {};

const stats = { ok: 0, skip: 0, fail: 0, bytes: 0, byKind: {} };
const fails = [];
function count(kind, ok, bytes, id) {
  const k = (stats.byKind[kind] ||= { ok: 0, skip: 0, fail: 0, bytes: 0 });
  if (ok === 'skip') { stats.skip++; k.skip++; return; }
  if (ok === 'ok') { stats.ok++; k.ok++; stats.bytes += bytes; k.bytes += bytes; return; }
  stats.fail++; k.fail++; if (fails.length < 200) fails.push([kind, id]);
}

async function doRaw(kind, id) {
  if (origin.has(kind, id)) { count(kind, 'skip'); return; }
  try { const raw = await origin.fetchRawGLB(kind, id); count(kind, 'ok', raw.length); }
  catch (e) { count(kind, 'fail', 0, id); if (stats.fail <= 8) log('  lỗi', kind, id, e.message); }
}
async function doThumb(oid) {
  if (origin.has('thumb', oid)) { count('thumb', 'skip'); return; }
  try { const b = await origin.fetchThumb(oid); count('thumb', 'ok', b.length); }
  catch (e) { count('thumb', 'fail', 0, oid); if (stats.fail <= 8) log('  lỗi thumb', oid, e.message); }
}

function catalogOids() {
  const set = new Set();
  const dir = path.join(DATA, 'catalog');
  if (!fs.existsSync(dir)) return set;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json') || f.startsWith('_')) continue;
    const d = readJson(path.join(dir, f));
    for (const it of d?.items || []) if (it?.oid) set.add(it.oid);
  }
  return set;
}
function coupleThumbs() {
  const set = new Set();
  const cs = readJson(path.join(DATA, 'couples', 'sets.json'));
  for (const it of cs?.items || []) {
    if (it.male_thumb_oid) set.add(it.male_thumb_oid);
    if (it.female_thumb_oid) set.add(it.female_thumb_oid);
  }
  return set;
}
function starterOids() {
  const set = new Set();
  for (const g of Object.values(cfg.starters || {})) for (const it of Object.values(g || {})) if (it?.oid) set.add(it.oid);
  // thêm vài oid mặc định phòng khi config thiếu
  for (const it of cfg.starters?.female ? Object.values(cfg.starters.female) : []) if (it?.oid) set.add(it.oid);
  return set;
}

async function pool(items, n, fn) {
  let i = 0, done = 0;
  const total = items.length;
  const tick = () => { done++; if (done % 250 === 0 || done === total) log(`  ${done}/${total} (ok=${stats.ok} skip=${stats.skip} fail=${stats.fail})`); };
  await Promise.all(Array.from({ length: Math.max(1, n) }, async () => {
    while (i < total) { const idx = i++; await fn(items[idx]); tick(); }
  }));
}

async function main() {
  const t0 = Date.now();
  const start = (list) => LIMIT > 0 ? list.slice(0, LIMIT) : list;
  const needCore = CORE || ALL, needThumbs = THUMBS || ALL, needModels = MODELS || ALL;

  if (needCore) {
    const rigs = ['rig_female', 'rig_male', 'rig_baby_female', 'rig_baby_male', 'studio_poses'];
    log('rigs:', rigs.join(', '));
    for (const r of rigs) await doRaw('r', r);
    const st = Array.from(starterOids());
    log('đồ khởi đầu:', st.length, 'món');
    await pool(st, 2, async (oid) => { await doRaw('m', oid); await doThumb(oid); });
  }
  if (needThumbs) {
    const th = new Set([...catalogOids(), ...coupleThumbs(), ...starterOids()]);
    const list = start(Array.from(th)).filter(o => !origin.has('thumb', o));
    log('thumbs cần tải:', list.length, `/ tổng ${th.size}`);
    await pool(list, Math.max(2, Math.min(6, RPS)), doThumb);
  }
  if (needModels) {
    const ms = new Set([...catalogOids(), ...starterOids()]);
    const list = start(Array.from(ms)).filter(o => !origin.has('m', o));
    log('models cần tải:', list.length, `/ tổng ${ms.size} — có thể rất lâu & tốn nhiều GB!`);
    await pool(list, 2, (oid) => doRaw('m', oid));
  }

  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, 'mirror-assets.json'), JSON.stringify({
    origin: ORIGIN, at: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), stats, fails,
  }, null, 2));
  log(`XONG trong ${Math.round((Date.now() - t0) / 1000)}s — tải mới ${stats.ok} file (${(stats.bytes / 1048576).toFixed(1)} MB), bỏ qua ${stats.skip}, lỗi ${stats.fail}`);
}
main().catch(e => { console.error(e); process.exit(1); });
