#!/usr/bin/env node
/**
 * setup.mjs — tự động dựng server AU3D từ đầu:
 *   1. Cài thư viện Node (tiktok-live-connector, ws) nếu chưa có
 *   2. Tải giao diện tĩnh từ au3d.live (public/) nếu chưa có
 *   3. Tải dữ liệu danh mục (config, catalog, bộ đôi…) nếu chưa có
 *   4. Tải tài nguyên 3D lõi (rig nhân vật + đồ khởi đầu + thumb) nếu chưa có
 *
 *   node scripts/setup.mjs                # dựng đầy đủ (có resume, chạy lại bao nhiêu lần cũng được)
 *   node scripts/setup.mjs --skip-assets  # bỏ bước tải tài nguyên 3D lõi
 *   node scripts/setup.mjs --full-assets  # tải luôn toàn bộ thumb (~300–500 MB)
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readJson } from '../backend/lib/jsonstore.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DATA = path.join(ROOT, 'data');
const PUBLIC = path.join(ROOT, 'public');
const args = process.argv.slice(2);
const log = (...a) => console.log('[setup]', ...a);
const run = (cmd, cmdArgs, env = {}) => {
  log('→', cmd, cmdArgs.join(' '));
  const r = spawnSync(cmd, cmdArgs, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env }, shell: process.platform === 'win32' });
  if (r.status !== 0) { log('  lệnh kết thúc với mã', r.status); return false; }
  return true;
};
const NODE = process.execPath;

// 1) thư viện
if (!fs.existsSync(path.join(ROOT, 'node_modules', 'ws')) || !fs.existsSync(path.join(ROOT, 'node_modules', 'tiktok-live-connector'))) {
  log('Cài thư viện Node…');
  run('npm.cmd', ['install', '--no-audit', '--no-fund', '--loglevel=error']);
} else log('✔ Thư viện Node đã có');

// 2) giao diện tĩnh
if (!fs.existsSync(path.join(PUBLIC, 'index.html')) || !fs.existsSync(path.join(PUBLIC, 'static', 'mix.js'))) {
  log('Tải giao diện tĩnh từ au3d.live…');
  run(NODE, [path.join('scripts', 'mirror-site.mjs')]);
} else log('✔ Giao diện tĩnh đã có (public/)');

// 3) dữ liệu danh mục
const catalogDir = path.join(DATA, 'catalog');
const catalogOk = fs.existsSync(catalogDir) && fs.readdirSync(catalogDir).filter(f => f.endsWith('.json')).length >= 10
  && fs.existsSync(path.join(DATA, 'couples', 'sets.json'));
if (!catalogOk) {
  log('Tải dữ liệu danh mục từ au3d.live (có thể mất vài phút vì phải tôn trọng giới hạn tốc độ)…');
  run(NODE, [path.join('scripts', 'mirror-data.mjs'), '--only', 'config,extras,catalog,couples,subs'], { MIRROR_RPS: process.env.MIRROR_RPS || '3' });
} else {
  const cfg = readJson(path.join(DATA, 'config.json'), {});
  log('✔ Danh mục đã có:', fs.readdirSync(catalogDir).filter(f => f.endsWith('.json')).length, 'bảng · tổng', cfg.total_items || '?', 'item');
}
if (!fs.existsSync(path.join(DATA, 'config.json'))) run(NODE, [path.join('scripts', 'mirror-data.mjs'), '--only', 'config,extras']);

// 4) tài nguyên 3D lõi
if (!args.includes('--skip-assets')) {
  const needCore = !fs.existsSync(path.join(ROOT, 'assets-cache', 'raw', 'r', 'rig_female.glb'));
  if (needCore || args.includes('--full-assets')) {
    log(args.includes('--full-assets') ? 'Tải toàn bộ ảnh thu nhỏ…' : 'Tải tài nguyên 3D lõi (rig + đồ khởi đầu + thumb)…');
    run(NODE, [path.join('scripts', 'mirror-assets.mjs'), args.includes('--full-assets') ? '--all' : '--core'], { MIRROR_RPS: process.env.MIRROR_RPS || '3' });
  } else log('✔ Tài nguyên 3D lõi đã có (assets-cache/)');
}

// config.json mặc định
if (!fs.existsSync(path.join(ROOT, 'config.json'))) {
  fs.writeFileSync(path.join(ROOT, 'config.json'), JSON.stringify({ port: 8080, host: '0.0.0.0', origin: 'https://au3d.live', originAssets: true, admin: { user: 'admin', pass: 'admin123' } }, null, 2));
  log('Đã tạo config.json (admin mặc định: admin / admin123)');
}

log('');
log('════════════════════════════════════════════════════════════');
log(' XONG! Chạy server:   node backend/server.mjs   (hoặc start.cmd)');
log('   Trang web : http://localhost:8080/');
log('   Admin     : http://localhost:8080/admin   (admin / admin123)');
log('   Màn LIVE  : http://localhost:8080/stage   (OBS 1080×1920)');
log('════════════════════════════════════════════════════════════');
