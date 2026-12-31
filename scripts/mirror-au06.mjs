#!/usr/bin/env node
/**
 * mirror-au06.mjs — clone dữ liệu & tài nguyên từ https://au06.online về:
 *   - 7 sàn Party 3D (ảnh /party/<id>.webp + tên/mô tả vi/en/zh)            → public/au06/party/, data/au06/floors.json
 *   - 180 sàn đứng Audition 3D (model GLB giải mã) + 10 name_tag FX + 6 Party FX → public/au06/platforms/, data/au06/fx.json
 *   - 17 bảng tên (ảnh /nametags/<id>.webp) + 8 vòng chân                     → public/au06/nametags/, data/au06/*.json
 *   - danh sách điệu nhảy (dance_recent_moves) + 158 bài nhạc (music_order)  → data/au06/dances.json, music.json
 *   - gộp thành sàn diễn trong data/stages.json + public/stages.json (giữ nguyên 32 sàn au3d.live)
 *
 *   node scripts/mirror-au06.mjs            # tải đủ (bỏ qua file đã có)
 *   node scripts/mirror-au06.mjs --force    # tải lại hết
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
const AU06_WEB = 'https://au06.online';
const AU06_API = 'https://180-93-99-176.sslip.io';
const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const FORCE = process.argv.includes('--force');
const OUT_WEB = path.join(PUBLIC, 'au06');
const OUT_DATA = path.join(DATA, 'au06');
fs.mkdirSync(path.join(OUT_WEB, 'party'), { recursive: true });
fs.mkdirSync(path.join(OUT_WEB, 'nametags'), { recursive: true });
fs.mkdirSync(path.join(OUT_WEB, 'platforms'), { recursive: true });
fs.mkdirSync(OUT_DATA, { recursive: true });
const log = (...a) => console.log('[mirror-au06]', ...a);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function fetchBuf(url, opts = {}, tries = 4) {
  let last = '';
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, opts);
      if (r.status === 429 || r.status === 503) { await sleep(1500 * (i + 1)); last = 'HTTP ' + r.status; continue; }
      if (!r.ok) { const t = await r.text().catch(() => ''); last = 'HTTP ' + r.status + ' ' + t.slice(0, 80); if (r.status === 404) return null; await sleep(400 * (i + 1)); continue; }
      return Buffer.from(await r.arrayBuffer());
    } catch (e) { last = e.message; await sleep(400 * (i + 1)); }
  }
  throw new Error('fetch fail ' + url + ': ' + last);
}
const apiHeaders = { 'user-agent': BROWSER, 'accept': 'application/json', 'referer': AU06_WEB + '/', 'origin': AU06_WEB };
const webHeaders = { 'user-agent': BROWSER, 'accept': '*/*', 'referer': AU06_WEB + '/' };

// ── giải mã phong bì "AU" của au06 (/api/asset/model) ──
function makeAuDecryptor(ha) {
  return (buf) => {
    if (!buf || buf.length < 6 || buf[0] !== 65 || buf[1] !== 85) return buf;
    const d = buf[2], m = buf[3], key = new Uint8Array(32);
    for (let k = 0; k < 32; k++) key[k] = ha[(k + d) & 31] ^ m;
    const v = buf.length - 4, out = Buffer.alloc(v), src = buf.subarray(4), g = v >>> 2;
    const src32 = new Uint32Array(src.buffer, src.byteOffset, g), out32 = new Uint32Array(out.buffer, out.byteOffset, g), k32 = new Uint32Array(key.buffer, key.byteOffset, 8);
    for (let k = 0; k < g; k++) out32[k] = src32[k] ^ k32[k & 7];
    for (let k = g << 2; k < v; k++) out[k] = src[k] ^ key[k & 31];
    return out;
  };
}
// trích mảng object literal [...] từ bundle JS (an toàn: chỉ eval dữ liệu)
function grabArray(text, startMarker) {
  const i = text.indexOf(startMarker); if (i < 0) return null;
  const open = text.indexOf('[', i); let depth = 0, j = open;
  for (; j < text.length; j++) {
    const ch = text[j];
    if (ch === '"' || ch === "'" || ch === '`') { const q = ch; j++; while (j < text.length && text[j] !== q) { if (text[j] === '\\') j++; j++; } continue; }
    if (ch === '[') depth++; else if (ch === ']') { depth--; if (depth === 0) break; }
  }
  try { return Function('return ' + text.slice(open, j + 1))(); } catch (e) { log('parse lỗi', startMarker, e.message); return null; }
}

