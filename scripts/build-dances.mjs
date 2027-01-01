// build-dances.mjs — trích & RETARGET toàn bộ vũ điệu từ ../game-audition-live/assets
// về đúng rig Bip01 (24 xương) của game AU3D rồi xuất GLB nhỏ gọn vào public/static/dances.
//
// Vì sao cần retarget: skeleton Au Mobile / Au2 (Bip01*/Bip001*) có rest-pose & trục xương khác rig AU3D
// (Bip01 xoay -90°Y, Pelvis/Thigh/UpperArm khác hệ trục) → nếu chỉ copy rotation track sẽ bị quay ngang / sai dáng.
// Cách làm: tính world rotation của xương nguồn theo thời gian, lấy độ lệch so với rest nguồn
// (D = W_src(t) * inv(W_src_rest)), áp vào rest đích (W_tgt = D * W_tgt_rest) rồi quy về local cho rig AU3D.
// Kết quả: nhân vật đứng đúng hướng, tay chân xoay đúng dáng như game gốc.
//
// Chạy: node scripts/build-dances.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SRC = path.resolve(ROOT, '../game-audition-live/assets');
const OUT = path.join(ROOT, 'public/static/dances');
const RIG_DIR = path.join(ROOT, 'assets-cache/raw/r');
const STEP = 2;                 // lấy mẫu 15fps (bỏ 1 nửa keyframe 30fps)
const ROOT_XZ = 0.42;           // giảm biên độ di chuyển ngang của gốc để không phá đội hình
const ROOT_Y = 0.42;

// Xương có trên rig AU3D (rig_female/rig_male.glb) — đúng thứ tự cha trước con
const RIG_ORDER = [
  'Bip01', 'Bip01 Pelvis', 'Bip01 Spine', 'Bip01 Spine1', 'Bip01 Neck', 'Bip01 Head',
  'Bip01 L Clavicle', 'Bip01 L UpperArm', 'Bip01 L Forearm', 'Bip01 L Hand', 'Bip01 L Finger0',
  'Bip01 R Clavicle', 'Bip01 R UpperArm', 'Bip01 R Forearm', 'Bip01 R Hand', 'Bip01 R Finger0',
  'Bip01 L Thigh', 'Bip01 L Calf', 'Bip01 L Foot', 'Bip01 L Toe0',
  'Bip01 R Thigh', 'Bip01 R Calf', 'Bip01 R Foot', 'Bip01 R Toe0',
];
const RIG_SET = new Set(RIG_ORDER);

// ───────────────────────── quaternion helpers [x,y,z,w] ─────────────────────────
const QI = [0, 0, 0, 1];
const qnorm = (q) => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qconj = (q) => [-q[0], -q[1], -q[2], q[3]];
const qdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
function qslerp(a, b, t) {
  let d = qdot(a, b);
  if (d < 0) { b = [-b[0], -b[1], -b[2], -b[3]]; d = -d; }
  if (d > 0.9995) return qnorm([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t]);
  const th = Math.acos(Math.min(1, d)), s = Math.sin(th);
  const w1 = Math.sin((1 - t) * th) / s, w2 = Math.sin(t * th) / s;
  return [a[0] * w1 + b[0] * w2, a[1] * w1 + b[1] * w2, a[2] * w1 + b[2] * w2, a[3] * w1 + b[3] * w2];
}
const normName = (n) => String(n || '').replace(/^Bip001(?=$|[ ._])/, 'Bip01');

function loadGlb(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not glb: ' + file);
  const jl = buf.readUInt32LE(12);
  const json = JSON.parse(buf.slice(20, 20 + jl).toString('utf8'));
  return { json, bin: buf.subarray(20 + jl + 8) };
}
function readFloats(json, bin, accessorIdx) {
  const a = json.accessors[accessorIdx], bv = json.bufferViews[a.bufferView];
  const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type] || 1;
  const off = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const out = new Float32Array(a.count * comps);
  for (let i = 0; i < out.length; i++) out[i] = bin.readFloatLE(off + i * 4);
  return { data: out, comps, count: a.count };
}

