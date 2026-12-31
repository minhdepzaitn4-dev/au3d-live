// Bộ máy LIVE: kết nối TikTok LIVE (tiktok-live-connector), xử lý bình luận / quà / vào phòng,
// dựng danh sách nhân vật trên sân theo mã đồ #CODE, phát trạng thái cho màn hình /stage qua WebSocket.
import crypto from 'node:crypto';
import { TikTokSource } from '../live/tiktok.mjs';

const DEFAULT_SETTINGS = {
  handle: 'au3dlive',
  scene: 'mix',                  // 'mix' (sàn mix hero_banner của web) hoặc id 1 trong 31 sân Party (gamethu, mualan, hoanggia…)
  camera: 'auto',                // auto | full | face | back (góc quay camera kiểu web)
  title: 'SÀN NHẢY 3D · AU3D.LIVE',
  subtitle: 'Bình luận #MÃ ĐỒ để lên sàn — quà tặng để thả tim, đổi đồ, party!',
  showChat: true,
  showGifts: true,
  showAudience: true,
  showQueue: true,
  maxChars: 8,
  maxQueue: 30,
  autoOnComment: true,
  autoOnJoin: false,
  autoOnGift: true,
  idleMinutes: 20,
  feedSize: 10,
  tiktokApiKey: '',
  // Nhạc nền cho sàn nhảy: nhân vật "bắt nhịp" theo nhạc (đồng hồ vũ đạo = thời gian phát nhạc)
  music: {
    enabled: true,
    // off | file (kho nhạc trong máy: public/music + bài tải lên data/music) | builtin (beat synth / zither) | youtube (danh sách link) | url
    source: 'file',
    track: '/music/nhac-remix-tiktok-2027.mp3',   // MẶC ĐỊNH: Nhạc Remix TikTok 2027 — Top 20 Nhạc Hot TikTok (Ness Remix)
    youtubeUrls: [],        // DANH SÁCH link YouTube (watch?v=…, youtu.be/…, shorts/…, live/… hoặc ID 11 ký tự) — phát lần lượt
    youtubeUrl: '',         // (tương thích cũ) link YouTube đầu tiên
    url: '',                // link nhạc trực tiếp (mp3/ogg/m4a…)
    volume: 65,             // 0–100
    bpm: 140,               // nhịp bài nhạc (60–200) — bài remix mặc định 140 BPM; vũ đạo chạy tốc độ = bpm/120 như Dance Studio của web
    sync: true,             // vũ đạo bám theo nhạc
  },
};

// Chuẩn hoá cấu hình nhạc nền (dùng chung khi khởi động & khi admin lưu)
export function normalizeMusic(raw, base = DEFAULT_SETTINGS.music) {
  const m = { ...base, ...(raw && typeof raw === 'object' ? raw : {}) };
  if (!['off', 'file', 'builtin', 'youtube', 'url'].includes(m.source)) m.source = m.source === undefined ? base.source : (m.source === 'builtin' ? 'builtin' : base.source);
  // danh sách YouTube: ưu tiên youtubeUrls[]; chỉ khi bản cũ chưa có youtubeUrls[] mới chuyển youtubeUrl đơn thành mảng
  const hadArr = !!(raw && Array.isArray(raw.youtubeUrls));
  let list = hadArr ? raw.youtubeUrls.slice() : [];
  if (!list.length && !hadArr && typeof m.youtubeUrl === 'string' && m.youtubeUrl.trim()) list = [m.youtubeUrl];
  const seen = new Set();
  m.youtubeUrls = list.map(x => String(x || '').trim().slice(0, 300)).filter(x => { if (!x || seen.has(x)) return false; seen.add(x); return true; }).slice(0, 60);
  m.youtubeUrl = m.youtubeUrls[0] || '';
  m.track = String(m.track || base.track || '').trim().slice(0, 200);
  if (m.source === 'builtin') { if (!['beat', 'zither'].includes(m.track)) m.track = 'beat'; }
  else if (m.source === 'file') { if (/\.\./.test(m.track) || !/^\/music\/[\w\-./%]+\.(mp3|ogg|m4a|wav|flac)$/i.test(m.track)) m.track = base.track || '/music/nhac-remix-tiktok-2027.mp3'; }
  m.url = String(m.url || '').trim().slice(0, 500);
  m.enabled = !!m.enabled;
  m.sync = m.sync !== false;
  m.volume = clamp(Math.round(Number(m.volume ?? base.volume) || 0), 0, 100);
  m.bpm = clamp(Math.round(Number(m.bpm ?? base.bpm) || 140), 60, 200);
  return m;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const uid = () => crypto.randomBytes(6).toString('hex');
const now = () => Date.now();

function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
}

