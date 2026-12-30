#!/usr/bin/env node
/**
 * bake-state.mjs — "chốt" cấu hình đang chỉnh trên web live vào data/db.json để đưa vào repo (và deploy lại).
 *
 * Vì gói Render Free dùng ổ đĩa tạm thời (mất dữ liệu khi ngủ/restart), mọi thay đổi bạn làm trong Admin
 * (cài đặt website, cài đặt màn hình LIVE, mã đồ mới tạo…) sẽ mất sau khi service khởi động lại —
 * TRỪ KHI bạn bake chúng vào repo bằng script này.
 *
 *   $env:LIVE_URL="https://au3d-live.onrender.com"; $env:ADMIN_PASS="..."; node scripts\bake-state.mjs
 *   node scripts\bake-state.mjs --deploy     # bake xong chạy luôn deploy-render.mjs (cần GITHUB_TOKEN + RENDER_API_KEY)
 *
 * Lưu ý bảo mật: repo GitHub là CÔNG KHAI (Render free cần repo public) → script sẽ tự BỎ phần tài khoản
 * (users, authSessions, email, mật khẩu) trước khi ghi vào data/db.json; chỉ giữ cấu hình site/live/codes/fx.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DB_FILE = path.join(ROOT, 'data', 'db.json');
const info = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'deploy-info.json'), 'utf8')); } catch { return {}; } })();

const args = process.argv.slice(2);
const arg = (name, def) => { const a = args.find(x => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : def; };
const LIVE = (arg('url', process.env.LIVE_URL || info.serviceUrl || '')).replace(/\/+$/, '');
const USER = arg('user', process.env.ADMIN_USER || 'admin');
const PASS = arg('pass', process.env.ADMIN_PASS || info.adminPass || '');
const DEPLOY = args.includes('--deploy');

if (!LIVE) { console.error('Thiếu LIVE_URL (vd: --url=https://au3d-live.onrender.com)'); process.exit(1); }
if (!PASS) { console.error('Thiếu ADMIN_PASS (--pass=... hoặc biến môi trường ADMIN_PASS)'); process.exit(1); }

const log = (...a) => console.log('[bake]', ...a);
const j = async (r) => { const t = await r.text(); try { return { s: r.status, d: JSON.parse(t) }; } catch { return { s: r.status, d: t }; } };

log('Đăng nhập admin trên', LIVE, '…');
// Render free có thể đang ngủ → chờ thức dậy (tối đa 90s)
let login = null;
for (let i = 0; i < 12; i++) {
  try {
    const r = await fetch(LIVE + '/api/admin/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: USER, pass: PASS }) });
    login = await j(r);
    if (login.s === 200 && login.d?.token) break;
    if (login.s === 401 || login.s === 429) break;
  } catch { /* đang thức dậy */ }
  log('  service có thể đang ngủ — thử lại sau 6s…');
  await new Promise(r => setTimeout(r, 6000));
}
if (!login || login.s !== 200 || !login.d?.token) {
  console.error('Không đăng nhập được admin:', login?.s, typeof login?.d === 'string' ? login.d.slice(0, 120) : (login?.d?.detail || ''));
  process.exit(1);
}
const exp = await j(await fetch(LIVE + '/api/admin/export', { headers: { 'x-admin-token': login.d.token } }));
if (exp.s !== 200 || !exp.d?.db) { console.error('Không lấy được db từ live:', exp.s, JSON.stringify(exp.d).slice(0, 200)); process.exit(1); }

const liveDb = exp.d.db;
// Bỏ dữ liệu nhạy cảm / tài khoản để không đưa lên repo công khai
const clean = {
  codes: liveDb.codes || {},
  users: {},
  authSessions: {},
  fx: liveDb.fx || {},
  media: liveDb.media || { photos: [], videos: [] },
  live: { settings: { ...(liveDb.live?.settings || {}) } },
  site: { ...(liveDb.site || {}) },
};
// Không bake mật khẩu API TikTok vào repo công khai
if (clean.live.settings.tiktokApiKey) { clean.live.settings.tiktokApiKey = ''; log('  (đã bỏ tiktokApiKey khỏi bản bake — nhập lại trên Render nếu cần)'); }
for (const c of Object.values(clean.codes)) { if (c && typeof c === 'object') { delete c.email; } }
// Không bake tài khoản admin (Render dùng env ADMIN_PASS) — các key khác giữ nguyên

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
fs.writeFileSync(DB_FILE, JSON.stringify(clean));
log(`✔ Đã ghi ${DB_FILE}: ${Object.keys(clean.codes).length} mã đồ, ${Object.keys(clean.fx).length} hồ sơ FX, cài đặt site + live.`);
log(`  site.hero_title = ${clean.site?.hero_title || ''}`);
log(`  site.tiktok_handle = ${clean.site?.tiktok_handle || ''}`);
log(`  live.scene = ${clean.live.settings.scene || 'neon'}`);

if (DEPLOY) {
  log('Chạy deploy-render.mjs để đẩy db.json mới lên GitHub & deploy lại…');
  const r = spawnSync(process.execPath, [path.join(HERE, 'deploy-render.mjs')], { cwd: ROOT, stdio: 'inherit', env: process.env });
  process.exit(r.status || 0);
} else {
  log('Xong. Chạy "node scripts\\deploy-render.mjs" để đưa cấu hình này vào repo (chỉ file db.json thay đổi + deploy lại).');
}