// Cây rest (tên xương chuẩn hoá → parent / rest quaternion / rest translation)
function restTree(nodes, normalize = true) {
  const names = nodes.map(n => normalize ? normName(n.name || '') : String(n.name || ''));
  const parentIdx = new Map();
  nodes.forEach((n, i) => { for (const c of n.children || []) parentIdx.set(c, i); });
  const tree = {};
  nodes.forEach((n, i) => {
    const nm = names[i]; if (!nm) return;
    if (tree[nm]) return;   // bỏ node trùng tên
    const pIdx = parentIdx.get(i);
    const pn = pIdx !== undefined ? names[pIdx] : '';
    tree[nm] = {
      name: nm, parent: pn && tree[pn] ? pn : (RIG_SET.has(pn) ? pn : ''),
      restQ: n.rotation ? qnorm(n.rotation) : QI,
      restT: n.translation ? n.translation.slice() : [0, 0, 0],
    };
  });
  return tree;
}
function worldRest(tree, bone) {
  const chain = []; let cur = bone;
  while (cur) { const n = tree[cur]; if (!n) break; chain.push(n); cur = n.parent; }
  let w = QI;
  for (let i = chain.length - 1; i >= 0; i--) w = qmul(w, chain[i].restQ);
  return w;
}
function readTracks(anim, json, bin) {
  const nodeNames = (json.nodes || []).map(n => normName(n.name || ''));
  const rot = {}, pos = {};
  let baseTimes = null;
  for (const ch of anim.channels || []) {
    const nm = nodeNames[ch.target?.node];
    const p = ch.target?.path;
    if (!nm || (p !== 'rotation' && p !== 'translation')) continue;
    if (!RIG_SET.has(nm)) continue;
    const s = anim.samplers[ch.sampler];
    const tin = readFloats(json, bin, s.input), vout = readFloats(json, bin, s.output);
    const times = Array.from(tin.data);
    if (!baseTimes || (p === 'rotation' && nm === 'Bip01')) baseTimes = times;
    if (p === 'rotation' && vout.comps === 4) rot[nm] = { times, vals: Array.from(vout.data) };
    else if (p === 'translation' && nm === 'Bip01' && vout.comps === 3) pos[nm] = { times, vals: Array.from(vout.data) };
  }
  if (!baseTimes) {
    // lấy times từ bất kỳ sampler nào
    const ch = (anim.channels || [])[0];
    if (ch) { const s = anim.samplers[ch.sampler]; baseTimes = Array.from(readFloats(json, bin, s.input).data); }
  }
  return { rot, pos, times: baseTimes || [0] };
}
function sampleIndex(times, t) {
  let lo = 0, hi = times.length - 1;
  if (t <= times[0]) return { i: 0, f: 0 };
  if (t >= times[hi]) return { i: hi - 1, f: 1 };
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= t) lo = mid; else hi = mid; }
  return { i: lo, f: (t - times[lo]) / (times[hi] - times[lo] || 1) };
}
function evalQuat(tr, t) {
  const { i, f } = sampleIndex(tr.times, t);
  const a = [tr.vals[i * 4], tr.vals[i * 4 + 1], tr.vals[i * 4 + 2], tr.vals[i * 4 + 3]];
  if (f <= 0 || tr.times.length === 1) return qnorm(a);
  const j = Math.min(tr.times.length - 1, i + 1);
  const b = [tr.vals[j * 4], tr.vals[j * 4 + 1], tr.vals[j * 4 + 2], tr.vals[j * 4 + 3]];
  return qslerp(a, b, f);
}
function evalVec3(tr, t) {
  const { i, f } = sampleIndex(tr.times, t);
  const a = [tr.vals[i * 3], tr.vals[i * 3 + 1], tr.vals[i * 3 + 2]];
  if (f <= 0 || tr.times.length === 1) return a;
  const j = Math.min(tr.times.length - 1, i + 1);
  const b = [tr.vals[j * 3], tr.vals[j * 3 + 1], tr.vals[j * 3 + 2]];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

// ── cache rig đích & rest nguồn ──
const rigCache = {};
function getTargetRig(gender) {
  if (rigCache['rig:' + gender]) return rigCache['rig:' + gender];
  const g = loadGlb(path.join(RIG_DIR, gender === 'm' ? 'rig_male.glb' : 'rig_female.glb'));
  const tree = restTree(g.json.nodes || [], false);
  const world = {};
  for (const b of RIG_ORDER) world[b] = worldRest(tree, b);
  return (rigCache['rig:' + gender] = { tree, world });
}
function getSourceRest(kind, gender, srcAnim) {
  if (kind === 'aum') {
    const tree = restTree(srcAnim.json.nodes || [], true);
    return tree;
  }
  const key = 'newb:' + gender;
  if (!rigCache[key]) {
    const file = path.join(SRC, 'au2/chars', gender === 'm' ? 'nam_01_newbie.glb' : 'nu_01_newbie.glb');
    const g = loadGlb(file);
    rigCache[key] = restTree(g.json.nodes || [], true);
  }
  return rigCache[key];
}

// Retarget 1 clip → mảng times + quats từng xương đích + root position
function retargetClip(srcFile, pickName, gender, { recenter = false } = {}) {
  const src = loadGlb(srcFile);
  const anims = src.json.animations || [];
  let anim = pickName ? (anims.find(a => a.name === pickName) || anims.find(a => a.name && a.name.toLowerCase().includes(String(pickName).toLowerCase()))) : null;
  if (!anim) anim = anims[0];
  if (!anim) throw new Error('no animation in ' + srcFile);
  const isAum = /au-mobile/.test(srcFile);
  const sTree = getSourceRest(isAum ? 'aum' : 'a2', gender, src);
  const tRig = getTargetRig(gender);
  const { rot, pos, times } = readTracks(anim, src.json, src.bin);
  const idxs = [];
  for (let i = 0; i < times.length; i += STEP) idxs.push(i);
  if (idxs[idxs.length - 1] !== times.length - 1) idxs.push(times.length - 1);
  const sampleTimes = idxs.map(i => times[i]);
  const n = sampleTimes.length;
  const out = {}; for (const b of RIG_ORDER) out[b] = new Float32Array(n * 4);
  const rootPos = new Float32Array(n * 3);
  const sWorldRest = {}; for (const b of RIG_ORDER) sWorldRest[b] = worldRest(sTree, b);
  const prevQ = {};
  const rootSrcRest = sTree['Bip01']?.restT || [0, 0, 0];
  const rootTgtRest = tRig.tree['Bip01']?.restT || [0, 0.815, 0];
  for (let k = 0; k < n; k++) {
    const t = sampleTimes[k];
    // 1) local nguồn → world nguồn
    const sLocal = {}, sWorld = {};
    for (const b of RIG_ORDER) {
      const node = sTree[b];
      if (!node) { sLocal[b] = QI; sWorld[b] = QI; continue; }
      const q = rot[b] ? evalQuat(rot[b], t) : node.restQ;
      sLocal[b] = q;
      const par = node.parent;
      sWorld[b] = qmul((par && sWorld[par]) ? sWorld[par] : QI, q);
    }
    // 2) world delta → local đích
    const tWorldCur = {};
    for (const b of RIG_ORDER) {
      const tNode = tRig.tree[b];
      if (!tNode) continue;
      const parentW = (tNode.parent && tWorldCur[tNode.parent]) ? tWorldCur[tNode.parent] : QI;
      let qLocal;
      if (!sTree[b]) qLocal = tNode.restQ;
      else {
        const D = qmul(sWorld[b], qconj(sWorldRest[b]));
        const desired = qmul(D, tRig.world[b]);
        qLocal = qnorm(qmul(qconj(parentW), desired));
        tWorldCur[b] = desired;
      }
      if (!tWorldCur[b]) tWorldCur[b] = qmul(parentW, qLocal);
      if (prevQ[b] && qdot(prevQ[b], qLocal) < 0) qLocal = [-qLocal[0], -qLocal[1], -qLocal[2], -qLocal[3]];
      prevQ[b] = qLocal;
      out[b].set(qLocal, k * 4);
    }
    // 3) root translation (giữ biên độ vừa phải để không phá đội hình)
    const ps = pos['Bip01'] ? evalVec3(pos['Bip01'], t) : rootSrcRest;
    rootPos[k * 3] = rootTgtRest[0] + (ps[0] - rootSrcRest[0]) * ROOT_XZ;
    rootPos[k * 3 + 1] = rootTgtRest[1] + (ps[1] - rootSrcRest[1]) * ROOT_Y;
    rootPos[k * 3 + 2] = rootTgtRest[2] + (ps[2] - rootSrcRest[2]) * ROOT_XZ;
  }
  if (recenter) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let k = 0; k < n; k++) { const x = rootPos[k * 3], z = rootPos[k * 3 + 2]; if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z; }
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    for (let k = 0; k < n; k++) { rootPos[k * 3] -= cx; rootPos[k * 3 + 2] -= cz; }
  }
  const duration = sampleTimes[n - 1] || 0;
  return { sampleTimes, out, rootPos, duration, channels: RIG_ORDER.length + 1 };
}