export function levelInfo(xp) {
  // Mỗi cấp cần 100 XP, tăng dần nhẹ
  let level = 1, need = 100, acc = 0;
  const x = Math.max(0, Math.floor(xp || 0));
  while (acc + need <= x && level < 99) { acc += need; level++; need = 100 + (level - 1) * 25; }
  return { level, xp: x, into: x - acc, need, pct: Math.round(((x - acc) / need) * 100) };
}

export class LiveEngine {
  constructor({ dataDir, settings = {}, catalog, lookupCode, onBroadcast = () => {}, onSettings = () => {}, onLog = () => {} }) {
    this.catalog = catalog;
    this.lookupCode = lookupCode || (() => null);
    this.onBroadcast = onBroadcast;
    this.onSettings = onSettings;
    this.onLog = onLog;
    this.settings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
    this.settings.music = normalizeMusic(settings?.music);
    this.source = null;
    this.connected = false;
    this.connecting = false;
    this.waiting = false;
    this.username = '';
    this.viewerCount = 0;
    this.error = '';
    this.retrySeconds = 15;
    this.startedAt = 0;
    this.characters = [];
    this.queue = [];
    this.feed = [];
    this.effect = null;
    this.stats = { comments: 0, gifts: 0, diamonds: 0, likes: 0, joins: 0, follows: 0, shares: 0 };
    this._bTimer = null;
    this._pruneTimer = setInterval(() => this.pruneIdle(), 30_000);
    this._pruneTimer.unref?.();
  }

  // ───────────────────────── trạng thái ─────────────────────────
  publicState(forAdmin = false) {
    return {
      connected: this.connected,
      connecting: this.connecting,
      waiting: this.waiting,
      username: this.username,
      viewerCount: this.viewerCount,
      error: this.error,
      retrySeconds: this.retrySeconds,
      startedAt: this.startedAt,
      settings: this.settings,
      stats: this.stats,
      characters: this.characters.map(c => ({ ...c })),
      queue: this.queue.map(q => ({ id: q.id, nickname: q.nickname, uniqueId: q.uniqueId, gender: q.gender })),
      feed: this.feed.slice(0, forAdmin ? 60 : 25),
      effect: this.effect,
      scene: this.settings.scene,
      title: this.settings.title,
      subtitle: this.settings.subtitle,
      updatedAt: now(),
      ...(forAdmin ? { hasApiKey: !!this.settings.tiktokApiKey } : {}),
    };
  }

  _emitState() {
    if (this._bTimer) return;
    this._bTimer = setTimeout(() => {
      this._bTimer = null;
      this.onBroadcast({ type: 'state', data: this.publicState() });
    }, 120);
    this._bTimer.unref?.();
  }

  _emitEvent(event) {
    this.onBroadcast({ type: 'event', event: { at: now(), ...event } });
  }

  _feed(type, data = {}) {
    const item = { id: uid(), type, at: now(), ...data };
    this.feed.unshift(item);
    if (this.feed.length > 60) this.feed.length = 60;
    return item;
  }

  _log(...a) {
    this.onLog(...a);
  }

  // ───────────────────────── kết nối TikTok ─────────────────────────
  async connect(username, apiKey) {
    const name = String(username || '').trim().replace(/^@+/, '').replace(/^https?:\/\/(www\.)?tiktok\.com\/@?/i, '').replace(/\/live.*$/i, '');
    if (!/^[A-Za-z0-9._]{2,40}$/.test(name)) throw new Error('Username TikTok không hợp lệ (2–40 ký tự: chữ, số, . _).');
    if (apiKey !== undefined) {
      this.settings.tiktokApiKey = String(apiKey || '').trim().slice(0, 300);
      this.onSettings(this.settings);
    }
    this.settings.handle = name;
    this.onSettings(this.settings);

    if (!this.source) {
      this.source = new TikTokSource((type, ev) => this._onSourceEvent(type, ev), {
        getApiKey: () => this.settings.tiktokApiKey || '',
      });
    }
    this.username = name;
    this.error = '';
    this.connecting = true;
    this.waiting = false;
    this._emitState();
    try {
      const st = await this.source.connect(name);
      this.connecting = false;
      this._log(`Đã kết nối TikTok @${name}`, st?.viewerCount || 0, 'người xem');
      return this.publicState(true);
    } catch (e) {
      this.connecting = false;
      this.waiting = true;
      this.error = String(e?.message || e).slice(0, 300);
      this.retrySeconds = this.source.status?.().retrySeconds || 15;
      this._emitState();
      throw e;
    }
  }

