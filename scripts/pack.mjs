#!/usr/bin/env node
/**
 * pack.mjs — đóng gói toàn bộ mã nguồn + giao diện + dữ liệu thành 1 file ZIP để upload lên server khác
 * (hoặc dùng làm bản sao lưu). Không gồm node_modules, assets-cache, data/backups, dist.
 *
 *   node scripts/pack.mjs                 -> dist/au3d-server-<YYYYMMDD-HHmm>.zip
 *   node scripts/pack.mjs --out=ten.zip
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const argOut = process.argv.find(a => a.startsWith('--out='));
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 13).replace(/(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/, '$1$2$3-$4$5');
const OUT = path.resolve(ROOT, argOut ? argOut.slice(6) : path.join('dist', `au3d-server-${stamp}.zip`));
const EXCLUDE_DIRS = new Set(['node_modules', 'assets-cache', 'dist', '.git', '__pycache__']);
const EXCLUDE_REL = [/^data\/backups\//, /^data\/mirror-.*\.log$/, /^data\/db\.json$/];
const MAX_FILE = 60 * 1024 * 1024;

const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    const rel = path.relative(ROOT, full).replace(/\\/g, '/');
    if (e.isDirectory()) { if (!EXCLUDE_DIRS.has(e.name) && !EXCLUDE_REL.some(re => re.test(rel + '/'))) walk(full); continue; }
    if (!e.isFile()) continue;
    if (EXCLUDE_REL.some(re => re.test(rel))) continue;
    const st = fs.statSync(full);
    if (st.size > MAX_FILE) { console.log('  bỏ qua file lớn:', rel, st.size); continue; }
    files.push({ full, rel, size: st.size, mtime: st.mtime });
  }
})(ROOT);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
const out = fs.openSync(OUT, 'w');
const central = [];
let offset = 0;
try {
  for (const f of files) {
    const data = fs.readFileSync(f.full);
    const deflated = zlib.deflateRawSync(data, { level: 6 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(data);
    const nameBuf = Buffer.from(f.rel, 'utf8');
    const dosTime = ((f.mtime.getHours() << 11) | (f.mtime.getMinutes() << 5) | (f.mtime.getSeconds() >> 1)) & 0xffff;
    const dosDate = (((f.mtime.getFullYear() - 1980) << 9) | ((f.mtime.getMonth() + 1) << 5) | f.mtime.getDate()) & 0xffff;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28);
    fs.writeSync(out, local); fs.writeSync(out, nameBuf); fs.writeSync(out, body);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(method, 10);
    cen.writeUInt16LE(dosTime, 12); cen.writeUInt16LE(dosDate, 14); cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(body.length, 20); cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28); cen.writeUInt16LE(0, 30); cen.writeUInt16LE(0, 32); cen.writeUInt16LE(0, 34); cen.writeUInt16LE(0, 36);
    cen.writeUInt32LE(0, 38); cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const cdStart = offset;
  let cdSize = 0;
  for (const b of central) { fs.writeSync(out, b); cdSize += b.length; }
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(0, 4); eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10); eocd.writeUInt32LE(cdSize, 12); eocd.writeUInt32LE(cdStart, 16); eocd.writeUInt16LE(0, 20);
  fs.writeSync(out, eocd);
} finally { fs.closeSync(out); }
const size = fs.statSync(OUT).size;
console.log(`[pack] Đã đóng gói ${files.length} file → ${OUT} (${(size / 1048576).toFixed(1)} MB)`);