async function main() {
  const t0 = Date.now();

  // 1) settings: danh sách điệu nhảy & bài nhạc
  const settingsBuf = await fetchBuf(AU06_API + '/api/settings', { headers: apiHeaders });
  if (!settingsBuf) throw new Error('không tải được /api/settings của au06');
  fs.writeFileSync(path.join(OUT_DATA, 'settings.json'), settingsBuf);
  const settings = JSON.parse(settingsBuf.toString('utf8')).settings || {};
  let combos = []; try { combos = JSON.parse(settings.dance_recent_moves || '[]'); } catch { combos = []; }
  combos = combos.map(a => (Array.isArray(a) ? a : []).map(String)).filter(a => a.length);
  const moveIds = [...new Set(combos.flat())];
  let musicIds = []; try { musicIds = JSON.parse(settings.music_order || '[]'); } catch { musicIds = []; }
  fs.writeFileSync(path.join(OUT_DATA, 'dances.json'), JSON.stringify({ source: 'au06.online', totalEntries: combos.reduce((s, a) => s + a.length, 0), uniqueMoves: moveIds.length, combos, ids: moveIds }, null, 1));
  fs.writeFileSync(path.join(OUT_DATA, 'music.json'), JSON.stringify({ source: 'au06.online', count: musicIds.length, ids: musicIds }, null, 1));
  log(`điệu nhảy: ${combos.length} bộ · ${combos.reduce((s, a) => s + a.length, 0)} lượt · ${moveIds.length} mã điệu khác nhau · bài nhạc: ${musicIds.length}`);

  // 2) /api/fx: sàn đứng 3D Audition (180) + name_tag (10) + party_fx (6)
  const fxBuf = await fetchBuf(AU06_API + '/api/fx', { headers: apiHeaders });
  const fxJson = JSON.parse(fxBuf.toString('utf8'));
  fs.writeFileSync(path.join(OUT_DATA, 'fx.json'), fxBuf);
  const fxItems = fxJson.items || [];
  const footFx = fxItems.filter(x => x.category === 'foot_fx');
  const partyFx = fxItems.filter(x => x.category === 'party_fx');
  const tagFx = fxItems.filter(x => x.category === 'name_tag');
  log(`/api/fx: ${footFx.length} foot_fx (sàn đứng), ${partyFx.length} party_fx, ${tagFx.length} name_tag`);

  // 3) tải model sàn đứng 3D (giải mã phong bì AU) qua /api/asset/model
  const bundleBuf = await fetchBuf(AU06_WEB + '/assets/index-BlaGet9q.js', { headers: webHeaders });
  const bundle = bundleBuf.toString('utf8');
  const haMatch = bundle.match(/const ha=\[([0-9,\s]+)\]/);
  const ha = haMatch ? haMatch[1].split(',').map(x => Number(x.trim())).filter(Number.isFinite) : null;
  if (!ha || ha.length !== 32) throw new Error('không trích được khoá giải mã model au06');
  const decrypt = makeAuDecryptor(ha);
  const tokJ = JSON.parse((await fetchBuf(AU06_API + '/api/asset-token', { headers: apiHeaders })).toString('utf8'));
  const modelUrls = [...new Set(footFx.map(x => x.config?.modelUrl).filter(Boolean))];
  log(`model sàn đứng cần tải: ${modelUrls.length} file`);
  let okModel = 0, skipModel = 0, failModel = 0;
  const platformsMeta = [];
  const worker = async (urls) => {
    for (const mu of urls) {
      const base = mu.split('/').pop().replace(/[^A-Za-z0-9._-]/g, '_');
      const dest = path.join(OUT_WEB, 'platforms', base);
      if (!FORCE && fs.existsSync(dest) && fs.statSync(dest).size > 100) { skipModel++; platformsMeta.push({ file: base, url: mu, bytes: fs.statSync(dest).size }); continue; }
      try {
        const p = mu.replace(/^\/+/, '');
        const enc = await fetchBuf(AU06_API + '/api/asset/model?p=' + encodeURIComponent(p), { headers: { ...apiHeaders, 'X-Au-Token': tokJ.token } });
        if (!enc) { failModel++; continue; }
        const raw = decrypt(enc);
        if (raw.subarray(0, 4).toString('latin1') !== 'glTF') { failModel++; log('  không phải GLB:', base); continue; }
        fs.writeFileSync(dest, raw); okModel++;
        platformsMeta.push({ file: base, url: mu, bytes: raw.length });
        if (okModel % 30 === 0) log('  đã tải model', okModel + skipModel, '/', modelUrls.length);
      } catch (e) { failModel++; log('  lỗi model', base, e.message.slice(0, 70)); }
    }
  };
  await Promise.all([worker(modelUrls.slice(0, Math.ceil(modelUrls.length / 3))), worker(modelUrls.slice(Math.ceil(modelUrls.length / 3), Math.ceil(modelUrls.length * 2 / 3))), worker(modelUrls.slice(Math.ceil(modelUrls.length * 2 / 3)))]);
  log(`model sàn đứng: tải mới ${okModel}, đã có ${skipModel}, lỗi ${failModel}`);

  // 4) danh sách từ bundle frontend: sàn Party (ar), bảng tên (ki), vòng chân (mn)
  const floors = grabArray(bundle, 'ar=[{id:"atlantis"') || [];
  const nametags = grabArray(bundle, 'ki=[{id:"saltJar"') || [];
  const rings = grabArray(bundle, 'mn=[{id:"anhdao"') || [];
  fs.writeFileSync(path.join(OUT_DATA, 'floors.json'), JSON.stringify(floors, null, 1));
  fs.writeFileSync(path.join(OUT_DATA, 'nametags.json'), JSON.stringify(nametags, null, 1));
  fs.writeFileSync(path.join(OUT_DATA, 'rings.json'), JSON.stringify(rings, null, 1));
  log(`sàn Party au06: ${floors.length} (${floors.map(f => f.id).join(', ')}) · bảng tên: ${nametags.length} · vòng: ${rings.length}`);

  // 5) tải ảnh sàn Party & bảng tên
  let okImg = 0;
  for (const f of floors) {
    const dest = path.join(OUT_WEB, 'party', f.id + '.webp');
    if (!FORCE && fs.existsSync(dest) && fs.statSync(dest).size > 500) { okImg++; continue; }
    const b = await fetchBuf(`${AU06_WEB}/party/${encodeURIComponent(f.id)}.webp`, { headers: webHeaders });
    if (b) { fs.writeFileSync(dest, b); okImg++; }
  }
  for (const n of nametags) {
    const dest = path.join(OUT_WEB, 'nametags', n.id + '.webp');
    if (!FORCE && fs.existsSync(dest) && fs.statSync(dest).size > 200) { okImg++; continue; }
    const b = await fetchBuf(`${AU06_WEB}/nametags/${encodeURIComponent(n.id)}.webp`, { headers: webHeaders });
    if (b) { fs.writeFileSync(dest, b); okImg++; }
  }
  log(`ảnh đã có: ${okImg}/${floors.length + nametags.length}`);

  // 6) gộp vào /stages.json
  const stageFile = path.join(DATA, 'stages.json');
  let current = { stages: [] };
  try { current = JSON.parse(fs.readFileSync(stageFile, 'utf8')); } catch { /* */ }
  const base = (current.stages || []).filter(s => s.source !== 'au06');
  // giữ lại 1 bản mix mặc định nếu thiếu
  if (!base.some(s => s.id === 'mix')) base.unshift({ id: 'mix', kind: 'mix', name: 'Sàn mix AU3D (mặc định)', desc: 'Sàn nhảy chính của phòng mix trên au3d.live.', img: '/static/hero_banner.webp', color: '#ff4fa3', accent: '#7c5cff', symbol: '✦' });
  const paletteFloor = { atlantis: ['#22d3ee', '#7c5cff', 'trident'], west: ['#ff8a3d', '#ffd166', 'cowboy'], tetpond: ['#ff5a5f', '#ffd166', 'lantern'], tettown: ['#ff7a3a', '#ffd166', 'lantern'], noel3: ['#4aa8ff', '#e0f2fe', 'snow'], noel2: ['#ff5a7a', '#7ee0ff', 'gift'], noel: ['#6ac8ff', '#ffd0dc', 'snow'] };
  const floorStages = floors.map(f => {
    const p = paletteFloor[f.id] || ['#ff5a7a', '#ffd166', 'star'];
    return {
      id: 'au06-' + f.id, kind: 'party', source: 'au06', world: 'au06-' + f.id, name: f.name?.vi || f.id,
      desc: f.text?.vi || '', img: '/au06/party/' + f.id + '.webp', color: p[0], accent: p[1], symbol: p[2],
      nameEn: f.name?.en || '', nameZh: f.name?.zh || '', descEn: f.text?.en || '', descZh: f.text?.zh || '',
      isNew: !!f.isNew, seasonal: !!f.seasonal,
    };
  });
  const fxStages = partyFx.map(x => ({
    id: 'au06fx-' + x.code.replace(/^party_/, ''), kind: 'partyfx', source: 'au06', world: 'au06fx-' + (x.config?.motif || 'fireworks'),
    name: x.name + ' (au06 Party FX)', desc: x.description || '', cmd: x.command || '',
    color: x.config?.primary || '#ff5a7a', accent: x.config?.secondary || '#ffd166', symbol: x.config?.motif || 'star', motif: x.config?.motif || 'fireworks',
  }));
  const platformStages = footFx.map(x => {
    const baseName = (x.config?.modelUrl || '').split('/').pop().replace(/\.glb$/i, '');
    if (!baseName) return null;
    const pet = /_pet$/i.test(baseName);
    const label = (x.name || '').replace(/^Sàn 3D Audition\s*/i, 'PLATFORM ').replace(/_/g, ' ');
    return {
      id: 'au06-platform-' + baseName.toLowerCase().replace(/[^a-z0-9]+/g, '-'), kind: 'platform', source: 'au06',
      name: 'Sàn đứng ' + (x.name || baseName).replace(/^Sàn đứng\s*/i, '').replace(/^Sàn 3D Audition\s*/i, 'Audition '),
      desc: x.description || '', cmd: x.command || '', color: x.config?.primary || '#ff2e7a', accent: x.config?.secondary || '#38bdf8',
      symbol: x.config?.motif || 'audition_platform', glb: '/au06/platforms/' + baseName + '.glb', pet,
    };
  }).filter(Boolean);
  const stages = [...base, ...floorStages, ...fxStages, ...platformStages];
  const out = { updatedAt: new Date().toISOString(), count: stages.filter(s => s.kind === 'party' && s.source !== 'au06').length, stages,
    groups: { au3dParty: base.filter(s => s.kind === 'party').length, au06Floors: floorStages.length, au06PartyFx: fxStages.length, au06Platforms: platformStages.length } };
  fs.writeFileSync(stageFile, JSON.stringify(out, null, 1));
  fs.writeFileSync(path.join(PUBLIC, 'stages.json'), JSON.stringify(out));

  // 7) file tổng hợp cho public/au06/au06.json
  const summary = {
    source: 'au06.online', mirroredAt: new Date().toISOString(),
    floors, partyFx: partyFx.map(x => ({ code: x.code, name: x.name, command: x.command, desc: x.description, priceVnd: x.priceVnd, config: x.config })),
    nameTagFx: tagFx.map(x => ({ code: x.code, name: x.name, command: x.command, desc: x.description, priceVnd: x.priceVnd, config: x.config })),
    nametags: nametags.map(n => ({ id: n.id, name: n.name, owners: n.owners, img: '/au06/nametags/' + n.id + '.webp' })),
    rings,
    platforms: footFx.map(x => ({ code: x.code, name: x.name, command: x.command, desc: x.description, modelUrl: x.config?.modelUrl || '', glb: '/au06/platforms/' + (x.config?.modelUrl || '').split('/').pop(), color: x.config?.primary || '#ff2e7a', accent: x.config?.secondary || '#38bdf8', pet: /_pet$/i.test(x.config?.modelUrl || '') })),
    dances: { combos: combos.length, entries: combos.reduce((s, a) => s + a.length, 0), uniqueMoves: moveIds.length, file: '/au06/dances.json' },
    music: { count: musicIds.length, file: '/au06/music.json' },
  };
  fs.writeFileSync(path.join(OUT_WEB, 'au06.json'), JSON.stringify(summary));
  fs.copyFileSync(path.join(OUT_DATA, 'dances.json'), path.join(OUT_WEB, 'dances.json'));
  fs.copyFileSync(path.join(OUT_DATA, 'music.json'), path.join(OUT_WEB, 'music.json'));
  log(`stages.json: ${stages.length} sàn = ${base.length} au3d.live + ${floorStages.length} sàn Party au06 + ${fxStages.length} Party FX au06 + ${platformStages.length} sàn đứng Audition`);
  log(`XONG trong ${Math.round((Date.now() - t0) / 1000)}s`);
}
main().catch(e => { console.error(e); process.exit(1); });