  async disconnect() {
    try { await this.source?.disconnect(); } catch { /* ignore */ }
    this.connected = false;
    this.connecting = false;
    this.waiting = false;
    this.error = '';
    this.viewerCount = 0;
    this._log('Đã ngắt kết nối TikTok');
    this._emitState();
    return this.publicState(true);
  }

  _onSourceEvent(type, ev = {}) {
    try {
      if (type === 'live') {
        const was = this.connected;
        this.connected = !!ev.username;
        this.waiting = false;
        this.error = '';
        this.viewerCount = Number(ev.viewerCount) || this.viewerCount || 0;
        if (this.connected) {
          if (!was) this.startedAt = now();
          this.username = ev.username || this.username;
          this._feed('live', { text: `LIVE @${this.username} đã bắt đầu` });
          this._emitEvent({ kind: 'live', title: 'LIVE BẮT ĐẦU', subtitle: '@' + this.username });
        }
        this._emitState();
        return;
      }
      if (type === 'liveError') {
        this.error = String(ev.error || '').slice(0, 300);
        this.connected = false;
        const st = this.source?.status?.() || {};
        this.waiting = !!st.waiting;
        this.retrySeconds = st.retrySeconds || 15;
        this._emitState();
        return;
      }
      if (type === 'chat') this._onChat(ev);
      else if (type === 'member') this._onMember(ev);
      else if (type === 'gift') this._onGift(ev);
      else if (type === 'like') this._onLike(ev);
      else if (type === 'follow') this._onFollow(ev, 'follow');
      else if (type === 'share') this._onFollow(ev, 'share');
    } catch (e) {
      this._log('Lỗi xử lý sự kiện', type, e.message);
    }
  }

  // ───────────────────────── người xem / nhân vật ─────────────────────────
  _user(ev) {
    const u = ev?.user || ev || {};
    return {
      userId: String(u.id || u.userId || u.uniqueId || '').slice(0, 80) || 'u_' + uid(),
      uniqueId: String(u.uniqueId || u.id || 'khach').replace(/^@+/, '').slice(0, 60),
      nickname: String(u.nickname || u.uniqueId || u.id || 'Khách').slice(0, 60),
      avatar: String(u.avatar || '').slice(0, 500),
    };
  }

  _findChar(userId) {
    return this.characters.find(c => c.userId === userId) || null;
  }

  _newChar(user, extra = {}) {
    const gender = extra.gender || 'female';
    const base = {
      id: 'c_' + uid(),
      userId: user.userId,
      uniqueId: user.uniqueId,
      nickname: user.nickname,
      avatar: user.avatar,
      gender,
      code: '',
      outfitName: '',
      slots: {},
      xp: 0,
      diamonds: 0,
      joinedAt: now(),
      lastActive: now(),
      pinned: false,
    };
    return Object.assign(base, extra);
  }

  _addToStage(user, extra = {}) {
    let ch = this._findChar(user.userId);
    if (ch) {
      ch.lastActive = now();
      if (extra.gender) ch.gender = extra.gender;
      if (extra.code !== undefined) ch.code = extra.code;
      if (extra.outfitName !== undefined) ch.outfitName = extra.outfitName;
      if (extra.slots && Object.keys(extra.slots).length) ch.slots = extra.slots;
      if (extra.pinned) ch.pinned = true;
      this._emitState();
      return { char: ch, isNew: false, queued: false };
    }
    const max = clamp(Number(this.settings.maxChars) || 8, 1, 12);
    if (this.characters.length >= max) {
      const inQ = this.queue.find(q => q.userId === user.userId);
      if (!inQ) {
        if (this.queue.length >= clamp(Number(this.settings.maxQueue) || 30, 1, 100)) return { char: null, isNew: false, queued: false };
        this.queue.push({ id: 'q_' + uid(), ...user, gender: extra.gender || 'female', code: extra.code || '', outfitName: extra.outfitName || '', slots: extra.slots || {}, at: now() });
        this._feed('queue', { nickname: user.nickname, uniqueId: user.uniqueId, text: 'vào hàng chờ lên sàn' });
      }
      this._emitState();
      return { char: null, isNew: false, queued: true };
    }
    ch = this._newChar(user, extra);
    this.characters.push(ch);
    this._feed('join', { userId: ch.userId, nickname: ch.nickname, uniqueId: ch.uniqueId, avatar: ch.avatar, text: `đã lên sàn${ch.code ? ' · #' + ch.code : ''}` });
    this._emitEvent({ kind: 'join', title: ch.nickname.toUpperCase(), subtitle: 'vừa lên sàn', nickname: ch.nickname });
    this._emitState();
    return { char: ch, isNew: true, queued: false };
  }

