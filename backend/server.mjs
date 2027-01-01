#!/usr/bin/env node
/**
 * AU3D Server — backend tự dựng cho bản clone au3d.live.
 *
 *  - Phục vụ frontend tĩnh đã mirror (public/) + API cục bộ (catalog, mã đồ, tài khoản, fx, premium…)
 *  - Giao thức tài nguyên 3D AU3D (session/ticket + ChaCha20), tự tải & cache GLB từ origin khi thiếu
 *  - Admin /admin: quản lý kết nối TikTok LIVE, màn hình phát live /stage, cài đặt website, upload code
 *  - WebSocket /ws cho màn hình live và admin
 *
 * Chạy: node backend/server.mjs      (PORT mặc định 8080)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

import { readJson, writeJson, createDebouncedSaver } from './lib/jsonstore.mjs';
import { Catalog } from './lib/catalog.mjs';
import { Origin } from './lib/origin.mjs';
import { AssetService } from './lib/assets.mjs';
import { Auth } from './lib/auth.mjs';
import { FxStore } from './lib/fx.mjs';
import { LiveEngine, GIFT_GUIDE } from './lib/live.mjs';
import { unzip } from './lib/unzip.mjs';
import { encryptEnvelope } from './lib/crypto-au3d.mjs';
import { EMPTY_GLB, TRANSPARENT_PNG } from './lib/fallback.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const CACHE_DIR = path.join(ROOT, 'assets-cache');
const ADMIN_DIR = path.join(HERE, 'admin');
const STAGE_DIR = path.join(HERE, 'stage');
const MUSIC_UP_DIR = path.join(DATA_DIR, 'music');   // nhạc admin tải lên từ máy (ổ tạm trên Render Free)
const MUSIC_LIB_DIR = path.join(PUBLIC_DIR, 'music'); // nhạc có sẵn trong repo
const LIVE_MEDIA_DIR = path.join(DATA_DIR, 'media'); // ảnh chụp / video do màn hình LIVE chụp & quay (ổ tạm trên Render Free)
const SCRIPTS_DIR = path.join(ROOT, 'scripts');
const DB_FILE = path.join(DATA_DIR, 'db.json');

// ───────────────────────── cấu hình ─────────────────────────
const CONFIG_FILE = path.join(ROOT, 'config.json');
const DEFAULT_CONFIG = {
  port: 8080,
  host: '0.0.0.0',
  origin: 'https://au3d.live',
  originAssets: true,
  admin: { user: 'admin', pass: 'admin123' },
};
let fileCfg = readJson(CONFIG_FILE, null);
if (!fileCfg) {
  fileCfg = DEFAULT_CONFIG;
  try { writeJson(CONFIG_FILE, fileCfg, true); } catch { /* ignore */ }
}
const CFG = {
  ...DEFAULT_CONFIG, ...fileCfg,
  admin: { ...DEFAULT_CONFIG.admin, ...(fileCfg.admin || {}) },
};
const PORT = Number(process.env.PORT || CFG.port || 8080);
const HOST = process.env.HOST || CFG.host || '0.0.0.0';
const ORIGIN = (process.env.AU3D_ORIGIN || CFG.origin || 'https://au3d.live').replace(/\/+$/, '');
const ORIGIN_ASSETS = process.env.AU3D_ORIGIN_ASSETS !== undefined ? process.env.AU3D_ORIGIN_ASSETS !== '0' : CFG.originAssets !== false;
const ADMIN_USER = process.env.ADMIN_USER || CFG.admin.user || 'admin';
let ADMIN_PASS = process.env.ADMIN_PASS || CFG.admin.pass || 'admin123';

// ───────────────────────── dữ liệu thay đổi (db.json) ─────────────────────────
const db = readJson(DB_FILE, null) || {};
for (const k of ['codes', 'users', 'authSessions', 'fx', 'media']) if (!db[k]) db[k] = {};
if (!db.media.photos) db.media.photos = [];
if (!db.media.videos) db.media.videos = [];
if (!db.live) db.live = { settings: {} };
if (!db.site) db.site = {};
const saveDb = createDebouncedSaver(DB_FILE, () => db, 350);

// seed vài mã công khai đầu tiên
if (Object.keys(db.codes).length === 0) {
  const seed = readJson(path.join(DATA_DIR, 'codes-seed.json'), []) || [];
  for (const c of seed) if (c?.code) db.codes[c.code] = { ...c, hits: Math.max(0, Number(c.hits) || 0) };
  saveDb.schedule();
}

// ───────────────────────── các module ─────────────────────────
const catalog = new Catalog(DATA_DIR);
const origin = new Origin({ origin: ORIGIN, cacheDir: CACHE_DIR, enabled: ORIGIN_ASSETS });
// Khi tắt tải bù từ origin (chế độ offline), các bộ random ưu tiên món đã có model trong cache
const isAvailableOid = (oid) => ORIGIN_ASSETS || origin.has('m', oid);
const assets = new AssetService(origin);
const auth = new Auth({ db, save: () => saveDb.schedule() });

const portalBase = readJson(path.join(DATA_DIR, 'portal-meta.json'), {}) || {};

// Cấu hình FX (bảng tên / vòng chân / sân Party) = snapshot gốc của au3d.live + ghi đè trong Admin → Cài đặt Website
function mergedFxConfig() {
  const base = readJson(path.join(DATA_DIR, 'fx-config.json'), {}) || {};
  const f = db.site?.fx || {};
  const out = { ok: true, ...base };
  for (const k of ['open_beta', 'paid_mode']) if (f[k] !== undefined) out[k] = !!f[k];
  for (const k of ['free_trial_hours', 'price_vnd', 'vip_month_vnd', 'vip_perm_vnd']) if (f[k] !== undefined) out[k] = Number(f[k]) || 0;
  for (const k of ['shop_banner_note', 'shop_contact_url', 'shop_contact_label', 'support_handle']) if (f[k] !== undefined) out[k] = String(f[k]);
  return out;
}
const fx = new FxStore({ dataDir: DATA_DIR, staticDir: path.join(PUBLIC_DIR, 'static'), db, save: () => saveDb.schedule(), getConfig: mergedFxConfig });

// Giá trị mặc định cho TOÀN BỘ cài đặt website — clone đúng theo cài đặt gốc của au3d.live
// (portal/meta + fx/config + slot_states/tester trong config), admin sửa được từng mục.
function defaultSite() {
  const base = portalBase;
  const cfgc = readJson(path.join(DATA_DIR, 'config.json'), {}) || {};
  const fxc = readJson(path.join(DATA_DIR, 'fx-config.json'), {}) || {};
  const handle = String(base.tiktok_live_handle || 'au3dlive').replace(/^@+/, '');
  const slotStates = { ...(cfgc.slot_states || cfgc.raw_slot_states || {}) };
  return {
    brand_short: base.brand_short || 'AU3D',
    site_brand: base.site_brand || 'AU3D.LIVE',
    hero_eyebrow: base.hero_eyebrow || '',
    hero_title: base.hero_title || '',
    hero_sub: base.hero_sub || '',
    hero_img_url: base.hero_img_url || '',
    tiktok_handle: handle,
    tester_access: !!base.tester_access,
    tester_mode: String(base.tester_mode || ''),
    live_session: { is_live: !!base.live_session?.is_live, banner_enabled: base.live_session?.banner_enabled !== false, viewers: Number(base.live_session?.viewers) || 0, text: base.live_session?.text || '' },
    announcement: { enabled: !!base.announcement?.enabled, text: base.announcement?.text || '', level: base.announcement?.level || 'promo', url: base.announcement?.url || '' },
    maintenance: { enabled: !!base.maintenance?.enabled, message: base.maintenance?.message || 'Hệ thống đang nâng cấp nhanh, mời bạn quay lại sau ít phút!' },
    tabs: { ...(base.tab_states || { dance: 'soon', shop: 'active', looks: 'active', codes: 'active', photos: 'active', videos: 'active', guide: 'active' }) },
    slots: { states: { ...slotStates } },
    fx: {
      open_beta: fxc.open_beta !== false, paid_mode: !!fxc.paid_mode, free_trial_hours: Number(fxc.free_trial_hours) || 24,
      price_vnd: Number(fxc.price_vnd) || 0, vip_month_vnd: Number(fxc.vip_month_vnd) || 0, vip_perm_vnd: Number(fxc.vip_perm_vnd) || 0,
      shop_banner_note: fxc.shop_banner_note || '', shop_contact_url: fxc.shop_contact_url || '', shop_contact_label: fxc.shop_contact_label || '',
      support_handle: fxc.support_handle || handle,
    },
  };
}
// Gộp mặc định vào db.site (giữ giá trị admin đã lưu, bổ sung khoá mới khi nâng cấp)
(function ensureSite() {
  const d = defaultSite(); const cur = db.site || {};
  const merged = {
    ...d, ...cur,
    live_session: { ...d.live_session, ...(cur.live_session || {}) },
    announcement: { ...d.announcement, ...(cur.announcement || {}) },
    maintenance: { ...d.maintenance, ...(cur.maintenance || {}) },
    tabs: { ...d.tabs, ...(cur.tabs || {}) },
    slots: { states: { ...d.slots.states, ...(cur.slots?.states || {}) } },
    fx: { ...d.fx, ...(cur.fx || {}) },
    _init: true,
  };
  const changed = !cur._init || JSON.stringify(merged) !== JSON.stringify(cur);
  db.site = merged;
  if (changed) saveDb.schedule();
})();

