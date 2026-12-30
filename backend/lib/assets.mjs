// Quản lý phiên 3D + vé tài nguyên + mã hoá phong bì AU3D cho trình duyệt.
import crypto from 'node:crypto';
import { encryptEnvelope, deriveKey } from './crypto-au3d.mjs';

const SESSION_TTL = 4 * 3600; // giây
const TICKET_TTL = 15 * 60;   // giây

export class AssetService {
  constructor(origin) {
    this.origin = origin;
    this.sessions = new Map(); // sid -> { key: Buffer, exp }
    this._gcTimer = setInterval(() => this._gc(), 10 * 60 * 1000);
    this._gcTimer.unref?.();
  }

  _gc() {
    const now = Date.now() / 1000;
    for (const [sid, s] of this.sessions) if (s.exp < now) this.sessions.delete(sid);
  }

  createSession() {
    const sid = crypto.randomBytes(16).toString('hex');
    const key = crypto.randomBytes(32);
    const exp = Math.floor(Date.now() / 1000) + SESSION_TTL;
    this.sessions.set(sid, { key, exp });
    return { sid, key, exp };
  }

  getSession(sid) {
    const s = this.sessions.get(sid);
    if (!s) return null;
    if (s.exp < Date.now() / 1000) { this.sessions.delete(sid); return null; }
    return s;
  }

  _ticketF(sessionKey, kind, id, exp) {
    return crypto.createHmac('sha256', sessionKey).update(`${kind}:${id}:${exp}`).digest('hex').slice(0, 24);
  }

  makeTicket(sessionKey, kind, id) {
    const exp = Math.floor(Date.now() / 1000) + TICKET_TTL;
    return `${exp}.${this._ticketF(sessionKey, kind, id, exp)}`;
  }

  verifyTicket(sessionKey, kind, id, ticket) {
    const [expStr, f] = String(ticket || '').split('.');
    const exp = Number(expStr);
    if (!exp || !f || exp < Date.now() / 1000) return false;
    const want = this._ticketF(sessionKey, kind, id, exp);
    return f.length === want.length && crypto.timingSafeEqual(Buffer.from(f), Buffer.from(want));
  }

  issueTickets(sessionKey, { oids = [], rigs = [], anims = [] } = {}) {
    const exp = Math.floor(Date.now() / 1000) + TICKET_TTL;
    const out = { exp, m: {}, r: {}, a: {} };
    for (const oid of Array.from(new Set(oids)).slice(0, 64)) {
      if (typeof oid === 'string' && oid) out.m[oid] = this.makeTicket(sessionKey, 'm', oid);
    }
    for (const rig of Array.from(new Set(rigs)).slice(0, 16)) {
      if (typeof rig === 'string' && rig) out.r[rig] = this.makeTicket(sessionKey, 'r', rig);
    }
    for (const a of Array.from(new Set(anims)).slice(0, 32)) {
      if (typeof a === 'string' && a) out.a[a] = this.makeTicket(sessionKey, 'a', a);
    }
    return out;
  }

  // Trả phong bì AU3D đã mã hoá cho trình duyệt (ném lỗi nếu không có trong cache lẫn origin)
  async getEncrypted(sessionKey, kind, id, ticket) {
    const raw = await this.origin.fetchRawGLB(kind, id);
    return encryptEnvelope(raw, sessionKey, kind, id, ticket);
  }
}

export { deriveKey };