  _outfitFor(gender) {
    try {
      const r = this.catalog?.randomOutfit?.(gender === 'male' ? 'male' : 'female', Math.random() < 0.3, this.isAvailable || null);
      const slots = {};
      for (const [k, it] of Object.entries(r?.slots || {})) if (it?.oid) slots[k] = { oid: it.oid, name: it.name || '', oid_cover: it.covers };
      return slots;
    } catch { return {}; }
  }

  _slotFromCode(codeObj, genderHint) {
    if (!codeObj) return null;
    let slots = null, gender = genderHint || 'female';
    if (codeObj.is_couple || codeObj.gender === 'couple' || (codeObj.male_slots && codeObj.female_slots)) {
      const side = genderHint === 'male' ? codeObj.male_slots : codeObj.female_slots;
      slots = side || codeObj.female_slots || codeObj.male_slots || {};
      gender = genderHint === 'male' ? 'male' : 'female';
    } else {
      slots = codeObj.slots || {};
      gender = ['female', 'male', 'baby_female', 'baby_male'].includes(codeObj.gender) ? codeObj.gender : 'female';
    }
    const out = {};
    for (const [k, v] of Object.entries(slots || {})) if (v?.oid) out[k] = { oid: v.oid, name: v.name || '' };
    return { slots: out, gender };
  }

  _addXp(char, amount) {
    if (!char) return;
    const before = levelInfo(char.xp).level;
    char.xp += Math.max(0, Math.round(amount));
    const after = levelInfo(char.xp).level;
    if (after > before) {
      this._feed('levelup', { userId: char.userId, nickname: char.nickname, uniqueId: char.uniqueId, avatar: char.avatar, level: after, text: `lên LV ${after}!` });
      this._emitEvent({ kind: 'levelup', title: `LV ${after}`, subtitle: char.nickname + ' thăng cấp!' });
    }
  }