// Ghi GLB animation-only từ dữ liệu đã retarget
function writeClip(outName, baked) {
  const { sampleTimes, out, rootPos } = baked;
  const n = sampleTimes.length;
  const outAnims = [], accessors = [], views = [], chunks = [];
  let byteLen = 0;
  const pushView = (arr) => {
    const bytes = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    const pad = (4 - (byteLen % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); byteLen += pad; }
    views.push({ buffer: 0, byteOffset: byteLen, byteLength: bytes.length });
    chunks.push(bytes); byteLen += bytes.length;
    return views.length - 1;
  };
  const addAcc = (arr, type, comps, extra = {}) => { const v = pushView(arr); accessors.push({ bufferView: v, componentType: 5126, count: arr.length / comps, type, ...extra }); return accessors.length - 1; };
  const timesArr = new Float32Array(sampleTimes);
  const inIdx = addAcc(timesArr, 'SCALAR', 1, { min: [sampleTimes[0]], max: [sampleTimes[n - 1]] });
  const channels = [], samplers = [];
  const nodes = [];
  for (let bi = 0; bi < RIG_ORDER.length; bi++) {
    const name = RIG_ORDER[bi];
    nodes.push({ name });
    const oIdx = addAcc(out[name], 'VEC4', 4);
    samplers.push({ input: inIdx, output: oIdx, interpolation: 'LINEAR' });
    channels.push({ sampler: samplers.length - 1, target: { node: bi, path: 'rotation' } });
  }
  // root translation (node 0 = Bip01)
  const pIdx = addAcc(rootPos, 'VEC3', 3);
  samplers.push({ input: inIdx, output: pIdx, interpolation: 'LINEAR' });
  channels.push({ sampler: samplers.length - 1, target: { node: 0, path: 'translation' } });
  outAnims.push({ name: outName, channels, samplers });
  const outJson = {
    asset: { version: '2.0', generator: 'au3d-build-dances-retarget' },
    scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes,
    animations: outAnims, accessors, bufferViews: views, buffers: [{ byteLength: byteLen }],
  };
  const jbuf = Buffer.from(JSON.stringify(outJson), 'utf8');
  const jpad = (4 - (jbuf.length % 4)) % 4;
  const jsonChunk = Buffer.concat([jbuf, Buffer.alloc(jpad, 0x20)]);
  const binRaw = Buffer.concat(chunks);
  const bpad = (4 - (binRaw.length % 4)) % 4;
  const binChunk = Buffer.concat([binRaw, Buffer.alloc(bpad)]);
  const header = Buffer.alloc(12); header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + binChunk.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(jsonChunk.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(binChunk.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  const outBuf = Buffer.concat([header, jh, jsonChunk, bh, binChunk]);
  fs.writeFileSync(path.join(OUT, outName + '.glb'), outBuf);
  return { file: outName + '.glb', bytes: outBuf.length, duration: +baked.duration.toFixed(2), channels: baked.channels };
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const manifest = {};
const add = (key, src, pick, gender, opts) => {
  try {
    const baked = retargetClip(src, pick, gender, opts);
    const r = writeClip(key, baked);
    manifest[key] = { file: 'dances/' + r.file, duration: r.duration, channels: r.channels, bytes: r.bytes };
    return r;
  } catch (e) { console.log('  ✗', key, e.message, e.stack?.split('\n')[1] || ''); return null; }
};

console.log('Nguồn:', SRC, '\nXuất:', OUT);
// 1) Au Mobile — 6 điệu × nam/nữ
const AUM = ['beethoven', 'crooked', 'growl', 'happy', 'timber', 'timber_double'];
for (const key of AUM) {
  add('aum_' + key + '_b', path.join(SRC, 'au-mobile/anims/dance_boy_' + key + '.glb'), null, 'm');
  add('aum_' + key + '_g', path.join(SRC, 'au-mobile/anims/dance_girl_' + key + '.glb'), null, 'f');
}
// 2) Au2 đơn — 6 điệu × bo/nu
const A2S = {
  boxibo: '10566boxibo_single', ungquachung: '10571ungquachung_single', growl: '10006growl_single',
  timber: '10118timber_single', boliqiu: '10000boliqiu_single', shakeit: '10002shakeit_single',
};
for (const [key, clipName] of Object.entries(A2S)) {
  add('a2s_' + key + '_bo', path.join(SRC, 'au2/anims/a2_bo_dances.glb'), clipName, 'm');
  add('a2s_' + key + '_nu', path.join(SRC, 'au2/anims/a2_nu_dances.glb'), clipName, 'f');
}
// 3) Au2 đôi — 4 bài × bo/nu
const A2D = ['boliqiu', 'leavethedoor', 'shakeit', 'xuewu'];
for (const key of A2D) {
  add('a2d_' + key + '_bo', path.join(SRC, 'au2/anims/a2_double_' + key + '_bo.glb'), null, 'm');
  add('a2d_' + key + '_nu', path.join(SRC, 'au2/anims/a2_double_' + key + '_nu.glb'), null, 'f');
}
// 4) Au2 biểu cảm — 4 động tác × nam/nữ
const A2E = { sajiao: 'bieu_cam_sajiao_01', kaixin: 'bieu_cam_kaixin_01', baifo: 'bieu_cam_baifo_01', zoukai: 'bieu_cam_zoukai_01' };
for (const [key, clipName] of Object.entries(A2E)) {
  add('a2e_' + key + '_nam', path.join(SRC, 'au2/anims/a2_nam_co_ban.glb'), clipName, 'm');
  add('a2e_' + key + '_nu', path.join(SRC, 'au2/anims/a2_nu_co_ban.glb'), clipName, 'f');
}
// 5) Finish — 2 động tác chiến thắng × nam/nữ (căn giữa root ngang)
const FIN = { chien_thang: 'chien_thang_xm_shengli', quan_quan: 'quan_quan_guanjun' };
for (const [key, file] of Object.entries(FIN)) {
  add('finish_' + key + '_nam', path.join(SRC, 'au2/anims/finish/nam_' + file + '.glb'), null, 'm', { recenter: true });
  add('finish_' + key + '_nu', path.join(SRC, 'au2/anims/finish/nu_' + file + '.glb'), null, 'f', { recenter: true });
}

const entries = Object.entries(manifest);
const total = entries.reduce((s, [, v]) => s + v.bytes, 0);
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ generatedAt: new Date().toISOString(), count: entries.length, totalBytes: total, clips: manifest }, null, 1), 'utf8');
console.log(`\nĐã xuất ${entries.length} clip · ${(total / 1048576).toFixed(2)} MB`);
for (const [k, v] of entries) console.log(`  ${String((v.bytes / 1024).toFixed(0)).padStart(5)} KB  ${k.padEnd(26)} ${String(v.duration).padStart(7)}s  ${v.channels}ch`);
