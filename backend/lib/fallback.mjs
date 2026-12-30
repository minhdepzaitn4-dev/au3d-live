// Tài nguyên dự phòng khi thiếu model/ảnh (chế độ offline hoặc origin lỗi) để trang không bị văng lỗi.
// EMPTY_GLB: file glTF 2.0 nhị phân hợp lệ với scene rỗng → client coi như món đồ không có lưới.
function buildEmptyGlb() {
  const json = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [] }] }), 'utf8');
  const pad = (4 - (json.length % 4)) % 4;
  const jsonChunk = Buffer.concat([json, Buffer.alloc(pad, 0x20)]);
  const total = 12 + 8 + jsonChunk.length;
  const out = Buffer.alloc(total);
  out.write('glTF', 0, 'latin1');
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonChunk.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16); // 'JSON'
  jsonChunk.copy(out, 20);
  return out;
}
export const EMPTY_GLB = buildEmptyGlb();

// PNG 1×1 trong suốt
export const TRANSPARENT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
