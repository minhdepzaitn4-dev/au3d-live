// Tài khoản người dùng cục bộ (đăng ký / đăng nhập bằng tên đăng nhập + mật khẩu, không cần xác minh TikTok).
import crypto from 'node:crypto';

const SESSION_DAYS = 30;

function fail(msg, status = 400) {
  return Object.assign(new Error(msg), { status });
}

export class Auth {
  constructor({ db, save }) {
    this.db = db;
    this.save = save;
    if (!this.db.users) this.db.users = {};
    if (!this.db.authSessions) this.db.authSessions = {};
  }

  _hash(password, salt) {
    return crypto.scryptSync(String(password), salt, 32).toString('hex');
  }

  publicUser(u) {
    if (!u) return null;
    return {
      username: u.username,
      handle: u.handle || null,
      pending_handle: null,
      pending_until: 0,
      preview_handle: null,
      is_tester: false,
      membership: u.membership || { tier: 'standard', permanent: false, expires_at: null },
      signature_rings: u.signature_rings || [],
    };
  }

  register({ username, email, password, confirm } = {}) {
    const uname = String(username || '').trim();
    if (!/^[A-Za-z0-9._-]{4,28}$/.test(uname)) throw fail('Tên đăng nhập 4–28 ký tự, chỉ chữ, số, dấu . _ - (không dấu).');
    if (password !== undefined && confirm !== undefined && String(password) !== String(confirm)) throw fail('Hai mật khẩu chưa khớp.');
    const pass = String(password || '');
    if (pass.length < 10 || pass.length > 128) throw fail('Mật khẩu phải có ít nhất 10 ký tự.');
    const mail = String(email || '').trim().toLowerCase();
    if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw fail('Email không hợp lệ.');
    const key = uname.toLowerCase();
    if (this.db.users[key]) throw fail('Tên đăng nhập này đã được sử dụng.');
    const salt = crypto.randomBytes(16).toString('hex');
    const handle = key.replace(/[^a-z0-9._]/g, '').slice(0, 30);
    const u = {
      username: uname, email: mail, salt, passHash: this._hash(pass, salt),
      handle: handle.length >= 2 ? handle : null,
      membership: { tier: 'standard', permanent: false, expires_at: null },
      signature_rings: [], created_at: Math.floor(Date.now() / 1000),
    };
    this.db.users[key] = u;
    this.save();
    return this._issueSession(key, u);
  }

  login({ username, password } = {}) {
    const key = String(username || '').trim().toLowerCase();
    const u = this.db.users[key];
    if (!u) throw fail('Sai tên đăng nhập hoặc mật khẩu.', 401);
    const hash = this._hash(String(password || ''), u.salt);
    const a = Buffer.from(hash, 'hex'), b = Buffer.from(u.passHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw fail('Sai tên đăng nhập hoặc mật khẩu.', 401);
    return this._issueSession(key, u);
  }

  _issueSession(key, u) {
    const token = crypto.randomBytes(24).toString('hex');
    this.db.authSessions[token] = { username: key, exp: Date.now() / 1000 + SESSION_DAYS * 86400 };
    // dọn phiên hết hạn
    const now = Date.now() / 1000;
    for (const [t, s] of Object.entries(this.db.authSessions)) if (s.exp < now) delete this.db.authSessions[t];
    this.save();
    return { token, user: this.publicUser(u), progress: null };
  }

  logout(token) {
    if (token && this.db.authSessions[token]) { delete this.db.authSessions[token]; this.save(); }
  }

  userByToken(token) {
    if (!token) return null;
    const s = this.db.authSessions[token];
    if (!s || s.exp < Date.now() / 1000) return null;
    return this.db.users[s.username] || null;
  }
}