// ───────────────────────── WebSocket + Live engine ─────────────────────────
const wsClients = new Set();
const wss = new WebSocketServer({ noServer: true });
function broadcast(msg) {
  let s;
  try { s = JSON.stringify(msg); } catch { return; }
  for (const ws of wsClients) {
    if (ws.readyState === 1) { try { ws.send(s); } catch { /* ignore */ } }
  }
}
const heartbeat = setInterval(() => {
  for (const ws of wsClients) {
    if (ws.isAlive === false) { try { ws.terminate(); } catch { /* ignore */ } wsClients.delete(ws); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch { /* ignore */ }
  }
}, 30_000);
heartbeat.unref?.();

const log = (...a) => console.log(new Date().toLocaleTimeString('vi-VN'), ...a);
const live = new LiveEngine({
  dataDir: DATA_DIR,
  settings: db.live.settings || {},
  catalog,
  lookupCode: (code) => db.codes[String(code || '').toUpperCase()] || null,
  onBroadcast: (msg) => broadcast(msg),
  onSettings: (s) => { db.live.settings = { ...s }; saveDb.schedule(); },
  onLog: (...a) => log('[live]', ...a),
});
live.isAvailable = isAvailableOid;

// ───────────────────────── tiện ích HTTP ─────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.avif': 'image/avif',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
};

function sendJson(res, status, obj, headers = {}) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}
function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  const body = Buffer.from(text);
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'no-store' });
  res.end(body);
}
function sendBin(res, status, buf, type = 'application/octet-stream', headers = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': buf.length, ...headers });
  res.end(buf);
}
function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function readBody(req, limit = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Body quá lớn'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJsonBody(req, limit = 1024 * 1024) {
  const buf = await readBody(req, limit);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); } catch { throw Object.assign(new Error('JSON không hợp lệ'), { status: 400 }); }
}
function normalizeTt(v) {
  return String(v ?? '').trim().replace(/^@+/, '').toLowerCase().slice(0, 64);
}
function clientIp(req) { return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(); }

function serveFile(req, res, filePath, { cache = 'no-cache', download = false } = {}) {
  let stat;
  try { stat = fs.statSync(filePath); } catch { return false; }
  if (!stat.isFile()) return false;
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  const headers = { 'Content-Type': type, 'Cache-Control': cache, ETag: etag, 'Accept-Ranges': 'bytes' };
  if (download) headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(filePath))}`;
  if (req.method === 'GET' && req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return true; }
  const range = req.headers.range;
  if (range && /^bytes=\d*-\d*$/.test(range)) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    let start = m[1] === '' ? null : Number(m[1]);
    let end = m[2] === '' ? null : Number(m[2]);
    if (start === null && end !== null) { start = Math.max(0, stat.size - end); end = stat.size - 1; }
    if (start === null) start = 0;
    if (end === null || end >= stat.size) end = stat.size - 1;
    if (start > end || start >= stat.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); res.end(); return true;
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
    headers['Content-Length'] = end - start + 1;
    res.writeHead(206, headers);
    if (req.method === 'HEAD') res.end(); else fs.createReadStream(filePath, { start, end }).pipe(res);
    return true;
  }
  headers['Content-Length'] = stat.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') res.end(); else fs.createReadStream(filePath).pipe(res);
  return true;
}

// ───────────────────────── portal meta & site ─────────────────────────
function buildPortalMeta() {
  const base = portalBase;
  const st = db.site || {};
  const handle = String(st.tiktok_handle || 'au3dlive').replace(/^@+/, '');
  const tabs = { ...(base.tab_states || {}), ...(st.tabs || {}) };
  tabs.mix = 'active';
  const enabled_tabs = {};
  for (const k of ['mix', 'dance', 'shop', 'looks', 'codes', 'photos', 'videos', 'guide']) enabled_tabs[k] = k === 'mix' ? true : tabs[k] !== 'hidden';
  const ls = st.live_session || {};
  const heroImg = String(st.hero_img_url ?? base.hero_img_url ?? '').trim();
  return {
    ...base,
    ok: true,
    tester_access: !!st.tester_access,
    tester_mode: String(st.tester_mode || ''),
    brand_short: st.brand_short || base.brand_short || 'AU3D',
    site_brand: st.site_brand || base.site_brand || 'AU3D.LIVE',
    hero_eyebrow: st.hero_eyebrow ?? base.hero_eyebrow ?? '',
    hero_title: st.hero_title || base.hero_title || '',
    hero_sub: st.hero_sub || base.hero_sub || '',
    has_hero_img: !!heroImg,
    hero_img_url: heroImg,
    tiktok_live_handle: handle,
    tiktok_live_url: `https://www.tiktok.com/@${handle}/live`,
    announcement: { enabled: !!st.announcement?.enabled, text: String(st.announcement?.text || ''), level: st.announcement?.level || 'promo', url: String(st.announcement?.url || '') },
    live_session: {
      ...(base.live_session || {}),
      is_live: !!ls.is_live,
      banner_enabled: ls.banner_enabled !== false,
      channel: handle,
      url: `https://www.tiktok.com/@${handle}/live`,
      viewers: Math.max(0, Number(ls.viewers) || 0),
      text: String(ls.text || base.live_session?.text || ''),
    },
    maintenance: {
      enabled: !!st.maintenance?.enabled,
      raw_enabled: !!st.maintenance?.enabled,
      message: String(st.maintenance?.message || base.maintenance?.message || 'Hệ thống đang nâng cấp nhanh, mời bạn quay lại sau ít phút!'),
    },
    tab_states: tabs,
    raw_tab_states: tabs,
    enabled_tabs,
    counts: { ...(base.counts || {}), codes: Object.keys(db.codes).length },
  };
}
function sanitizeSitePatch(patch = {}) {
  const cur = db.site;
  const str = (v, n) => String(v ?? '').slice(0, n);
  const next = { ...cur };
  for (const k of ['brand_short', 'site_brand']) if (patch[k] !== undefined) next[k] = str(patch[k], 24).trim() || cur[k];
  for (const k of ['hero_eyebrow', 'hero_title']) if (patch[k] !== undefined) next[k] = str(patch[k], 120).trim();
  if (patch.hero_sub !== undefined) next.hero_sub = str(patch.hero_sub, 300).trim();
  if (patch.tiktok_handle !== undefined) {
    const h = str(patch.tiktok_handle, 40).trim().replace(/^@+/, '');
    if (/^[A-Za-z0-9._]{2,40}$/.test(h)) next.tiktok_handle = h;
  }
  if (patch.live_session && typeof patch.live_session === 'object') {
    next.live_session = {
      ...cur.live_session,
      is_live: !!patch.live_session.is_live,
      banner_enabled: patch.live_session.banner_enabled !== false,
      viewers: Math.max(0, Math.min(1e9, Number(patch.live_session.viewers) || 0)),
      text: patch.live_session.text !== undefined ? str(patch.live_session.text, 300) : cur.live_session?.text || '',
    };
  }
  if (patch.announcement && typeof patch.announcement === 'object') {
    next.announcement = {
      enabled: !!patch.announcement.enabled,
      text: str(patch.announcement.text, 200),
      level: ['promo', 'info', 'warn'].includes(patch.announcement.level) ? patch.announcement.level : 'promo',
      url: str(patch.announcement.url, 300),
    };
  }
  if (patch.maintenance && typeof patch.maintenance === 'object') {
    next.maintenance = { enabled: !!patch.maintenance.enabled, message: str(patch.maintenance.message, 300) || cur.maintenance?.message || '' };
  }
  if (patch.tabs && typeof patch.tabs === 'object') {
    const tabs = { ...(cur.tabs || {}) };
    for (const k of ['dance', 'shop', 'looks', 'codes', 'photos', 'videos', 'guide']) {
      if (patch.tabs[k] !== undefined && ['active', 'soon', 'maintenance', 'hidden'].includes(patch.tabs[k])) tabs[k] = patch.tabs[k];
    }
    next.tabs = tabs;
  }
  // ── các cài đặt còn lại clone từ au3d.live ──
  if (patch.hero_img_url !== undefined) next.hero_img_url = str(patch.hero_img_url, 400).trim();
  if (patch.tester_access !== undefined) next.tester_access = !!patch.tester_access;
  if (patch.tester_mode !== undefined) next.tester_mode = str(patch.tester_mode, 20).trim();
  if (patch.slots && typeof patch.slots === 'object' && patch.slots.states && typeof patch.slots.states === 'object') {
    const prev = cur.slots?.states || {};
    const states = { ...prev };
    const slotOrder = (readJson(path.join(DATA_DIR, 'config.json'), {})?.slot_order) || ['hair', 'face', 'top', 'pants', 'shoes', 'set', 'acc_hand', 'acc_hair', 'guitar', 'wing', 'ring', 'pet', 'dj', 'platform', 'ride'];
    for (const k of slotOrder) {
      const v = patch.slots.states[k];
      if (v !== undefined && ['active', 'maintenance', 'hidden', 'soon'].includes(v)) states[k] = v;
    }
    next.slots = { ...(cur.slots || {}), states };
  }
  if (patch.fx && typeof patch.fx === 'object') {
    const f = { ...(cur.fx || {}) }; const p = patch.fx;
    for (const k of ['open_beta', 'paid_mode']) if (p[k] !== undefined) f[k] = !!p[k];
    for (const k of ['free_trial_hours', 'price_vnd', 'vip_month_vnd', 'vip_perm_vnd']) {
      if (p[k] !== undefined && Number.isFinite(Number(p[k]))) f[k] = Math.max(0, Math.round(Number(p[k])));
    }
    if (f.free_trial_hours !== undefined) f.free_trial_hours = Math.min(720, f.free_trial_hours);
    if (f.price_vnd !== undefined) f.price_vnd = Math.min(1e9, f.price_vnd);
    if (p.shop_banner_note !== undefined) f.shop_banner_note = str(p.shop_banner_note, 200).trim();
    if (p.shop_contact_url !== undefined) f.shop_contact_url = str(p.shop_contact_url, 300).trim();
    if (p.shop_contact_label !== undefined) f.shop_contact_label = str(p.shop_contact_label, 60).trim();
    if (p.support_handle !== undefined) f.support_handle = str(p.support_handle, 40).trim().replace(/^@+/, '');
    next.fx = f;
  }
  return next;
}

