#!/usr/bin/env node
/**
 * Chụp toàn bộ dữ liệu danh mục của au3d.live về data/ để backend cục bộ phục vụ offline.
 *
 *   node scripts/mirror-data.mjs                # tất cả (config, catalog, subs, couples, extras)
 *   node scripts/mirror-data.mjs --only catalog # chỉ một phần: config|catalog|subs|couples|extras
 *   node scripts/mirror-data.mjs --force        # tải lại dù file đã có
 *
 * Kết quả:
 *   data/config.json                – /api/config
 *   data/portal-meta.json           – /api/portal/meta
 *   data/mat-fx.json                – /api/mat-fx
 *   data/fx-config.json             – /api/fx/config
 *   data/couples/sets.json          – toàn bộ /api/couple_sets (1483 bộ)
 *   data/couples/subs/<sub>.json    – danh sách id theo từng sub của bộ đôi
 *   data/catalog/<gender>__<slot>.json        – toàn bộ item (rút gọn) mỗi giới tính × ô đồ
 *   data/catalog/subs/<gender>__<slot>__<sub>.json – thứ tự oid theo sub lọc
 *   data/codes-seed.json            – vài mã công khai gần đây
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DATA = path.join(ROOT, 'data');
const ORIGIN = (process.env.AU3D_ORIGIN || 'https://au3d.live').replace(/\/+$/, '');
const FORCE = process.argv.includes('--force');
const onlyArg = process.argv.find(a => a.startsWith('--only'));
const ONLY = onlyArg ? new Set((onlyArg.includes('=') ? onlyArg.split('=')[1] : process.argv[process.argv.indexOf(onlyArg) + 1]).split(',')) : null;
const CONC = Number(process.env.MIRROR_CONCURRENCY || 3);
const PAGE_LIMIT = 48; // giới hạn tối đa của API gốc

const want = (name) => !ONLY || ONLY.has(name);
const log = (...a) => console.log('[mirror-data]', ...a);

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Giới hạn tốc độ toàn cục: au3d.live trả 429 nếu bắn quá nhanh. Mặc định ~3 request/giây.
const RPS = Math.max(0.5, Number(process.env.MIRROR_RPS || 3));
let nextSlot = 0;
async function rateGate() {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + Math.round(1000 / RPS);
  if (at > now) await sleep(at - now);
}
let rateLimitedUntil = 0;

async function fetchJson(url, tries = 10) {
  let last = '';
  for (let i = 0; i < tries; i++) {
    try {
      await rateGate();
      if (rateLimitedUntil > Date.now()) await sleep(rateLimitedUntil - Date.now());
      const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (au3d-mirror)' } });
      if (r.status === 429) {
        const ra = Number(r.headers.get('retry-after'));
        const waitMs = Math.max(5000, (Number.isFinite(ra) && ra > 0 ? ra * 1000 : 20_000));
        rateLimitedUntil = Date.now() + waitMs;
        last = 'HTTP 429 (chờ ' + Math.round(waitMs / 1000) + 's)';
        log('  429 — tạm nghỉ', Math.round(waitMs / 1000), 'giây');
        await sleep(waitMs);
        continue;
      }
      if (r.status === 404 || r.status === 403 || r.status === 422) return { status: r.status, data: null };
      if (!r.ok) { last = 'HTTP ' + r.status; await sleep(800 * (i + 1)); continue; }
      return { status: r.status, data: await r.json() };
    } catch (e) { last = e.message; await sleep(800 * (i + 1)); }
  }
  throw new Error(`fetch fail ${url}: ${last}`);
}
function saveJson(rel, obj) {
  const p = path.join(DATA, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, p);
}
function loadJson(rel) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, rel), 'utf8')); } catch { return null; }
}
function fresh(rel) {
  const p = path.join(DATA, rel);
  return !FORCE && fs.existsSync(p) && fs.statSync(p).size > 50;
}
async function pool(items, n, fn) {
  let i = 0, done = 0;
  const total = items.length;
  const run = async () => {
    while (i < total) {
      const idx = i++;
      try { await fn(items[idx], idx); } catch (e) { log('LỖI', items[idx], e.message); }
      if (++done % 200 === 0) log(`  tiến độ ${done}/${total}`);
    }
  };
  await Promise.all(Array.from({ length: n }, run));
}

// ── 1. config + meta + extras ───────────────────────────────
async function stepExtras() {
  const simple = [
    ['config.json', '/api/config', 'config'],
    ['portal-meta.json', '/api/portal/meta', 'meta'],
    ['mat-fx.json', '/api/mat-fx', 'mat-fx'],
    ['fx-config.json', '/api/fx/config', 'fx-config'],
  ];
  for (const [rel, api, name] of simple) {
    if (fresh(rel) && !(FORCE && ONLY?.has('config'))) { /* vẫn tải lại config/meta nếu thiếu */ log('có sẵn', rel); continue; }
    const { status, data } = await fetchJson(ORIGIN + api);
    if (data) { saveJson(rel, data); log('đã lưu', rel, JSON.stringify(data).length, 'bytes'); }
    else log('bỏ qua', api, status);
  }
  if (want('extras')) {
    // vài mã công khai gần đây để khởi tạo kho mã
    const r = await fetchJson(ORIGIN + '/api/codes/recent_public?limit=15');
    if (r.data?.codes) {
      saveJson('codes-seed.json', r.data.codes);
      log('đã lưu codes-seed.json:', r.data.codes.length, 'mã');
    } else log('codes-seed: không lấy được', r.status);
  }
}

