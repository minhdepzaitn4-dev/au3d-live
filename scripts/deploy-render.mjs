#!/usr/bin/env node
/**
 * deploy-render.mjs — tự động đưa AU3D Server lên Internet MIỄN PHÍ bằng GitHub + Render:
 *
 *   1. Tạo (hoặc dùng lại) repo GitHub công khai rồi đẩy TOÀN BỘ mã nguồn + public/ + data/ + assets-cache/
 *      bằng git (nếu máy chưa có git, script tự tải Git portable MinGit về dùng — không cần cài đặt).
 *   2. Tạo (hoặc cập nhật) Web Service trên Render (gói Free, không cần thẻ) trỏ vào repo đó,
 *      đặt biến môi trường (ADMIN_USER, ADMIN_PASS, NODE_VERSION, AU3D_ORIGIN_ASSETS…).
 *   3. Chờ Render build xong, kiểm tra /api/health rồi in ra link web / admin / màn hình LIVE.
 *
 * Cách dùng (PowerShell):
 *   $env:GITHUB_TOKEN="ghp_..."; $env:RENDER_API_KEY="rnd_..."; node scripts\deploy-render.mjs
 *
 * Biến môi trường:
 *   GITHUB_TOKEN        (bắt buộc)  GitHub classic PAT (scope `repo`) hoặc fine-grained có Contents + Administration (Read & write)
 *   RENDER_API_KEY      (bắt buộc)  API key của Render (Dashboard → Account Settings → API Keys, quyền Read & Write)
 *   GITHUB_REPO         tên repo (mặc định: au3d-live)
 *   GITHUB_BRANCH       nhánh (mặc định: main)
 *   RENDER_SERVICE_NAME tên service (mặc định: au3d-live)
 *   RENDER_REGION       khu vực (mặc định: singapore; tự thử oregon nếu lỗi)
 *   RENDER_OWNER_ID     workspace/owner id (tuỳ chọn — tự lấy workspace đầu tiên)
 *   ADMIN_USER          (mặc định: admin)
 *   ADMIN_PASS          mật khẩu admin mới (tuỳ chọn — tự sinh 16 ký tự nếu chưa có)
 *   ADMIN_PASS_KEEP=1   giữ mật khẩu đã lưu trong data/deploy-info.json (nếu có)
 *   RENDER_REPO_URL     dùng khi --skip-github (mặc định lấy từ data/deploy-info.json)
 *
 * Tuỳ chọn dòng lệnh: --skip-render (chỉ đẩy code lên GitHub), --skip-github (chỉ tạo/cập nhật trên Render)
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { unzip } from '../backend/lib/unzip.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const args = process.argv.slice(2);
const SKIP_RENDER = args.includes('--skip-render');
const SKIP_GITHUB = args.includes('--skip-github');
const INFO_FILE = path.join(ROOT, 'data', 'deploy-info.json');
const info = (() => { try { return JSON.parse(fs.readFileSync(INFO_FILE, 'utf8')); } catch { return {}; } })();

const log = (...a) => console.log('[deploy]', ...a);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// Token: ưu tiên biến môi trường, sau đó tới file data/deploy-secrets.json (được lưu sau lần deploy thành công đầu tiên; KHÔNG nằm trong git)
const SECRETS_FILE = path.join(ROOT, 'data', 'deploy-secrets.json');
const secrets = (() => { try { return JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf8')); } catch { return {}; } })();
const GH_TOKEN = (process.env.GITHUB_TOKEN || secrets.githubToken || '').trim();
const RG_TOKEN = (process.env.RENDER_API_KEY || secrets.renderApiKey || '').trim();
const REPO_NAME = (process.env.GITHUB_REPO || 'au3d-live').trim();
const BRANCH = (process.env.GITHUB_BRANCH || 'main').trim();
const SERVICE_NAME = (process.env.RENDER_SERVICE_NAME || 'au3d-live').trim();
const REGION = (process.env.RENDER_REGION || 'singapore').trim();
const ADMIN_USER = (process.env.ADMIN_USER || 'admin').trim();
let ADMIN_PASS = (process.env.ADMIN_PASS || '').trim();
if (!ADMIN_PASS) ADMIN_PASS = process.env.ADMIN_PASS_KEEP === '1' && info.adminPass ? info.adminPass : '';

function fail(msg, extra) {
  console.error('\n❌ ' + msg + (extra ? '\n' + extra : ''));
  process.exit(1);
}

async function gh(method, apiPath, body, { allow = [] } = {}) {
  const r = await fetch('https://api.github.com' + apiPath, {
    method,
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'au3d-deploy',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok && !allow.includes(r.status)) {
    const msg = data?.message || text.slice(0, 300);
    throw Object.assign(new Error(`GitHub ${method} ${apiPath} → HTTP ${r.status}: ${msg}`), { status: r.status, data });
  }
  return { status: r.status, data };
}

async function render(method, apiPath, body) {
  const r = await fetch('https://api.render.com/v1' + apiPath, {
    method,
    headers: {
      Authorization: `Bearer ${RG_TOKEN}`,
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok) {
    const msg = typeof data === 'object' ? (data.message || JSON.stringify(data).slice(0, 400)) : String(text).slice(0, 400);
    throw Object.assign(new Error(`Render ${method} ${apiPath} → HTTP ${r.status}: ${msg}`), { status: r.status, data });
  }
  return data;
}

// ───────────────────────── Git portable (nếu máy chưa có git) ─────────────────────────
async function ensureGit() {
  const v = spawnSync('git', ['--version'], { encoding: 'utf8' });
  if (v.status === 0) return 'git';
  const toolsDir = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'au3d-tools');
  const cached = path.join(toolsDir, 'mingit', 'cmd', 'git.exe');
  if (fs.existsSync(cached)) return cached;
  log('Máy chưa có git — tải Git portable (MinGit) về', toolsDir, '…');
  const relRes = await fetch('https://api.github.com/repos/git-for-windows/git/releases/latest', {
    headers: { 'User-Agent': 'au3d-deploy', Accept: 'application/vnd.github+json', ...(GH_TOKEN ? { Authorization: `Bearer ${GH_TOKEN}` } : {}) },
  });
  if (!relRes.ok) throw new Error('Không lấy được thông tin release git-for-windows: HTTP ' + relRes.status);
  const rel = await relRes.json();
  const asset = (rel.assets || []).find(a => /^MinGit-[\d.]+-64-bit\.zip$/.test(a.name)) || (rel.assets || []).find(a => /^MinGit-.*-64-bit\.zip$/.test(a.name));
  if (!asset) throw new Error('Không tìm thấy gói MinGit trong release git-for-windows.');
  log(`  tải ${asset.name} (${(asset.size / 1048576).toFixed(1)} MB)…`);
  const dl = await fetch(asset.browser_download_url, { headers: { 'User-Agent': 'au3d-deploy' } });
  if (!dl.ok) throw new Error('Tải MinGit thất bại: HTTP ' + dl.status);
  const buf = Buffer.from(await dl.arrayBuffer());
  log('  giải nén MinGit…');
  const entries = unzip(buf);
  const outDir = path.join(toolsDir, 'mingit');
  fs.rmSync(outDir, { recursive: true, force: true });
  for (const e of entries) {
    const dest = path.resolve(outDir, e.name);
    if (dest !== outDir && !dest.startsWith(outDir + path.sep)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, e.data);
  }
  if (!fs.existsSync(cached)) throw new Error('Giải nén MinGit không thành công (thiếu cmd/git.exe).');
  log('  ✔ đã có git portable:', cached);
  return cached;
}

// ───────────────────────── 1) GitHub (git push) ─────────────────────────
async function deployGithub() {
  if (!GH_TOKEN) fail('Thiếu GITHUB_TOKEN. Tạo tại https://github.com/settings/tokens (classic, scope: repo).');
  const t0 = Date.now();
  const me = (await gh('GET', '/user')).data;
  const owner = me.login;
  log(`GitHub: đăng nhập @${owner}`);

  // tạo repo (nếu đã có thì bỏ qua 422)
  const created = await gh('POST', '/user/repos', {
    name: REPO_NAME, private: false, auto_init: false,
    description: 'AU3D Server — bản clone au3d.live tự host + Admin TikTok LIVE & màn hình phát live',
  }, { allow: [422] });
  if (created.status === 422) log(`Repo ${owner}/${REPO_NAME} đã tồn tại — dùng tiếp.`);
  else log(`Đã tạo repo công khai: https://github.com/${owner}/${REPO_NAME}`);

  const git = await ensureGit();
  const tokenUrl = `https://x-access-token:${GH_TOKEN}@github.com/${owner}/${REPO_NAME}.git`;
  const cleanUrl = `https://github.com/${owner}/${REPO_NAME}.git`;
  const g = (a) => spawnSync(git, a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, windowsHide: true });

  if (!fs.existsSync(path.join(ROOT, '.git'))) {
    const ini = g(['init', '-b', BRANCH]);
    if (ini.status !== 0) g(['init']);
  }
  g(['symbolic-ref', 'HEAD', `refs/heads/${BRANCH}`]);
  g(['config', 'user.name', 'AU3D Deploy']);
  g(['config', 'user.email', 'deploy@au3d.local']);
  g(['config', 'core.autocrlf', 'false']);
  g(['config', 'core.quotepath', 'false']);
  const rem = g(['remote', 'get-url', 'origin']);
  if (rem.status !== 0) g(['remote', 'add', 'origin', tokenUrl]); else g(['remote', 'set-url', 'origin', tokenUrl]);

  log('Đang chuẩn bị file (git add)…');
  g(['add', '-A']);
  const st = g(['status', '--porcelain']);
  const hasHead = g(['rev-parse', '--verify', 'HEAD']).status === 0;
  if ((st.stdout || '').trim() || !hasHead) {
    const c = g(['commit', '-m', `Deploy AU3D Server — ${new Date().toLocaleString('vi-VN')}`]);
    if (c.status !== 0) log('git commit:', String(c.stdout || '' + (c.stderr || '')).trim().split('\n').slice(-2).join(' | '));
  } else {
    log('Không có file nào thay đổi so với lần deploy trước.');
  }

  log('Đang đẩy lên GitHub bằng git push (một lần, ~55 MB — có thể mất 20–90 giây)…');
  const push = g(['-c', 'http.postBuffer=524288000', 'push', '-f', 'origin', `HEAD:refs/heads/${BRANCH}`]);
  g(['remote', 'set-url', 'origin', cleanUrl]); // bỏ token khỏi .git/config
  if (push.status !== 0) {
    const msg = String(push.stderr || push.stdout || '').split(GH_TOKEN).join('***').slice(0, 700);
    throw new Error('git push thất bại: ' + msg);
  }
  const sha = (g(['rev-parse', 'HEAD']).stdout || '').trim();
  log(`✔ Đã đẩy code lên https://github.com/${owner}/${REPO_NAME} (commit ${sha.slice(0, 7)}, ${Math.round((Date.now() - t0) / 1000)}s)`);
  return { owner, repo: REPO_NAME, repoUrl: `https://github.com/${owner}/${REPO_NAME}`, commitSha: sha };
}

// ───────────────────────── 2) Render ─────────────────────────
async function ensureAdminPass() {
  if (ADMIN_PASS) return ADMIN_PASS;
  if (info.adminPass) { ADMIN_PASS = info.adminPass; return ADMIN_PASS; }
  ADMIN_PASS = crypto.randomBytes(12).toString('base64url'); // 16 ký tự
  return ADMIN_PASS;
}

async function deployRender(ghInfo) {
  if (!RG_TOKEN) fail('Thiếu RENDER_API_KEY. Tạo tại https://dashboard.render.com/u/settings?add-api-key (quyền Read & Write).');
  const repoUrl = process.env.RENDER_REPO_URL || ghInfo?.repoUrl || info.repoUrl || `https://github.com/${info.owner || ''}/${REPO_NAME}`;
  if (!/^https:\/\/github\.com\/[^/]+\/[^/]+$/.test(repoUrl)) fail('Không xác định được repo GitHub. Đặt RENDER_REPO_URL=https://github.com/<user>/<repo> hoặc chạy đủ bước GitHub.');
  await ensureAdminPass();

  // workspace
  let ownerId = (process.env.RENDER_OWNER_ID || '').trim();
  if (!ownerId) {
    const owners = await render('GET', '/owners?limit=50');
    const list = (owners || []).map(x => x.owner || x);
    if (!list.length) fail('Không lấy được workspace Render nào từ API key.');
    ownerId = list[0].id;
    log(`Render workspace: ${list[0].name || list[0].email || ownerId} (${ownerId})`);
  }

  const envVars = [
    { key: 'NODE_VERSION', value: '22.11.0' },
    { key: 'NODE_ENV', value: 'production' },
    { key: 'AU3D_ORIGIN', value: 'https://au3d.live' },
    { key: 'AU3D_ORIGIN_ASSETS', value: '1' },
    { key: 'ADMIN_USER', value: ADMIN_USER },
    { key: 'ADMIN_PASS', value: ADMIN_PASS },
  ];

  // service đã tồn tại?
  let svc = null;
  const list = await render('GET', `/services?name=${encodeURIComponent(SERVICE_NAME)}&limit=20`);
  for (const it of list || []) { const s = it.service || it; if (s && s.name === SERVICE_NAME) { svc = s; break; } }

  if (!svc) {
    log(`Tạo Web Service "${SERVICE_NAME}" (plan free, runtime node, repo ${repoUrl})…`);
    const payload = {
      type: 'web_service', name: SERVICE_NAME, ownerId, repo: repoUrl, branch: BRANCH, autoDeployTrigger: 'off',
      envVars,
      serviceDetails: {
        runtime: 'node', plan: 'free', region: REGION,
        envSpecificDetails: { buildCommand: 'npm ci --omit=dev --no-audit --no-fund', startCommand: 'node backend/server.mjs' },
        healthCheckPath: '/api/health',
      },
    };
    try {
      svc = await render('POST', '/services', payload);
    } catch (e) {
      if (e.status === 400 && /region/i.test(String(e.message))) {
        log(`Khu vực "${REGION}" không khả dụng — thử "oregon"…`);
        payload.serviceDetails.region = 'oregon';
        svc = await render('POST', '/services', payload);
      } else if (e.status === 402 || e.status === 403) {
        fail('Render từ chối tạo service: ' + e.message + '\nKiểm tra: API key có quyền Read & Write, workspace chưa vượt giới hạn service free.');
      } else throw e;
    }
    log(`✔ Đã tạo service ${svc.id || svc.service?.id}`);
  } else {
    log(`Service "${SERVICE_NAME}" đã có (${svc.id}) — cập nhật biến môi trường & deploy lại…`);
    try { await render('PUT', `/services/${svc.id}/env-vars`, envVars); } catch (e) { log('  (không cập nhật được env-vars:', e.message.slice(0, 160) + ')'); }
    try { await render('POST', `/services/${svc.id}/deploys`, {}); } catch (e) { log('  (không trigger được deploy:', e.message.slice(0, 160) + ')'); }
  }
  const serviceId = svc.id || svc.service?.id;
  const serviceUrl = (svc.serviceDetails?.url || svc.url || '').replace(/\/+$/, '') || `https://${SERVICE_NAME}.onrender.com`;

  // chờ deploy
  log('Đang chờ Render build & khởi động (lần đầu thường 2–5 phút)…');
  const t0 = Date.now();
  let lastStatus = '', deployId = null, live = false;
  while (Date.now() - t0 < 14 * 60 * 1000) {
    await sleep(8000);
    let dep = null;
    try {
      const deps = await render('GET', `/services/${serviceId}/deploys?limit=1`);
      dep = (deps?.[0]?.deploy) || deps?.[0] || null;
    } catch { /* thử lại */ }
    if (!dep) { log('  chưa có thông tin deploy, chờ tiếp…'); continue; }
    deployId = dep.id || deployId;
    const st = dep.status || '?';
    if (st !== lastStatus) { log(`  trạng thái deploy: ${st}`); lastStatus = st; }
    if (st === 'live') { live = true; break; }
    if (['build_failed', 'update_failed', 'canceled', 'deactivated', 'pre_deploy_failed'].includes(st)) break;
  }
  if (!live) {
    try {
      const events = deployId ? await render('GET', `/services/${serviceId}/deploys/${deployId}/events?limit=60`) : null;
      const lines = (events?.events || events || []).map(e => `[${e.timestamp || ''}] ${e.type || ''} ${typeof e.details === 'string' ? e.details : JSON.stringify(e.details || '')}`).slice(-25);
      if (lines.length) console.error(lines.join('\n'));
    } catch { /* ignore */ }
    fail('Deploy chưa thành công sau thời gian chờ. Mở Dashboard Render để xem log build: https://dashboard.render.com/web/' + serviceId);
  }

  // kiểm tra service trả lời
  log('✔ Render báo LIVE — kiểm tra service…');
  let health = null;
  for (let i = 0; i < 15; i++) {
    try {
      const r = await fetch(`${serviceUrl}/api/health`, { headers: { 'user-agent': 'au3d-deploy-check' } });
      if (r.ok) { health = await r.json(); break; }
    } catch { /* chờ */ }
    await sleep(4000);
  }
  let meta = null;
  try { meta = await (await fetch(`${serviceUrl}/api/portal/meta`)).json(); } catch { /* ignore */ }

  const result = {
    owner: ghInfo?.owner || info.owner, repo: REPO_NAME, repoUrl,
    serviceId, serviceName: SERVICE_NAME, serviceUrl, region: svc.serviceDetails?.region || REGION,
    adminUser: ADMIN_USER, adminPass: ADMIN_PASS,
    siteUrl: serviceUrl + '/', adminUrl: serviceUrl + '/admin', stageUrl: serviceUrl + '/stage', wsUrl: serviceUrl.replace(/^http/, 'ws') + '/ws',
    healthOk: !!health?.ok, brand: meta?.brand_short || null, deployedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
  fs.writeFileSync(INFO_FILE, JSON.stringify({ ...info, ...result }, null, 2));
  return result;
}