// ───────────────────────── mã đồ (codes) ─────────────────────────
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function genCode() {
  let s = '';
  for (let i = 0; i < 4; i++) s += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  return s;
}
function publicCode(c) {
  const out = {
    code: c.code, display_code: c.display_code || '#' + c.code, gender: c.gender, is_couple: !!c.is_couple,
    ring: Number(c.ring) || 1, created_at: c.created_at || 0, hits: c.hits || 0,
  };
  if (c.outfit_name) out.outfit_name = c.outfit_name;
  if (c.is_couple) { out.male_slots = c.male_slots || {}; out.female_slots = c.female_slots || {}; if (c.slots) out.slots = c.slots; }
  else out.slots = c.slots || {};
  return out;
}
function createCode(body = {}) {
  const genderRaw = String(body.gender || 'female');
  const isCouple = genderRaw === 'couple' || genderRaw === 'baby_couple';
  const gender = isCouple ? 'couple' : ['female', 'male', 'baby_female', 'baby_male'].includes(genderRaw) ? genderRaw : 'female';
  let code;
  do { code = genCode(); } while (db.codes[code]);
  const now = Math.floor(Date.now() / 1000);
  const entry = {
    code, display_code: '#' + code, gender, is_couple: isCouple,
    ring: Math.max(0, Math.min(999, Number(body.ring) || 1)),
    outfit_name: String(body.outfit_name || '').trim().slice(0, 42),
    nickname: String(body.nickname || '').slice(0, 40),
    tiktok_id: normalizeTt(body.tiktok_id),
    created_at: now, hits: 0,
  };
  if (isCouple) {
    entry.male_slots = catalog.resolveSlots(body.male_slots || {});
    entry.female_slots = catalog.resolveSlots(body.female_slots || {});
    if (!Object.keys(entry.male_slots).length && !Object.keys(entry.female_slots).length) throw Object.assign(new Error('Bộ đồ trống.'), { status: 400 });
    if (body.slots) entry.slots = catalog.resolveSlots(body.slots);
  } else {
    entry.slots = catalog.resolveSlots(body.slots || {});
    if (!Object.keys(entry.slots).length) throw Object.assign(new Error('Bộ đồ trống.'), { status: 400 });
  }
  db.codes[code] = entry;
  saveDb.schedule();
  return entry;
}
function userHandleFromReq(req) {
  const token = parseCookies(req).au_auth;
  const u = auth.userByToken(token);
  if (!u) return { user: null, handle: '' };
  const handle = u.handle || (u.username || '').toLowerCase();
  return { user: u, handle };
}

// ───────────────────────── xử lý /api/* của website ─────────────────────────
const originApiCache = new Map(); // path -> {at, status, type, body}
async function proxyOriginApi(req, res, url) {
  if (req.method !== 'GET') { sendJson(res, 404, { detail: 'Not Found' }); return; }
  const key = url.pathname + url.search;
  const hit = originApiCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) {
    sendBin(res, hit.status, hit.body, hit.type || 'application/json; charset=utf-8', { 'X-Au3d-Proxy': 'cache' });
    return;
  }
  if (!origin.enabled) { sendJson(res, 404, { detail: 'Not Found' }); return; }
  try {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 8000);
    const r = await fetch(ORIGIN + key, { headers: { 'user-agent': 'Mozilla/5.0 (au3d-server)' }, signal: ac.signal });
    clearTimeout(t);
    const body = Buffer.from(await r.arrayBuffer());
    const type = r.headers.get('content-type') || 'application/json; charset=utf-8';
    if (/json|text/.test(type) && body.length < 2 * 1024 * 1024) {
      originApiCache.set(key, { at: Date.now(), status: r.status, type, body });
      if (originApiCache.size > 300) { const first = originApiCache.keys().next().value; originApiCache.delete(first); }
    }
    sendBin(res, r.status, body, type, { 'X-Au3d-Proxy': 'origin' });
  } catch {
    sendJson(res, 404, { detail: 'Not Found' });
  }
}

const DANCE_MAINT = { detail: 'Mục này đang tạm bảo trì hoặc sắp ra mắt.' };

