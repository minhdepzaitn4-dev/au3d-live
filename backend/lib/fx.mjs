// Kho hiệu ứng Premium (bảng tên / vòng chân / sân Party) — thay cho API gốc, lưu theo tiktok_id trong db.
import fs from 'node:fs';
import path from 'node:path';
import { readJson } from './jsonstore.mjs';

const KINDS = new Set(['nameplate', 'ring', 'party']);

export class FxStore {
  constructor({ dataDir, staticDir, db, save, getConfig = null }) {
    this.db = db; // db.fx = { [tiktokId]: { grants:[], equipped:{}, party_messages:{} } }
    this.save = save;
    this.config = readJson(path.join(dataDir, 'fx-config.json'), { ok: true, open_beta: true, paid_mode: false, free_trial_hours: 24, price_vnd: 200000 }) || {};
    // cấu hình fx có thể bị ghi đè trong db.site.fx (Admin → Cài đặt Website)
    this.getConfig = typeof getConfig === 'function' ? getConfig : () => this.config;
    this.ringById = new Map();   // slug -> ringId
    this.ringNames = new Map();  // slug -> name
    this.signatureRings = new Map();
    this._parseStatic(staticDir);
    if (!this.db.fx) this.db.fx = {};
  }

  _parseStatic(staticDir) {
    try {
      const cat = fs.readFileSync(path.join(staticDir, 'fx_catalog.js'), 'utf8');
      for (const m of cat.matchAll(/id:"([a-z0-9_]+)",ringId:(\d+),name:"([^"]+)"/g)) {
        const prev = this.ringById.get(m[1]);
        if (prev === undefined || Number(m[2]) < prev) {
          this.ringById.set(m[1], Number(m[2]));
          this.ringNames.set(m[1], m[3]);
        }
      }
    } catch { /* ignore */ }
    try {
      const sig = fs.readFileSync(path.join(staticDir, 'signature-type.js'), 'utf8');
      for (const m of sig.matchAll(/id:"([a-z0-9_]+)",n:(\d+),name:"([^"]+)"/g)) {
        this.ringById.set(m[1], Number(m[2]));
        this.signatureRings.set(m[1], { ringId: Number(m[2]), name: m[3] });
      }
    } catch { /* ignore */ }
  }

  _user(tiktokId, create = false) {
    const id = String(tiktokId || '').trim().replace(/^@+/, '').toLowerCase().slice(0, 40);
    if (!/^[a-z0-9._-]{2,40}$/.test(id)) throw Object.assign(new Error('TikTok ID không hợp lệ.'), { status: 400 });
    if (!this.db.fx[id] && create) this.db.fx[id] = { grants: [], equipped: {}, party_messages: {} };
    return { id, u: this.db.fx[id] || { grants: [], equipped: {}, party_messages: {} } };
  }

  state(tiktokId) {
    const { id, u } = this._user(tiktokId);
    const cf = this.getConfig() || this.config || {};
    return {
      ok: true,
      preview: false,
      tiktok_id: id,
      party_quick: u.party_quick || '',
      open_beta: cf.open_beta !== false,
      paid_mode: !!cf.paid_mode,
      free_trial_hours: Number(cf.free_trial_hours) || 24,
      party_messages: u.party_messages || {},
      vip: u.vip || { active: false, permanent: false, remaining_sec: 0 },
      grants: (u.grants || []).map(g => ({
        kind: g.kind, item_id: g.item_id, mode: g.mode || 'beta',
        permanent: true, remaining_sec: 0,
        inscription: g.inscription || '', party_message: g.party_message || '',
      })),
      equipped: u.equipped || {},
    };
  }

  claim(tiktokId, kind, itemId) {
    if (!KINDS.has(kind)) throw Object.assign(new Error('Loại hiệu ứng không hợp lệ.'), { status: 400 });
    const item = String(itemId || '').trim().slice(0, 60);
    if (!item) throw Object.assign(new Error('Thiếu item_id.'), { status: 400 });
    const { id, u } = this._user(tiktokId, true);
    let g = (u.grants ||= []).find(x => x.kind === kind && x.item_id === item);
    if (!g) {
      const isSig = kind === 'ring' && this.signatureRings.has(item);
      g = { kind, item_id: item, mode: isSig ? 'signature' : 'beta', inscription: '', party_message: '', created_at: Math.floor(Date.now() / 1000) };
      u.grants.push(g);
      this.save();
    }
    return this.state(id);
  }

  equip(tiktokId, kind, itemId) {
    if (!KINDS.has(kind)) throw Object.assign(new Error('Loại hiệu ứng không hợp lệ.'), { status: 400 });
    const item = String(itemId || '').trim().slice(0, 60) || 'off';
    const { id, u } = this._user(tiktokId, true);
    u.equipped ||= {};
    if (item === 'off') {
      if (kind === 'nameplate') u.equipped.nameplate = '';
      else if (kind === 'ring') u.equipped.foot_ring = 0;
      else if (kind === 'party') { u.equipped.party = ''; delete u.party_messages?.[u.partyQuick || '']; }
    } else {
      if (!u.grants?.some(x => x.kind === kind && x.item_id === item)) {
        // tự cấp (beta) nếu chưa có
        u.grants ||= [];
        u.grants.push({ kind, item_id: item, mode: 'beta', inscription: '', party_message: '', created_at: Math.floor(Date.now() / 1000) });
      }
      if (kind === 'nameplate') u.equipped.nameplate = item;
      else if (kind === 'ring') u.equipped.foot_ring = this.ringById.get(item) ?? item;
      else if (kind === 'party') { u.equipped.party = item; u.party_quick = item; }
    }
    this.save();
    return this.state(id);
  }

  setPartyMessage(tiktokId, itemId, message) {
    const { id, u } = this._user(tiktokId, true);
    const item = String(itemId || '').trim().slice(0, 60);
    if (!item) throw Object.assign(new Error('Thiếu item_id.'), { status: 400 });
    const msg = String(message ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    u.party_messages ||= {};
    if (msg) u.party_messages[item] = msg; else delete u.party_messages[item];
    const g = (u.grants ||= []).find(x => x.kind === 'party' && x.item_id === item);
    if (g) g.party_message = msg;
    this.save();
    return this.state(id);
  }

  setInscription(tiktokId, kind, itemId, inscription) {
    if (!KINDS.has(kind)) throw Object.assign(new Error('Loại hiệu ứng không hợp lệ.'), { status: 400 });
    const { id, u } = this._user(tiktokId, true);
    const item = String(itemId || '').trim().slice(0, 60);
    const text = String(inscription ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
    u.grants ||= [];
    let g = u.grants.find(x => x.kind === kind && x.item_id === item);
    if (!g) {
      g = { kind, item_id: item, mode: kind === 'ring' && this.signatureRings.has(item) ? 'signature' : 'beta', inscription: '', party_message: '', created_at: Math.floor(Date.now() / 1000) };
      u.grants.push(g);
    }
    g.inscription = text;
    this.save();
    return this.state(id);
  }
}