// ───────────────────────── main ─────────────────────────
let ghInfo = null;
let res = null;
try {
  if (!SKIP_GITHUB) ghInfo = await deployGithub();
  if (!SKIP_RENDER) res = await deployRender(ghInfo);
} catch (e) {
  const hint = e.status === 401 ? '\n→ Token sai hoặc hết hạn. Kiểm tra lại GITHUB_TOKEN / RENDER_API_KEY.' : '';
  fail(e.message + hint);
}

if (res) {
  fs.writeFileSync(INFO_FILE, JSON.stringify({ ...info, ...res }, null, 2));
  // lưu token vào file riêng (đã nằm trong .gitignore) để các lần deploy/bake sau chỉ cần 1 lệnh, không phải nhập lại
  if (!process.env.DEPLOY_NO_SAVE_TOKENS) {
    try {
      fs.writeFileSync(SECRETS_FILE, JSON.stringify({ githubToken: GH_TOKEN, renderApiKey: RG_TOKEN, note: 'Token deploy AU3D Server — không commit file này lên git. Xoá file nếu muốn thu hồi token.' }, null, 2));
      try { fs.chmodSync(SECRETS_FILE, 0o600); } catch { /* ignore */ }
      log('Đã lưu token vào data/deploy-secrets.json (đã gitignore) — lần sau chỉ cần chạy: node scripts\\deploy-render.mjs');
    } catch { /* ignore */ }
  }
  console.log('\n════════════════════════════════════════════════════════════');
  console.log('  🎉 AU3D SERVER ĐÃ ONLINE (Render Free)');
  console.log('  ────────────────────────────────────────────────────────');
  console.log('  🌐 Trang web (clone) : ' + res.siteUrl);
  console.log('  🎛  Admin            : ' + res.adminUrl);
  console.log('  👤 Tài khoản admin   : ' + res.adminUser + ' / ' + res.adminPass);
  console.log('  📺 Màn hình LIVE     : ' + res.stageUrl + '   (OBS: 1080×1920)');
  console.log('  🔌 WebSocket         : ' + res.wsUrl);
  console.log('  📦 Repo GitHub       : ' + res.repoUrl);
  console.log('  ⚙️  Render dashboard  : https://dashboard.render.com/web/' + res.serviceId);
  console.log('  ────────────────────────────────────────────────────────');
  console.log('  • Free Render tự ngủ sau 15 phút không có truy cập — mở link là tự thức (~1 phút).');
  console.log('  • Ổ đĩa free là tạm thời: mã đồ / tài khoản tạo thêm trên web sẽ mất khi service khởi động lại;');
  console.log('    cấu hình trong Admin + data/db.json gốc vẫn được giữ nhờ nằm trong repo.');
  console.log('  • Cập nhật code: sửa ở máy rồi chạy lại script này (chỉ đẩy file thay đổi + deploy lại).');
  console.log('════════════════════════════════════════════════════════════');
} else {
  console.log('\n✔ Đã đẩy code lên GitHub. Chạy lại không cần --skip-github (hoặc tạo service trên Render trỏ tới repo) để online.');
}
