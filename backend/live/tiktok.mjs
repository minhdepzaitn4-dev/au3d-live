// Kết nối TikTok LIVE trực tiếp bằng tiktok-live-connector 2.x.
// Phát sự kiện đã chuẩn hoá: member · chat · like · gift · follow · share.
import { TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';

const IDLE_RETRY_MS = 15000;
const SIGN_RETRY_MS = 60000;
const OTHER_RETRY_MS = 30000;

export class TikTokSource {
  constructor(onEvent, options = {}) {
    this.onEvent = onEvent ?? (() => {});
    this.getApiKey = options.getApiKey ?? (() => '');
    this.connection = null;
    this.username = '';
    this.error = '';
    this.errorKind = '';
    this.waiting = false;
    this.viewerCount = 0;
    this.giftImages = new Map();
    this.stopped = true;
    this.retryTimer = null;
  }

  giftImageFor(id) {
    return this.giftImages.get(String(id)) || '';
  }

  _rememberGift(id, info = {}) {
    if (!id) return;
    const urls = [
      info?.image?.url_list?.[0],
      info?.icon?.image?.url_list?.[0],
      info?.icon?.url_list?.[0],
      typeof info?.image === 'string' ? info.image : '',
      typeof info?.icon === 'string' ? info.icon : '',
      info?.gift?.image?.url_list?.[0],
      info?.extendedGiftInfo?.image?.url_list?.[0],
    ].filter(Boolean);
    if (urls.length) this.giftImages.set(String(id), String(urls[0]).slice(0, 1000));
  }

  status() {
    const c = this.connection;
    const connected = !!c?.isConnected;
    return {
      username: this.username,
      connected,
      isConnected: connected,
      isConnecting: !!c?.isConnecting,
      waiting: this.waiting && !connected,
      retrySeconds: Math.round((this.errorKind === 'sign' ? SIGN_RETRY_MS : this.errorKind === 'offline' ? IDLE_RETRY_MS : OTHER_RETRY_MS) / 1000),
      viewerCount: this.viewerCount,
      error: this.error || '',
      stopped: this.stopped,
      hasApiKey: Boolean(String(this.getApiKey() || '').trim()),
    };
  }

  async connect(username) {
    const name = String(username || '').trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?tiktok\.com\/@?/i, '').replace(/\/live.*$/i, '');
    if (!name) throw new Error('Thiếu username TikTok.');
    await this.disconnect(true);
    this.username = name;
    this.stopped = false;
    this.error = '';
    return this._start();
  }

  async _start() {
    const opts = { enableExtendedGiftInfo: false, fetchRoomInfoOnConnect: true, processInitialData: false };
    const apiKey = String(this.getApiKey() || '').trim();
    if (apiKey) opts.signApiKey = apiKey;
    const conn = new TikTokLiveConnection(this.username, opts);
    this.connection = conn;
    this._bind(conn);

    try {
      await conn.connect();
      this.error = '';
      this.errorKind = '';
      this.waiting = false;
      const roomInfo = conn.roomInfo || null;
      this.viewerCount = Number(roomInfo?.stats?.userCount) || this.viewerCount || 0;
      const gifts = conn.availableGifts;
      const list = gifts?.gifts || gifts?.gift_list || gifts?.giftList || [];
      for (const g of list) this._rememberGift(g?.id, g);
      this.onEvent('live', { username: this.username, viewerCount: this.viewerCount });
      return this.status();
    } catch (e) {
      this.error = this._friendly(e);
      this.errorKind = /chưa đang LIVE|chưa lên sóng/i.test(this.error) ? 'offline' : /ký/i.test(this.error) ? 'sign' : 'other';
      this.onEvent('liveError', { error: this.error });
      this._scheduleRetry();
      throw new Error(this.error);
    }
  }

  _scheduleRetry() {
    clearTimeout(this.retryTimer);
    if (this.stopped) return;
    this.waiting = true;
    const delay = this.errorKind === 'offline' ? IDLE_RETRY_MS : this.errorKind === 'sign' ? SIGN_RETRY_MS : OTHER_RETRY_MS;
    this.retryTimer = setTimeout(() => {
      if (this.stopped) return;
      this._start().catch(() => {});
    }, delay);
    this.retryTimer.unref?.();
  }

  _bind(conn) {
    const user = (u = {}) => ({
      id: String(u.userId ?? u.id ?? u.uniqueId ?? '').slice(0, 120),
      uniqueId: String(u.uniqueId || u.displayId || '').slice(0, 120),
      nickname: String(u.nickname || u.uniqueId || 'Khách').slice(0, 80),
      avatar: String(u.avatarThumb?.urlList?.[0] || u.avatarMedium?.urlList?.[0] || '').slice(0, 1000),
    });

    conn.on(WebcastEvent.CHAT, (msg) => {
      const u = user(msg.user);
      if (!u.id) return;
      this.onEvent('chat', {
        id: String(msg.common?.msgId || ''),
        user: u,
        text: String(msg.content || '').slice(0, 500),
      });
    });

    conn.on(WebcastEvent.MEMBER, (msg) => {
      const u = user(msg.user);
      if (u.id) this.onEvent('member', { user: u });
    });

    conn.on(WebcastEvent.FOLLOW, (msg) => {
      const u = user(msg.user);
      if (u.id) this.onEvent('follow', { user: u });
    });

    conn.on(WebcastEvent.SHARE, (msg) => {
      const u = user(msg.user);
      if (u.id) this.onEvent('share', { user: u });
    });

    conn.on(WebcastEvent.LIKE, (msg) => {
      const u = user(msg.user);
      if (!u.id) return;
      this.onEvent('like', { count: Math.max(1, Number(msg.count) || 1), user: u });
    });

    conn.on(WebcastEvent.GIFT, (msg) => {
      const u = user(msg.user);
      if (!u.id) return;
      const giftId = String(msg.giftId ?? msg.gift?.id ?? '').slice(0, 40);
      if (!giftId) return;
      const streaking = msg.repeatEnd === 0 && (msg.gift?.combo || msg.gift?.type === 1);
      if (streaking) return;
      const count = Math.max(1, Number(msg.repeatCount) || Number(msg.groupCount) || 1);
      const per = Number(msg.gift?.diamondCount ?? msg.extendedGiftInfo?.diamond_count ?? msg.extendedGiftInfo?.DiamondCount ?? 0);
      const totalDiamonds = Math.max(0, per) * count;
      this._rememberGift(giftId, msg);
      this.onEvent('gift', {
        id: String(msg.common?.msgId || msg.logId || ''),
        user: u,
        giftId,
        giftName: String(msg.gift?.name || msg.extendedGiftInfo?.name || 'Quà'),
        giftImage: this.giftImageFor(giftId),
        count,
        totalDiamonds,
      });
    });

    conn.on(WebcastEvent.ROOM_USER, (msg) => {
      const n = Number(msg.totalUser ?? msg.total) || 0;
      if (n > 0) this.viewerCount = n;
    });

    conn.on(WebcastEvent.STREAM_END, () => this._scheduleRetry());
    conn.on(WebcastEvent.CONTROL_MESSAGE, (msg) => {
      if (msg?.action === 3 || msg?.action === 4) this._scheduleRetry();
    });
    conn.on('disconnected', () => { if (!this.stopped) this._scheduleRetry(); });
    conn.on('error', (e) => {
      this.error = this._friendly(e);
      this.onEvent('liveError', { error: this.error });
    });
  }

  _friendly(e) {
    const m = String(e?.message || e || '');
    if (/isn'?t online|UserOfflineError|not live|not currently/i.test(m)) return 'Tài khoản này chưa đang LIVE — sẽ tự kết nối lại khi lên sóng.';
    if (/SignatureRateLimit|SignAPI|sign/i.test(m)) return 'Lỗi ký kết nối TikTok (giới hạn máy chủ ký). Thử lại sau ít phút hoặc thêm API key.';
    if (/InvalidUniqueId/i.test(m)) return 'Username TikTok không hợp lệ.';
    if (/timeout|ETIMEDOUT|network/i.test(m)) return 'Lỗi mạng khi kết nối TikTok.';
    return m.slice(0, 200) || 'Không kết nối được TikTok.';
  }

  async disconnect(silent = false) {
    clearTimeout(this.retryTimer);
    this.stopped = true;
    this.waiting = false;
    this.errorKind = '';
    const conn = this.connection;
    this.connection = null;
    if (conn) { try { await conn.disconnect(); } catch { /* ignore */ } }
    this.viewerCount = 0;
    if (!silent) this.onEvent('live', { username: '', viewerCount: 0 });
  }
}
