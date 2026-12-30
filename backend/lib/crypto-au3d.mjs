// Giao thức tài nguyên 3D của AU3D (tương thích 100% với static/au3d-client.js):
//   - Phiên: POST /api/session -> { k: base64(32 byte) } + cookie au_sid
//   - Vé:    POST /api/ticket  -> { m:{oid:"<exp>.<f>"}, r:{rig:...}, a:{anim:...} }
//   - Tài nguyên: GET /api/m/<oid>?t=<ticket> -> phong bì AU3D (24 byte header + ChaCha20)
//     khóa = SHA256(sessionKey || ":" || "m:<oid>" || ":" || f), nonce = header[8..20], counter = 1
import crypto from 'node:crypto';

export function deriveKey(sessionKey, kind, id, ticket) {
  const f = String(ticket || '').split('.')[1] || '';
  return crypto.createHash('sha256')
    .update(Buffer.concat([sessionKey, Buffer.from(`:${kind}:${id}:${f}`)]))
    .digest();
}

function makeIv(nonce) {
  // ChaCha20 IETF: 16 byte IV = counter (4 byte little-endian) + nonce (12 byte)
  const iv = Buffer.alloc(16);
  iv.writeUInt32LE(1, 0);
  nonce.copy(iv, 4);
  return iv;
}

export function decryptEnvelope(env, sessionKey, kind, id, ticket) {
  if (!Buffer.isBuffer(env) || env.length < 24 || env.subarray(0, 4).toString('latin1') !== 'AU3D') {
    throw new Error('Invalid AU3D envelope');
  }
  const nonce = env.subarray(8, 20);
  const dlen = env.readUInt32LE(20);
  const ct = env.subarray(24, 24 + dlen);
  const key = deriveKey(sessionKey, kind, id, ticket);
  const d = crypto.createDecipheriv('chacha20', key, makeIv(nonce));
  return Buffer.concat([d.update(ct), d.final()]);
}

export function encryptEnvelope(raw, sessionKey, kind, id, ticket) {
  const nonce = crypto.randomBytes(12);
  const key = deriveKey(sessionKey, kind, id, ticket);
  const c = crypto.createCipheriv('chacha20', key, makeIv(nonce));
  const ct = Buffer.concat([c.update(raw), c.final()]);
  const header = Buffer.alloc(24);
  header.write('AU3D', 0, 'latin1');
  nonce.copy(header, 8);
  header.writeUInt32LE(ct.length, 20);
  return Buffer.concat([header, ct]);
}