async function handleApi(req, res, url) {
  const p = url.pathname;
  const m = req.method;
  const q = url.searchParams;

  // ── health check (Render / Docker / uptime monitor) ──
  if (p === '/api/health' && m === 'GET') {
    return sendJson(res, 200, {
      ok: true, app: 'au3d-server', up: Math.round(process.uptime()),
      memoryMB: Math.round(process.memoryUsage().rss / 1048576), node: process.version,
      live: { connected: live.connected, waiting: live.waiting, username: live.username || null },
    });
  }

  // ── cấu hình & meta ──
  if (p === '/api/config' && m === 'GET') {
    const cfg = readJson(path.join(DATA_DIR, 'config.json'), {}) || {};
    const st = db.site || {};
    const states = { ...(cfg.slot_states || {}), ...(cfg.raw_slot_states || {}), ...(st.slots?.states || {}) };
    const enabled_extras = { pet: states.pet === 'active', dj: states.dj === 'active', platform: states.platform === 'active', ride: states.ride === 'active' };
    return sendJson(res, 200, { ...cfg, slot_states: states, raw_slot_states: states, enabled_extras, tester_access: !!st.tester_access, tester_mode: String(st.tester_mode || '') });
  }
  if (p === '/api/portal/meta' && m === 'GET') return sendJson(res, 200, buildPortalMeta());
  if (p === '/api/mat-fx' && m === 'GET') return sendJson(res, 200, readJson(path.join(DATA_DIR, 'mat-fx.json'), {}) || {});

  // ── catalog / random / couple sets ──
  if (p === '/api/catalog' && m === 'GET') {
    return sendJson(res, 200, catalog.queryCatalog({
      gender: q.get('gender') || 'female', slot: q.get('slot') || 'hair', sub: q.get('sub') || '',
      q: q.get('q') || '', page: Number(q.get('page')) || 1, limit: Number(q.get('limit')) || 48,
    }));
  }
  if (p === '/api/random' && m === 'GET') {
    const gender = q.get('gender') || 'female';
    const useSet = q.get('use_set') === 'true' || q.get('use_set') === '1';
    const r = catalog.randomOutfit(gender, useSet, ORIGIN_ASSETS ? null : isAvailableOid);
    return sendJson(res, 200, { gender: r.gender, slots: r.slots });
  }
  if (p === '/api/couple_sets' && m === 'GET') {
    return sendJson(res, 200, catalog.queryCoupleSets({ sub: q.get('sub') || '', q: q.get('q') || '', page: Number(q.get('page')) || 1, limit: Number(q.get('limit')) || 48 }));
  }
  if (p === '/api/couple_sets/random' && m === 'GET') {
    return sendJson(res, 200, catalog.randomCoupleSet(q.get('sub') || ''));
  }

  // ── mã đồ ──
  if (p === '/api/codes' && m === 'POST') {
    const body = await readJsonBody(req);
    const entry = createCode(body);
    return sendJson(res, 200, { ...publicCode(entry), ok: true });
  }
  if (p === '/api/codes/recent_public' && m === 'GET') {
    const lim = Math.max(1, Math.min(15, Number(q.get('limit')) || 15));
    const codes = Object.values(db.codes).sort((a, b) => (b.created_at || 0) - (a.created_at || 0)).slice(0, lim).map(publicCode);
    return sendJson(res, 200, { ok: true, codes });
  }
  if (p.startsWith('/api/codes/by_user/') && m === 'GET') {
    let who = decodeURIComponent(p.slice('/api/codes/by_user/'.length));
    if (who === 'me') {
      const { handle } = userHandleFromReq(req);
      if (!handle) return sendJson(res, 401, { detail: 'Đăng nhập để mở tủ đồ.' });
      who = handle;
    }
    who = normalizeTt(who);
    const codes = Object.values(db.codes).filter(c => c.tiktok_id === who).sort((a, b) => (b.created_at || 0) - (a.created_at || 0)).map(publicCode);
    return sendJson(res, 200, { ok: true, tiktok_id: who, codes });
  }
  if (p.startsWith('/api/codes/')) {
    const raw = decodeURIComponent(p.slice('/api/codes/'.length)).replace(/^#/, '').toUpperCase();
    if (!/^[A-Z0-9]{3,8}$/.test(raw)) return sendJson(res, 404, { detail: 'Không tìm thấy mã.' });
    const entry = db.codes[raw];
    if (!entry) return sendJson(res, 404, { detail: 'Không tìm thấy mã #' + raw });
    if (m === 'GET') {
      entry.hits = (entry.hits || 0) + 1;
      saveDb.schedule();
      return sendJson(res, 200, publicCode(entry));
    }
    if (m === 'DELETE') {
      const { handle } = userHandleFromReq(req);
      const byTt = normalizeTt(q.get('tiktok_id') || '');
      const can = isAdminReq(req) || (byTt && entry.tiktok_id && byTt === entry.tiktok_id) || (handle && entry.tiktok_id === handle);
      if (!can) return sendJson(res, 403, { detail: 'Không có quyền xoá mã này.' });
      delete db.codes[raw];
      saveDb.schedule();
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 405, { detail: 'Method Not Allowed' });
  }

  // ── ảnh thu nhỏ & face fx ──
  if (p.startsWith('/api/thumb/') && m === 'GET') {
    const oid = decodeURIComponent(p.slice('/api/thumb/'.length)).replace(/[^A-Za-z0-9_-]/g, '');
    if (!oid) return sendJson(res, 404, { detail: 'Not Found' });
    try {
      const buf = await origin.fetchThumb(oid);
      return sendBin(res, 200, buf, 'image/webp', { 'Cache-Control': 'public, max-age=604800' });
    } catch {
      // ảnh trong suốt 1×1 để giao diện không hiện icon ảnh lỗi (không cache để lần sau còn thử tải lại)
      return sendBin(res, 200, TRANSPARENT_PNG, 'image/png', { 'Cache-Control': 'no-store', 'X-Au3d-Fallback': '1' });
    }
  }
  if (p.startsWith('/api/face-fx/') && m === 'GET') {
    const parts = p.slice('/api/face-fx/'.length).split('/').map(decodeURIComponent);
    if (parts.length < 2) return sendJson(res, 404, { detail: 'Face FX not found' });
    try {
      const buf = await origin.fetchFaceFx(parts[0], parts[1]);
      return sendBin(res, 200, buf, sniffType(buf), { 'Cache-Control': 'public, max-age=604800' });
    } catch {
      return sendJson(res, 404, { detail: 'Face FX not found' });
    }
  }

  // ── giao thức tài nguyên 3D (session / ticket / m|r|a) ──
  if (p === '/api/session' && m === 'POST') {
    const cookies = parseCookies(req);
    let sid = cookies.au_sid;
    let s = sid ? assets.getSession(sid) : null;
    if (!s) {
      const created = assets.createSession();
      sid = created.sid; s = created;
      res.setHeader('Set-Cookie', `au_sid=${sid}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${4 * 3600}`);
    }
    return sendJson(res, 200, { ok: true, k: s.key.toString('base64'), exp: s.exp });
  }
  if (p === '/api/ticket' && m === 'POST') {
    const cookies = parseCookies(req);
    const s = cookies.au_sid ? assets.getSession(cookies.au_sid) : null;
    if (!s) return sendJson(res, 401, { detail: 'Phiên 3D chưa khởi tạo.' });
    const body = await readJsonBody(req);
    return sendJson(res, 200, assets.issueTickets(s.key, { oids: body.oids || [], rigs: body.rigs || [], anims: body.anims || [] }));
  }
  if ((p.startsWith('/api/m/') || p.startsWith('/api/r/') || p.startsWith('/api/a/')) && m === 'GET') {
    const kind = p[5];
    if (!['m', 'r', 'a'].includes(kind)) return sendJson(res, 404, { detail: 'Not Found' });
    const id = decodeURIComponent(p.slice(7));
    const ticket = q.get('t') || '';
    const cookies = parseCookies(req);
    const s = cookies.au_sid ? assets.getSession(cookies.au_sid) : null;
    if (!s) return sendJson(res, 401, { detail: 'Phiên 3D chưa khởi tạo.' });
    if (!assets.verifyTicket(s.key, kind, id, ticket)) return sendJson(res, 403, { detail: 'Vé tài nguyên không hợp lệ.' });
    try {
      const env = await assets.getEncrypted(s.key, kind, id, ticket);
      // vé nằm trong URL (gắn với phiên 3D) nên cache riêng 10 phút an toàn: tải lại / nhân vật quay lại không phải tải lại model
      return sendBin(res, 200, env, 'application/octet-stream', { 'Cache-Control': 'private, max-age=600' });
    } catch (e) {
      // Model item thiếu (offline / origin lỗi) → trả GLB rỗng hợp lệ để trang vẫn chạy với phần còn lại của bộ đồ.
      // Rig/animation thiếu thì không thể thay thế → báo lỗi để client tự xử lý.
      if (kind === 'm') {
        const env = encryptEnvelope(EMPTY_GLB, s.key, kind, id, ticket);
        return sendBin(res, 200, env, 'application/octet-stream', { 'Cache-Control': 'private, max-age=120', 'X-Au3d-Fallback': '1' });
      }
      return sendJson(res, 404, { detail: 'Không tải được tài nguyên: ' + String(e.message || e).slice(0, 120) });
    }
  }

  // ── tài khoản ──
  if (p === '/api/auth/me' && m === 'GET') {
    const token = parseCookies(req).au_auth;
    const u = auth.userByToken(token);
    return sendJson(res, 200, { user: auth.publicUser(u), registration_email: true, tester_access: false, progress: null });
  }
  if (p === '/api/auth/login' && m === 'POST') {
    const body = await readJsonBody(req);
    try {
      const r = auth.login(body);
      res.setHeader('Set-Cookie', `au_auth=${r.token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${30 * 86400}`);
      return sendJson(res, 200, { ok: true, user: r.user, progress: null });
    } catch (e) { return sendJson(res, e.status || 400, { detail: e.message }); }
  }
  if (p === '/api/auth/register' && m === 'POST') {
    const body = await readJsonBody(req);
    try {
      const r = auth.register(body);
      res.setHeader('Set-Cookie', `au_auth=${r.token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${30 * 86400}`);
      return sendJson(res, 200, { ok: true, user: r.user, progress: null });
    } catch (e) { return sendJson(res, e.status || 400, { detail: e.message }); }
  }
  if ((p === '/api/auth/logout' || p === '/api/auth/logout/') && (m === 'POST' || m === 'GET')) {
    auth.logout(parseCookies(req).au_auth);
    res.setHeader('Set-Cookie', 'au_auth=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
    return sendJson(res, 200, { ok: true });
  }
  if (p === '/api/auth/support' && m === 'GET') {
    return sendJson(res, 200, { channel: String(db.site.fx?.support_handle || db.site.tiktok_handle || 'au3dlive').replace(/^@+/, ''), admin_only: false });
  }
  if (p.startsWith('/api/auth/')) {
    return sendJson(res, 400, { detail: 'Chức năng này không dùng trên máy chủ riêng — hãy đăng ký / đăng nhập bằng tên đăng nhập và mật khẩu.' });
  }

  // ── hiệu ứng Premium (fx) ──
  if (p === '/api/fx/config' && m === 'GET') return sendJson(res, 200, mergedFxConfig());
  if (p.startsWith('/api/fx/user/') && m === 'GET') {
    try { return sendJson(res, 200, fx.state(decodeURIComponent(p.slice('/api/fx/user/'.length)))); }
    catch (e) { return sendJson(res, e.status || 400, { detail: e.message }); }
  }
  if (p.startsWith('/api/fx/') && m === 'POST') {
    const action = p.slice('/api/fx/'.length);
    const body = await readJsonBody(req);
    try {
      const tt = body.tiktok_id;
      if (action === 'claim') return sendJson(res, 200, fx.claim(tt, body.kind, body.item_id));
      if (action === 'equip') return sendJson(res, 200, fx.equip(tt, body.kind, body.item_id));
      if (action === 'party-message') return sendJson(res, 200, fx.setPartyMessage(tt, body.item_id, body.message));
      if (action === 'ring-name') return sendJson(res, 200, fx.setInscription(tt, 'ring', body.item_id, body.inscription));
      if (action === 'plate-name') return sendJson(res, 200, fx.setInscription(tt, 'nameplate', body.item_id, body.inscription));
      return sendJson(res, 404, { detail: 'Not Found' });
    } catch (e) { return sendJson(res, e.status || 400, { detail: e.message }); }
  }

  // ── premium (gói trả phí tắt giống bản gốc: open_beta) ──
  if (p === '/api/premium' && m === 'GET') {
    const { user, handle } = userHandleFromReq(req);
    return sendJson(res, 200, {
      open_beta: mergedFxConfig().open_beta !== false, paid_mode: !!mergedFxConfig().paid_mode, minutes: 15, plans: [], tier: 'standard', expires_at: null, permanent: false,
      orders: [], username: user?.username || null, handle: handle || null, quote: null,
    }, { 'X-Mix-Time': String(Date.now()) });
  }
  if (p === '/api/premium/orders' && m === 'POST') return sendJson(res, 400, { detail: 'paid_mode_off' });
  if (p.startsWith('/api/premium/orders/') && m === 'POST') return sendJson(res, 404, { detail: 'Không tìm thấy đơn.' });

  // ── biên đạo 3D: đang bảo trì/sắp ra mắt giống bản gốc ──
  if (p.startsWith('/api/dance/')) return sendJson(res, 403, DANCE_MAINT);

  // ── kho ảnh / video cá nhân ──
  if (p === '/api/media/photos' || p === '/api/media/videos') {
    const { handle } = userHandleFromReq(req);
    if (!handle) return sendJson(res, 401, { detail: 'Đăng nhập để mở kho cá nhân.' });
    const kind = p.endsWith('photos') ? 'photos' : 'videos';
    const all = (db.media[kind] || []).filter(x => !x.handle || x.handle === handle);
    const offset = Math.max(0, Number(q.get('offset')) || 0);
    const limit = Math.min(48, Math.max(1, Number(q.get('limit')) || 30));
    const needle = String(q.get('q') || '').trim().toLowerCase();
    const filtered = needle ? all.filter(x => JSON.stringify(x).toLowerCase().includes(needle)) : all;
    return sendJson(res, 200, { ok: true, items: filtered.slice(offset, offset + limit), total: filtered.length });
  }

  // ── bảng 21 món quà → chức năng (Hướng dẫn; Admin dùng để tạo nút thử) ──
  if (p === '/api/live/gifts' && m === 'GET') {
    return sendJson(res, 200, { ok: true, count: GIFT_GUIDE.length, gifts: GIFT_GUIDE });
  }

  // ── 72 mẫu bảng tên / vòng chân (Hướng dẫn: bt <mã>, vc <mã>) ──
  if (p === '/api/live/themes' && m === 'GET') {
    const themes = readJson(path.join(DATA_DIR, 'fx-themes.json'), {})?.themes || [];
    return sendJson(res, 200, { ok: true, count: themes.length, themes, ringOff: { id: 'tat', name: 'Không vòng' } });
  }

  // ── kho Ảnh chụp / Video công khai (lưu từ màn hình LIVE) ──
  if (p === '/api/live/gallery' && m === 'GET') {
    const kind = q.get('kind') === 'videos' ? 'videos' : 'photos';
    const list = (db.media?.[kind] || []).slice().sort((a, b) => (b.at || 0) - (a.at || 0));
    const lim = Math.min(96, Math.max(1, Number(q.get('limit')) || 48));
    return sendJson(res, 200, { ok: true, kind, total: list.length, items: list.slice(0, lim) });
  }

  // ── màn hình LIVE gửi ảnh chụp (2K) / video quay (webm/mp4) lên kho ──
  if (p === '/api/live/media' && m === 'POST') {
    return handleLiveMediaUpload(req, res, url);
  }

  // ── trạng thái live công khai ──
  if (p === '/api/live/state' && m === 'GET') {
    return sendJson(res, 200, { ok: true, state: live.publicState(), handle: db.site.tiktok_handle || 'au3dlive' });
  }

  // ── còn lại: thử chuyển tiếp sang origin (GET), không có thì 404 ──
  return proxyOriginApi(req, res, url);
}

async function handleLiveMediaUpload(req, res, url) {
  try {
    const q = url.searchParams;
    const kind = q.get('kind') === 'videos' ? 'videos' : 'photos';
    const limit = kind === 'videos' ? 80 * 1024 * 1024 : 15 * 1024 * 1024;
    const buf = await readBody(req, limit);
    if (!buf.length) return sendJson(res, 400, { detail: 'Tệp rỗng' });
    const ctype = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    let ext = 'bin';
    if (kind === 'photos') {
      if (ctype.includes('png') || (buf[0] === 0x89 && buf[1] === 0x50)) ext = 'png';
      else if (ctype.includes('jpeg') || ctype.includes('jpg') || (buf[0] === 0xff && buf[1] === 0xd8)) ext = 'jpg';
      else if (ctype.includes('webp') || buf.subarray(0, 4).toString('latin1') === 'RIFF') ext = 'webp';
      else return sendJson(res, 400, { detail: 'Ảnh phải là PNG / JPG / WebP' });
    } else {
      if (ctype.includes('mp4') || (buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70)) ext = 'mp4';
      else ext = 'webm';
    }
    const mode = String(q.get('mode') || 'single').slice(0, 20);
    const nickname = String(q.get('nickname') || 'Khách').slice(0, 60);
    const uniqueId = String(q.get('uniqueId') || 'khach').replace(/^@+/, '').slice(0, 60);
    const durationMs = Math.max(0, Number(q.get('durationMs')) || 0);
    const id = kind + '_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex');
    const dir = path.join(LIVE_MEDIA_DIR, kind);
    fs.mkdirSync(dir, { recursive: true });
    const file = `${id}.${ext}`;
    fs.writeFileSync(path.join(dir, file), buf);
    const rec = { id, kind: kind === 'videos' ? 'video' : 'photo', list: kind, handle: uniqueId.toLowerCase(), uniqueId, nickname, mode, url: `/media/live/${kind}/${file}`, bytes: buf.length, mime: ctype || (ext === 'png' ? 'image/png' : ext === 'jpg' ? 'image/jpeg' : ext === 'webm' ? 'video/webm' : 'video/mp4'), durationMs, at: Date.now(), source: 'live' };
    if (!db.media) db.media = {};
    if (!Array.isArray(db.media[kind])) db.media[kind] = [];
    db.media[kind].unshift(rec);
    if (db.media[kind].length > 300) db.media[kind].length = 300;
    saveDb.schedule();
    return sendJson(res, 200, { ok: true, item: rec });
  } catch (e) { return sendJson(res, e.status || 500, { detail: e.message || 'Lỗi lưu ảnh/video' }); }
}

function sniffType(buf) {
  if (!buf || buf.length < 4) return 'application/octet-stream';
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF') return 'image/webp';
  if (buf.subarray(0, 4).toString('latin1') === 'glTF') return 'model/gltf-binary';
  return 'application/octet-stream';
}

// ───────────────────────── admin ─────────────────────────
const adminTokens = new Map(); // token -> {user, exp}
const mirrorJobs = {};
const loginAttempts = new Map(); // ip -> {n, until}

function isAdminReq(req) {
  const token = req.headers['x-admin-token'] || parseCookies(req).au_admin;
  const s = token && adminTokens.get(token);
  if (!s) return false;
  if (s.exp < Date.now()) { adminTokens.delete(token); return false; }
  return true;
}
function requireAdmin(req, res) {
  if (isAdminReq(req)) return true;
  sendJson(res, 401, { detail: 'Chưa đăng nhập admin hoặc phiên đã hết hạn.' });
  return false;
}

function cacheStats() {
  const now = Date.now();
  if (cacheStats._c && now - cacheStats._at < 15_000) return cacheStats._c;
  let files = 0, bytes = 0;
  const walk = (dir) => {
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else { try { files++; bytes += fs.statSync(p).size; } catch { /* ignore */ } }
    }
  };
  walk(CACHE_DIR);
  cacheStats._c = { files, bytes };
  cacheStats._at = now;
  return cacheStats._c;
}

