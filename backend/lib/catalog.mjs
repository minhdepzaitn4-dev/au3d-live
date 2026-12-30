// Kho danh mục cục bộ: nạp data/config.json + data/catalog/*.json + data/couples/sets.json
// và trả lời các truy vấn /api/catalog, /api/random, /api/couple_sets… giống API gốc.
import fs from 'node:fs';
import path from 'node:path';
import { readJson } from './jsonstore.mjs';

export function normText(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

const rand = (arr) => (arr && arr.length ? arr[Math.floor(Math.random() * arr.length)] : null);

export class Catalog {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.config = readJson(path.join(dataDir, 'config.json'), {}) || {};
    this.slotOrder = this.config.slot_order || ['hair', 'face', 'top', 'pants', 'shoes', 'set', 'acc_hand', 'acc_hair', 'guitar', 'wing', 'ring', 'pet', 'dj', 'platform', 'ride'];
    this.genders = ['female', 'male', 'baby_female', 'baby_male', 'couple_shared'];
    this.byGenderSlot = {}; // gender -> slot -> items[]
    this.byOid = new Map();
    this.subs = {}; // gender -> slot -> sub -> { oids: Set, order: [] }
    this.couples = { items: [], byId: new Map(), subs: {} };
    this._load();
    this._stamp = this._computeStamp();
  }

  // Dấu thời gian sửa đổi của các thư mục dữ liệu — để tự nạp lại khi mirror ghi file mới
  _computeStamp() {
    let max = 0, count = 0;
    const scan = (dir) => {
      let ents = [];
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { scan(p); continue; }
        if (!e.name.endsWith('.json')) continue;
        count++;
        try { const m = fs.statSync(p).mtimeMs; if (m > max) max = m; } catch { /* ignore */ }
      }
    };
    scan(path.join(this.dataDir, 'catalog'));
    scan(path.join(this.dataDir, 'couples'));
    return `${count}:${Math.round(max)}`;
  }

  refresh() {
    const s = this._computeStamp();
    if (s === this._stamp) return false;
    this._stamp = s;
    this.byGenderSlot = {};
    this.byOid = new Map();
    this.subs = {};
    this.couples = { items: [], byId: new Map(), subs: {} };
    this._load();
    this._stamp = this._computeStamp();
    return true;
  }

  _load() {
    const catDir = path.join(this.dataDir, 'catalog');
    let files = [];
    try { files = fs.readdirSync(catDir).filter(f => f.endsWith('.json') && !f.startsWith('_')); } catch { /* chưa mirror */ }
    for (const f of files) {
      const d = readJson(path.join(catDir, f));
      if (!d || !Array.isArray(d.items)) continue;
      const g = d.gender, s = d.slot;
      (this.byGenderSlot[g] ||= {})[s] = d.items;
      for (const it of d.items) {
        if (!it?.oid) continue;
        if (!this.byOid.has(it.oid)) this.byOid.set(it.oid, { ...it, hasThumb: true });
      }
    }
    const subDir = path.join(catDir, 'subs');
    let subFiles = [];
    try { subFiles = fs.readdirSync(subDir).filter(f => f.endsWith('.json')); } catch { /* ignore */ }
    for (const f of subFiles) {
      const d = readJson(path.join(subDir, f));
      if (!d?.oids) continue;
      const set = new Set(d.oids);
      ((this.subs[d.gender] ||= {})[d.slot] ||= {})[d.sub] = { set, order: d.oids };
    }
    const cs = readJson(path.join(this.dataDir, 'couples', 'sets.json'));
    if (cs?.items) {
      this.couples.items = cs.items;
      for (const it of cs.items) {
        if (it?.id) this.couples.byId.set(it.id, it);
        // gom oid của bộ đôi vào byOid để resolve mã
        for (const side of ['male_slots', 'female_slots']) {
          for (const item of Object.values(it?.[side] || {})) {
            if (item?.oid && !this.byOid.has(item.oid)) this.byOid.set(item.oid, { ...item, hasThumb: true });
          }
        }
      }
      this._coupleSubOrder = null;
    }
    const csDir = path.join(this.dataDir, 'couples', 'subs');
    let csFiles = [];
    try { csFiles = fs.readdirSync(csDir).filter(f => f.endsWith('.json')); } catch { /* ignore */ }
    for (const f of csFiles) {
      const d = readJson(path.join(csDir, f));
      if (d?.sub && Array.isArray(d.ids)) this.couples.subs[d.sub] = { set: new Set(d.ids), order: d.ids };
    }
  }

  stats() {
    let items = 0;
    for (const g of Object.values(this.byGenderSlot)) for (const arr of Object.values(g)) items += arr.length;
    return { items, uniqueOids: this.byOid.size, coupleSets: this.couples.items.length, tables: Object.keys(this.byGenderSlot).length };
  }

  item(oid) {
    return this.byOid.get(oid) || null;
  }

  // Chuyển {slot: oid} -> {slot: itemObj}
  resolveSlots(slots) {
    this.refresh();
    const out = {};
    for (const [slot, oid] of Object.entries(slots || {})) {
      if (!oid || typeof oid !== 'string') continue;
      const it = this.byOid.get(oid);
      if (it) out[slot] = it;
    }
    return out;
  }

  _list(gender, slot) {
    const g = this.byGenderSlot[gender] || this.byGenderSlot.female || {};
    return g[slot] || [];
  }

  queryCatalog({ gender = 'female', slot = 'hair', sub = '', q = '', page = 1, limit = 48 } = {}) {
    this.refresh();
    if (!this.byGenderSlot[gender]) gender = 'female';
    let items = this._list(gender, slot);
    if (sub) {
      const info = this.subs?.[gender]?.[slot]?.[sub];
      if (info) {
        // giữ thứ tự gốc của bảng, lọc theo tập oid của sub
        items = items.filter(it => info.set.has(it.oid));
      } else {
        // thử sub 'new' mặc định nếu chưa có snapshot
        if (sub === 'new') items = items.filter(it => it.isNew);
      }
    }
    const nq = normText(q);
    if (nq) {
      const terms = nq.split(/\s+/).filter(Boolean);
      items = items.filter(it => {
        const hay = normText(`${it.name} ${it.oid} ${(it.covers || []).join(' ')}`);
        return terms.every(t => hay.includes(t));
      });
    }
    const total = items.length;
    const lim = Math.max(1, Math.min(48, Number(limit) || 48));
    const pg = Math.max(1, Number(page) || 1);
    const pages = Math.max(1, Math.ceil(total / lim));
    const slice = items.slice((pg - 1) * lim, pg * lim).map(it => ({ ...it, hasThumb: it.hasThumb !== false }));
    return { total, page: pg, pages, items: slice };
  }

  // available(oid) → ưu tiên chọn món đã có sẵn model (vd chế độ offline chỉ dùng cache)
  randomOutfit(gender = 'female', useSet = false, available = null) {
    this.refresh();
    const g = ['female', 'male', 'baby_female', 'baby_male'].includes(gender) ? gender : 'female';
    const L = (slot) => {
      const all = this._list(g, slot);
      if (!available || !all.length) return all;
      const ok = all.filter(it => { try { return available(it.oid); } catch { return true; } });
      return ok.length ? ok : all;
    };
    const face = rand(L('face'));
    const wing = Math.random() < 0.4 ? rand(L('wing')) : null;
    const hair = rand(L('hair'));
    const shoes = rand(L('shoes'));
    let set = null, top = null, pants = null;
    const sets = L('set'), tops = L('top'), pantsL = L('pants');
    const wantSet = useSet || !tops.length || !pantsL.length;
    if (wantSet && sets.length) set = rand(sets);
    else {
      if (tops.length) top = rand(tops);
      if (pantsL.length) pants = rand(pantsL);
      if ((!top || !pants) && sets.length) { set = rand(sets); top = null; pants = null; }
    }
    const slots = { face, wing, set, top, pants, hair, shoes };
    for (const k of Object.keys(slots)) if (!slots[k]) slots[k] = null;
    return { gender: g, slots };
  }

  randomSlot(gender, slot) {
    const g = ['female', 'male', 'baby_female', 'baby_male'].includes(gender) ? gender : 'female';
    return rand(this._list(g, slot));
  }

  queryCoupleSets({ sub = '', q = '', page = 1, limit = 48 } = {}) {
    this.refresh();
    let items = this.couples.items;
    if (sub) {
      const info = this.couples.subs[sub];
      if (info) items = items.filter(it => info.set.has(it.id));
    }
    const nq = normText(q);
    if (nq) {
      const terms = nq.split(/\s+/).filter(Boolean);
      items = items.filter(it => {
        const names = [];
        for (const side of ['male_slots', 'female_slots']) for (const x of Object.values(it[side] || {})) names.push(x?.name || '');
        const hay = normText(`${it.name || ''} ${it.id} ${names.join(' ')}`);
        return terms.every(t => hay.includes(t));
      });
    }
    const total = items.length;
    const lim = Math.max(1, Math.min(48, Number(limit) || 48));
    const pg = Math.max(1, Number(page) || 1);
    const pages = Math.max(1, Math.ceil(total / lim));
    return { total, page: pg, pages, subcats: this.config.couple_subcats || [], items: items.slice((pg - 1) * lim, pg * lim) };
  }

  randomCoupleSet(sub = '') {
    this.refresh();
    let items = this.couples.items;
    if (sub && this.couples.subs[sub]) items = items.filter(it => this.couples.subs[sub].set.has(it.id));
    const cs = rand(items);
    return cs ? { ok: true, couple_set: cs } : { ok: false, detail: 'Không có bộ đôi' };
  }
}
