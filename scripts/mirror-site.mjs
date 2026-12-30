#!/usr/bin/env node
/**
 * Tải toàn bộ frontend tĩnh của au3d.live (HTML, JS, CSS, ảnh, video, three.js…)
 * về thư mục public/ để server riêng phục vụ lại y nguyên.
 *
 *   node scripts/mirror-site.mjs            # tải/ cập nhật (bỏ qua file đã có)
 *   node scripts/mirror-site.mjs --force    # tải lại từ đầu
 *
 * Env: AU3D_ORIGIN (mặc định https://au3d.live)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PUBLIC = path.join(ROOT, 'public');
const ORIGIN = (process.env.AU3D_ORIGIN || 'https://au3d.live').replace(/\/+$/, '');
const FORCE = process.argv.includes('--force');
const CONCURRENCY = Number(process.env.MIRROR_CONCURRENCY || 8);

const SEEDS = [
  '/', '/favicon.ico', '/favicon.svg', '/favicon-32.png', '/apple-touch-icon.png',
  '/og.jpg', '/robots.txt', '/sitemap.xml', '/site.webmanifest', '/manifest.webmanifest',
  '/static/looks.json?v=89',
];

// Đuôi file tĩnh được phép tải
const STATIC_EXT = /\.(?:js|mjs|css|json|html|ico|svg|png|jpe?g|webp|gif|avif|mp4|webm|mp3|ogg|wav|woff2?|ttf|otf|glb|gltf|wasm|txt|xml|webmanifest)$/i;
const SKIP_HOSTS = /(?:googleapis|gstatic|cloudflareinsights|tiktok\.com|facebook|doubleclick)/i;

const seen = new Set();
const queue = [];
const stats = { ok: 0, skip: 0, fail: 0, bytes: 0 };
const fails = [];

function normPath(raw) {
  if (!raw) return null;
  let s = String(raw).trim();
  if (!s || s.startsWith('data:') || s.startsWith('blob:') || s.startsWith('javascript:') || s.startsWith('mailto:') || s.startsWith('#')) return null;
  if (SKIP_HOSTS.test(s)) return null;
  // Bỏ query/hash
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      if (u.origin !== ORIGIN && !/au3d\.live$/i.test(u.hostname)) return null;
      s = u.pathname;
    } catch { return null; }
  }
  if (!s.startsWith('/')) return null;
  s = s.split('#')[0].split('?')[0];
  if (s.includes('${') || s.includes('[') || s.includes('*')) return null;
  if (s !== '/' && !STATIC_EXT.test(s) && !/^\/(?:static|assets|uploads|gifts|rings)\//.test(s)) return null;
  try { s = decodeURI(s); } catch { /* keep */ }
  if (s.includes('..')) return null;
  return s;
}

function enqueue(raw) {
  const p = normPath(raw);
  if (!p) return;
  const key = p === '/' ? '/index.html' : p;
  if (seen.has(key)) return;
  seen.add(key);
  queue.push(key);
}

