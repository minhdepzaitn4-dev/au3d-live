// Cầu nối tới au3d.live gốc: dùng để tải bổ sung (lazy) tài nguyên chưa có trong cache
// (thumb, model, rig, anim, face-fx, file tĩnh thiếu) rồi lưu lại để lần sau phục vụ offline.
// Tài nguyên 3D được giải mã theo giao thức AU3D và lưu dạng GLB thô; khi trình duyệt hỏi,
// server mã hoá lại bằng phiên + vé của chính nó.
import fs from 'node:fs';
import path from 'node:path';
import { decryptEnvelope } from './crypto-au3d.mjs';

const KIND_API = { m: 'oids', r: 'rigs', a: 'anims' };

export class Origin {
  constructor({ origin, cacheDir, enabled = true, minIntervalMs = 0 }) {
    this.origin = String(origin || '').replace(/\/+$/, '');
    this.cacheDir = cacheDir;
    this.enabled = Boolean(enabled && this.origin);
    this.minIntervalMs = Math.max(0, Number(minIntervalMs) || 0);
    this._nextAt = 0;
    this.session = null; // { cookie, key: Buffer, exp }
    this.inflight = new Map();
    this.stats = { downloads: 0, fails: 0, bytes: 0 };
    this.sessionPromise = null;
  }

  async _gate() {
    if (!this.minIntervalMs) return;
    const now = Date.now();
    const at = Math.max(now, this._nextAt);
    this._nextAt = at + this.minIntervalMs;
    if (at > now) await new Promise(r => setTimeout(r, at - now));
  }

  cachePath(kind, id) {
    if (kind === 'thumb') return path.join(this.cacheDir, 'thumbs', `${safe(id)}.webp`);
    if (kind === 'facefx') return path.join(this.cacheDir, 'face-fx', `${safe(id)}`);
    return path.join(this.cacheDir, 'raw', kind, `${safe(id)}.glb`);
  }

  has(kind, id) {
    try { return fs.statSync(this.cachePath(kind, id)).size > 0; } catch { return false; }
  }

  readCache(kind, id) {
    try { return fs.readFileSync(this.cachePath(kind, id)); } catch { return null; }
  }