// ── 2. catalog: toàn bộ item theo gender × slot ─────────────
async function fetchAllPages(makeUrl, pick, maxPages = 2000) {
  const first = await fetchJson(makeUrl(1));
  if (!first.data) return null;
  const pages = Math.min(Number(first.data.pages) || 1, maxPages);
  const out = pick(first.data);
  let nextPage = 2;
  const worker = async () => {
    while (true) {
      const pg = nextPage++;
      if (pg > pages) break;
      const r = await fetchJson(makeUrl(pg));
      if (r.data) out.push(...pick(r.data));
    }
  };
  await Promise.all(Array.from({ length: CONC }, worker));
  return out;
}

async function stepCatalog() {
  const cfg = loadJson('config.json');
  if (!cfg) throw new Error('Thiếu data/config.json — chạy --only config trước');
  const genders = ['female', 'male', 'baby_female', 'baby_male', 'couple_shared'];
  const slots = cfg.slot_order || ['hair', 'face', 'top', 'pants', 'shoes', 'set', 'acc_hand', 'acc_hair', 'guitar', 'wing', 'ring', 'pet', 'dj', 'platform', 'ride'];
  const jobs = [];
  for (const g of genders) {
    for (const s of slots) {
      const cnt = cfg.counts?.[g]?.[s] ?? 0;
      if (!cnt) continue;
      jobs.push({ g, s, cnt });
    }
  }
  log(`catalog: ${jobs.length} bảng (gender×slot), ${jobs.reduce((a, j) => a + j.cnt, 0)} item`);
  let sum = 0;
  await pool(jobs, CONC, async ({ g, s, cnt }) => {
    const rel = `catalog/${g}__${s}.json`;
    if (fresh(rel)) {
      const ex = loadJson(rel);
      if (ex && Array.isArray(ex.items) && ex.items.length >= Math.floor(cnt * 0.98)) { sum += ex.items.length; return; }
    }
    const items = await fetchAllPages(
      (page) => `${ORIGIN}/api/catalog?gender=${encodeURIComponent(g)}&slot=${encodeURIComponent(s)}&page=${page}&limit=${PAGE_LIMIT}`,
      (d) => d.items || [],
    );
    if (!items) { log('không lấy được', g, s); return; }
    const uniq = [];
    const seen = new Set();
    for (const it of items) { if (it && it.oid && !seen.has(it.oid)) { seen.add(it.oid); uniq.push({ oid: it.oid, name: it.name, year: it.year, isNew: !!it.isNew, isArchive: !!it.isArchive, covers: it.covers || [s] }); } }
    saveJson(rel, { gender: g, slot: s, total: uniq.length, items: uniq });
    sum += uniq.length;
    log(`  ${g}/${s}: ${uniq.length}/${cnt}`);
  });
  log('catalog xong, tổng item:', sum);
}

