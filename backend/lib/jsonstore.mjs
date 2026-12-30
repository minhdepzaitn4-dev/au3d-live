// Đọc/ghi JSON an toàn (ghi file tạm rồi đổi tên) + debounce cho dữ liệu thay đổi liên tục.
import fs from 'node:fs';
import path from 'node:path';

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(file, data, pretty = false) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data));
  fs.renameSync(tmp, file);
}

export function createDebouncedSaver(file, getData, delayMs = 400) {
  let timer = null;
  const flush = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    try { writeJson(file, getData()); } catch (e) { console.error('[jsonstore] save fail', e.message); }
  };
  const schedule = () => {
    if (timer) return;
    timer = setTimeout(flush, delayMs);
    timer.unref?.();
  };
  return { schedule, flush };
}
