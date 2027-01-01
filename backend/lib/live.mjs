// Bộ máy LIVE: kết nối TikTok LIVE (tiktok-live-connector), xử lý bình luận / quà / vào phòng,
// dựng danh sách nhân vật trên sân theo mã đồ #CODE, phát trạng thái cho màn hình /stage qua WebSocket.
// Tích hợp đầy đủ các chức năng trong mục Hướng dẫn của au3d.live:
//   • Lệnh bình luận: nam/nu, #MÃ, @tên bạn, bt <mã> (72 bảng tên), vc <mã> (72 vòng chân), pt <mã sân>, led <lời chúc>
//   • Hệ thống điểm: 150 tim = 1 điểm, chia sẻ LIVE = 1 điểm / 10 phút, tối đa 300 điểm, nghỉ 7 ngày về 0
//   • Lệnh điểm: zoom, doi bo, doi toc, deo canh (1đ) · finish, anh don, anh doi (5đ) · nhay doi, trio, dj, anh phong (10đ)
//                led (15đ) · video, video doi (20đ) · center (30đ) · party (100đ)
//   • Bảng quà: Hoa hồng, TikTok, GG, Đỉnh, Que phát sáng, Yêu bạn, Tán thành, Kem ốc quế, Bánh sinh nhật, Bắn tim, OK,
//               Quả đào, Cỏ bốn lá, Rosa, Cà phê phin, Chú heo may mắn, Hoan hô!, Nước hoa, Nụ hôn nhỏ, Bánh vòng, Thả tim
//   • Party 2 phút trên sân Party đã chọn (pt), chụp ảnh 2K / quay video 20s lưu vào kho Ảnh chụp / Video
import crypto from 'node:crypto';
import path from 'node:path';
import { TikTokSource } from '../live/tiktok.mjs';
import { readJson } from './jsonstore.mjs';