  writeCache(kind, id, buf) {
    const file = this.cachePath(kind, id);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, file);
  }

  async _raw(pathname, opts = {}, tries = 6) {
    if (!this.enabled) throw new Error('origin disabled');
    let lastErr;
    for (let i = 0; i < tries; i++) {
      try {
        await this._gate();
        const r = await fetch(this.origin + pathname, opts);
        if (r.status === 429) {
          const ra = Number(r.headers.get('retry-after'));
          const waitMs = Math.max(4000, Number.isFinite(ra) && ra > 0 ? ra * 1000 : 12000 * (i + 1));
          this._nextAt = Date.now() + waitMs;
          await new Promise(res => setTimeout(res, waitMs));
          lastErr = new Error('origin 429');
          continue;
        }
        return r;
      } catch (e) {
        lastErr = e;
        await new Promise(r => setTimeout(r, 400 * (i + 1)));
      }
    }
    throw lastErr || new Error('origin request failed');
  }

  async ensureSession(force = false) {
    if (!force && this.session && this.session.exp - 30 > Date.now() / 1000) return this.session;
    if (this.sessionPromise) return this.sessionPromise;
    this.sessionPromise = (async () => {
      const r = await this._raw('/api/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (au3d-server)' },
        body: '{}',
      });
      if (!r.ok) throw new Error(`origin session HTTP ${r.status}`);
      const cookies = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [r.headers.get('set-cookie')].filter(Boolean);
      const au = cookies.map(c => c.split(';')[0]).find(c => c.startsWith('au_sid=')) || cookies.map(c => c.split(';')[0]).join('; ');
      const j = await r.json();
      this.session = { cookie: au, key: Buffer.from(j.k, 'base64'), exp: Number(j.exp) || (Date.now() / 1000 + 3600) };
      return this.session;
    })();
    try { return await this.sessionPromise; } finally { this.sessionPromise = null; }
  }

  async requestTicket(kind, id) {
    const body = { oids: [], rigs: [], anims: [] };
    body[KIND_API[kind]] = [id];
    for (let attempt = 0; attempt < 2; attempt++) {
      const s = await this.ensureSession(attempt > 0);
      const r = await this._raw('/api/ticket', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: s.cookie, 'user-agent': 'Mozilla/5.0 (au3d-server)' },
        body: JSON.stringify(body),
      });
      if (r.status === 401 || r.status === 403) { this.session = null; continue; }
      if (!r.ok) throw new Error(`origin ticket HTTP ${r.status}`);
      const j = await r.json();
      const t = j?.[kind]?.[id];
      if (!t) throw new Error('origin ticket missing');
      return { ticket: t, session: s };
    }
    throw new Error('origin ticket unauthorized');
  }

  // Tải GLB thô (đã giải mã) cho kind m (model), r (rig), a (anim)
  async fetchRawGLB(kind, id) {
    const cached = this.readCache(kind, id);
    if (cached && cached.length > 4) return cached;
    const key = `${kind}:${id}`;
    if (this.inflight.has(key)) return this.inflight.get(key);
    const p = (async () => {
      const { ticket, session } = await this.requestTicket(kind, id);
      const r = await this._raw(`/api/${kind}/${encodeURIComponent(id)}?t=${encodeURIComponent(ticket)}`, {
        headers: { cookie: session.cookie, 'user-agent': 'Mozilla/5.0 (au3d-server)' },
      });
      if (!r.ok) throw new Error(`origin asset ${kind}/${id} HTTP ${r.status}`);
      const env = Buffer.from(await r.arrayBuffer());
      const raw = decryptEnvelope(env, session.key, kind, id, ticket);
      if (raw.length < 4 || raw.subarray(0, 4).toString('latin1') !== 'glTF') throw new Error('origin asset không phải glTF');
      this.writeCache(kind, id, raw);
      this.stats.downloads++; this.stats.bytes += raw.length;
      return raw;
    })().catch(e => { this.stats.fails++; throw e; }).finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  async fetchThumb(oid) {
    const cached = this.readCache('thumb', oid);
    if (cached && cached.length > 16) return cached;
    const key = `thumb:${oid}`;
    if (this.inflight.has(key)) return this.inflight.get(key);
    const p = (async () => {
      const r = await this._raw(`/api/thumb/${encodeURIComponent(oid)}`, { headers: { 'user-agent': 'Mozilla/5.0 (au3d-server)' } });
      if (!r.ok) throw new Error(`thumb HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      const ct = r.headers.get('content-type') || '';
      if (!/image|webp|octet/i.test(ct)) throw new Error('thumb không phải ảnh');
      this.writeCache('thumb', oid, buf);
      this.stats.downloads++; this.stats.bytes += buf.length;
      return buf;
    })().catch(e => { this.stats.fails++; throw e; }).finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  async fetchFaceFx(oid, variant) {
    const id = `${oid}__${variant}`;
    const cached = this.readCache('facefx', id);
    if (cached && cached.length > 16) return cached;
    const key = `facefx:${id}`;
    if (this.inflight.has(key)) return this.inflight.get(key);
    const p = (async () => {
      const r = await this._raw(`/api/face-fx/${encodeURIComponent(oid)}/${encodeURIComponent(variant)}`, { headers: { 'user-agent': 'Mozilla/5.0 (au3d-server)' } });
      if (!r.ok) throw new Error(`face-fx HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      this.writeCache('facefx', id, buf);
      this.stats.downloads++; this.stats.bytes += buf.length;
      return buf;
    })().catch(e => { this.stats.fails++; throw e; }).finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  // Tải file tĩnh còn thiếu (/static/...)
  async fetchStatic(urlPath, destFile) {
    if (!this.enabled) return null;
    const r = await this._raw(urlPath, { headers: { 'user-agent': 'Mozilla/5.0 (au3d-server)' } });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    try {
      fs.mkdirSync(path.dirname(destFile), { recursive: true });
      fs.writeFileSync(destFile, buf);
    } catch { /* ignore */ }
    return { buf, contentType: r.headers.get('content-type') || '' };
  }
}

function safe(s) {
  return String(s).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
}