  _onChat(ev) {
    const user = this._user(ev);
    const text = String(ev.text || '').trim().slice(0, 300);
    if (!text) return;
    this.stats.comments++;
    this._feed('chat', { ...user, text });
    this._emitEvent({ kind: 'chat', ...user, text });

    const normText = norm(text);
    const maleHint = /\b(nam|male|boy|anh)\b/.test(normText);
    const femaleHint = /\b(nu|female|girl|chi|em)\b/.test(normText);
    const genderHint = maleHint ? 'male' : femaleHint ? 'female' : null;

    // 1) Mã đồ #CODE
    const codeMatch = text.match(/#([A-Za-z0-9]{3,8})\b/);
    if (codeMatch) {
      const raw = codeMatch[1].toUpperCase();
      const codeObj = this.lookupCode(raw);
      if (!codeObj) {
        this._feed('system', { text: `Không tìm thấy mã #${raw}`, level: 'warn' });
        return;
      }
      const existing = this._findChar(user.userId);
      const g = genderHint || existing?.gender || 'female';
      const res = this._slotFromCode(codeObj, g);
      const out = this._addToStage(user, { gender: res.gender, code: raw, outfitName: codeObj.outfit_name || '', slots: res.slots });
      if (res.char) this._addXp(res.char, 10);
      else if (res.queued) this._feed('system', { text: `@${user.uniqueId} ơi, sàn đầy rồi — bạn đang ở hàng chờ nhé!` });
      this._emitState();
      return;
    }

    // 2) random
    if (/\b(random|rand|ngau nhien|doi do|doi|mix)\b/.test(normText) || /ngẫu nhiên/.test(text)) {
      const existing = this._findChar(user.userId);
      const g = genderHint || existing?.gender || 'female';
      const slots = this._outfitFor(g);
      const res = this._addToStage(user, { gender: g, slots, code: '', outfitName: '' });
      if (res.char) { this._addXp(res.char, 5); this._feed('system', { text: `@${res.char.uniqueId} đã phối bộ đồ mới!` }); }
      this._emitState();
      return;
    }

    // 3) đổi giới tính
    if (genderHint && normText.replace(/[^a-z ]/g, '').trim().split(/\s+/).length <= 2) {
      const existing = this._findChar(user.userId);
      const g = genderHint;
      if (existing) {
        existing.gender = g; existing.lastActive = now();
        existing.slots = this._outfitFor(g);
        this._emitState();
        return;
      }
      const res = this._addToStage(user, { gender: g, slots: this._outfitFor(g) });
      if (res.char) this._addXp(res.char, 5);
      this._emitState();
      return;
    }

    // 4) bình luận thường → lên sàn nếu bật
    if (this.settings.autoOnComment) {
      const existing = this._findChar(user.userId) || this.queue.find(q => q.userId === user.userId);
      if (existing) { existing.lastActive = now(); this._addXp(this._findChar(user.userId), 3); }
      else {
        const g = genderHint || 'female';
        const res = this._addToStage(user, { gender: g, slots: this._outfitFor(g) });
        if (res.char) this._addXp(res.char, 5);
      }
      this._emitState();
    }
  }

  _onMember(ev) {
    const user = this._user(ev);
    this.stats.joins++;
    if (!this.settings.autoOnJoin) { this._emitState(); return; }
    const existing = this._findChar(user.userId) || this.queue.find(q => q.userId === user.userId);
    if (existing) { existing.lastActive = now(); return; }
    const res = this._addToStage(user, { gender: 'female', slots: this._outfitFor('female') });
    if (res.char) this._addXp(res.char, 5);
    this._emitState();
  }

  _onGift(ev) {
    const user = this._user(ev);
    const diamonds = Math.max(0, Number(ev.totalDiamonds) || 0);
    const count = Math.max(1, Number(ev.count) || 1);
    const giftName = String(ev.giftName || 'Quà').slice(0, 60);
    this.stats.gifts++;
    this.stats.diamonds += diamonds;
    this._feed('gift', { ...user, text: `tặng ${giftName} ×${count}`, giftName, count, diamonds, giftImage: ev.giftImage || '' });

    let res = { char: this._findChar(user.userId) };
    if (!res.char && this.settings.autoOnGift) res = this._addToStage(user, { gender: 'female', slots: this._outfitFor('female') });
    if (res.char) {
      res.char.diamonds += diamonds;
      res.char.lastActive = now();
      this._addXp(res.char, diamonds * 10 + count * 5);
    }
    const effect = { id: uid(), kind: 'gift', title: giftName.toUpperCase(), subtitle: `@${user.uniqueId} ×${count}${diamonds ? ' · ' + diamonds + ' xu' : ''}`, nickname: user.nickname, uniqueId: user.uniqueId, giftName, count, diamonds, at: now() };
    this.effect = effect;
    this._emitEvent(effect);
    this._emitState();
  }

  _onLike(ev) {
    const user = this._user(ev);
    const count = Math.max(1, Number(ev.count) || 1);
    this.stats.likes += count;
    this._emitEvent({ kind: 'like', ...user, count });
    this._emitState();
  }

  _onFollow(ev, kind) {
    const user = this._user(ev);
    if (kind === 'follow') this.stats.follows++; else this.stats.shares++;
    this._feed(kind, { ...user, text: kind === 'follow' ? 'đã theo dõi kênh' : 'đã chia sẻ LIVE' });
    this._emitEvent({ kind, ...user });
    this._emitState();
  }

  // ───────────────────────── admin điều khiển ─────────────────────────
  updateSettings(patch = {}) {
    const s = this.settings;
    const str = (k, n = 120) => { if (patch[k] !== undefined) s[k] = String(patch[k]).slice(0, n); };
    const bool = (k) => { if (patch[k] !== undefined) s[k] = !!patch[k]; };
    const num = (k, a, b) => { if (patch[k] !== undefined && Number.isFinite(Number(patch[k]))) s[k] = clamp(Number(patch[k]), a, b); };
    ['handle', 'scene', 'title', 'subtitle'].forEach(k => str(k, k === 'subtitle' ? 200 : 80));
    if (!/^[a-z0-9_-]{1,40}$/i.test(s.scene || '')) s.scene = 'mix';
    // góc quay camera kiểu au06.online: auto (đạo diễn) | front | wide | side | face (close-up) | duo | back
    const CAM_OK = ['auto', 'front', 'full', 'wide', 'side', 'face', 'closeup', 'back', 'duo'];
    if (patch.camera !== undefined) {
      const cm = String(patch.camera || 'auto');
      s.camera = CAM_OK.includes(cm) ? (cm === 'full' ? 'front' : cm === 'closeup' ? 'face' : cm) : 'auto';
    }
    if (!CAM_OK.includes(s.camera)) s.camera = 'auto';
    if (s.camera === 'full') s.camera = 'front';
    ['showChat', 'showGifts', 'showAudience', 'showQueue', 'autoOnComment', 'autoOnJoin', 'autoOnGift'].forEach(bool);
    num('maxChars', 1, 12); num('maxQueue', 1, 100); num('idleMinutes', 0, 600); num('feedSize', 3, 20);
    if (patch.tiktokApiKey !== undefined) s.tiktokApiKey = String(patch.tiktokApiKey || '').trim().slice(0, 300);
    // nhạc nền & đồng bộ vũ đạo
    if (patch.music && typeof patch.music === 'object') {
      const p = patch.music;
      const cur = normalizeMusic(s.music);
      if (p.enabled !== undefined) cur.enabled = !!p.enabled;
      if (p.sync !== undefined) cur.sync = !!p.sync;
      if (p.source !== undefined && ['off', 'file', 'builtin', 'youtube', 'url'].includes(p.source)) cur.source = p.source;
      if (p.track !== undefined) cur.track = String(p.track || '').trim().slice(0, 200);
      // danh sách YouTube: nhận mảng youtubeUrls hoặc chuỗi nhiều dòng; vẫn nhận youtubeUrl đơn (tương thích cũ)
      if (p.youtubeUrls !== undefined) cur.youtubeUrls = Array.isArray(p.youtubeUrls) ? p.youtubeUrls : String(p.youtubeUrls || '').split(/\r?\n/);
      else if (p.youtubeUrl !== undefined && !Array.isArray(p.youtubeUrl)) cur.youtubeUrls = String(p.youtubeUrl || '').trim() ? [String(p.youtubeUrl).trim()] : [];
      if (p.youtubeUrl !== undefined && !Array.isArray(p.youtubeUrl) && p.youtubeUrls === undefined) { /* đã xử lý ở trên */ }
      if (p.url !== undefined) cur.url = String(p.url || '').trim().slice(0, 500);
      if (p.volume !== undefined && Number.isFinite(Number(p.volume))) cur.volume = clamp(Math.round(Number(p.volume)), 0, 100);
      if (p.bpm !== undefined && Number.isFinite(Number(p.bpm))) cur.bpm = clamp(Math.round(Number(p.bpm)), 60, 200);
      s.music = normalizeMusic(cur);
    }
    // cắt bớt nhân vật nếu hạ maxChars
    while (this.characters.length > s.maxChars) this.characters.pop();
    this.onSettings(s);
    this._emitState();
    return s;
  }

  addCharacter({ nickname, uniqueId, gender, code, slots } = {}) {
    const u = { userId: 'manual_' + uid(), uniqueId: String(uniqueId || nickname || 'khach').replace(/^@+/, '').slice(0, 60) || 'khach', nickname: String(nickname || uniqueId || 'Khách').slice(0, 60), avatar: '' };
    let g = gender === 'male' ? 'male' : 'female';
    let outfit = slots && Object.keys(slots).length ? slots : null;
    let codeStr = '';
    let outfitName = '';
    if (code) {
      const c = this.lookupCode(String(code).toUpperCase());
      if (!c) throw new Error('Không tìm thấy mã #' + String(code).toUpperCase());
      const r = this._slotFromCode(c, g);
      outfit = r.slots; g = r.gender; codeStr = String(code).toUpperCase(); outfitName = c.outfit_name || '';
    }
    if (!outfit) outfit = this._outfitFor(g);
    const res = this._addToStage(u, { gender: g, slots: outfit, code: codeStr, outfitName, pinned: true });
    if (res.queued) throw new Error('Sàn đã đầy — hãy xoá bớt nhân vật hoặc tăng số suất.');
    return res.char;
  }

  removeCharacter(id) {
    const i = this.characters.findIndex(c => c.id === id || c.userId === id);
    if (i < 0) return false;
    const [removed] = this.characters.splice(i, 1);
    this._feed('system', { text: `@${removed.uniqueId} đã rời sàn` });
    this._promote();
    this._emitState();
    return true;
  }

  _promote() {
    const max = clamp(Number(this.settings.maxChars) || 8, 1, 12);
    while (this.characters.length < max && this.queue.length) {
      const q = this.queue.shift();
      const ch = this._newChar({ userId: q.userId, uniqueId: q.uniqueId, nickname: q.nickname, avatar: q.avatar }, {
        gender: q.gender, code: q.code || '', outfitName: q.outfitName || '', slots: q.slots && Object.keys(q.slots).length ? q.slots : this._outfitFor(q.gender),
      });
      this.characters.push(ch);
      this._feed('join', { userId: ch.userId, nickname: ch.nickname, uniqueId: ch.uniqueId, avatar: ch.avatar, text: 'từ hàng chờ lên sàn' });
      this._emitEvent({ kind: 'join', title: ch.nickname.toUpperCase(), subtitle: 'vừa lên sàn', nickname: ch.nickname });
    }
  }

  promoteQueue(id) {
    const i = this.queue.findIndex(q => q.id === id || q.userId === id);
    if (i < 0) return false;
    const max = clamp(Number(this.settings.maxChars) || 8, 1, 12);
    if (this.characters.length >= max) this.characters.pop();
    const [q] = this.queue.splice(i, 1);
    this.queue.unshift(q);
    this._promote();
    this._emitState();
    return true;
  }

  clearStage() {
    this.characters = [];
    this.queue = [];
    this.effect = null;
    this._feed('system', { text: 'Đã dọn sạch sân khấu' });
    this._emitState();
  }

  pruneIdle() {
    const mins = Number(this.settings.idleMinutes) || 0;
    if (mins <= 0) return;
    const cutoff = now() - mins * 60_000;
    const before = this.characters.length;
    this.characters = this.characters.filter(c => c.pinned || c.lastActive > cutoff);
    if (this.characters.length !== before) { this._promote(); this._emitState(); }
  }

  triggerEffect({ kind = 'custom', title, subtitle } = {}) {
    const effect = { id: uid(), kind: String(kind).slice(0, 20), title: String(title || 'THÔNG BÁO').slice(0, 60), subtitle: String(subtitle || '').slice(0, 120), at: now() };
    this.effect = effect;
    this._emitEvent(effect);
    this._emitState();
    return effect;
  }

  // Giả lập sự kiện để thử màn hình / admin khi không có LIVE
  simulate(payload = {}) {
    const type = String(payload.type || 'chat');
    const nickname = String(payload.nickname || payload.nick || 'Khách Test').slice(0, 40);
    const uniqueId = String(payload.uniqueId || nickname.toLowerCase().replace(/[^a-z0-9._]/g, '') || 'khachtest').slice(0, 30);
    const user = { id: 'sim_' + uniqueId, uniqueId, nickname, avatar: '' };
    if (type === 'join' || type === 'member') { this._onSourceEvent('member', { user }); return { ok: true }; }
    if (type === 'like') { this._onSourceEvent('like', { user, count: Number(payload.count) || 15 }); return { ok: true }; }
    if (type === 'follow') { this._onSourceEvent('follow', { user }); return { ok: true }; }
    if (type === 'share') { this._onSourceEvent('share', { user }); return { ok: true }; }
    if (type === 'gift') {
      this._onSourceEvent('gift', { user, giftName: payload.giftName || 'Hoa hồng', count: Number(payload.count) || 1, totalDiamonds: Number(payload.diamonds) || 1 });
      return { ok: true };
    }
    // chat: hỗ trợ text = '#MÃ' | 'random' | 'nam' | 'nu' | câu bất kỳ
    const text = String(payload.text ?? payload.message ?? 'Xin chào sàn diễn!').slice(0, 200);
    this._onSourceEvent('chat', { user, text });
    return { ok: true };
  }

  close() {
    clearInterval(this._pruneTimer);
    try { this.source?.disconnect(true); } catch { /* ignore */ }
  }
}