// ── 3. sub lọc của catalog ──────────────────────────────────
async function stepSubs() {
  const cfg = loadJson('config.json');
  const subcats = cfg?.subcats || {};
  const jobs = [];
  for (const [g, slots] of Object.entries(subcats)) {
    for (const [s, arr] of Object.entries(slots || {})) {
      for (const sc of arr || []) if (sc.key) jobs.push({ g, s, sub: sc.key, cnt: sc.count });
    }
  }
  log(`subs: ${jobs.length} bộ lọc`);
  await pool(jobs, CONC, async ({ g, s, sub, cnt }) => {
    const rel = `catalog/subs/${g}__${s}__${sub}.json`;
    if (fresh(rel)) {
      const ex = loadJson(rel);
      if (ex && Array.isArray(ex.oids) && ex.oids.length >= Math.floor((cnt || 0) * 0.98)) return;
    }
    const items = await fetchAllPages(
      (page) => `${ORIGIN}/api/catalog?gender=${encodeURIComponent(g)}&slot=${encodeURIComponent(s)}&sub=${encodeURIComponent(sub)}&page=${page}&limit=${PAGE_LIMIT}`,
      (d) => d.items || [],
    );
    if (!items) return;
    const oids = items.map(x => x.oid).filter(Boolean);
    saveJson(rel, { gender: g, slot: s, sub, total: oids.length, oids });
  });
  log('subs xong');
}

// ── 4. bộ đôi ───────────────────────────────────────────────
async function stepCouples() {
  const cfg = loadJson('config.json') || {};
  if (fresh('couples/sets.json')) {
    const ex = loadJson('couples/sets.json');
    if (ex?.items?.length >= Math.floor((cfg.couple_count || 0) * 0.98)) { log('couples có sẵn', ex.items.length); }
    else { await fetchCouples(cfg); }
  } else await fetchCouples(cfg);

  const subcats = cfg.couple_subcats || [];
  await pool(subcats.filter(x => x.key), CONC, async ({ key, count }) => {
    const rel = `couples/subs/${key}.json`;
    if (fresh(rel)) {
      const ex = loadJson(rel);
      if (ex?.ids?.length >= Math.floor((count || 0) * 0.98)) return;
    }
    const items = await fetchAllPages(
      (page) => `${ORIGIN}/api/couple_sets?sub=${encodeURIComponent(key)}&page=${page}&limit=${PAGE_LIMIT}`,
      (d) => d.items || [],
    );
    if (!items) return;
    saveJson(rel, { sub: key, total: items.length, ids: items.map(x => x.id).filter(Boolean) });
    log(`  couple sub ${key}: ${items.length}/${count}`);
  });
}
async function fetchCouples(cfg) {
  const items = await fetchAllPages(
    (page) => `${ORIGIN}/api/couple_sets?page=${page}&limit=${PAGE_LIMIT}`,
    (d) => d.items || [],
  );
  if (!items) return;
  const uniq = []; const seen = new Set();
  for (const it of items) if (it && it.id && !seen.has(it.id)) { seen.add(it.id); uniq.push(it); }
  saveJson('couples/sets.json', { total: uniq.length, items: uniq });
  log('couples xong:', uniq.length);
}

// ────────────────────────────────────────────────────────────
async function main() {
  fs.mkdirSync(DATA, { recursive: true });
  const t0 = Date.now();
  if (want('config') || want('extras')) await stepExtras();
  else if (!fs.existsSync(path.join(DATA, 'config.json'))) await stepExtras();
  if (want('catalog')) await stepCatalog();
  // bộ đôi (31 trang) nhanh hơn nhiều so với subs (211 bộ lọc) → làm trước để giao diện có dữ liệu bộ đôi sớm
  if (want('couples')) await stepCouples();
  if (want('subs')) await stepSubs();
  const sizes = {};
  for (const d of ['catalog', 'catalog/subs', 'couples']) {
    const p = path.join(DATA, d);
    if (fs.existsSync(p)) sizes[d] = fs.readdirSync(p).length;
  }
  saveJson('mirror-data.json', { origin: ORIGIN, at: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), files: sizes });
  log(`XONG trong ${Math.round((Date.now() - t0) / 1000)}s`, JSON.stringify(sizes));
}
main().catch(e => { console.error(e); process.exit(1); });