function extractRefs(text, kind) {
  const out = new Set();
  const push = (u) => { if (u) out.add(u); };
  // url(...) trong CSS / inline style
  for (const m of text.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) push(m[1]);
  if (kind === 'html') {
    for (const m of text.matchAll(/\b(?:src|href|poster|data-poster|content|data-src|data-url)\s*=\s*["']([^"']+)["']/gi)) push(m[1]);
    for (const m of text.matchAll(/<meta[^>]+content=["']([^"']+)["']/gi)) push(m[1]);
    // importmap / modulepreload / inline module scripts
    for (const m of text.matchAll(/["']((?:\/|https?:\/\/au3d\.live\/)[^"'\s]+\.(?:js|css|json|webp|jpg|png|svg|mp4|webm|mp3|woff2?)(?:\?[^"'\s]*)?)["']/gi)) push(m[1]);
  } else if (kind === 'css') {
    for (const m of text.matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]/g)) push(m[1]);
  } else if (kind === 'js') {
    // Chuỗi đường dẫn nội bộ trong JS: "/static/..." "/api/thumb/..." — chỉ lấy file tĩnh
    for (const m of text.matchAll(/["'`]((?:\/|https?:\/\/au3d\.live\/)(?:static|assets|uploads|gifts|rings)\/[^"'`\s)]+)["'`]/g)) push(m[1]);
    // new URL('/static/x', import.meta.url)
    for (const m of text.matchAll(/["'`]((?:\/)[^"'`\s)]+\.(?:js|css|json|webp|jpe?g|png|svg|mp4|webm|mp3|woff2?)(?:\?[^"'`\s)]*)?)["'`]/gi)) push(m[1]);
  }
  return out;
}

async function fetchOne(p) {
  const rel = p.replace(/^\/+/, '');
  const dest = path.join(PUBLIC, rel || 'index.html');
  const isRoot = p === '/' || p === '/index.html';
  const finalDest = isRoot ? path.join(PUBLIC, 'index.html') : dest;
  if (!FORCE && !isRoot && fs.existsSync(finalDest) && fs.statSync(finalDest).size > 0) {
    stats.skip++;
    // vẫn đọc file đã có để trích refs
    const buf = fs.readFileSync(finalDest);
    return { p, buf, cached: true };
  }
  const url = ORIGIN + (p === '/index.html' ? '/' : p);
  let lastErr = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (au3d-mirror)' }, redirect: 'follow' });
      if (!r.ok) {
        if (r.status === 404 || r.status === 410) { stats.fail++; fails.push([p, r.status]); return null; }
        lastErr = 'HTTP ' + r.status; continue;
      }
      const buf = Buffer.from(await r.arrayBuffer());
      fs.mkdirSync(path.dirname(finalDest), { recursive: true });
      fs.writeFileSync(finalDest, buf);
      stats.ok++; stats.bytes += buf.length;
      return { p, buf, cached: false };
    } catch (e) { lastErr = e.message; await new Promise(r => setTimeout(r, 400 * (attempt + 1))); }
  }
  stats.fail++; fails.push([p, lastErr]);
  return null;
}

function kindOf(p) {
  if (p.endsWith('.html') || p === '/') return 'html';
  if (p.endsWith('.css')) return 'css';
  if (p.endsWith('.js') || p.endsWith('.mjs')) return 'js';
  return 'other';
}

async function handleOne(p) {
  const res = await fetchOne(p);
  if (!res) return;
  const k = kindOf(p);
  if (k === 'other') return;
  const text = res.buf.toString('utf8');
  for (const ref of extractRefs(text, k)) enqueue(ref);
}

async function main() {
  for (const s of SEEDS) enqueue(s);
  const t0 = Date.now();
  let round = 0;
  while (queue.length) {
    round++;
    const batch = queue.splice(0, queue.length);
    for (let i = 0; i < batch.length; i += CONCURRENCY) {
      await Promise.all(batch.slice(i, i + CONCURRENCY).map(handleOne));
    }
    if (round % 5 === 0 || queue.length === 0) {
      console.log(`[mirror-site] vòng ${round}: ok=${stats.ok} skip=${stats.skip} fail=${stats.fail} còn=${queue.length} (${(stats.bytes / 1048576).toFixed(1)} MB)`);
    }
  }
  fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'data', 'mirror-site.json'), JSON.stringify({
    origin: ORIGIN, at: new Date().toISOString(), files: seen.size, stats,
    fails: fails.slice(0, 200), seconds: Math.round((Date.now() - t0) / 1000),
  }, null, 2));
  console.log(`[mirror-site] XONG: ${seen.size} file, ${(stats.bytes / 1048576).toFixed(1)} MB mới, lỗi ${stats.fail}, ${Math.round((Date.now() - t0) / 1000)}s`);
  if (fails.length) console.log('  lỗi đầu tiên:', fails.slice(0, 10).map(f => f.join(' ')).join(' | '));
}

main().catch(e => { console.error(e); process.exit(1); });