const DEFAULT_SETTINGS = {
  handle: 'au3dlive',
  scene: 'mix',                  // 'mix' (sàn mix hero_banner của web) hoặc id 1 trong 31 sân Party (gamethu, mualan, hoanggia…)
  camera: 'auto',                // auto | front | wide | side | face | duo | back (góc quay camera kiểu au06)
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
const pubUser = (u) => ({ nickname: String(u?.nickname || 'Khách'), uniqueId: String(u?.uniqueId || 'khach') });
const miniChar = (c) => ({ id: c.id, userId: c.userId, nickname: c.nickname, uniqueId: c.uniqueId });

// ── Hệ thống điểm theo Hướng dẫn ──
const POINTS_MAX = 300;                       // giữ được nhiều nhất 300 điểm
const POINTS_TTL_MS = 7 * 24 * 3600 * 1000;   // nghỉ 7 ngày thì về 0
const SHARE_COOLDOWN_MS = 10 * 60 * 1000;     // chia sẻ LIVE = 1 điểm mỗi 10 phút
const LIKES_PER_POINT = 150;                  // thả 150 tim = 1 điểm
const PARTY_MS = 2 * 60 * 1000;               // Party 2 phút
const LED_COST = 15;

// Lệnh đổi bằng điểm (đúng bảng "Điểm" trong Hướng dẫn)
const POINT_COMMANDS = [
  { key: 'video doi', cost: 20, code: 'video_duo' },
  { key: 'anh phong', cost: 10, code: 'photo_room' },
  { key: 'nhay doi', cost: 10, code: 'dance_duo' },
  { key: 'anh don', cost: 5, code: 'photo_single' },
  { key: 'anh doi', cost: 5, code: 'photo_duo' },
  { key: 'doi toc', cost: 1, code: 'slot_hair' },
  { key: 'deo canh', cost: 1, code: 'slot_wing' },
  { key: 'doi bo', cost: 1, code: 'slot_all' },
  { key: 'finish', cost: 5, code: 'finish' },
  { key: 'video', cost: 20, code: 'video_single' },
  { key: 'center', cost: 30, code: 'center' },
  { key: 'zoom', cost: 1, code: 'zoom' },
  { key: 'trio', cost: 10, code: 'dance_trio' },
  { key: 'party', cost: 100, code: 'party' },
  { key: 'dj', cost: 10, code: 'dj' },
];

// Bảng quà → hành động (tên tiếng Việt theo Hướng dẫn + tên tiếng Anh thường gặp của TikTok)
const GIFT_ACTIONS = {
  zoom: ['hoa hong', 'rose', 'bong hong', 'red rose'],
  slot_all: ['tiktok', 'tiktok gift'],
  slot_hair: ['gg', 'gg gift'],
  slot_face: ['dinh', 'dinh cao', 'thumbs up', 'thumb up', 'you are awesome'],
  slot_top: ['que phat sang', 'glow stick', 'light stick', 'glowstick'],
  slot_pants: ['yeu ban', 'love you', 'love you so much'],
  slot_shoes: ['tan thanh', 'agree', 'ok hand'],
  slot_wing: ['kem oc que', 'oc que', 'ice cream cone', 'ice cream'],
  gender: ['banh sinh nhat', 'birthday cake', 'cake'],
  finish: ['ban tim', 'finger heart', 'hand hearts', 'heart burst', 'blast heart', 'heart explosion'],
  photo_single: ['ok', 'ok gesture', 'okay'],
  photo_duo: ['qua dao', 'peach'],
  dance_duo: ['co bon la', 'co 4 la', 'four leaf clover', 'four-leaf clover', 'clover'],
  dance_trio: ['rosa'],
  dj: ['ca phe phin', 'ca phe', 'coffee', 'phin', 'coffee cup'],
  photo_room: ['chu heo may man', 'heo may man', 'lucky pig', 'pig'],
  led: ['hoan ho', 'cheer', 'cheering', 'clap', 'applause'],
  video_single: ['nuoc hoa', 'perfume'],
  video_duo: ['nu hon nho', 'little kiss', 'kiss'],
  center: ['banh vong', 'banh doughnut', 'doughnut', 'donut'],
  party: ['tha tim', 'heart me', 'heartme', 'love'],
};
// Danh sách 21 món quà theo Hướng dẫn — dùng chung cho API /api/live/gifts & bảng thử trong Admin
export const GIFT_GUIDE = [
  { gift: 'Hoa hồng', coins: 1, icon: '🌹', code: 'zoom', label: 'Zoom cận mặt nhân vật' },
  { gift: 'TikTok', coins: 1, icon: '🎵', code: 'slot_all', label: 'Đổi cả bộ đồ' },
  { gift: 'GG', coins: 1, icon: '🎮', code: 'slot_hair', label: 'Đổi kiểu tóc' },
  { gift: 'Đỉnh', coins: 1, icon: '👍', code: 'slot_face', label: 'Đổi gương mặt' },
  { gift: 'Que phát sáng', coins: 1, icon: '🪄', code: 'slot_top', label: 'Đổi áo' },
  { gift: 'Yêu bạn', coins: 1, icon: '💖', code: 'slot_pants', label: 'Đổi quần / váy' },
  { gift: 'Tán thành', coins: 1, icon: '✅', code: 'slot_shoes', label: 'Đổi giày' },
  { gift: 'Kem ốc quế', coins: 1, icon: '🍦', code: 'slot_wing', label: 'Đeo cánh 3D' },
  { gift: 'Bánh sinh nhật', coins: 1, icon: '🎂', code: 'gender', label: 'Đổi nam / nữ' },
  { gift: 'Bắn tim', coins: 5, icon: '💘', code: 'finish', label: 'Nhảy Finish 18 giây (tối đa 4 người)' },
  { gift: 'OK', coins: 5, icon: '🆗', code: 'photo_single', label: 'Chụp ảnh đơn 2K' },
  { gift: 'Quả đào', coins: 5, icon: '🍑', code: 'photo_duo', label: 'Chụp ảnh đôi 2K' },
  { gift: 'Cỏ bốn lá', coins: 10, icon: '🍀', code: 'dance_duo', label: 'Nhảy đôi 40 giây' },
  { gift: 'Rosa', coins: 10, icon: '🌺', code: 'dance_trio', label: 'Nhảy ba người 40 giây' },
  { gift: 'Cà phê phin', coins: 10, icon: '☕', code: 'dj', label: 'Đứng bàn DJ 90 giây' },
  { gift: 'Chú heo may mắn', coins: 10, icon: '🐷', code: 'photo_room', label: 'Chụp ảnh cả phòng 2K' },
  { gift: 'Hoan hô!', coins: 15, icon: '📣', code: 'led', label: 'Hạ màn LED có ảnh + lời nhắn' },
  { gift: 'Nước hoa', coins: 20, icon: '🌸', code: 'video_single', label: 'Quay video 1 người 20 giây' },
  { gift: 'Nụ hôn nhỏ', coins: 20, icon: '💋', code: 'video_duo', label: 'Quay video đôi 20 giây' },
  { gift: 'Bánh vòng', coins: 30, icon: '🍩', code: 'center', label: 'Đứng vị trí Center' },
  { gift: 'Thả tim', coins: 100, icon: '❤️', code: 'party', label: 'Mở Party 2 phút trên bục riêng' },
];
const GIFT_CODE_BY_NAME = {};
for (const [code, names] of Object.entries(GIFT_ACTIONS)) for (const n of names) GIFT_CODE_BY_NAME[n] = code;
// Giá xu theo Hướng dẫn (dùng khi simulate không truyền diamonds)
const GIFT_PRICES = {
  'hoa hong': 1, 'tiktok': 1, 'gg': 1, 'dinh': 1, 'que phat sang': 1, 'yeu ban': 1, 'tan thanh': 1, 'kem oc que': 1, 'banh sinh nhat': 1,
  'ban tim': 5, 'ok': 5, 'qua dao': 5, 'co bon la': 10, 'rosa': 10, 'ca phe phin': 10, 'chu heo may man': 10,
  'hoan ho': 15, 'nuoc hoa': 20, 'nu hon nho': 20, 'banh vong': 30, 'tha tim': 100,
};

export function levelInfo(xp) {
  // Mỗi cấp cần 100 XP, tăng dần nhẹ
  let level = 1, need = 100, acc = 0;
  const x = Math.max(0, Math.floor(xp || 0));
  while (acc + need <= x && level < 99) { acc += need; level++; need = 100 + (level - 1) * 25; }
  return { level, xp: x, into: x - acc, need, pct: Math.round(((x - acc) / need) * 100) };
}

export class LiveEngine {
  constructor({ dataDir, settings = {}, catalog, lookupCode, onBroadcast = () => {}, onSettings = () => {}, onLog = () => {} }) {
    this.dataDir = dataDir || '.';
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
    this.party = null;
    this._partyTimer = null;
    // hàng chờ chế độ: activeFx đang chạy · fxQueue chờ tới lượt · pairing đang chờ ghép đôi
    this.activeFx = null;
    this.fxQueue = [];
    this.pairing = [];
    this._modeTimer = null;
    this._modeGap = false;
    this.profiles = new Map();     // userId -> { points, nametag, ring, partyPick, ledText, partnerUserId, ... }
    this._timers = new Set();
    this._djTimers = new Map();
    this.stats = { comments: 0, gifts: 0, diamonds: 0, likes: 0, joins: 0, follows: 0, shares: 0 };
    this._bTimer = null;
    this._pruneTimer = setInterval(() => this.pruneIdle(), 30_000);
    this._pruneTimer.unref?.();
  }

  // ───────────────────────── nạp dữ liệu tĩnh (72 mẫu bảng tên/vòng chân + sân Party) ─────────────────────────
  _themes() {
    if (this.themeList) return this.themeList;
    let list = [];
    try {
      const d = readJson(path.join(this.dataDir, 'fx-themes.json'), {}) || {};
      list = Array.isArray(d.themes) ? d.themes : [];
    } catch { list = []; }
    if (!list.length) {
      // phương án dự phòng tối thiểu nếu thiếu data/fx-themes.json
      list = ['hoian', 'cakoi', 'diathan', 'nohong', 'hactrang', 'anhdao', 'traitim', 'phuonglua', 'kimcuong', 'cauvong'].map((id, i) => ({ id, name: id, ringId: i + 1, c1: '#ff4fa3', c2: '#7ce7ff', bg: '#140a2a', motif: 'star' }));
    }
    this.themeList = list;
    this.themeMap = new Map(list.map(t => [String(t.id).toLowerCase(), t]));
    return list;
  }
  _partyScenes() {
    if (this._scenes) return this._scenes;
    let arr = [];
    try {
      const d = readJson(path.join(this.dataDir, 'stages.json'), null);
      arr = Array.isArray(d) ? d : (d?.stages || []);
    } catch { arr = []; }
    const scenes = arr.filter(x => x && x.kind === 'party').map(x => {
      const tokens = new Set([norm(x.id), norm(x.id).replace(/[^a-z0-9]/g, '')]);
      const cmd = norm(x.cmd || '');
      if (cmd.startsWith('pt ')) tokens.add(cmd.slice(3).trim());
      if (x.name) tokens.add(norm(x.name));
      return { id: x.id, name: x.name || x.id, tokens: [...tokens], source: x.source || 'au3d' };
    });
    this._scenes = scenes;
    return scenes;
  }
  _resolveScene(raw) {
    const key = norm(raw).replace(/^pt\s+/, '').replace(/[^a-z0-9_\- ]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!key) return null;
    const key2 = key.replace(/[^a-z0-9]/g, '');
    const scenes = this._partyScenes();
    return scenes.find(s => s.id.toLowerCase() === key || s.tokens.includes(key) || s.tokens.includes(key2)) || null;
  }

  // ───────────────────────── hồ sơ người chơi (điểm + bảng tên + vòng chân + lời nhắn LED) ─────────────────────────
  _pkey(user) { return String(user?.userId || user?.id || user?.uniqueId || ''); }
  _profile(user) {
    const key = this._pkey(user) || 'u_anon';
    let p = this.profiles.get(key);
    if (!p) {
      p = { userId: key, nickname: user?.nickname || 'Khách', uniqueId: user?.uniqueId || 'khach', points: 0, pointsAt: now(), nametag: '', ring: '', partyPick: '', ledText: '', partnerUserId: '', likeAcc: 0, lastShareAt: 0, prevDj: null, djUntil: 0 };
      this.profiles.set(key, p);
    } else {
      if (user?.nickname) p.nickname = user.nickname;
      if (user?.uniqueId) p.uniqueId = user.uniqueId;
      // nghỉ 7 ngày → về 0 điểm
      if (p.points > 0 && p.pointsAt && now() - p.pointsAt > POINTS_TTL_MS) { p.points = 0; p.pointsAt = now(); p.likeAcc = 0; }
    }
    return p;
  }
  _addPoints(user, n, why = '') {
    const p = this._profile(user);
    if (!(n > 0)) return 0;
    const before = p.points;
    p.points = Math.min(POINTS_MAX, p.points + n);
    p.pointsAt = now();
    const added = p.points - before;
    if (added > 0 && why) this._feed('points', { ...pubUser(user), text: `+${added} điểm (${why}) · tổng ${p.points}/${POINTS_MAX}` });
    return added;
  }
  _spendPoints(user, cost) {
    const p = this._profile(user);
    if (p.points < cost) return false;
    p.points -= cost; p.pointsAt = now();
    return true;
  }
  _notice(text, level = 'info') {
    this._feed('system', { text, level });
    this._emitEvent({ kind: 'notice', text, level, at: now() });
  }

  // ───────────────────────── trạng thái ─────────────────────────
  activeScene() {
    return this.party && this.party.endsAt > now() ? this.party.scene : this.settings.scene;
  }
  publicState(forAdmin = false) {
    const pr = this.party && this.party.endsAt > now()
      ? { ...this.party, remainingMs: Math.max(0, this.party.endsAt - now()), host: { ...this.party.host } }
      : null;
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
      characters: this.characters.map(c => {
        const p = this._profile({ userId: c.userId, uniqueId: c.uniqueId, nickname: c.nickname });
        return { ...c, points: p.points, nametag: p.nametag || '', ring: p.ring || '', partner: p.partnerUserId || '' };
      }),
      queue: this.queue.map(q => ({ id: q.id, nickname: q.nickname, uniqueId: q.uniqueId, gender: q.gender })),
      feed: this.feed.slice(0, forAdmin ? 60 : 25),
      effect: this.effect,
      party: pr,
      modeQueue: {
        active: this._modeItemPublic(this.activeFx),
        queue: this.fxQueue.slice(0, 15).map(it => this._modeItemPublic(it)),
        pairing: this.pairing.map(pi => ({
          id: pi.id, code: pi.code, group: pi.group, type: pi.type, mode: pi.mode, label: pi.label, icon: pi.icon, title: pi.title,
          user: this._pubUser(pi.user), gender: pi.actor.gender, genderText: this._pairText(pi.actor.gender),
          needGender: pi.needGender, needText: this._pairText(pi.needGender), createdAt: pi.createdAt, durationMs: pi.durationMs,
        })),
      },
      scene: this.activeScene(),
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

  _later(ms, fn) {
    const t = setTimeout(() => {
      this._timers.delete(t);
      try { fn(); } catch { /* ignore */ }
    }, ms);
    t.unref?.();
    this._timers.add(t);
    return t;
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

  _findUser(raw) {
    const q = String(raw || '').replace(/^@+/, '').toLowerCase();
    const qn = norm(q);
    if (!q) return null;
    const hit = (x) => {
      const u = String(x.uniqueId || '').toLowerCase();
      const n = norm(x.nickname || '');
      return (u && u === q) || (u && u.startsWith(q)) || (n && (n === qn || n.startsWith(qn)));
    };
    for (const c of this.characters) if (hit(c)) return { userId: c.userId, uniqueId: c.uniqueId, nickname: c.nickname };
    for (const c of this.queue) if (hit(c)) return { userId: c.userId, uniqueId: c.uniqueId, nickname: c.nickname };
    for (const [k, p] of this.profiles) if (hit(p)) return { userId: k, uniqueId: p.uniqueId, nickname: p.nickname };
    return null;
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
    this._profile({ userId: user.userId, uniqueId: user.uniqueId, nickname: user.nickname });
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

  _ensureChar(user, extra = {}) {
    let ch = this._findChar(user.userId);
    if (ch) { ch.lastActive = now(); return ch; }
    const g = extra.gender || 'female';
    const res = this._addToStage(user, { gender: g, slots: extra.slots && Object.keys(extra.slots).length ? extra.slots : this._outfitFor(g), ...extra });
    return res.char || null;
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

  // Đổi 1 ô đồ / cả bộ / nam↔nữ (dùng chung cho lệnh điểm và quà tặng)
  _changeSlot(char, slot) {
    const g = ['female', 'male', 'baby_female', 'baby_male'].includes(char.gender) ? char.gender : 'female';
    const slots = { ...(char.slots || {}) };
    if (slot === 'all') { char.slots = this._outfitFor(g); return { ok: true, name: 'bộ đồ ngẫu nhiên' }; }
    if (slot === 'gender') {
      const ng = g === 'male' ? 'female' : 'male';
      char.gender = ng; char.slots = this._outfitFor(ng);
      return { ok: true, name: ng === 'male' ? 'Nam' : 'Nữ' };
    }
    const it = this.catalog?.randomSlot?.(g, slot);
    if (!it?.oid) return { ok: false };
    if (slot === 'top' || slot === 'pants') delete slots.set;
    if (slot === 'set') { delete slots.top; delete slots.pants; }
    slots[slot] = { oid: it.oid, name: it.name || '', oid_cover: it.covers };
    char.slots = slots;
    return { ok: true, name: it.name || slot };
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

  _applyTheme(user, kind, rawId) {
    const id = norm(rawId).replace(/[^a-z0-9_]/g, '');
    const p = this._profile(user);
    const fu = pubUser(user);
    if (kind === 'ring' && (id === 'tat' || id === 'off' || id === '0' || id === 'khong' || id === 'none')) {
      p.ring = '';
      this._notice(`@${user.uniqueId} đã tắt vòng chân`, 'info');
      this._emitEvent({ kind: 'fx', action: { type: 'ring', themeId: 'tat', themeName: 'Không vòng', user: fu }, title: '💫 VÒNG CHÂN', subtitle: `@${user.uniqueId} · Không vòng`, ...fu, at: now() });
      this._emitState();
      return;
    }
    const th = this._themes().find(t => String(t.id).toLowerCase() === id) || null;
    if (!th) {
      const sample = this._themes().slice(0, 8).map(t => t.id).join(', ');
      this._notice(`Không có mẫu ${kind === 'nametag' ? 'bảng tên' : 'vòng chân'} "${rawId}" — 72 mẫu xem ở /bang-ten-vong-chan (vd: ${sample}…)`, 'warn');
      return;
    }
    if (kind === 'nametag') p.nametag = th.id; else p.ring = th.id;
    this._feed('system', { text: `@${user.uniqueId} đổi ${kind === 'nametag' ? 'bảng tên' : 'vòng chân'}: ${th.name}` });
    this._emitEvent({ kind: 'fx', action: { type: kind, themeId: th.id, themeName: th.name, c1: th.c1, c2: th.c2, user: fu }, title: kind === 'nametag' ? '🏷️ BẢNG TÊN' : '💫 VÒNG CHÂN', subtitle: `@${user.uniqueId} · ${th.name}`, ...fu, at: now() });
    this._emitState();
  }

  _showLed(user) {
    const p = this._profile(user);
    const fu = pubUser(user);
    const msg = String(p.ledText || '').trim().slice(0, 100) || `Chào cả phòng từ @${user.uniqueId}!`;
    const ev = { kind: 'fx', action: { type: 'led', text: msg, user: fu }, title: '📺 MÀN LED', subtitle: `@${user.uniqueId}: ${msg}`, ...fu, at: now() };
    this.effect = { id: uid(), kind: 'fx', ...ev };
    this._emitEvent(ev);
    this._feed('led', { ...fu, text: 'màn LED: ' + msg });
  }

  _pickPartner(char, p) {
    if (p?.partnerUserId) {
      const c = this.characters.find(x => x.userId === p.partnerUserId && x.id !== char.id);
      if (c) return c;
    }
    return this.characters.find(x => x.id !== char.id) || null;
  }

  _giftCode(giftName) {
    const raw = norm(giftName);
    const variants = [raw, raw.replace(/\s*\(.*?\)\s*/g, '').trim(), raw.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()];
    for (const v of variants) {
      if (GIFT_CODE_BY_NAME[v]) return GIFT_CODE_BY_NAME[v];
      if (v.endsWith('!' ) && GIFT_CODE_BY_NAME[v.replace(/!+$/, '').trim()]) return GIFT_CODE_BY_NAME[v.replace(/!+$/, '').trim()];
    }
    return '';
  }

  // ───────────────────────── hàng chờ chế độ (mode queue) ─────────────────────────
  // Mỗi chế độ (zoom, finish, ảnh, video, nhảy đôi/ba, DJ, LED, center, đổi đồ/nam-nữ…) chạy lần lượt theo hàng chờ,
  // xếp sau lượt tặng quà / lệnh điểm trước đó (đúng Hướng dẫn). Chế độ đôi chưa chọn @bạn nhảy sẽ vào "chờ ghép cặp".
  _modeMeta(code, opts = {}) {
    const M = {
      zoom: { type: 'zoom', label: 'Zoom', icon: '🔍', dur: 4200, title: '🔍 CẬN CẢNH' },
      finish: { type: 'finish', label: 'Finish', icon: '💥', dur: 18500, title: '💥 FINISH!' },
      photo_single: { type: 'photo', mode: 'single', label: 'Ảnh đơn 2K', icon: '📸', dur: 4500, title: '📸 CHỤP ẢNH 2K' },
      photo_duo: { type: 'photo', mode: 'duo', label: 'Ảnh đôi 2K', icon: '📸', dur: 5000, title: '📸 CHỤP ẢNH ĐÔI 2K', duo: 'photo' },
      photo_room: { type: 'photo', mode: 'room', label: 'Ảnh cả phòng', icon: '📸', dur: 5000, title: '📸 CHỤP ẢNH CẢ PHÒNG 2K' },
      video_single: { type: 'video', mode: 'single', label: 'Video 20s', icon: '🎬', dur: 23500, title: '🎬 QUAY VIDEO' },
      video_duo: { type: 'video', mode: 'duo', label: 'Video đôi', icon: '🎬', dur: 24000, title: '🎬 QUAY VIDEO ĐÔI', duo: 'video' },
      dance_duo: { type: 'dance', mode: 'duo', label: 'Nhảy đôi', icon: '💃', dur: 40500, title: '💃 NHẢY ĐÔI', duo: 'dance' },
      dance_trio: { type: 'dance', mode: 'trio', label: 'Nhảy ba', icon: '🕺', dur: 40500, title: '🕺 NHẢY BA NGƯỜI' },
      dj: { type: 'dj', label: 'Bàn DJ', icon: '🎧', dur: 90500, title: '🎧 BÀN DJ' },
      led: { type: 'led', label: 'Màn LED', icon: '📺', dur: 9500, title: '📺 MÀN LED' },
      center: { type: 'center', label: 'Center', icon: '👑', dur: 3500, title: '👑 VỊ TRÍ CENTER' },
      slot_all: { type: 'change', slot: 'all', label: 'Đổi cả bộ', icon: '👗', dur: 2600, title: '✨ ĐỔI ĐỒ' },
      slot_hair: { type: 'change', slot: 'hair', label: 'Đổi tóc', icon: '💇', dur: 2400, title: '✨ ĐỔI ĐỒ' },
      slot_face: { type: 'change', slot: 'face', label: 'Đổi mặt', icon: '😊', dur: 2400, title: '✨ ĐỔI ĐỒ' },
      slot_top: { type: 'change', slot: 'top', label: 'Đổi áo', icon: '👕', dur: 2400, title: '✨ ĐỔI ĐỒ' },
      slot_pants: { type: 'change', slot: 'pants', label: 'Đổi quần/váy', icon: '👖', dur: 2400, title: '✨ ĐỔI ĐỒ' },
      slot_shoes: { type: 'change', slot: 'shoes', label: 'Đổi giày', icon: '👟', dur: 2400, title: '✨ ĐỔI ĐỒ' },
      slot_wing: { type: 'change', slot: 'wing', label: 'Đeo cánh', icon: '🪽', dur: 2600, title: '✨ ĐỔI ĐỒ' },
      gender: { type: 'change', slot: 'gender', label: 'Đổi nam/nữ', icon: '🔄', dur: 2800, title: '✨ ĐỔI ĐỒ' },
    };
    const m = M[code];
    if (!m) return null;
    return { ...m, dur: Number(opts.durationMs) || m.dur };
  }
  _pubUser(u) { return { userId: u?.userId || '', uniqueId: u?.uniqueId || '', nickname: u?.nickname || 'Khách' }; }
  _pairText(gender) { return String(gender || '').startsWith('male') ? 'Nam' : 'Nữ'; }
  _modeItemPublic(it) {
    if (!it) return null;
    return {
      id: it.id, code: it.code, type: it.type, mode: it.mode || '', label: it.label, icon: it.icon || '🎁', title: it.title || it.label,
      slot: it.slot || '', user: this._pubUser(it.user), users: (it.users || []).map(u => ({ ...this._pubUser(u), gender: u.gender || '' })),
      durationMs: it.durationMs, startedAt: it.startedAt || 0, endsAt: it.endsAt || 0, createdAt: it.createdAt || 0,
      ...(it.endsAt ? { remainingMs: Math.max(0, it.endsAt - now()) } : {}),
    };
  }
  // yêu cầu một chế độ → nếu là chế độ đôi chưa có @bạn nhảy thì vào hàng chờ ghép cặp, còn lại vào hàng chờ chế độ
  _requestMode(user, char, p, code, opts = {}) {
    const meta = this._modeMeta(code, opts);
    if (!meta || !char) return;
    const actor = { ...miniChar(char), gender: char.gender === 'male' ? 'male' : 'female' };
    const base = { id: 'fx_' + uid(), code, type: meta.type, mode: meta.mode || '', label: meta.label, icon: meta.icon, title: meta.title, slot: meta.slot || '', user: { userId: user.userId, uniqueId: user.uniqueId, nickname: user.nickname }, durationMs: meta.dur, createdAt: now(), opts: { ...opts } };
    if (meta.duo) {
      let partner = null;
      if (p?.partnerUserId) partner = this.characters.find(x => x.userId === p.partnerUserId && x.id !== char.id) || null;
      if (partner) {
        const pGender = partner.gender === 'male' ? 'male' : 'female';
        this._pushModeQueue({ ...base, duo: meta.duo, users: [actor, { ...miniChar(partner), gender: pGender }] });
        return;
      }
      const myGender = actor.gender;
      const match = this.pairing.find(x => x.group === meta.duo && x.needGender === myGender && x.actor.userId !== user.userId);
      if (match) {
        this.pairing = this.pairing.filter(x => x !== match);
        this._feed('system', { text: `💞 @${match.actor.uniqueId} & @${user.uniqueId} đã ghép đôi → ${meta.label}` });
        this._emitEvent({ kind: 'fx', action: { type: 'pair_matched', mode: meta.duo, label: meta.label, users: [match.actor, actor].map(a => ({ nickname: a.nickname, uniqueId: a.uniqueId, gender: a.gender })) }, title: '💞 GHÉP ĐÔI THÀNH CÔNG', subtitle: `@${match.actor.uniqueId} & @${user.uniqueId} · ${meta.label}`, nickname: user.nickname, uniqueId: user.uniqueId, at: now() });
        this._pushModeQueue({ ...base, duo: meta.duo, users: [match.actor, actor], pair: true });
        return;
      }
      const needGender = myGender === 'male' ? 'female' : 'male';
      this.pairing.push({ id: 'pair_' + uid(), group: meta.duo, code, type: meta.type, mode: meta.mode || 'duo', label: meta.label, icon: meta.icon, title: meta.title, actor, user: base.user, durationMs: meta.dur, needGender, createdAt: now() });
      this._feed('system', { text: `💞 @${user.uniqueId} (${this._pairText(myGender)}) đang chờ 1 bạn ${this._pairText(needGender)} ghép cặp · ${meta.label}` });
      this._emitEvent({ kind: 'fx', action: { type: 'pair_wait', mode: meta.duo, label: meta.label, user: base.user, gender: myGender, needGender }, title: `💞 ${meta.label.toUpperCase()} · CHỜ GHÉP CẶP`, subtitle: `@${user.uniqueId} (${this._pairText(myGender)}) · chờ 1 bạn ${this._pairText(needGender)} ghép cặp`, nickname: user.nickname, uniqueId: user.uniqueId, at: now() });
      this._emitState();
      return;
    }
    this._pushModeQueue({ ...base, users: [actor] });
  }
  _pushModeQueue(item) {
    const pos = this.fxQueue.length + (this.activeFx ? 2 : 1);
    this.fxQueue.push(item);
    this._feed('system', { text: `@${item.user.uniqueId} yêu cầu ${item.icon} ${item.label} → vào hàng chờ${this.activeFx ? ' (vị trí ' + Math.max(1, pos - 1) + ')' : ''}` });
    this._emitState();
    this._startNextMode();
  }
  _startNextMode() {
    if (this.activeFx || this._modeGap) return;
    while (this.fxQueue.length) {
      const item = this.fxQueue.shift();
      const actorChar = this.characters.find(c => c.id === item.users?.[0]?.id || c.userId === item.users?.[0]?.userId);
      if (!actorChar) continue;   // nhân vật đã rời sàn → bỏ qua yêu cầu
      item.users = (item.users || []).map((u, idx) => {
        const c = this.characters.find(x => x.id === u.id || x.userId === u.userId) || (idx === 0 ? actorChar : null);
        return c ? { ...miniChar(c), gender: c.gender === 'male' ? 'male' : 'female' } : null;
      }).filter(Boolean);
      item.startedAt = now(); item.endsAt = item.startedAt + item.durationMs;
      this.activeFx = item;
      try { this._applyModeEffect(item); } catch (e) { this._log('Lỗi chạy chế độ', item.code, e.message); }
      const id = item.id;
      this._modeTimer = this._later(item.durationMs, () => this._finishMode(id));
      this._emitState();
      return;
    }
  }
  _finishMode(id) {
    if (!this.activeFx || (id && this.activeFx.id !== id)) return;
    this.activeFx = null;
    this._emitState();
    if (this.fxQueue.length) {
      this._modeGap = true;
      this._later(350, () => { this._modeGap = false; this._startNextMode(); });
    }
  }
  skipMode() { if (this.activeFx) this._finishMode(this.activeFx.id); }
  clearModes() {
    this.fxQueue = []; this.pairing = [];
    if (this.activeFx) { if (this._modeTimer) { clearTimeout(this._modeTimer); this._modeTimer = null; } this.activeFx = null; }
    this._emitState();
  }
  _emitFx(item, action, subtitle, title) {
    const ev = { kind: 'fx', action, title: title || item.title, subtitle: subtitle || '', nickname: item.user.nickname, uniqueId: item.user.uniqueId, at: now() };
    this.effect = { id: uid(), kind: 'fx', ...ev };
    this._emitEvent(ev);
  }
  _applyModeEffect(item) {
    const meta = this._modeMeta(item.code, item.opts);
    const actorChar = this.characters.find(c => c.id === item.users?.[0]?.id || c.userId === item.users?.[0]?.userId);
    const p = actorChar ? this._profile({ userId: actorChar.userId, uniqueId: actorChar.uniqueId, nickname: actorChar.nickname }) : this._profile(item.user);
    const user = { userId: item.user.userId, uniqueId: item.user.uniqueId, nickname: item.user.nickname };
    const actor = { id: actorChar?.id || '', nickname: item.user.nickname, uniqueId: item.user.uniqueId, userId: item.user.userId };
    const usersPub = () => (item.users || []).map(u => ({ id: u.id, nickname: u.nickname, uniqueId: u.uniqueId }));
    switch (meta.type) {
      case 'zoom': this._emitFx(item, { type: 'zoom', user: actor, duration: 4 }, `@${user.uniqueId} · 4s`); break;
      case 'change': {
        if (!actorChar) break;
        const r = this._changeSlot(actorChar, meta.slot);
        if (!r.ok) { this._notice(`Không đổi được ${meta.slot} cho @${user.uniqueId}`, 'warn'); break; }
        const names = { all: 'cả bộ đồ', hair: 'kiểu tóc', face: 'gương mặt', top: 'áo', pants: 'quần/váy', shoes: 'giày', wing: 'cánh 3D', gender: 'nam/nữ' };
        this._emitFx(item, { type: 'change', slot: meta.slot, name: r.name, user: actor }, `@${user.uniqueId} · đổi ${names[meta.slot] || meta.slot}: ${r.name}`);
        break;
      }
      case 'finish': {
        const dur = 18; const us = [actor];
        for (const c of this.characters) { if (us.length >= 4) break; if (c.id !== actor.id) us.push({ id: c.id, nickname: c.nickname, uniqueId: c.uniqueId }); }
        this._emitFx(item, { type: 'finish', users: us, duration: dur }, `@${user.uniqueId} · Finish ${dur}s · ${us.length} người`, '💥 FINISH!');
        break;
      }
      case 'photo': {
        const mode = meta.mode;
        const us = mode === 'room' ? this.characters.map(miniChar) : mode === 'duo' ? usersPub() : [actor];
        this._emitFx(item, { type: 'photo', mode: us.length > 1 ? mode : 'single', users: us, quality: '2K' }, `@${us.map(u => u.uniqueId).join(' & @')} · ${mode === 'room' ? us.length + ' người' : mode === 'duo' ? 'ảnh đôi' : 'ảnh đơn'}`);
        break;
      }
      case 'video': {
        const us = usersPub(); const dur = 20;
        this._emitFx(item, { type: 'video', mode: us.length > 1 ? 'duo' : 'single', users: us, duration: dur }, `@${us.map(u => u.uniqueId).join(' & @')} · ${dur}s`);
        break;
      }
      case 'dance': {
        const mode = meta.mode;
        let us;
        if (mode === 'duo') us = usersPub();
        else {
          us = [actor];
          const cand = [actorChar ? this._pickPartner(actorChar, p) : null, ...this.characters];
          const need = mode === 'trio' ? 3 : 1;
          for (const c of cand) { if (us.length >= need) break; if (c && c.id !== actorChar?.id && !us.some(u => u.id === c.id)) us.push(miniChar(c)); }
        }
        const dur = 40;
        this._emitFx(item, { type: 'dance', mode: us.length > 2 ? 'trio' : us.length > 1 ? 'duo' : 'solo', users: us, duration: dur }, `@${us.map(u => u.uniqueId).join(' & @')} · ${dur}s`);
        break;
      }
      case 'dj': {
        if (!actorChar) break;
        const dur = 90;
        const active = p.djUntil && p.djUntil > now();
        const prev = active ? p.prevDj : (actorChar.slots?.dj || null);
        const r = this._changeSlot(actorChar, 'dj');
        if (!r.ok) { this._notice('Không có bàn DJ khả dụng', 'warn'); break; }
        if (!active) p.prevDj = prev;
        p.djUntil = now() + dur * 1000;
        const id = actorChar.id;
        if (this._djTimers.has(id)) clearTimeout(this._djTimers.get(id));
        const t = this._later(dur * 1000, () => {
          this._djTimers.delete(id);
          const c = this.characters.find(x => x.id === id); if (!c) return;
          const pr = this._profile({ userId: c.userId, uniqueId: c.uniqueId, nickname: c.nickname });
          const slots = { ...(c.slots || {}) };
          if (pr.prevDj) slots.dj = pr.prevDj; else delete slots.dj;
          c.slots = slots; pr.djUntil = 0; pr.prevDj = null;
          this._notice(`@${c.uniqueId} rời bàn DJ`, 'info');
          this._emitEvent({ kind: 'fx', action: { type: 'dj_end', user: miniChar(c) }, title: '🎧 HẾT BÀN DJ', subtitle: '@' + c.uniqueId, nickname: c.nickname, uniqueId: c.uniqueId, at: now() });
          this._emitState();
        });
        this._djTimers.set(id, t);
        this._emitFx(item, { type: 'dj', user: actor, duration: dur, itemName: r.name }, `@${user.uniqueId} đứng bàn DJ ${dur}s · ${r.name}`);
        break;
      }
      case 'center': {
        if (actorChar) { const i = this.characters.indexOf(actorChar); if (i > 0) { this.characters.splice(i, 1); this.characters.unshift(actorChar); } }
        this._emitFx(item, { type: 'center', user: actor }, `@${user.uniqueId} đứng vị trí Center`);
        break;
      }
      case 'led': this._showLed(user); break;
      default: break;
    }
  }

  // ───────────────────────── chạy hành động (lệnh điểm / quà tặng) ─────────────────────────
  _runAction(user, char, p, code, opts = {}) {
    if (!char) return;
    if (code === 'party') {
      const emit = (action, title, subtitle) => {
        const ev = { kind: 'fx', action, title, subtitle, nickname: user.nickname, uniqueId: user.uniqueId, at: now() };
        this.effect = { id: uid(), kind: 'fx', ...ev };
        this._emitEvent(ev);
      };
      this._openParty(user, char, p, emit);
      return;
    }
    // tất cả chế độ còn lại (zoom, finish, ảnh, video, nhảy đôi/ba, DJ, LED, center, đổi đồ/nam-nữ) đi qua hàng chờ
    this._requestMode(user, char, p, code, opts);
  }

  _openParty(user, ch, p, emit) {
    const scenes = this._partyScenes();
    const chosen = (p.partyPick && scenes.find(s => s.id === p.partyPick)) || scenes.find(s => s.id === 'hoian') || scenes.find(s => s.id === 'sinhnhat') || scenes[0];
    if (!chosen) { this._notice('Chưa có dữ liệu sân Party', 'warn'); return; }
    const i = this.characters.indexOf(ch);
    if (i > 0) { this.characters.splice(i, 1); this.characters.unshift(ch); }
    const endsAt = now() + PARTY_MS;
    this.party = { host: { userId: user.userId, nickname: user.nickname, uniqueId: user.uniqueId }, scene: chosen.id, sceneName: chosen.name, startedAt: now(), endsAt };
    if (this._partyTimer) clearTimeout(this._partyTimer);
    this._partyTimer = setTimeout(() => this._endParty(), PARTY_MS);
    this._partyTimer.unref?.();
    emit({ type: 'party', host: { nickname: user.nickname, uniqueId: user.uniqueId }, scene: chosen.id, sceneName: chosen.name, duration: 120, endsAt }, '🎉 PARTY 2 PHÚT', `@${user.uniqueId} mở Party · ${chosen.name}`);
    this._feed('system', { text: `@${user.uniqueId} mở Party 2 phút tại sân ${chosen.name}` });
  }

  _endParty() {
    if (!this.party) return;
    const old = this.party;
    this.party = null;
    if (this._partyTimer) { clearTimeout(this._partyTimer); this._partyTimer = null; }
    this._feed('system', { text: `Party của @${old.host.uniqueId} đã kết thúc` });
    this._emitEvent({ kind: 'fx', action: { type: 'party_end', scene: old.scene, sceneName: old.sceneName, host: old.host }, title: '🎉 HẾT PARTY', subtitle: `${old.sceneName} · ${old.host.nickname}`, nickname: old.host.nickname, uniqueId: old.host.uniqueId, at: now() });
    this._emitState();
  }
  endParty() { this._endParty(); }

  // ───────────────────────── bình luận → lệnh ─────────────────────────
  _onChat(ev) {
    const user = this._user(ev);
    const text = String(ev.text || '').trim().slice(0, 300);
    if (!text) return;
    this.stats.comments++;
    this._feed('chat', { ...user, text });
    this._emitEvent({ kind: 'chat', ...user, text });

    const normText = norm(text);
    const compact = normText.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    const maleHint = /\b(nam|male|boy)\b/.test(normText);
    const femaleHint = /\b(nu|female|girl)\b/.test(normText);
    const genderHint = maleHint ? 'male' : femaleHint ? 'female' : null;
    const p = this._profile(user);

    // 0) @tên bạn — chọn người nhảy cùng
    const atMatch = text.match(/@([A-Za-z0-9._\p{L}]+)/u);
    if (atMatch) {
      const target = this._findUser(atMatch[1]);
      if (target && target.userId !== user.userId) {
        p.partnerUserId = target.userId;
        this._feed('system', { text: `@${user.uniqueId} chọn @${target.uniqueId} làm bạn nhảy cùng` });
        this._emitEvent({ kind: 'fx', action: { type: 'partner', user: pubUser(user), partner: pubUser(target) }, title: '💞 BẠN NHẢY', subtitle: `@${user.uniqueId} chọn @${target.uniqueId}`, nickname: user.nickname, uniqueId: user.uniqueId, at: now() });
        this._emitState();
      } else if (!target) {
        this._notice(`Không tìm thấy người dùng @${atMatch[1]} trên sàn`, 'warn');
      }
      if (text.replace(atMatch[0], '').trim() === '') return;
    }

    // 1) Mã đồ #CODE
    const codeMatch = text.match(/#([A-Za-z0-9]{3,8})\b/);
    if (codeMatch) {
      const raw = codeMatch[1].toUpperCase();
      const codeObj = this.lookupCode(raw);
      if (!codeObj) {
        this._notice(`Không tìm thấy mã #${raw}`, 'warn');
        return;
      }
      const existing = this._findChar(user.userId);
      const g = genderHint || existing?.gender || 'female';
      const res = this._slotFromCode(codeObj, g);
      const out = this._addToStage(user, { gender: res.gender, code: raw, outfitName: codeObj.outfit_name || '', slots: res.slots });
      if (out.char) this._addXp(out.char, 10);
      else if (out.queued) this._notice(`@${user.uniqueId} ơi, sàn đầy rồi — bạn đang ở hàng chờ nhé!`);
      this._emitState();
      return;
    }

    // 2) bt <mã> / vc <mã> — 72 bảng tên / 72 vòng chân
    let m = compact.match(/^bt\s+([a-z0-9_]+)$/);
    if (m) { this._ensureChar(user); this._applyTheme(user, 'nametag', m[1]); return; }
    m = compact.match(/^vc\s+([a-z0-9_]+)$/);
    if (m) { this._ensureChar(user); this._applyTheme(user, 'ring', m[1]); return; }
    if (compact === 'bt' || compact === 'vc') {
      this._notice(`Gõ "${compact} <mã>" để đổi ${compact === 'bt' ? 'bảng tên' : 'vòng chân'} — 72 mẫu (vd: ${this._themes().slice(0, 6).map(t => t.id).join(', ')}…)`, 'info');
      return;
    }

    // 3) pt <mã sân> — chọn sân Party trước khi mở
    m = compact.match(/^pt(?:\s+(.+))?$/);
    if (m) {
      if (!m[1]) { this._notice('Gõ "pt <mã sân>" — vd: pt tet, pt hoian, pt anhdao (xem /san-party)', 'info'); return; }
      const sc = this._resolveScene(m[1]);
      if (!sc) { this._notice(`Không tìm thấy sân Party "${m[1]}" — xem danh sách ở /san-party`, 'warn'); return; }
      p.partyPick = sc.id;
      this._feed('system', { text: `@${user.uniqueId} chọn sân Party: ${sc.name}` });
      this._emitEvent({ kind: 'fx', action: { type: 'pt', scene: sc.id, sceneName: sc.name, user: pubUser(user) }, title: '🎪 CHỌN SÂN PARTY', subtitle: `${sc.name} · tặng Thả tim (100 xu) hoặc 100 điểm "party" để mở`, nickname: user.nickname, uniqueId: user.uniqueId, at: now() });
      this._emitState();
      return;
    }

    // 4) led <lời chúc> (ghi trước) / led (15 điểm — hạ màn LED)
    m = text.match(/^\s*led(?:\s+([\s\S]*))?$/i);
    if (m) {
      const rest = String(m[1] || '').trim();
      if (rest) {
        p.ledText = rest.slice(0, 100);
        this._notice(`@${user.uniqueId} đã ghi lời nhắn LED: "${p.ledText}" — gõ "led" (${LED_COST} điểm) hoặc tặng Hoan hô! để hạ màn LED`, 'info');
        const ev = { kind: 'fx', action: { type: 'led_saved', text: p.ledText, user: pubUser(user) }, title: '✍️ ĐÃ GHI LỜI NHẮN LED', subtitle: `@${user.uniqueId}: ${p.ledText}`, nickname: user.nickname, uniqueId: user.uniqueId, at: now() };
        this.effect = { id: uid(), kind: 'fx', ...ev };
        this._emitEvent(ev);
        this._emitState();
        return;
      }
      if (!this._spendPoints(user, LED_COST)) {
        this._notice(`@${user.uniqueId} cần ${LED_COST} điểm để hạ màn LED (đang có ${p.points} điểm — thả tim: 150 tim = 1 điểm)`, 'warn');
        this._emitState();
        return;
      }
      const char = this._ensureChar(user);
      if (char) this._feed('system', { text: `@${user.uniqueId} dùng ${LED_COST} điểm cho "led" (còn ${p.points} điểm)` });
      this._showLed(user);
      this._emitState();
      return;
    }

    // 5) Lệnh điểm (zoom, doi bo, doi toc, deo canh, finish, anh don, anh doi, nhay doi, trio, dj, anh phong, video, video doi, center, party)
    if (compact) {
      const cmd = POINT_COMMANDS.find(c => compact === c.key);
      if (cmd) {
        if (!this._spendPoints(user, cmd.cost)) {
          this._notice(`@${user.uniqueId} cần ${cmd.cost} điểm cho "${cmd.key}" — đang có ${p.points} điểm (thả 150 tim = 1 điểm, chia sẻ LIVE = 1 điểm/10 phút)`, 'warn');
          this._emitState();
          return;
        }
        const existing = this._findChar(user.userId);
        const char = this._ensureChar(user, { gender: genderHint || existing?.gender || 'female' });
        if (!char) {
          p.points += cmd.cost;
          this._notice(`@${user.uniqueId} ơi, sàn đầy (đang ở hàng chờ) — chưa dùng được "${cmd.key}"`, 'warn');
          this._emitState();
          return;
        }
        this._feed('system', { text: `@${user.uniqueId} dùng ${cmd.cost} điểm cho "${cmd.key}" (còn ${p.points} điểm)` });
        this._runAction(user, char, p, cmd.code);
        this._emitState();
        return;
      }
    }

    // 6) Random bộ đồ miễn phí
    if (/\b(random|rand|ngau nhien|mix)\b/.test(normText)) {
      const existing = this._findChar(user.userId);
      const g = genderHint || existing?.gender || 'female';
      const slots = this._outfitFor(g);
      const res = this._addToStage(user, { gender: g, slots, code: '', outfitName: '' });
      if (res.char) { this._addXp(res.char, 5); this._feed('system', { text: `@${res.char.uniqueId} đã phối bộ đồ mới!` }); }
      this._emitState();
      return;
    }

    // 7) đổi giới tính / lên sàn bằng "nam" hoặc "nu"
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

    // 8) bình luận thường → lên sàn nếu bật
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

    let ch = this._findChar(user.userId);
    if (!ch && this.settings.autoOnGift) ch = this._ensureChar(user, { gender: 'female' });
    if (ch) {
      ch.diamonds += diamonds;
      ch.lastActive = now();
      this._addXp(ch, diamonds * 10 + count * 5);
    }
    const p = this._profile(user);
    let code = this._giftCode(giftName);
    // quà không tên trong bảng nhưng giá trị lớn (≥ 99 xu) → mở Party như Hướng dẫn (từ 99 xu trở lên mở được Party)
    if (!code && diamonds >= 99) code = 'party';
    if (code) {
      const char = ch || this._ensureChar(user, { gender: 'female' });
      if (char) {
        this._feed('system', { text: `🎁 @${user.uniqueId} tặng ${giftName} → ${code}` });
        this._runAction(user, char, p, code, { gift: true });
        this._emitState();
        return;
      }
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
    const p = this._profile(user);
    p.likeAcc = (p.likeAcc || 0) + count;
    const gain = Math.floor(p.likeAcc / LIKES_PER_POINT);
    if (gain > 0) {
      p.likeAcc -= gain * LIKES_PER_POINT;
      const added = this._addPoints(user, gain, 'thả tim');
      if (added > 0) {
        this._emitEvent({ kind: 'fx', action: { type: 'points', gain: added, total: p.points, user: pubUser(user) }, title: `❤️ +${added} ĐIỂM`, subtitle: `@${user.uniqueId} · tổng ${p.points} điểm`, nickname: user.nickname, uniqueId: user.uniqueId, at: now() });
      }
    }
    this._emitEvent({ kind: 'like', ...user, count });
    this._emitState();
  }

  _onFollow(ev, kind) {
    const user = this._user(ev);
    if (kind === 'follow') {
      this.stats.follows++;
      this._feed(kind, { ...user, text: 'đã theo dõi kênh' });
    } else {
      this.stats.shares++;
      this._feed(kind, { ...user, text: 'đã chia sẻ LIVE' });
      const p = this._profile(user);
      if (!p.lastShareAt || now() - p.lastShareAt >= SHARE_COOLDOWN_MS) {
        p.lastShareAt = now();
        const added = this._addPoints(user, 1, 'chia sẻ LIVE');
        if (added > 0) {
          this._emitEvent({ kind: 'fx', action: { type: 'points', gain: added, total: p.points, user: pubUser(user) }, title: `❤️ +${added} ĐIỂM`, subtitle: `@${user.uniqueId} chia sẻ LIVE · tổng ${p.points} điểm`, nickname: user.nickname, uniqueId: user.uniqueId, at: now() });
        }
      }
    }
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
    this.pairing = this.pairing.filter(x => x.actor.userId !== removed.userId);
    this.fxQueue = this.fxQueue.filter(it => !(it.users || []).some(u => u.userId === removed.userId));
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
    this.fxQueue = []; this.pairing = []; this.activeFx = null; this._modeGap = false;
    if (this._modeTimer) { clearTimeout(this._modeTimer); this._modeTimer = null; }
    if (this.party) { this.party = null; if (this._partyTimer) { clearTimeout(this._partyTimer); this._partyTimer = null; } }
    for (const t of this._timers) clearTimeout(t);
    this._timers.clear(); this._djTimers.clear();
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
      const giftName = String(payload.giftName || 'Hoa hồng');
      const diamonds = payload.diamonds !== undefined ? Math.max(0, Number(payload.diamonds) || 0) : (GIFT_PRICES[norm(giftName)] ?? 1);
      this._onSourceEvent('gift', { user, giftName, count: Number(payload.count) || 1, totalDiamonds: diamonds });
      return { ok: true };
    }
    // chat: hỗ trợ mọi lệnh trong Hướng dẫn (nam/nu, #MÃ, @tên, bt, vc, pt, led, điểm…) + câu bất kỳ
    const text = String(payload.text ?? payload.message ?? 'Xin chào sàn diễn!').slice(0, 300);
    this._onSourceEvent('chat', { user, text });
    return { ok: true };
  }

  close() {
    clearInterval(this._pruneTimer);
    if (this._partyTimer) clearTimeout(this._partyTimer);
    for (const t of this._timers) clearTimeout(t);
    this._timers.clear();
    try { this.source?.disconnect(true); } catch { /* ignore */ }
  }
}