function tailFile(file, maxChars = 6000) {
  try {
    const st = fs.statSync(file);
    const start = Math.max(0, st.size - maxChars);
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(st.size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    fs.closeSync(fd);
    return buf.toString('utf8');
  } catch { return ''; }
}

function startMirrorJob(step) {
  const scriptOf = { site: 'mirror-site.mjs', data: 'mirror-data.mjs', assets: 'mirror-assets.mjs' };
  if (!scriptOf[step]) throw Object.assign(new Error('Bước không hợp lệ'), { status: 400 });
  if (mirrorJobs[step]?.running) return mirrorJobs[step];
  const logFile = path.join(DATA_DIR, `mirror-${step}.log`);
  const out = fs.openSync(logFile, 'a');
  fs.writeSync(out, `\n\n===== ${new Date().toLocaleString('vi-VN')} — bắt đầu mirror ${step} =====\n`);
  const args = [path.join(SCRIPTS_DIR, scriptOf[step]), ...(step === 'assets' ? ['--core'] : [])];
  const child = spawn(process.execPath, args, { cwd: ROOT, stdio: ['ignore', out, out], windowsHide: true });
  const job = { running: true, step, startedAt: Date.now(), logFile };
  mirrorJobs[step] = job;
  child.on('exit', (code) => { job.running = false; job.code = code; job.endedAt = Date.now(); try { fs.closeSync(out); } catch { /* ignore */ } log(`[mirror ${step}] kết thúc, code=${code}`); });
  child.on('error', (e) => { job.running = false; job.error = e.message; });
  return job;
}

function handleUpload(req, res, url) {
  const name = path.basename(String(url.searchParams.get('name') || 'upload.zip'));
  const target = String(url.searchParams.get('target') || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  return readBody(req, 300 * 1024 * 1024).then((buf) => {
    if (!buf.length) return sendJson(res, 400, { detail: 'File rỗng.' });
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const backupDir = path.join(DATA_DIR, 'backups', ts);
    let entries;
    if (/\.zip$/i.test(name) || (buf[0] === 0x50 && buf[1] === 0x4b)) {
      entries = unzip(buf);
    } else {
      // file đơn: lưu vào <target>/<tên file> (target rỗng = gốc public/)
      entries = [{ name: path.basename(name), data: buf }];
    }
    if (entries.length > 5000) return sendJson(res, 400, { detail: 'Gói có quá nhiều file (>5000).' });
    const written = [];
    let bytes = 0;
    for (const ent of entries) {
      let rel = ent.name.replace(/\\/g, '/').replace(/^\/+/, '');
      if (rel.startsWith('public/')) rel = rel.slice(7);
      if (target) rel = `${target}/${rel}`;
      const dest = path.resolve(PUBLIC_DIR, rel);
      if (dest !== PUBLIC_DIR && !dest.startsWith(PUBLIC_DIR + path.sep)) throw Object.assign(new Error('Đường dẫn không hợp lệ: ' + rel), { status: 400 });
      if (fs.existsSync(dest) && fs.statSync(dest).isFile()) {
        const bak = path.join(backupDir, rel);
        fs.mkdirSync(path.dirname(bak), { recursive: true });
        fs.copyFileSync(dest, bak);
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, ent.data);
      bytes += ent.data.length;
      if (written.length < 100) written.push(rel);
    }
    saveDb.flush?.();
    return sendJson(res, 200, { ok: true, name, files: entries.length, bytes, backup: ts, sample: written });
  }).catch((e) => sendJson(res, e.status || 400, { detail: e.message }));
}

async function handleAdminApi(req, res, url) {
  const p = url.pathname;
  const m = req.method;
  const q = url.searchParams;

  if (p === '/api/admin/login' && m === 'POST') {
    const ip = clientIp(req);
    const att = loginAttempts.get(ip);
    if (att && att.n >= 8 && att.until > Date.now()) return sendJson(res, 429, { detail: 'Thử quá nhiều lần — chờ 1 phút.' });
    const body = await readJsonBody(req);
    const user = String(body.user || body.username || '').trim();
    const pass = String(body.pass || body.password || '');
    const okUser = user === ADMIN_USER, okPass = pass === ADMIN_PASS;
    if (!okUser || !okPass) {
      const cur = loginAttempts.get(ip) || { n: 0, until: 0 };
      cur.n++; if (cur.n >= 8) { cur.until = Date.now() + 60_000; cur.n = 0; }
      loginAttempts.set(ip, cur);
      return sendJson(res, 401, { detail: 'Sai tài khoản hoặc mật khẩu admin.' });
    }
    const token = crypto.randomBytes(24).toString('hex');
    adminTokens.set(token, { user, exp: Date.now() + 24 * 3600 * 1000 });
    res.setHeader('Set-Cookie', `au_admin=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${24 * 3600}`);
    return sendJson(res, 200, { ok: true, token, user });
  }
  if (p === '/api/admin/me' && m === 'GET') {
    if (!isAdminReq(req)) return sendJson(res, 401, { ok: false });
    return sendJson(res, 200, { ok: true, user: ADMIN_USER });
  }
  if (p === '/api/admin/logout' && m === 'POST') {
    const token = req.headers['x-admin-token'] || parseCookies(req).au_admin;
    if (token) adminTokens.delete(token);
    res.setHeader('Set-Cookie', 'au_admin=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
    return sendJson(res, 200, { ok: true });
  }

  if (!requireAdmin(req, res)) return;

  if (p === '/api/admin/overview' && m === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      live: live.publicState(true),
      site: db.site,
      stats: { codes: Object.keys(db.codes).length, users: Object.keys(db.users).length, catalog: catalog.stats(), cache: cacheStats(), origin: origin.stats },
      urls: { site: '/', admin: '/admin', stage: '/stage', ws: '/ws', origin: ORIGIN },
      originAssets: ORIGIN_ASSETS,
      mirror: Object.fromEntries(Object.entries(mirrorJobs).map(([k, v]) => [k, { running: !!v.running, startedAt: v.startedAt, endedAt: v.endedAt, code: v.code }])),
    });
  }
  if (p === '/api/admin/live/state' && m === 'GET') return sendJson(res, 200, { ok: true, live: live.publicState(true) });

  // TikTok
  if (p === '/api/admin/tiktok/connect' && m === 'POST') {
    const body = await readJsonBody(req);
    try {
      const st = await live.connect(body.username, body.apiKey);
      return sendJson(res, 200, { ok: true, live: live.publicState(true), state: st });
    } catch (e) {
      return sendJson(res, 400, { detail: String(e.message || e), live: live.publicState(true) });
    }
  }
  if (p === '/api/admin/tiktok/disconnect' && m === 'POST') {
    const st = await live.disconnect();
    return sendJson(res, 200, { ok: true, live: live.publicState(true), state: st });
  }

  // ── kho nhạc nền: liệt kê bài có sẵn + bài đã tải lên, tải nhạc từ máy, xoá bài đã tải ──
  if (p === '/api/admin/music' && m === 'GET') {
    const files = [];
    const scan = (dir, prefix, builtin) => {
      try {
        for (const name of fs.readdirSync(dir)) {
          if (!/\.(mp3|ogg|m4a|wav|flac)$/i.test(name)) continue;
          const st = fs.statSync(path.join(dir, name));
          if (!st.isFile()) continue;
          const label = name === 'nhac-remix-tiktok-2027.mp3' ? 'Nhạc Remix TikTok 2027 — Top 20 Nhạc Hot TikTok (Ness Remix) ⭐ MẶC ĐỊNH'
            : name === 'homeland-zither.mp3' ? 'Homeland Zither (instrumental)'
            : name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
          files.push({ name, path: prefix + encodeURIComponent(name), builtin, size: st.size, mtime: Math.round(st.mtimeMs), label });
        }
      } catch { /* thư mục chưa có */ }
    };
    scan(MUSIC_LIB_DIR, '/music/', true);
    scan(MUSIC_UP_DIR, '/music/up/', false);
    files.sort((a, b) => (b.builtin - a.builtin) || (a.name === 'nhac-remix-tiktok-2027.mp3' ? -1 : b.mtime - a.mtime));
    return sendJson(res, 200, { ok: true, files, defaultTrack: '/music/nhac-remix-tiktok-2027.mp3', uploadDir: 'data/music' });
  }
  if (p === '/api/admin/music/upload' && m === 'POST') {
    const rawName = String(q.get('name') || 'nhac.mp3');
    const ext = (path.extname(rawName).toLowerCase().match(/^\.(mp3|ogg|m4a|wav|flac)$/) || ['.mp3'])[0];
    let base = rawName.slice(0, rawName.length - path.extname(rawName).length);
    base = base.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'nhac';
    const buf = await readBody(req, 150 * 1024 * 1024);
    if (!buf.length) return sendJson(res, 400, { detail: 'Tệp trống — hãy chọn tệp nhạc.' });
    if (buf.length > 150 * 1024 * 1024) return sendJson(res, 413, { detail: 'Tệp quá lớn (tối đa 150 MB).' });
    fs.mkdirSync(MUSIC_UP_DIR, { recursive: true });
    let saved = base + ext, n = 2;
    while (fs.existsSync(path.join(MUSIC_UP_DIR, saved))) saved = `${base}-${n++}${ext}`;
    fs.writeFileSync(path.join(MUSIC_UP_DIR, saved), buf);
    const label = saved.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim().slice(0, 80);
    return sendJson(res, 200, { ok: true, file: { name: saved, path: '/music/up/' + encodeURIComponent(saved), builtin: false, size: buf.length, mtime: Date.now(), label } });
  }
  if (p.startsWith('/api/admin/music/up/') && m === 'DELETE') {
    let name = ''; try { name = decodeURIComponent(p.slice('/api/admin/music/up/'.length)); } catch { name = ''; }
    if (!name || path.basename(name) !== name || !/\.(mp3|ogg|m4a|wav|flac)$/i.test(name)) return sendJson(res, 400, { detail: 'Tên tệp không hợp lệ.' });
    const file = path.join(MUSIC_UP_DIR, name);
    try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch (e) { return sendJson(res, 500, { detail: 'Không xoá được tệp: ' + e.message }); }
    return sendJson(res, 200, { ok: true });
  }

  // điều khiển màn hình live
  if (p === '/api/admin/live/settings' && m === 'POST') {
    const body = await readJsonBody(req);
    const s = live.updateSettings(body || {});
    return sendJson(res, 200, { ok: true, settings: s });
  }
  if (p === '/api/admin/live/clear' && m === 'POST') {
    live.clearStage();
    return sendJson(res, 200, { ok: true, live: live.publicState(true) });
  }
  if (p === '/api/admin/live/character/add' && m === 'POST') {
    const body = await readJsonBody(req);
    try {
      const ch = live.addCharacter(body);
      return sendJson(res, 200, { ok: true, character: ch, live: live.publicState(true) });
    } catch (e) { return sendJson(res, 400, { detail: e.message }); }
  }
  if (p === '/api/admin/live/character/remove' && m === 'POST') {
    const body = await readJsonBody(req);
    const ok = live.removeCharacter(body.id);
    return sendJson(res, 200, { ok, live: live.publicState(true) });
  }
  if (p === '/api/admin/live/queue/promote' && m === 'POST') {
    const body = await readJsonBody(req);
    const ok = live.promoteQueue(body.id);
    return sendJson(res, 200, { ok, live: live.publicState(true) });
  }
  if (p === '/api/admin/live/simulate' && m === 'POST') {
    const body = await readJsonBody(req);
    try { live.simulate(body || {}); return sendJson(res, 200, { ok: true, live: live.publicState(true) }); }
    catch (e) { return sendJson(res, 400, { detail: e.message }); }
  }
  if (p === '/api/admin/live/effect' && m === 'POST') {
    const body = await readJsonBody(req);
    const eff = live.triggerEffect({ kind: body.kind || 'custom', title: body.title, subtitle: body.subtitle });
    return sendJson(res, 200, { ok: true, effect: eff });
  }
  if (p === '/api/admin/live/party/end' && m === 'POST') {
    live.endParty();
    return sendJson(res, 200, { ok: true, live: live.publicState(true) });
  }
  if (p === '/api/admin/live/fx/skip' && m === 'POST') {
    live.skipMode();
    return sendJson(res, 200, { ok: true, live: live.publicState(true) });
  }
  if (p === '/api/admin/live/fx/clear' && m === 'POST') {
    live.clearModes();
    return sendJson(res, 200, { ok: true, live: live.publicState(true) });
  }
  if (p === '/api/admin/media/remove' && m === 'POST') {
    const body = await readJsonBody(req);
    const kind = body.kind === 'videos' ? 'videos' : 'photos';
    const list = db.media?.[kind] || [];
    const i = list.findIndex(x => x.id === body.id);
    if (i < 0) return sendJson(res, 404, { detail: 'Không tìm thấy ảnh/video.' });
    const [removed] = list.splice(i, 1);
    try {
      const rel = String(removed.url || '').replace(/^\/media\/live\//, '');
      const f = path.resolve(LIVE_MEDIA_DIR, rel);
      if (f.startsWith(LIVE_MEDIA_DIR + path.sep)) fs.unlinkSync(f);
    } catch { /* ignore */ }
    saveDb.schedule();
    return sendJson(res, 200, { ok: true });
  }

  // cài đặt website
  if (p === '/api/admin/site' && m === 'GET') return sendJson(res, 200, { ok: true, site: db.site, meta: buildPortalMeta() });
  if (p === '/api/admin/site' && m === 'POST') {
    const body = await readJsonBody(req);
    db.site = { ...sanitizeSitePatch(body), _init: true };
    if (body.tiktok_handle) live.updateSettings({ handle: db.site.tiktok_handle });
    saveDb.schedule();
    return sendJson(res, 200, { ok: true, site: db.site });
  }

  // mã đồ
  if (p === '/api/admin/codes' && m === 'GET') {
    const needle = String(q.get('q') || '').trim().toLowerCase();
    let list = Object.values(db.codes).sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
    if (needle) list = list.filter(c => [c.code, c.outfit_name, c.tiktok_id, c.nickname].join(' ').toLowerCase().includes(needle));
    return sendJson(res, 200, { ok: true, total: list.length, codes: list.slice(0, 200).map(c => ({ code: c.code, display_code: c.display_code || '#' + c.code, gender: c.gender, is_couple: !!c.is_couple, tiktok_id: c.tiktok_id || '', nickname: c.nickname || '', outfit_name: c.outfit_name || '', ring: c.ring || 1, created_at: c.created_at || 0, hits: c.hits || 0 })) });
  }
  if (p.startsWith('/api/admin/codes/') && m === 'DELETE') {
    const code = decodeURIComponent(p.slice('/api/admin/codes/'.length)).replace(/^#/, '').toUpperCase();
    if (!db.codes[code]) return sendJson(res, 404, { detail: 'Không tìm thấy mã.' });
    delete db.codes[code]; saveDb.schedule();
    return sendJson(res, 200, { ok: true });
  }
  if (p === '/api/admin/codes' && m === 'POST') {
    const body = await readJsonBody(req);
    try { const entry = createCode(body); return sendJson(res, 200, { ok: true, code: publicCode(entry) }); }
    catch (e) { return sendJson(res, e.status || 400, { detail: e.message }); }
  }

  // upload code (zip hoặc file đơn)
  if (p === '/api/admin/upload' && m === 'POST') return handleUpload(req, res, url);

  // mirror lại từ origin
  if (p === '/api/admin/mirror' && m === 'POST') {
    const body = await readJsonBody(req);
    try {
      const job = startMirrorJob(String(body.step || 'site'));
      return sendJson(res, 200, { ok: true, running: !!job.running, startedAt: job.startedAt });
    } catch (e) { return sendJson(res, e.status || 400, { detail: e.message }); }
  }
  if (p === '/api/admin/mirror/log' && m === 'GET') {
    const step = ['site', 'data', 'assets'].includes(q.get('step')) ? q.get('step') : 'site';
    return sendJson(res, 200, { ok: true, step, running: !!mirrorJobs[step]?.running, code: mirrorJobs[step]?.code, log: tailFile(path.join(DATA_DIR, `mirror-${step}.log`)) });
  }

  // xuất toàn bộ trạng thái (db.json) để "bake" vào repo / sao lưu — dùng cho scripts/bake-state.mjs
  if (p === '/api/admin/export' && m === 'GET') {
    return sendJson(res, 200, { ok: true, exportedAt: new Date().toISOString(), db });
  }

  // đổi mật khẩu admin
  if (p === '/api/admin/password' && m === 'POST') {
    const body = await readJsonBody(req);
    if (String(body.current || '') !== ADMIN_PASS) return sendJson(res, 400, { detail: 'Mật khẩu hiện tại không đúng.' });
    const next = String(body.next || '');
    if (next.length < 6) return sendJson(res, 400, { detail: 'Mật khẩu mới phải từ 6 ký tự.' });
    ADMIN_PASS = next;
    CFG.admin.pass = next;
    try { writeJson(CONFIG_FILE, { ...readJson(CONFIG_FILE, CFG), admin: { user: ADMIN_USER, pass: next } }, true); } catch { /* ignore */ }
    return sendJson(res, 200, { ok: true, note: 'Đã lưu vào config.json. Nếu chạy bằng biến môi trường ADMIN_PASS, hãy cập nhật lại biến đó.' });
  }

  return sendJson(res, 404, { detail: 'Not Found' });
}

// ───────────────────────── HTTP server ─────────────────────────
const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, `http://${req.headers.host || 'localhost'}`); }
  catch { return sendText(res, 400, 'Bad Request'); }
  const p = url.pathname;
  try {
    // API
    if (p.startsWith('/api/admin/')) return await handleAdminApi(req, res, url);
    if (p.startsWith('/api/')) return await handleApi(req, res, url);

    // health check ngoài /api (cho một số nền tảng chỉ chấp nhận đường dẫn gốc)
    if (p === '/healthz' && (req.method === 'GET' || req.method === 'HEAD')) return sendText(res, 200, 'ok');

    // nhạc admin tải lên từ máy → data/music (hỗ trợ Range để tua/phát mượt)
    if ((req.method === 'GET' || req.method === 'HEAD') && p.startsWith('/music/up/')) {
      let name = ''; try { name = decodeURIComponent(p.slice('/music/up/'.length)); } catch { name = ''; }
      if (name && path.basename(name) === name && /\.(mp3|ogg|m4a|wav|flac)$/i.test(name)) {
        if (serveFile(req, res, path.join(MUSIC_UP_DIR, name), { cache: 'public, max-age=3600' })) return;
      }
      return sendText(res, 404, 'Not Found');
    }

    // trang admin & stage
    if (p === '/admin' || p === '/admin/' || p === '/admin/index.html') {
      if (serveFile(req, res, path.join(ADMIN_DIR, 'index.html'), { cache: 'no-cache' })) return;
      return sendText(res, 404, 'Thiếu backend/admin/index.html');
    }
    if (p === '/stage' || p === '/stage/' || p === '/stage/index.html') {
      if (serveFile(req, res, path.join(STAGE_DIR, 'index.html'), { cache: 'no-cache' })) return;
      return sendText(res, 404, 'Thiếu backend/stage/index.html');
    }

    // ảnh chụp / video do màn hình LIVE tạo (data/media/<kind>/<file>)
    if ((req.method === 'GET' || req.method === 'HEAD') && p.startsWith('/media/live/')) {
      const rel = p.slice('/media/live/'.length);
      const parts = rel.split('/');
      if (parts.length === 2 && ['photos', 'videos'].includes(parts[0]) && /^[\w.-]+$/.test(parts[1]) && parts[1].indexOf('..') < 0 && path.basename(parts[1]) === parts[1]) {
        if (serveFile(req, res, path.join(LIVE_MEDIA_DIR, parts[0], parts[1]), { cache: 'public, max-age=86400' })) return;
      }
      return sendText(res, 404, 'Not Found');
    }

    // file tĩnh trong public/
    if (req.method === 'GET' || req.method === 'HEAD') {
      let rel;
      try { rel = decodeURIComponent(p); } catch { rel = p; }
      const safeRel = path.normalize(rel).replace(/^([/\\])+/, '');
      const file = path.resolve(PUBLIC_DIR, safeRel);
      if (file === PUBLIC_DIR || file.startsWith(PUBLIC_DIR + path.sep)) {
        if (safeRel && serveFile(req, res, file, { cache: /\.(webp|png|jpg|jpeg|ico|svg|mp4|webm|woff2?)$/i.test(file) ? 'public, max-age=86400' : 'no-cache' })) return;
      }
      // file tĩnh thiếu (/static/...) → tải bù từ origin và cache
      if (p.startsWith('/static/') && /\.(js|css|json|webp|png|jpe?g|svg|mp4|webm|mp3|woff2?)$/i.test(p)) {
        const fetched = await origin.fetchStatic(p, file).catch(() => null);
        if (fetched?.buf) return sendBin(res, 200, fetched.buf, fetched.contentType || MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', { 'Cache-Control': 'public, max-age=3600' });
        return sendText(res, 404, 'Not Found');
      }
      // Trang tĩnh clone từ web (/huong-dan, /phoi-do, /san-party…): public/<slug>/index.html
      if (!path.extname(p) && safeRel) {
        const dirIndex = path.resolve(PUBLIC_DIR, safeRel, 'index.html');
        if (dirIndex.startsWith(PUBLIC_DIR + path.sep) && serveFile(req, res, dirIndex, { cache: 'no-cache' })) return;
      }
      // SPA fallback (đường dẫn không có đuôi file)
      if (!path.extname(p)) {
        if (serveFile(req, res, path.join(PUBLIC_DIR, 'index.html'), { cache: 'no-cache' })) return;
      }
    }
    if (p === '/' || p === '') {
      if (serveFile(req, res, path.join(PUBLIC_DIR, 'index.html'), { cache: 'no-cache' })) return;
    }
    return sendText(res, 404, 'Not Found');
  } catch (e) {
    console.error('[server] lỗi', req.method, p, e);
    if (res.headersSent) { try { res.end(); } catch { /* ignore */ } }
    else sendJson(res, e.status || 500, { detail: e.message || 'Lỗi máy chủ' });
  }
});

server.on('upgrade', (req, socket, head) => {
  let pathname = '';
  try { pathname = new URL(req.url, 'http://x').pathname; } catch { /* ignore */ }
  if (pathname !== '/ws') { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});
wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  wsClients.add(ws);
  try { ws.send(JSON.stringify({ type: 'state', data: live.publicState() })); } catch { /* ignore */ }
  ws.on('close', () => wsClients.delete(ws));
  ws.on('error', () => wsClients.delete(ws));
});

server.listen(PORT, HOST, () => {
  log('════════════════════════════════════════════════════════');
  log(`  AU3D Server đang chạy tại http://localhost:${PORT}`);
  log(`  Trang web (clone) : http://localhost:${PORT}/`);
  log(`  Admin             : http://localhost:${PORT}/admin   (tài khoản: ${ADMIN_USER} / ${ADMIN_PASS === 'admin123' ? 'admin123 — hãy đổi trong config.json' : '••••••'})`);
  log(`  Màn hình LIVE     : http://localhost:${PORT}/stage   (OBS Browser Source 1080×1920)`);
  log(`  Kho danh mục      : ${catalog.stats().items} item / ${catalog.stats().coupleSets} bộ đôi · mã đồ: ${Object.keys(db.codes).length}`);
  log(`  Tài nguyên 3D     : cache ${cacheStats().files} file · tải bù từ ${ORIGIN_ASSETS ? ORIGIN : 'origin (TẮT)'}`);
  log('════════════════════════════════════════════════════════');
});

function shutdown() {
  try { saveDb.flush(); } catch { /* ignore */ }
  try { live.close(); } catch { /* ignore */ }
  clearInterval(heartbeat);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 800).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('uncaughtException', (e) => { console.error('[uncaught]', e); });
process.on('unhandledRejection', (e) => { console.error('[unhandled]', e); });
