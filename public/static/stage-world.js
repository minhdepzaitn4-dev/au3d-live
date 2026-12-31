// stage-world.js — Thế giới 3D THỦ TỤC cho 32 sàn diễn (sàn mix + 31 sân Party) của AU3D LIVE.
// Mỗi sàn là một cảnh Three.js thật (không dùng ảnh nền): bầu trời, sàn phản chiếu, đạo cụ 3D theo chủ đề,
// hạt hiệu ứng (cánh hoa, tim, tuyết, pháo hoa, đom đóm, bong bóng…), cột sáng, tia chớp, mưa sao băng…
// và mọi hiệu ứng đều nhấp theo nhịp nhạc (beat / beatPulse).
import * as THREE from 'three';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const rad = (d) => d * Math.PI / 180;

// ───────────────────────── màu ─────────────────────────
function hexToRgb(hex) {
  let h = String(hex || '#ff4fa3').replace('#', '').trim();
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const rgbCss = (r, g, b, a = 1) => (a >= 1 ? `rgb(${r | 0},${g | 0},${b | 0})` : `rgba(${r | 0},${g | 0},${b | 0},${a})`);
function hexMix(a, b, t = 0.5) {
  const A = hexToRgb(a), B = hexToRgb(b), f = (i) => Math.round(A[i] + (B[i] - A[i]) * t);
  return rgbCss(f(0), f(1), f(2));
}
function hexDark(hex, f = 0.7) { const A = hexToRgb(hex); return rgbCss(A[0] * (1 - f), A[1] * (1 - f), A[2] * (1 - f)); }
function hexLight(hex, t = 0.5) { const A = hexToRgb(hex); return rgbCss(A[0] + (255 - A[0]) * t, A[1] + (255 - A[1]) * t, A[2] + (255 - A[2]) * t); }
function hexAlpha(hex, a = 1) { const A = hexToRgb(hex); return rgbCss(A[0], A[1], A[2], a); }

// ───────────────────────── canvas / texture ─────────────────────────
function tex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const spriteCache = new Map();
function spriteTex(kind, c1 = '#ffffff', c2) {
  const key = kind + '|' + c1 + '|' + (c2 || '');
  if (spriteCache.has(key)) return spriteCache.get(key);
  const t = tex(96, 96, (g) => drawSymbol(g, kind, c1, c2 || hexLight(c1, 0.55)));
  t.userData.shared = true; spriteCache.set(key, t); return t;
}
function emojiTex(ch) {
  const key = 'emoji|' + ch; if (spriteCache.has(key)) return spriteCache.get(key);
  const t = tex(96, 96, (g) => {
    g.font = '70px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji","Android Emoji",sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(255,255,255,.5)'; g.shadowBlur = 7;
    g.fillText(ch, 48, 52);
  });
  t.userData.shared = true; spriteCache.set(key, t); return t;
}

function starPath(g, cx, cy, spikes, outer, inner, rot = -Math.PI / 2) {
  g.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 ? inner : outer, a = rot + i * Math.PI / spikes;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.closePath();
}
function heartPath(g, cx, cy, s) {
  g.beginPath(); g.moveTo(cx, cy + s * 0.95);
  g.bezierCurveTo(cx - s * 1.5, cy + s * 0.1, cx - s * 0.95, cy - s * 1.05, cx, cy - s * 0.38);
  g.bezierCurveTo(cx + s * 0.95, cy - s * 1.05, cx + s * 1.5, cy + s * 0.1, cx, cy + s * 0.95);
  g.closePath();
}
function radFill(g, cx, cy, r, stops) {
  const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r);
  for (const [p, c] of stops) gr.addColorStop(p, c);
  return gr;
}
function glowDot(g, cx, cy, r, c, a = 1) {
  g.save(); g.globalCompositeOperation = 'lighter';
  g.fillStyle = radFill(g, cx, cy, r, [[0, hexAlpha(c, a)], [0.35, hexAlpha(c, a * 0.55)], [1, hexAlpha(c, 0)]]);
  g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill(); g.restore();
}

// Vẽ biểu tượng hạt hiệu ứng (96×96)
function drawSymbol(g, kind, c1, c2) {
  const cW = '#ffffff';
  const glowStroke = (c, b = 8) => { g.shadowColor = c; g.shadowBlur = b; };
  switch (kind) {
    case 'glow': {
      g.fillStyle = radFill(g, 48, 48, 46, [[0, 'rgba(255,255,255,1)'], [0.28, hexAlpha(c1, 0.85)], [0.6, hexAlpha(c1, 0.28)], [1, hexAlpha(c1, 0)]]);
      g.fillRect(0, 0, 96, 96); break;
    }
    case 'spark': {
      glowDot(g, 48, 48, 44, c1, 0.85);
      g.fillStyle = '#fff'; starPath(g, 48, 48, 4, 36, 4.5); g.fill();
      g.fillStyle = hexAlpha(c1, 0.85); starPath(g, 48, 48, 4, 46, 6, -Math.PI / 4); g.fill();
      g.fillStyle = '#fff'; starPath(g, 48, 48, 4, 30, 5); g.fill(); break;
    }
    case 'star': case 'star5': {
      glowStroke(c1, 10); g.fillStyle = radFill(g, 48, 46, 40, [[0, '#fff'], [0.45, c1], [1, c2]]);
      starPath(g, 48, 48, 5, 40, 17); g.fill();
      g.shadowBlur = 0; g.fillStyle = 'rgba(255,255,255,.75)'; starPath(g, 48, 46, 5, 20, 8); g.fill(); break;
    }
    case 'star6': {
      glowStroke(c1, 10); g.fillStyle = radFill(g, 48, 48, 42, [[0, '#fff'], [0.5, c1], [1, c2]]);
      starPath(g, 48, 48, 6, 42, 20); g.fill(); break;
    }
    case 'shoot': {
      const gr = g.createLinearGradient(84, 84, 20, 20);
      gr.addColorStop(0, hexAlpha(c1, 0)); gr.addColorStop(0.6, hexAlpha(c1, 0.6)); gr.addColorStop(1, '#fff');
      g.strokeStyle = gr; g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); g.moveTo(86, 86); g.lineTo(28, 28); g.stroke();
      glowDot(g, 28, 28, 26, c2, 0.9); g.fillStyle = '#fff'; starPath(g, 28, 28, 4, 20, 5); g.fill(); break;
    }
    case 'petal': {
      g.save(); g.translate(48, 48); g.rotate(-0.5);
      g.fillStyle = radFill(g, -6, 0, 40, [[0, hexLight(c1, 0.5)], [0.55, c1], [1, c2]]);
      g.beginPath(); g.ellipse(0, 0, 17, 33, 0, 0, TAU); g.fill();
      g.strokeStyle = hexAlpha('#ffffff', 0.35); g.lineWidth = 2; g.beginPath(); g.moveTo(0, -30); g.lineTo(0, 28); g.stroke(); g.restore(); break;
    }
    case 'sakura': {
      g.save(); g.translate(48, 48);
      for (let i = 0; i < 5; i++) {
        g.save(); g.rotate(i * TAU / 5);
        g.fillStyle = radFill(g, 0, -24, 26, [[0, '#fff'], [0.45, c1], [1, c2]]);
        g.beginPath(); g.ellipse(0, -23, 12, 22, 0, 0, TAU); g.fill();
        g.restore();
      }
      g.fillStyle = '#ffe27a'; g.beginPath(); g.arc(0, 0, 6, 0, TAU); g.fill(); g.restore(); break;
    }
    case 'heart': {
      glowStroke(c1, 10); g.fillStyle = radFill(g, 40, 36, 42, [[0, '#fff'], [0.3, c1], [1, c2]]);
      heartPath(g, 48, 50, 28); g.fill(); g.shadowBlur = 0;
      g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.ellipse(36, 38, 7, 4.5, -0.6, 0, TAU); g.fill(); break;
    }
    case 'snow': {
      g.save(); g.translate(48, 48); g.strokeStyle = '#fff'; glowStroke(c1, 8); g.lineWidth = 4.5; g.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        g.save(); g.rotate(i * Math.PI / 3);
        g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -38); g.moveTo(0, -22); g.lineTo(-10, -32); g.moveTo(0, -22); g.lineTo(10, -32); g.stroke();
        g.restore();
      }
      g.restore(); break;
    }
    case 'diamond': {
      glowStroke(c1, 10);
      g.fillStyle = c1; g.beginPath(); g.moveTo(48, 8); g.lineTo(82, 38); g.lineTo(48, 90); g.lineTo(14, 38); g.closePath(); g.fill();
      g.shadowBlur = 0;
      g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.moveTo(48, 8); g.lineTo(64, 38); g.lineTo(48, 90); g.lineTo(48, 8); g.fill();
      g.fillStyle = hexAlpha(c2, 0.7); g.beginPath(); g.moveTo(48, 8); g.lineTo(14, 38); g.lineTo(32, 38); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 2; g.beginPath(); g.moveTo(14, 38); g.lineTo(82, 38); g.moveTo(32, 38); g.lineTo(48, 90); g.lineTo(64, 38); g.stroke(); break;
    }
    case 'maple': {
      glowStroke(c1, 8); g.fillStyle = radFill(g, 48, 40, 44, [[0, c2], [0.5, c1], [1, hexDark(c1, 0.3)]]);
      starPath(g, 48, 44, 5, 38, 17); g.fill(); g.shadowBlur = 0;
      g.strokeStyle = hexDark(c1, 0.25); g.lineWidth = 3; g.beginPath(); g.moveTo(48, 60); g.lineTo(52, 88); g.stroke(); break;
    }
    case 'leaf': {
      g.save(); g.translate(48, 48); g.rotate(0.5);
      g.fillStyle = radFill(g, -10, 0, 46, [[0, c2], [0.5, c1], [1, hexDark(c1, 0.2)]]);
      g.beginPath(); g.moveTo(0, -38); g.bezierCurveTo(28, -18, 26, 20, 0, 38); g.bezierCurveTo(-26, 20, -28, -18, 0, -38); g.fill();
      g.strokeStyle = hexAlpha('#ffffff', 0.45); g.lineWidth = 2; g.beginPath(); g.moveTo(0, -34); g.lineTo(0, 36); g.stroke(); g.restore(); break;
    }
    case 'note': {
      glowStroke(c1, 8); g.fillStyle = radFill(g, 40, 30, 46, [[0, '#fff'], [0.4, c1], [1, c2]]);
      g.beginPath(); g.ellipse(32, 70, 14, 10, -0.35, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(66, 60, 12, 9, -0.35, 0, TAU); g.fill();
      g.fillRect(41, 22, 6, 48); g.fillRect(73, 14, 6, 46);
      g.beginPath(); g.moveTo(41, 22); g.lineTo(79, 14); g.lineTo(79, 30); g.lineTo(41, 38); g.closePath(); g.fill(); break;
    }
    case 'coin': {
      glowStroke(c2, 10);
      g.fillStyle = radFill(g, 40, 36, 46, [[0, '#fff9c9'], [0.4, c2], [1, c1]]);
      g.beginPath(); g.arc(48, 48, 36, 0, TAU); g.fill(); g.shadowBlur = 0;
      g.strokeStyle = hexAlpha(c1, 0.8); g.lineWidth = 4; g.beginPath(); g.arc(48, 48, 27, 0, TAU); g.stroke();
      g.fillStyle = hexAlpha('#fff', 0.85); starPath(g, 48, 48, 4, 15, 4); g.fill(); break;
    }
    case 'clover': {
      glowStroke(c1, 10); g.fillStyle = radFill(g, 48, 44, 42, [[0, '#fff'], [0.35, c1], [1, hexDark(c1, 0.25)]]);
      for (const [dx, dy] of [[0, -15], [15, 0], [0, 15], [-15, 0]]) { heartPath(g, 48 + dx, 48 + dy, 12); g.fill(); }
      g.shadowBlur = 0; g.strokeStyle = c2; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath(); g.moveTo(48, 56); g.quadraticCurveTo(56, 76, 68, 88); g.stroke(); break;
    }
    case 'bubble': {
      g.fillStyle = hexAlpha(c1, 0.14); g.beginPath(); g.arc(48, 48, 38, 0, TAU); g.fill();
      g.strokeStyle = c1; g.lineWidth = 5; glowStroke(c2, 6); g.beginPath(); g.arc(48, 48, 38, 0, TAU); g.stroke(); g.shadowBlur = 0;
      g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.arc(48, 48, 26, rad(200), rad(255)); g.stroke(); break;
    }
    case 'confetti': {
      g.save(); g.translate(48, 48); g.rotate(0.35); g.fillStyle = radFill(g, 0, 0, 34, [[0, hexLight(c1, 0.4)], [0.6, c1], [1, c2]]);
      g.fillRect(-14, -28, 28, 56); g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(-14, -28, 9, 56); g.restore(); break;
    }
    case 'cube': {
      glowStroke(c1, 8); g.fillStyle = radFill(g, 40, 36, 44, [[0, '#fff'], [0.35, c1], [1, c2]]);
      g.fillRect(22, 22, 52, 52); g.shadowBlur = 0; g.strokeStyle = 'rgba(255,255,255,.65)'; g.lineWidth = 3; g.strokeRect(22, 22, 52, 52);
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(30, 30, 14, 14); break;
    }
    case 'flame': {
      glowStroke(c1, 14);
      g.fillStyle = radFill(g, 48, 66, 46, [[0, '#fffbe0'], [0.35, c2], [0.75, c1], [1, hexAlpha(c1, 0)]]);
      g.beginPath(); g.moveTo(48, 6); g.bezierCurveTo(76, 44, 78, 80, 48, 92); g.bezierCurveTo(18, 80, 20, 52, 34, 34); g.quadraticCurveTo(40, 46, 48, 6); g.fill();
      g.shadowBlur = 0; g.fillStyle = 'rgba(255,255,255,.75)'; g.beginPath(); g.ellipse(48, 68, 9, 15, 0, 0, TAU); g.fill(); break;
    }
    case 'lantern': {
      glowStroke(c1, 14);
      g.fillStyle = radFill(g, 48, 48, 40, [[0, '#fff6d0'], [0.4, c1], [1, hexDark(c1, 0.25)]]);
      g.beginPath(); g.ellipse(48, 48, 31, 28, 0, 0, TAU); g.fill(); g.shadowBlur = 0;
      g.fillStyle = '#ffd77a'; g.fillRect(30, 13, 36, 8); g.fillRect(30, 75, 36, 8);
      g.fillStyle = hexAlpha(c1, 0.9); g.fillRect(45, 83, 6, 11);
      g.strokeStyle = hexAlpha(c2, 0.6); g.lineWidth = 2; for (const dx of [-12, 0, 12]) { g.beginPath(); g.ellipse(48 + dx * 0.3, 48, Math.abs(dx) + 8, 27, 0, 0, TAU); g.stroke(); } break;
    }
    case 'butterfly': {
      glowStroke(c1, 8);
      for (const sx of [-1, 1]) {
        g.save(); g.translate(48, 48); g.scale(sx, 1);
        g.fillStyle = radFill(g, 20, -10, 40, [[0, hexLight(c1, 0.4)], [0.55, c1], [1, c2]]);
        g.beginPath(); g.ellipse(19, -14, 19, 24, 0.45, 0, TAU); g.fill();
        g.beginPath(); g.ellipse(15, 15, 13, 16, -0.4, 0, TAU); g.fill();
        g.restore();
      }
      g.shadowBlur = 0; g.fillStyle = '#2a1638'; g.beginPath(); g.ellipse(48, 48, 4, 26, 0, 0, TAU); g.fill(); break;
    }
    case 'feather': {
      g.save(); g.translate(48, 48); g.rotate(0.6);
      g.fillStyle = radFill(g, -8, 0, 42, [[0, '#fff'], [0.5, c1], [1, c2]]);
      g.beginPath(); g.moveTo(0, -38); g.bezierCurveTo(22, -14, 20, 20, 0, 38); g.bezierCurveTo(-14, 16, -14, -16, 0, -38); g.fill();
      g.strokeStyle = hexAlpha('#ffffff', 0.6); g.lineWidth = 2; g.beginPath(); g.moveTo(0, -34); g.lineTo(6, 46); g.stroke(); g.restore(); break;
    }
    case 'rain': {
      const gr = g.createLinearGradient(0, 6, 0, 90); gr.addColorStop(0, hexAlpha(c1, 0)); gr.addColorStop(0.5, hexAlpha(c1, 0.85)); gr.addColorStop(1, hexAlpha(c2, 0.2));
      g.strokeStyle = gr; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); g.moveTo(48, 6); g.lineTo(48, 90); g.stroke(); break;
    }
    case 'crown': {
      glowStroke(c1, 12); g.fillStyle = radFill(g, 48, 56, 42, [[0, '#fffbe0'], [0.45, c2], [1, c1]]);
      g.beginPath(); g.moveTo(16, 74); g.lineTo(12, 32); g.lineTo(32, 52); g.lineTo(48, 22); g.lineTo(64, 52); g.lineTo(84, 32); g.lineTo(80, 74); g.closePath(); g.fill(); g.shadowBlur = 0;
      g.fillStyle = c1; for (const x of [24, 48, 72]) { g.beginPath(); g.arc(x, 66, 4.5, 0, TAU); g.fill(); } break;
    }
    case 'bolt': {
      glowStroke(c1, 14); g.fillStyle = radFill(g, 48, 44, 46, [[0, '#fff'], [0.4, c2], [1, c1]]);
      g.beginPath(); g.moveTo(58, 4); g.lineTo(24, 52); g.lineTo(45, 52); g.lineTo(32, 92); g.lineTo(74, 38); g.lineTo(51, 38); g.lineTo(66, 4); g.closePath(); g.fill(); break;
    }
    case 'rings': {
      glowStroke(c1, 10); g.lineWidth = 7;
      g.strokeStyle = c2; g.beginPath(); g.arc(38, 52, 22, 0, TAU); g.stroke();
      g.strokeStyle = c1; g.beginPath(); g.arc(60, 46, 22, 0, TAU); g.stroke();
      g.shadowBlur = 0; g.fillStyle = '#fff'; starPath(g, 60, 26, 4, 12, 3); g.fill(); break;
    }
    case 'rose': {
      glowStroke(c1, 8); g.fillStyle = radFill(g, 48, 48, 40, [[0, '#fff'], [0.3, c1], [1, hexDark(c1, 0.2)]]);
      g.beginPath(); g.arc(48, 48, 34, 0, TAU); g.fill(); g.shadowBlur = 0;
      g.strokeStyle = hexAlpha(c2, 0.75); g.lineWidth = 3; for (const r of [9, 17, 25]) { g.beginPath(); g.arc(48, 48, r, 0.4, 4.6); g.stroke(); } break;
    }
    case 'halo': {
      glowStroke(c1, 10); g.strokeStyle = c1; g.lineWidth = 7; g.beginPath(); g.ellipse(48, 48, 34, 30, -0.25, 0, TAU); g.stroke(); break;
    }
    case 'lotus': {
      glowStroke(c1, 10);
      for (const [a, s] of [[-0.9, 0.82], [0.9, 0.82], [-0.45, 0.95], [0.45, 0.95], [0, 1]]) {
        g.save(); g.translate(48, 76); g.rotate(a);
        g.fillStyle = radFill(g, 0, -26, 34, [[0, '#fff'], [0.5, c1], [1, c2]]);
        g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(-17 * s, -24, 0, -52 * s); g.quadraticCurveTo(17 * s, -24, 0, 0); g.fill(); g.restore();
      }
      g.shadowBlur = 0; g.fillStyle = '#ffe27a'; g.beginPath(); g.arc(48, 70, 6, 0, TAU); g.fill(); break;
    }
    case 'planet': {
      glowStroke(c1, 12); g.fillStyle = radFill(g, 42, 42, 38, [[0, '#fff'], [0.4, c1], [1, c2]]);
      g.beginPath(); g.arc(48, 48, 27, 0, TAU); g.fill(); g.shadowBlur = 0;
      g.strokeStyle = c2; g.lineWidth = 5; g.beginPath(); g.ellipse(48, 48, 43, 13, -0.45, 0, TAU); g.stroke(); break;
    }
    case 'jelly': {
      glowStroke(c1, 12); g.fillStyle = radFill(g, 48, 40, 36, [[0, '#fff'], [0.4, c2], [1, c1]]);
      g.beginPath(); g.arc(48, 46, 28, Math.PI, 0); g.quadraticCurveTo(58, 54, 48, 56); g.quadraticCurveTo(38, 54, 20, 46); g.fill(); g.shadowBlur = 0;
      g.strokeStyle = c1; g.lineWidth = 4; g.lineCap = 'round'; for (const dx of [-14, 0, 14]) { g.beginPath(); g.moveTo(48 + dx, 58); g.quadraticCurveTo(48 + dx + 6, 70, 48 + dx, 84); g.stroke(); } break;
    }
    case 'rainbow': {
      g.lineCap = 'butt'; const cols = ['#ff6b8b', '#ffb85c', '#ffe66d', '#6fe39a', '#63c7ff', '#b48cff'];
      cols.forEach((c, i) => { g.strokeStyle = c; g.lineWidth = 7; g.beginPath(); g.arc(48, 74, 46 - i * 6.4, Math.PI, 0); g.stroke(); }); break;
    }
    default: {
      glowDot(g, 48, 48, 44, c1, 0.9);
      g.fillStyle = c2; starPath(g, 48, 48, 4, 28, 6); g.fill();
    }
  }
}

// ───────────────────────── texture nền trời (vẽ theo toạ độ thế giới: rộng 16, cao 26, đáy -9 → đỉnh 17) ─────────────────────────
function skyTexture(o) {
  const SW = 16, SH = 26, SB = -9;
  return tex(640, 768, (g, W, H) => {
    const X = (wx) => (wx / SW + 0.5) * W;
    const Y = (wy) => (1 - (wy - SB) / SH) * H;
    // nền trời gradient
    const gr = g.createLinearGradient(0, 0, 0, H);
    const top = o.top || '#0a0618';
    gr.addColorStop(0, top);
    gr.addColorStop(0.36, o.mid || hexMix(top, o.bot || '#2a1450', 0.5));
    gr.addColorStop(0.6, o.bot || o.mid || top);
    gr.addColorStop(0.76, o.horizon || o.bot || o.mid || top);
    gr.addColorStop(1, o.ground || o.horizon || o.bot || top);
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // quầng sáng chân trời
    if (o.glow) {
      const gx = X(o.glowX ?? 0), gy = Y(o.glowY ?? 1.6), r = W * (o.glowR ?? 0.95);
      g.save(); g.globalCompositeOperation = 'lighter';
      g.fillStyle = radFill(g, gx, gy, r, [[0, hexAlpha(o.glow, o.glowA ?? 0.75)], [0.4, hexAlpha(o.glow, 0.26)], [1, hexAlpha(o.glow, 0)]]);
      g.fillRect(0, 0, W, H); g.restore();
    }
    // dải ngân hà
    if (o.milkyWay) {
      g.save(); g.translate(X(o.milkyWay.x ?? 0), Y(o.milkyWay.y ?? 8)); g.rotate(-0.5);
      g.fillStyle = radFill(g, 0, 0, W * 0.55, [[0, hexAlpha(o.milkyWay.color || '#b79cff', 0.38)], [0.5, hexAlpha(o.milkyWay.color || '#b79cff', 0.14)], [1, 'rgba(0,0,0,0)']]);
      g.scale(1, 0.28); g.beginPath(); g.arc(0, 0, W * 0.55, 0, TAU); g.fill(); g.restore();
    }
    // sao
    const stars = o.stars ?? 0;
    for (let i = 0; i < stars; i++) {
      const sx = rnd(0, W), sy = rnd(0, Y(2.5 + (o.starLift ?? 0)));
      const sz = rnd(0.4, 1.7), a = rnd(0.3, 0.95);
      g.fillStyle = hexAlpha(o.starColor || '#ffffff', a);
      g.beginPath(); g.arc(sx, sy, sz, 0, TAU); g.fill();
      if (sz > 1.25) { g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = radFill(g, sx, sy, 7, [[0, hexAlpha(o.starColor || '#ffffff', 0.5)], [1, 'rgba(0,0,0,0)']]); g.beginPath(); g.arc(sx, sy, 7, 0, TAU); g.fill(); g.restore(); }
    }
    // cực quang
    if (o.aurora) {
      g.save(); g.globalCompositeOperation = 'lighter';
      for (const [color, y0, amp, ph] of o.aurora) {
        g.strokeStyle = hexAlpha(color, 0.4); g.lineWidth = 26; g.lineCap = 'round'; g.shadowColor = color; g.shadowBlur = 30;
        g.beginPath();
        for (let i = 0; i <= 40; i++) { const wx = -8 + i * 16 / 40; const wy = y0 + Math.sin(i * 0.55 + ph) * amp + Math.sin(i * 0.21 + ph * 2) * amp * 0.6; if (i === 0) g.moveTo(X(wx), Y(wy)); else g.lineTo(X(wx), Y(wy)); }
        g.stroke();
      }
      g.restore();
    }
    // mặt trời / mặt trăng (vẽ đĩa)
    if (o.sun) {
      const s = o.sun, sx = X(s.x ?? 0), sy = Y(s.y ?? 2.2), r = (s.r ?? 1.6) * W / SW;
      g.save(); g.globalCompositeOperation = 'lighter';
      g.fillStyle = radFill(g, sx, sy, r * 5, [[0, hexAlpha(s.color || '#ffd27a', 0.9)], [0.3, hexAlpha(s.color || '#ffd27a', 0.38)], [1, hexAlpha(s.color || '#ffd27a', 0)]]);
      g.fillRect(0, 0, W, H); g.restore();
      g.fillStyle = radFill(g, sx, sy, r, [[0, '#fff'], [0.5, s.color || '#ffd27a'], [1, hexMix(s.color || '#ffd27a', '#ff7043', 0.5)]]);
      g.beginPath(); g.arc(sx, sy, r, 0, TAU); g.fill();
    }
    if (o.moon) {
      const m = o.moon, mx = X(m.x ?? 0), my = Y(m.y ?? 6.2), r = (m.r ?? 1.2) * W / SW, mc = m.color || '#fff3d6';
      const ml = m.crescent ? 0.62 : 0;
      g.save(); g.globalCompositeOperation = 'lighter';
      g.fillStyle = radFill(g, mx, my, r * 5.5, [[0, hexAlpha(mc, 0.6)], [0.35, hexAlpha(mc, 0.22)], [1, hexAlpha(mc, 0)]]);
      g.fillRect(0, 0, W, H); g.restore();
      g.fillStyle = radFill(g, mx - r * 0.25, my - r * 0.25, r * 1.4, [[0, '#ffffff'], [0.55, mc], [1, hexMix(mc, '#b58a6a', 0.45)]]);
      g.beginPath(); g.arc(mx, my, r, 0, TAU); g.fill();
      if (ml) { g.fillStyle = o.crescentCut || o.top || '#0a0618'; g.beginPath(); g.arc(mx + r * 0.42, my - r * 0.12, r * 0.9, 0, TAU); g.fill(); }
    }
    // cầu vồng
    if (o.rainbow) {
      const rb = o.rainbow, rx = X(rb.x ?? 0), ry = Y(rb.y ?? 0.5), R = (rb.r ?? 5.5) * W / SW;
      const cols = rb.colors || ['#ff6b8b', '#ffa45c', '#ffe66d', '#6fe39a', '#63c7ff', '#b48cff'];
      g.save(); g.globalAlpha = rb.alpha ?? 0.6; g.lineCap = 'butt';
      cols.forEach((c, i) => { g.strokeStyle = c; g.lineWidth = (rb.band ?? 0.34) * W / SW; g.beginPath(); g.arc(rx, ry, R - i * g.lineWidth, Math.PI, 0); g.stroke(); });
      g.restore();
    }
    // mây (vẽ mềm)
    for (const c of (o.clouds || [])) {
      const cy = Y(c.y ?? 5.5), count = c.n ?? 5;
      for (let i = 0; i < count; i++) {
        const cx = rnd(0, W), rw = rnd(50, 110) * (c.scale ?? 1), rh = rw * rnd(0.28, 0.42);
        g.fillStyle = radFill(g, cx, cy + rnd(-12, 12), rw, [[0, hexAlpha(c.color || '#ffffff', c.alpha ?? 0.5)], [0.55, hexAlpha(c.color || '#ffffff', (c.alpha ?? 0.5) * 0.5)], [1, hexAlpha(c.color || '#ffffff', 0)]]);
        g.save(); g.translate(cx, cy); g.scale(1, rh / rw); g.beginPath(); g.arc(0, 0, rw, 0, TAU); g.fill(); g.restore();
      }
    }
    // núi xa
    const drawRange = (m, dark) => {
      const baseY = Y(m.y ?? 0), hpx = (m.h ?? 3) / SH * H, n = m.peaks ?? 8;
      g.fillStyle = m.color;
      g.beginPath(); g.moveTo(0, H); g.lineTo(0, baseY - rnd(0.15, 0.5) * hpx);
      for (let i = 1; i <= n; i++) {
        const t = i / n, prof = m.profile ? m.profile(Math.abs(t - 0.5) * 2) : 1;
        g.lineTo(t * W, baseY - rnd(0.35, 1) * hpx * prof);
        if (i < n) g.lineTo((t + 0.5 / n) * W, baseY - rnd(0, 0.3) * hpx * prof);
      }
      g.lineTo(W, H); g.closePath(); g.fill();
      if (m.snow) {
        g.fillStyle = m.snow;
        for (let i = 0; i < 5; i++) { const px = rnd(0.1, 0.9) * W, py = baseY - rnd(0.45, 0.8) * hpx; g.beginPath(); g.moveTo(px - 16, py + 12); g.lineTo(px, py - 14); g.lineTo(px + 16, py + 12); g.closePath(); g.fill(); }
      }
    };
    for (const m of (o.mountains || [])) drawRange(m);
    // phố / thành phố
    if (o.city) {
      const c = o.city, baseY = Y(c.y ?? 0), hpx = (c.h ?? 3.5) / SH * H;
      let x = -10;
      while (x < W + 10) {
        const w = rnd(14, 36), h = rnd(0.3, 1) * hpx * (c.center && Math.abs((x + w / 2) / W - 0.5) < 0.2 ? 1.15 : 1);
        g.fillStyle = c.color || '#141026'; g.fillRect(x, baseY - h, w, h + 4);
        if (c.lit) { for (let wy = baseY - h + 5; wy < baseY - 4; wy += 9) for (let wx = x + 4; wx < x + w - 4; wx += 8) if (Math.random() < 0.4) { g.fillStyle = hexAlpha(pick(c.litColors || [c.lit]), rnd(0.35, 0.95)); g.fillRect(wx, wy, 4, 5); } }
        if (c.antenna && Math.random() < 0.35) { g.fillStyle = c.color || '#141026'; g.fillRect(x + w / 2 - 1, baseY - h - rnd(8, 20), 2, 20); }
        x += w + rnd(0, 5);
      }
    }
    // hàng cây / rừng silhouette
    if (o.treeline) {
      const t = o.treeline, baseY = Y(t.y ?? 0);
      g.fillStyle = t.color || '#0b1a15';
      for (let x = 0; x < W; x += rnd(8, 20)) { const hh = rnd(0.35, 1) * (t.h ?? 1.6) / SH * H; g.beginPath(); g.ellipse(x, baseY - hh * 0.5, rnd(10, 22), hh * 0.6, 0, 0, TAU); g.fill(); }
      g.fillRect(0, baseY - 6, W, H - baseY + 6);
    }
    // sọc ngang kiểu synthwave (che phần dưới mặt trời)
    if (o.stripes) {
      g.fillStyle = hexAlpha(o.stripes.color || top, o.stripes.alpha ?? 0.85);
      for (let y = Y(o.stripes.fromY ?? 2.5); y < H; y += 14) g.fillRect(0, y, W, 4 + (y - H * 0.4) * 0.03);
    }
  });
}

// ───────────────────────── texture sàn tròn (512) + mặt đất ngoài (256 tile) ─────────────────────────
function floorDiscTexture(style, C, A) {
  return tex(512, 512, (g, W, H) => {
    const cx = 256, cy = 256, R = 256;
    let base = hexDark(C, 0.78), hi = hexMix(hexDark(C, 0.6), A, 0.25), ctr = hexMix(hexDark(C, 0.4), '#ffffff', 0.14), ringA = C, ringB = A;
    if (style === 'wood') { base = '#33200f'; hi = '#5e3d20'; ctr = '#75502c'; ringA = '#ffd27a'; ringB = A; }
    else if (style === 'marble') { base = '#bdb7cf'; hi = '#e6e1f4'; ctr = '#ffffff'; ringA = A; ringB = C; }
    else if (style === 'snow' || style === 'ice') { base = '#7fa7d9'; hi = '#d6ecff'; ctr = '#f2faff'; ringA = '#ffffff'; ringB = C; }
    else if (style === 'water') { base = '#0a3557'; hi = '#15648c'; ctr = '#2a93b3'; ringA = C; ringB = A; }
    else if (style === 'grass') { base = '#12301b'; hi = '#22522c'; ctr = '#2e6a36'; ringA = C; ringB = A; }
    else if (style === 'lava') { base = '#150908'; hi = '#33130d'; ctr = '#3d160d'; ringA = '#ff6a1a'; ringB = A; }
    else if (style === 'neon' || style === 'grid') { base = '#080614'; hi = '#1b1040'; ctr = '#26135a'; ringA = C; ringB = A; }
    else if (style === 'candy') { base = '#f0b8dc'; hi = '#dcc4ff'; ctr = '#fff0fa'; ringA = C; ringB = A; }
    else if (style === 'gold') { base = '#241706'; hi = '#5e4110'; ctr = '#86601c'; ringA = '#ffcf5a'; ringB = A; }
    else if (style === 'red') { base = '#330808'; hi = '#64120f'; ctr = '#861a12'; ringA = '#ffcf5a'; ringB = A; }
    else if (style === 'cloud') { base = hexMix(C, '#b9a8ff', 0.5); hi = hexLight(C, 0.4); ctr = '#ffffff'; ringA = C; ringB = A; }
    else if (style === 'obsidian') { base = '#07050d'; hi = '#150f2b'; ctr = '#251a4c'; ringA = C; ringB = A; }
    g.save(); g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.clip();
    g.fillStyle = radFill(g, cx, cy, R, [[0, ctr], [0.5, hi], [1, base]]); g.fillRect(0, 0, W, H);
    if (style === 'neon' || style === 'grid') {
      g.strokeStyle = hexAlpha(ringB, 0.45); g.lineWidth = 2;
      for (let i = 1; i < 8; i++) { const p = i * 64; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, H); g.moveTo(0, p); g.lineTo(W, p); g.stroke(); }
    } else if (style === 'wood') {
      g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 3;
      for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(0, i * 64); g.lineTo(W, i * 64); g.stroke(); }
      g.strokeStyle = 'rgba(255,220,160,.08)'; g.lineWidth = 1; for (let i = 0; i < 8; i++) { g.beginPath(); g.moveTo(0, i * 64 + 4); g.lineTo(W, i * 64 + 4); g.stroke(); }
    } else if (style === 'marble') {
      g.strokeStyle = 'rgba(120,100,180,.25)'; g.lineWidth = 2;
      for (let i = 0; i < 10; i++) { g.beginPath(); g.moveTo(rnd(0, W), rnd(0, H)); g.bezierCurveTo(rnd(0, W), rnd(0, H), rnd(0, W), rnd(0, H), rnd(0, W), rnd(0, H)); g.stroke(); }
    } else if (style === 'water') {
      for (let i = 0; i < 7; i++) { g.strokeStyle = hexAlpha(ringA, 0.3); g.lineWidth = 1.5 + rnd(1.5); g.beginPath(); g.arc(cx, cy, 34 + i * 32, rnd(0, 3), rnd(4, 7)); g.stroke(); }
    } else if (style === 'lava') {
      g.strokeStyle = '#ff7a1a'; g.shadowColor = '#ff5a00'; g.shadowBlur = 8;
      for (let i = 0; i < 14; i++) { g.lineWidth = rnd(1.5, 4); g.beginPath(); let x = rnd(0, W), y = rnd(0, H); g.moveTo(x, y); for (let k = 0; k < 4; k++) { x += rnd(-70, 70); y += rnd(-70, 70); g.lineTo(x, y); } g.stroke(); }
      g.shadowBlur = 0;
    } else if (style === 'grass') {
      for (let i = 0; i < 520; i++) { g.fillStyle = hexAlpha(i % 2 ? ringA : hi, rnd(0.08, 0.32)); g.fillRect(rnd(0, W), rnd(0, H), 2, 2); }
    } else if (style === 'snow' || style === 'ice') {
      for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(255,255,255,${rnd(0.15, 0.7)})`; g.beginPath(); g.arc(rnd(0, W), rnd(0, H), rnd(0.5, 2.2), 0, TAU); g.fill(); }
      g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 2; for (let k = 0; k < 6; k++) { g.beginPath(); g.moveTo(256, 256); g.lineTo(256 + Math.cos(k * TAU / 6 + 0.5) * 260, 256 + Math.sin(k * TAU / 6 + 0.5) * 260); g.stroke(); }
    } else if (style === 'candy') {
      for (let i = 0; i < 12; i++) { g.fillStyle = hexAlpha(i % 2 ? ringA : ringB, 0.2); g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, i * TAU / 12, (i + 1) * TAU / 12); g.closePath(); g.fill(); }
    }
    for (const [rr, lw, cc, al] of [[0.95, 10, ringA, 0.95], [0.85, 3, ringB, 0.8], [0.66, 5, ringA, 0.5], [0.44, 2.5, ringB, 0.5], [0.22, 4, ringA, 0.55]]) {
      g.strokeStyle = hexAlpha(cc, al); g.lineWidth = lw; g.shadowColor = cc; g.shadowBlur = 14;
      g.beginPath(); g.arc(cx, cy, R * rr, 0, TAU); g.stroke();
    }
    g.restore();
    g.strokeStyle = hexAlpha(ringA, 0.95); g.lineWidth = 10; g.shadowColor = ringA; g.shadowBlur = 22;
    g.beginPath(); g.arc(cx, cy, R - 6, 0, TAU); g.stroke();
  });
}

function groundTexture(style, C, A) {
  return tex(256, 256, (g, W, H) => {
    let base = hexDark(C, 0.88), line = hexAlpha(A, 0.5), line2 = hexAlpha(C, 0.35);
    if (style === 'grid' || style === 'neon') {
      g.fillStyle = '#07050f'; g.fillRect(0, 0, W, H);
      g.strokeStyle = hexAlpha(C, 0.75); g.lineWidth = 2.5; g.shadowColor = C; g.shadowBlur = 8;
      g.strokeRect(1, 1, W - 2, H - 2);
      g.strokeStyle = hexAlpha(A, 0.55); g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke(); g.shadowBlur = 0;
    } else if (style === 'wood') {
      g.fillStyle = '#2c1a0e'; g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 3; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(0, i * 64); g.lineTo(W, i * 64); g.stroke(); }
      g.strokeStyle = 'rgba(255,210,150,.07)'; g.lineWidth = 1; for (let i = 0; i < 4; i++) g.strokeRect(0, i * 64 + 5, W, 54);
    } else if (style === 'water') {
      const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, hexMix('#0a3557', C, 0.35)); gr.addColorStop(1, '#051d33'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.strokeStyle = hexAlpha(C, 0.35); g.lineWidth = 2;
      for (let i = 0; i < 10; i++) { g.beginPath(); g.ellipse(rnd(0, W), rnd(0, H), rnd(14, 40), rnd(3, 8), rnd(-0.4, 0.4), 0, TAU); g.stroke(); }
    } else if (style === 'snow') {
      const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#dce9ff'); gr.addColorStop(1, '#8fb0e0'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 180; i++) { g.fillStyle = `rgba(255,255,255,${rnd(0.2, 0.85)})`; g.beginPath(); g.arc(rnd(0, W), rnd(0, H), rnd(0.5, 1.8), 0, TAU); g.fill(); }
    } else if (style === 'grass' || style === 'forest') {
      const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, style === 'forest' ? '#0d2219' : '#173a20'); gr.addColorStop(1, style === 'forest' ? '#061510' : '#0c2412'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 420; i++) { g.strokeStyle = hexAlpha(i % 3 ? '#3b8a45' : C, rnd(0.12, 0.4)); g.lineWidth = 1; const x = rnd(0, W), y = rnd(0, H); g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd(-3, 3), y - rnd(3, 8)); g.stroke(); }
    } else if (style === 'cobble' || style === 'stone') {
      const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, hexMix(hexDark(C, 0.8), '#555', 0.25)); gr.addColorStop(1, hexDark(C, 0.9)); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(0,0,0,.38)'; g.lineWidth = 2;
      for (let r = 0; r < 4; r++) { const y = r * 64; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); for (let k = 0; k < 4; k++) { const x = (k + (r % 2 ? 0.5 : 0)) * 64; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 64); g.stroke(); } }
      g.strokeStyle = hexAlpha(C, 0.12); g.lineWidth = 1; for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) g.strokeRect((k + (r % 2 ? 0.5 : 0)) * 64 + 3, r * 64 + 3, 58, 58);
    } else if (style === 'cloud') {
      const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, hexMix(C, '#ffffff', 0.45)); gr.addColorStop(1, hexMix(A, '#ffffff', 0.55)); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(255,255,255,${rnd(0.12, 0.32)})`; g.beginPath(); g.ellipse(rnd(0, W), rnd(0, H), rnd(24, 60), rnd(12, 26), 0, 0, TAU); g.fill(); }
    } else if (style === 'lava') {
      const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#1c0b09'); gr.addColorStop(1, '#0d0505'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.strokeStyle = '#ff6a1a'; g.shadowColor = '#ff4a00'; g.shadowBlur = 10;
      for (let i = 0; i < 6; i++) { g.lineWidth = rnd(1, 3); g.beginPath(); let x = rnd(0, W), y = rnd(0, H); g.moveTo(x, y); for (let k = 0; k < 3; k++) { x += rnd(-60, 60); y += rnd(-60, 60); g.lineTo(x, y); } g.stroke(); }
      g.shadowBlur = 0;
    } else if (style === 'ice') {
      const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#cfe9ff'); gr.addColorStop(1, '#8fb9e8'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2; for (let k = -4; k < 6; k++) { g.beginPath(); g.moveTo(k * 64, 0); g.lineTo(k * 64 + 128, H); g.moveTo(k * 64, 0); g.lineTo(k * 64 - 128, H); g.stroke(); }
    } else if (style === 'candy') {
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? hexMix(C, '#ffffff', 0.35) : hexMix(A, '#ffffff', 0.4); g.fillRect(i * 32, 0, 32, H); }
      g.fillStyle = 'rgba(255,255,255,.3)'; for (let i = 0; i < 40; i++) { g.beginPath(); g.arc(rnd(0, W), rnd(0, H), rnd(1, 3), 0, TAU); g.fill(); }
    } else if (style === 'space' || style === 'obsidian') {
      g.fillStyle = style === 'space' ? '#06040f' : '#0b0816'; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 90; i++) { g.fillStyle = hexAlpha(i % 3 ? '#ffffff' : C, rnd(0.15, 0.7)); g.fillRect(rnd(0, W), rnd(0, H), rnd(0.5, 1.8), rnd(0.5, 1.8)); }
      if (style === 'space') { g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = radFill(g, rnd(0, W), rnd(0, H), 110, [[0, hexAlpha(C, 0.3)], [1, hexAlpha(C, 0)]]); g.fillRect(0, 0, W, H); g.restore(); }
    } else if (style === 'sand' || style === 'underwater') {
      const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, hexMix('#0a3a4a', C, 0.25)); gr.addColorStop(1, '#062430'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.strokeStyle = hexAlpha(A, 0.18); g.lineWidth = 1.5; for (let i = 0; i < 14; i++) { g.beginPath(); g.ellipse(rnd(0, W), rnd(0, H), rnd(10, 34), rnd(3, 8), rnd(-0.5, 0.5), 0, TAU); g.stroke(); }
    } else {
      const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, hexMix(base, '#ffffff', 0.08)); gr.addColorStop(1, base); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.fillStyle = line2; for (let i = 0; i < 90; i++) { g.fillRect(rnd(0, W), rnd(0, H), 2, 2); }
    }
  });
}

// texture toà nhà phát sáng cửa sổ
function windowTexture(building = '#141026', lit = '#ffd27a') {
  return tex(64, 128, (g, W, H) => {
    g.fillStyle = building; g.fillRect(0, 0, W, H);
    for (let y = 6; y < H - 5; y += 11) for (let x = 6; x < W - 5; x += 11) if (Math.random() < 0.42) { g.fillStyle = hexAlpha(pick(Array.isArray(lit) ? lit : [lit]), rnd(0.4, 1)); g.fillRect(x, y, 5, 6); }
  });
}

// ═══════════════════════════════════════════════════════════════════════════════════
//  createStageWorld(def) — dựng cảnh 3D cho một sàn; trả về { group, update, trigger, dispose }
// ═══════════════════════════════════════════════════════════════════════════════════
export function createStageWorld(def) {
  const id = def?.id || 'mix';
  const C = def?.color || '#ff4fa3';
  const A = def?.accent || '#7c5cff';
  const G = new THREE.Group(); G.name = 'world-' + id;
  const updaters = [];
  const disposables = new Set();
  const matCache = new Map();
  const geoCache = new Map();
  const glowMatCache = new Map();
  const hc = (hex) => new THREE.Color(hex);
  const track = (o) => { if (o) disposables.add(o); return o; };
  // SC = nhóm "đạo cụ sân khấu": nén vào khung hình 9:16 (ngang × 0.7, cao × 0.86) và đẩy lùi ra sau nhân vật.
  // Các hệ hiệu ứng (bầu trời, sàn, cột sáng, hạt, pháo hoa, mưa, khán giả) gắn thẳng vào G (không nén).
  const SC = new THREE.Group(); SC.name = 'scenery'; SC.scale.set(0.7, 0.86, 1); SC.position.set(0, -0.04, -0.85); G.add(SC);
  let PAR = SC;
  const addEl = (o) => { PAR.add(o); return o; };

  // hình học dùng chung trong 1 cảnh
  const geo = (key, make) => { if (!geoCache.has(key)) geoCache.set(key, track(make())); return geoCache.get(key); };
  const G_BOX = (w, hh, d) => geo(`box|${w}|${hh}|${d}`, () => new THREE.BoxGeometry(w, hh, d));
  const G_SPH = (r, ws = 16, hs = 12) => geo(`sph|${r}|${ws}|${hs}`, () => new THREE.SphereGeometry(r, ws, hs));
  const G_CYL = (rt, rb, hh, seg = 14) => geo(`cyl|${rt}|${rb}|${hh}|${seg}`, () => new THREE.CylinderGeometry(rt, rb, hh, seg));
  const G_CONE = (r, hh, seg = 12) => geo(`cone|${r}|${hh}|${seg}`, () => new THREE.ConeGeometry(r, hh, seg));
  const G_OCT = (r) => geo(`oct|${r}`, () => new THREE.OctahedronGeometry(r, 0));
  const G_ICO = (r, det = 0) => geo(`ico|${r}|${det}`, () => new THREE.IcosahedronGeometry(r, det));
  const G_PLANE = (w, hh) => geo(`pl|${w}|${hh}`, () => new THREE.PlaneGeometry(w, hh));
  const G_TORUS = (r, t, rs = 10, ts = 36, arc = TAU) => geo(`tor|${r}|${t}|${rs}|${ts}|${arc.toFixed(3)}`, () => new THREE.TorusGeometry(r, t, rs, ts, arc));
  const G_RING = (ri, ro, seg = 64) => geo(`ring|${ri}|${ro}|${seg}`, () => new THREE.RingGeometry(ri, ro, seg));
  const G_DISC = (r, seg = 48) => geo(`disc|${r}|${seg}`, () => new THREE.CircleGeometry(r, seg));
  const G_CAP = (r, len) => geo(`cap|${r}|${len}`, () => new THREE.CapsuleGeometry(r, len, 4, 10));

  // vật liệu
  function std(color, o = {}) {
    const k = `s|${color}|${o.e || ''}|${o.ei ?? ''}|${o.r ?? ''}|${o.m ?? ''}|${o.op ?? ''}|${o.flat ? 1 : 0}|${o.side || ''}|${o.map?.uuid || ''}|${o.emap?.uuid || ''}`;
    if (matCache.has(k)) return matCache.get(k);
    const m = track(new THREE.MeshStandardMaterial({
      color, roughness: o.r ?? 0.55, metalness: o.m ?? 0.15, emissive: o.e ?? '#000000', emissiveIntensity: o.ei ?? 1,
      transparent: o.op !== undefined, opacity: o.op ?? 1, flatShading: !!o.flat, side: o.side ?? THREE.FrontSide,
      map: o.map || null, emissiveMap: o.emap || null, fog: o.fog ?? true,
    }));
    matCache.set(k, m); return m;
  }
  function bas(color, o = {}) {
    const k = `b|${color}|${o.op ?? ''}|${o.add ? 1 : 0}|${o.dw === false ? 0 : 1}|${o.side || ''}|${o.tm === false ? 0 : 1}|${o.map?.uuid || ''}|${o.fog === false ? 0 : 1}`;
    if (matCache.has(k)) return matCache.get(k);
    const m = track(new THREE.MeshBasicMaterial({
      color, transparent: o.op !== undefined || !!o.add, opacity: o.op ?? 1,
      blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: o.dw ?? !o.add,
      side: o.side ?? THREE.FrontSide, toneMapped: o.tm ?? false, map: o.map || null, fog: o.fog ?? true,
    }));
    matCache.set(k, m); return m;
  }
  const addMat = (color, o = {}) => bas(color, { add: true, dw: false, fog: false, ...o });

  // lưới
  function mk(geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, parent = null) {
    const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz); (parent || PAR).add(m); return m;
  }
  function box(w, hh, d, color, x, y, z, o = {}) { return mk(G_BOX(w, hh, d), o.basic ? bas(color, o) : std(color, o), x, y, z, o.rx || 0, o.ry || 0, o.rz || 0); }
  function sph(r, color, x, y, z, o = {}) { return mk(G_SPH(r, o.ws || 16, o.hs || 12), o.basic ? bas(color, o) : std(color, o), x, y, z, 0, 0, 0, o.sx ?? 1, o.sy ?? 1, o.sz ?? 1); }
  function cyl(rt, rb, hh, color, x, y, z, o = {}) { return mk(G_CYL(rt, rb, hh, o.seg || 14), o.basic ? bas(color, o) : std(color, o), x, y, z, o.rx || 0, o.ry || 0, o.rz || 0); }
  function cone(r, hh, color, x, y, z, o = {}) { return mk(G_CONE(r, hh, o.seg || 12), o.basic ? bas(color, o) : std(color, o), x, y, z, o.rx || 0, o.ry || 0, o.rz || 0, o.sx ?? 1, o.sy ?? 1, o.sz ?? 1); }
  function torus(r, tube, color, x, y, z, o = {}) { return mk(G_TORUS(r, tube, o.rs || 10, o.ts || 36, o.arc ?? TAU), o.basic ? bas(color, o) : std(color, o), x, y, z, o.rx || 0, o.ry || 0, o.rz || 0); }
  function plane(w, hh, material, x, y, z, o = {}) { const m = mk(G_PLANE(w, hh), material, x, y, z, o.rx || 0, o.ry || 0, o.rz || 0); if (o.double !== false && material.side === THREE.FrontSide && !o.solid) { /* để nguyên */ } return m; }

  // sprite sáng
  function glowMat(color, opacity) {
    const k = color + '|' + opacity;
    if (glowMatCache.has(k)) return glowMatCache.get(k);
    const m = track(new THREE.SpriteMaterial({ map: spriteTex('glow'), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
    glowMatCache.set(k, m); return m;
  }
  function glow(color, size, x, y, z, opacity = 0.85, parent = null) {
    const s = new THREE.Sprite(glowMat(color, opacity)); s.position.set(x, y, z); s.scale.set(size, size, 1); (parent || PAR).add(s); return s;
  }
  function glowDyn(color, size, x, y, z, opacity = 0.85, parent = null) {
    const m = track(new THREE.SpriteMaterial({ map: spriteTex('glow'), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
    const s = new THREE.Sprite(m); s.position.set(x, y, z); s.scale.set(size, size, 1); (parent || PAR).add(s); return { s, m };
  }

  // ─────────── hệ hạt ───────────
  function particles(o) {
    const {
      tex: texture = spriteTex('glow'), count = 100, colors = ['#ffffff'], mode = 'fall', size = 0.18, opacity = 0.9,
      area = [-3.5, 3.5, 0.1, 6.0, -3.6, 2.2], vMin = 0.25, vMax = 0.7, sway = 0.35,
      blending = THREE.NormalBlending, twinkle = false,
    } = o;
    const cols = colors.map(c => new THREE.Color(c));
    const AX = 0.78;   // nén bề ngang vùng hạt cho vừa khung 9:16 (nhiều hạt hiện trên khung hơn)
    const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), data = [];
    for (let i = 0; i < count; i++) {
      const p = { x: rnd(area[0], area[1]) * AX, y: rnd(area[2], area[3]), z: rnd(area[4], area[5]), v: rnd(vMin, vMax), ph: rnd(TAU), sw: rnd(0.35, 1.25) * sway, w: rnd(0.5, 1.6) };
      data.push(p);
      const c = pick(cols); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
    }
    const g = track(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = track(new THREE.PointsMaterial({ map: texture, size, vertexColors: true, transparent: true, opacity, alphaTest: 0.02, depthWrite: false, blending, sizeAttenuation: true, toneMapped: false, fog: false }));
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; G.add(pts);
    updaters.push((dt, ctx) => {
      const arr = g.attributes.position.array;
      if (mode === 'float') {
        for (let i = 0; i < count; i++) { const p = data[i]; arr[i * 3] = p.x + Math.sin(ctx.et * p.w + p.ph) * p.sw; arr[i * 3 + 1] = p.y + Math.sin(ctx.et * p.w * 0.73 + p.ph * 1.7) * p.sw * 0.6; arr[i * 3 + 2] = p.z + Math.cos(ctx.et * p.w * 0.6 + p.ph) * 0.25; }
      } else {
        const dir = mode === 'rise' ? 1 : -1;
        for (let i = 0; i < count; i++) {
          const p = data[i]; p.y += dir * p.v * dt;
          arr[i * 3] = p.x + Math.sin(ctx.et * p.w + p.ph) * p.sw; arr[i * 3 + 1] = p.y; arr[i * 3 + 2] = p.z;
          if (dir < 0 && p.y < area[2]) { p.y = area[3] + rnd(0, 0.5); p.x = rnd(area[0], area[1]) * AX; p.z = rnd(area[4], area[5]); }
          else if (dir > 0 && p.y > area[3]) { p.y = area[2] - rnd(0, 0.5); p.x = rnd(area[0], area[1]) * AX; p.z = rnd(area[4], area[5]); }
        }
      }
      g.attributes.position.needsUpdate = true;
      if (twinkle) m.opacity = opacity * (0.62 + 0.38 * Math.sin(ctx.et * 2.6 + 0.4));
      else if (blending === THREE.AdditiveBlending) m.opacity = opacity * (0.78 + 0.22 * ctx.pulse);
    });
    return pts;
  }
  const P_FALL = (kind, colors, o = {}) => particles({ tex: typeof kind === 'string' ? spriteTex(kind, o.tint || '#ffffff', o.tint2) : kind, colors, mode: 'fall', ...o });
  const P_RISE = (kind, colors, o = {}) => particles({ tex: typeof kind === 'string' ? spriteTex(kind, o.tint || '#ffffff', o.tint2) : kind, colors, mode: 'rise', ...o });
  const P_FLOAT = (kind, colors, o = {}) => particles({ tex: typeof kind === 'string' ? spriteTex(kind, o.tint || '#ffffff', o.tint2) : kind, colors, mode: 'float', ...o });

  // ─────────── pháo hoa 3D (theo phong cách của web: willow / heart / star / crackle / ring / pixel / bubbles) ───────────
  function fireworks(o = {}) {
    const { colors = ['#ffd27a', '#ff6b8b', '#7cf0ff', '#ffffff'], style = 'chrysanthemum', every = 8, calm = false, pool = 900, size = 0.2, areaY = [3.6, 5.6], zRange = [-8.4, -4.8], xRange = [-1.9, 1.9] } = o;
    const palette = colors.map(c => new THREE.Color(c));
    const pos = new Float32Array(pool * 3), col = new Float32Array(pool * 3), P = [];
    for (let i = 0; i < pool; i++) { pos[i * 3 + 1] = -60; P.push({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, r: 1, g: 1, b: 1, grav: 1.2, drag: 1.4, tw: 8, ph: 0 }); }
    const g = track(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = track(new THREE.PointsMaterial({ map: spriteTex('glow'), size, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false, fog: false }));
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; G.add(pts);
    const flashes = [];
    for (let i = 0; i < 4; i++) {
      const fm = track(new THREE.SpriteMaterial({ map: spriteTex('glow'), color: '#ffffff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
      const fs = new THREE.Sprite(fm); fs.position.set(0, 4, -4); fs.scale.set(2, 2, 1); G.add(fs); flashes.push({ s: fs, m: fm, t: 0 });
    }
    let fi = 0, cursor = 0;
    const nextFree = () => { for (let k = 0; k < pool; k++) { const j = (cursor + k) % pool; if (!P[j].on) { cursor = (j + 1) % pool; return P[j]; } } return null; };
    function burst(x, y, z, st = style, pal = palette) {
      const colr = pick(pal);
      const add = (dx, dy, dz, speed, life, o2 = {}) => {
        const q = nextFree(); if (!q) return;
        const c = new THREE.Color().copy(o2.color || colr);
        q.on = true; q.x = x; q.y = y; q.z = z; q.vx = dx * speed; q.vy = dy * speed; q.vz = dz * speed * 0.55;
        q.life = q.max = rnd(life * 0.78, life * 1.15); q.r = c.r; q.g = c.g; q.b = c.b;
        q.grav = o2.grav ?? 1.25; q.drag = o2.drag ?? 1.35; q.tw = o2.tw ?? rnd(5, 12); q.ph = rnd(TAU);
      };
      if (st === 'willow') {
        for (let i = 0; i < 86; i++) { const u = rnd(-0.45, 1), th = rnd(TAU), s = Math.sqrt(Math.max(0, 1 - u * u)); add(s * Math.cos(th), u, s * Math.sin(th), rnd(0.9, 1.9), rnd(2.2, 3.3), { grav: 1.5, drag: 0.72, color: pick([hc('#ffd27a'), colr, hc('#fff3c4')]), tw: rnd(7, 14) }); }
      } else if (st === 'heart') {
        for (let i = 0; i < 78; i++) { const t = rnd(TAU); const hx = 16 * Math.pow(Math.sin(t), 3), hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t); add(hx / 17, hy / 17, rnd(-0.3, 0.3), rnd(2.4, 3.3), rnd(1.4, 2.1), { grav: 0.8, drag: 1.8 }); }
      } else if (st === 'star' || st === 'star5') {
        for (let i = 0; i < 72; i++) { const k = rnd(0, 10), t = k * Math.PI / 5 - Math.PI / 2, rr = (Math.floor(k) % 2 === 0 ? 1 : 0.45) * rnd(0.85, 1); add(Math.cos(t) * rr, Math.sin(t) * rr, rnd(-0.25, 0.25), rnd(2.4, 3.3), rnd(1.4, 2.1), { grav: 0.85, drag: 1.7 }); }
      } else if (st === 'ring') {
        for (let i = 0; i < 72; i++) { const t = i / 72 * TAU; add(Math.cos(t), Math.sin(t), rnd(-0.12, 0.12), rnd(2.5, 3.0), rnd(1.2, 1.8), { grav: 0.6, drag: 1.9 }); }
      } else if (st === 'crackle') {
        for (let i = 0; i < 50; i++) { const u = rnd(-1, 1), th = rnd(TAU), s = Math.sqrt(1 - u * u); add(s * Math.cos(th), u, s * Math.sin(th), rnd(1.3, 2.9), rnd(0.55, 1.15), { grav: 1.0, drag: 2.4, tw: rnd(16, 26) }); }
        for (let i = 0; i < 20; i++) { const t = i / 20 * TAU; add(Math.cos(t), Math.sin(t), 0, rnd(2.6, 3.2), rnd(1.0, 1.5), { color: hc('#fff3c4') }); }
      } else if (st === 'pixel') {
        for (let i = 0; i < 72; i++) { const a = (Math.random() * 4) | 0, rr = rnd(0.4, 1.2); const dx = a === 0 ? 1 : a === 1 ? -1 : rnd(-0.6, 0.6), dy = a === 2 ? 1 : a === 3 ? -1 : rnd(-0.6, 0.6); add(dx, dy, rnd(-0.35, 0.35), rr * rnd(2.4, 3.3), rnd(0.9, 1.5), { grav: 0.9, drag: 2.0 }); }
      } else if (st === 'bubbles') {
        for (let i = 0; i < 46; i++) { const u = rnd(-0.4, 1), th = rnd(TAU), s = Math.sqrt(Math.max(0, 1 - u * u)); add(s * Math.cos(th), u, s * Math.sin(th), rnd(0.5, 1.5), rnd(1.8, 2.8), { grav: -0.35, drag: 1.6, color: pick([hc('#ffffff'), hc('#8ff7ff'), colr]), tw: 4 }); }
      } else {
        for (let i = 0; i < 90; i++) { const u = rnd(-1, 1), th = rnd(TAU), s = Math.sqrt(1 - u * u); add(s * Math.cos(th), u, s * Math.sin(th), rnd(1.9, 3.4), rnd(1.5, 2.4)); }
        for (let i = 0; i < 16; i++) { const t = i / 16 * TAU; add(Math.cos(t), Math.sin(t), 0, rnd(3.0, 3.6), rnd(1.2, 1.8), { color: pick([hc('#ffffff'), colr]) }); }
      }
      const f = flashes[fi++ % flashes.length]; f.t = 0.42; f.s.position.set(x, y, z); f.m.color.set(colr); f.m.opacity = 0.9;
    }
    let lastBeat = -1;
    updaters.push((dt, ctx) => {
      const bi = Math.floor(ctx.beat);
      if (bi !== lastBeat) {
        lastBeat = bi;
        if (every > 0 && bi % every === 0) {
          const big = bi % (every * 4) === 0;
          const n = big ? 3 : 1;
          for (let k = 0; k < n; k++) {
            const stl = big ? pick([style, 'chrysanthemum', 'willow', 'heart', 'star']) : style;
            burst(rnd(xRange[0], xRange[1]), rnd(areaY[0], areaY[1]), rnd(zRange[0], zRange[1]), calm && !big ? 'willow' : stl);
          }
        }
      }
      const pa = g.attributes.position.array, ca = g.attributes.color.array; let any = false;
      for (let i = 0; i < pool; i++) {
        const p = P[i]; if (!p.on) continue; any = true;
        p.life -= dt;
        if (p.life <= 0) { p.on = false; pa[i * 3 + 1] = -60; ca[i * 3] = ca[i * 3 + 1] = ca[i * 3 + 2] = 0; continue; }
        const dr = Math.exp(-dt * p.drag);
        p.vx *= dr; p.vy = p.vy * dr - p.grav * dt; p.vz *= dr;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        pa[i * 3] = p.x; pa[i * 3 + 1] = p.y; pa[i * 3 + 2] = p.z;
        const f = Math.max(0, p.life / p.max) * (0.72 + 0.28 * Math.sin(ctx.et * p.tw + p.ph));
        ca[i * 3] = p.r * f; ca[i * 3 + 1] = p.g * f; ca[i * 3 + 2] = p.b * f;
      }
      if (any) { g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; }
      for (const f of flashes) { if (f.t > 0) { f.t -= dt; const k = Math.max(0, f.t / 0.42); f.m.opacity = k * k * 0.9; f.s.scale.setScalar(4.2 + (1 - k) * 3); } else if (f.m.opacity !== 0) f.m.opacity = 0; }
    });
    return { burst, trigger(n = 2) { for (let k = 0; k < n; k++) burst(rnd(xRange[0], xRange[1]), rnd(areaY[0], areaY[1]), rnd(zRange[0], zRange[1]), style); } };
  }

  // ─────────── cột sáng (đèn sân khấu) ───────────
  function beams(o = {}) {
    const { colors = [C, A], count = 6, opacity = 0.2, top = 6.0, z = -2.6, spread = 2.6, speed = 0.35, radius = 0.85 } = o;
    const coneG = track(new THREE.CylinderGeometry(0.05, radius, 11, 26, 1, true)); coneG.translate(0, -5.5, 0);
    const alphaTex = track(tex(8, 256, (g, W, H) => { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.22, 'rgba(255,255,255,.5)'); gr.addColorStop(0.7, 'rgba(255,255,255,.14)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }));
    const items = [];
    for (let i = 0; i < count; i++) {
      const m = track(new THREE.MeshBasicMaterial({ map: alphaTex, color: colors[i % colors.length], transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }));
      const mesh = new THREE.Mesh(coneG, m); const pivot = new THREE.Group();
      const t = count === 1 ? 0 : (-1 + 2 * i / (count - 1));
      pivot.position.set(t * spread, top, z + (i % 2) * 0.9);
      mesh.rotation.z = -t * 0.34; mesh.rotation.x = 0.18;
      pivot.add(mesh); G.add(pivot);
      items.push({ pivot, mesh, m, baseZ: mesh.rotation.z, ph: rnd(TAU), sp: speed * rnd(0.7, 1.4), op: opacity * rnd(0.75, 1.25) });
    }
    updaters.push((dt, ctx) => {
      for (const b of items) {
        b.pivot.rotation.y = Math.sin(ctx.et * b.sp + b.ph) * 0.6;
        b.mesh.rotation.z = b.baseZ + Math.sin(ctx.et * b.sp * 0.8 + b.ph * 1.4) * 0.16;
        b.m.opacity = b.op * (0.5 + 0.65 * ctx.pulse);
      }
    });
    // đèn trần nhỏ ở đầu mỗi cột sáng
    for (const b of items) { const s = new THREE.Sprite(glowMat(colors[items.indexOf(b) % colors.length], 0.9)); s.position.copy(b.pivot.position); s.scale.set(0.9, 0.9, 1); G.add(s); }
  }

  // ─────────── bầu trời + sàn + sao 3D ───────────
  let bgColor = hexDark(C, 0.86), fogColor = hexDark(C, 0.8);
  function setSky(o) {
    bgColor = o.bg || hexDark(C, 0.88); fogColor = o.fog || hexMix(bgColor, C, 0.12);
    const t = track(skyTexture(o));
    const mat = track(new THREE.MeshBasicMaterial({ map: t, depthWrite: false, fog: false, toneMapped: false }));
    const back = new THREE.Mesh(track(new THREE.PlaneGeometry(16, 26)), mat); back.position.set(0, 4, -20); back.renderOrder = -10; G.add(back);
    const front = new THREE.Mesh(back.geometry, mat); front.position.set(0, 4, 19); front.rotation.y = Math.PI; front.renderOrder = -10; G.add(front);
  }
  function addFloor(o = {}) {
    const { style = 'stone', ground = 'stone', radius = 2.55, emissive = 0.3, groundTile = 7, metal = 0.2, scroll = 0, groundBright = '#9b93ad', hideDisc = false } = o;
    const dt = track(floorDiscTexture(style, C, A));
    const discMat = track(new THREE.MeshStandardMaterial({ map: dt, emissiveMap: dt, emissive: new THREE.Color(hexLight(C, 0.12)), emissiveIntensity: emissive, roughness: 0.36, metalness: metal }));
    if (!hideDisc) {
      const disc = new THREE.Mesh(G_DISC(radius, 72), discMat); disc.rotation.x = -Math.PI / 2; disc.position.y = 0.002; disc.receiveShadow = true; G.add(disc);
      const rim = new THREE.Mesh(G_RING(radius, radius + 0.12, 72), addMat(C, { opacity: 0.9 })); rim.rotation.x = -Math.PI / 2; rim.position.y = 0.006; G.add(rim);
      const rim2 = new THREE.Mesh(G_RING(radius + 0.16, radius + 0.24, 72), addMat(A, { opacity: 0.6 })); rim2.rotation.x = -Math.PI / 2; rim2.position.y = 0.005; G.add(rim2);
    }
    const gt = track(groundTexture(ground, C, A)); gt.wrapS = gt.wrapT = THREE.RepeatWrapping; gt.repeat.set(groundTile, groundTile);
    const gm = track(new THREE.MeshBasicMaterial({ map: gt, color: groundBright }));
    const gp = new THREE.Mesh(track(new THREE.PlaneGeometry(80, 80)), gm); gp.rotation.x = -Math.PI / 2; gp.position.y = -0.04; G.add(gp);
    if (scroll) updaters.push((dt2, ctx) => { gt.offset.y = (ctx.et * scroll * 0.15) % 1; });
    // mặt sàn nhận bóng đổ (trong suốt)
    const shadow = new THREE.Mesh(G_PLANE(8.6, 6.8), track(new THREE.ShadowMaterial({ opacity: 0.34 }))); shadow.rotation.x = -Math.PI / 2; shadow.position.set(0, 0.012, -0.3); shadow.receiveShadow = true; G.add(shadow);
    return { discMat };
  }
  function starsField(o = {}) {
    const { count = 160, color = '#ffffff', size = 0.12, area = [-14, 14, 2.5, 15, -17, -9], twinkle = true, z2 } = o;
    const pos = new Float32Array(count * 3); const n = z2 ? count * 2 : count;
    const p2 = new Float32Array(n * 3);
    for (let i = 0; i < count; i++) { p2[i * 3] = rnd(area[0], area[1]); p2[i * 3 + 1] = rnd(area[2], area[3]); p2[i * 3 + 2] = rnd(area[4], area[5]); }
    if (z2) for (let i = 0; i < count; i++) { p2[(count + i) * 3] = rnd(-12, 12); p2[(count + i) * 3 + 1] = rnd(2.5, 12); p2[(count + i) * 3 + 2] = rnd(9, 16); }
    const g = track(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(p2, 3));
    const m = track(new THREE.PointsMaterial({ map: spriteTex('glow'), color, size, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false, fog: false }));
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; G.add(pts);
    if (twinkle) updaters.push((dt, ctx) => { m.opacity = 0.55 + 0.35 * Math.sin(ctx.et * 1.7); });
    return pts;
  }

  // ══════════════════════ ĐẠO CỤ 3D ══════════════════════
  // hàng cột
  function columns(list, o = {}) {
    const { color = '#e8c87a', accent = '#ffd77a', hbase = 4.2, glowC = '#ffe9a8', r = 0.2 } = o;
    for (const [x, z, hh = hbase] of list) {
      box(r * 3.2, 0.26, r * 3.2, hexDark(color, 0.35), x, 0.13, z);
      cyl(r * 0.82, r, hh, color, x, 0.26 + hh / 2, z, { r: 0.42, m: 0.45 });
      box(r * 3.1, 0.22, r * 3.1, accent, x, 0.26 + hh + 0.11, z, { e: accent, ei: 0.35 });
      box(r * 2.7, 0.14, r * 2.7, color, x, 0.46, z);
      if (glowC) { glow(glowC, 1.3, x, 0.26 + hh + 0.25, z, 0.5); }
    }
  }
  // vòm (cổng hoa / vòm vàng / vòm cầu vồng…)
  function arch(x, z, w, ySpring, o = {}) {
    const { color = '#e8c87a', accent = '#ffd77a', r = 0.14, flowers = null, glowC = null, tubeGlow = true, legs = true, baseY = 0 } = o;
    if (legs) {
      for (const s of [-1, 1]) {
        box(r * 4, 0.3, r * 4, hexDark(color, 0.3), x + s * w / 2, baseY + 0.15, z);
        cyl(r, r * 1.15, ySpring - baseY, color, x + s * w / 2, baseY + (ySpring - baseY) / 2, z, { r: 0.45, m: 0.4 });
        box(r * 3.6, 0.2, r * 3.6, accent, x + s * w / 2, ySpring + 0.02, z);
      }
    }
    const arcT = torus(w / 2, r, tubeGlow ? accent : color, x, ySpring + 0.1, z, { arc: Math.PI, e: accent, ei: 0.4 });
    if (flowers) {
      const n = 16;
      for (let i = 0; i <= n; i++) {
        const a = Math.PI * i / n, fx = x + Math.cos(a) * w / 2, fy = ySpring + 0.1 + Math.sin(a) * w / 2;
        sph(rnd(0.16, 0.3), pick(flowers), fx + rnd(-0.1, 0.1), fy + rnd(-0.06, 0.12), z + rnd(-0.14, 0.14), { r: 0.75, flat: true, e: pick(flowers), ei: 0.18 });
      }
      if (glowC) { for (let i = 0; i <= 6; i++) { const a = Math.PI * i / 6; glow(glowC, 0.9, x + Math.cos(a) * w / 2, ySpring + 0.1 + Math.sin(a) * w / 2, z + 0.1, 0.4); } }
    }
    return arcT;
  }
  // cổng torii
  function torii(x, z, w, hh, color = '#c73a2a', accent = '#2b1a14') {
    for (const s of [-1, 1]) { cyl(0.14, 0.17, hh, color, x + s * w / 2, hh / 2, z, { r: 0.6 }); cyl(0.26, 0.28, 0.22, accent, x + s * w / 2, 0.11, z); }
    box(w + 1.1, 0.2, 0.34, color, x, hh + 0.02, z); box(w + 0.5, 0.16, 0.26, accent, x, hh + 0.2, z);
    box(w + 0.2, 0.15, 0.22, color, x, hh - 0.55, z);
    glow('#ffb37a', 1.6, x, hh + 0.3, z, 0.35);
  }
  // cây thông (có đèn)
  function pines(list, o = {}) {
    const { leaf = '#1c5a3c', leaf2 = '#143f2b', trunk = '#3a2618', lights = null, snowCap = false, glowC = null } = o;
    for (const [x, z, hh = 3] of list) {
      cyl(hh * 0.045, hh * 0.06, hh * 0.32, trunk, x, hh * 0.16, z, { r: 0.9 });
      const tiers = 3;
      for (let t = 0; t < tiers; t++) {
        const rr = hh * (0.36 - t * 0.075), y = hh * (0.32 + t * 0.22), ch = hh * 0.36;
        cone(rr, ch, t === 0 ? leaf2 : leaf, x, y + ch * 0.25, z, { r: 0.85, flat: true, seg: 9, e: leaf, ei: 0.08 });
        if (snowCap) cone(rr * 0.55, ch * 0.34, '#ffffff', x, y + ch * 0.66, z, { r: 0.8, flat: true, seg: 9, basic: true, op: 0.96 });
      }
      if (lights) {
        for (let i = 0; i < 10; i++) {
          const a = rnd(TAU), yy = rnd(0.35, 0.95) * hh, rr = hh * 0.3 * (1 - (yy / hh - 0.3) * 0.75);
          glow(pick(lights), rnd(0.32, 0.5), x + Math.cos(a) * rr, yy, z + Math.sin(a) * rr, 0.9);
        }
      }
      if (glowC) glow(glowC, hh * 0.9, x, hh * 0.5, z, 0.16);
    }
  }
  // cây tán tròn (đồi, rừng, hoa anh đào…)
  function roundTrees(list, o = {}) {
    const { trunk = '#3b2a20', canopy = ['#3f8f4f', '#2f7a42', '#57a45e'], hhBase = 3, e = 0.1, flat = true } = o;
    for (const [x, z, hh = hhBase] of list) {
      cyl(hh * 0.06, hh * 0.09, hh * 0.5, trunk, x, hh * 0.25, z, { r: 0.9 });
      const n = 5;
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU + rnd(0, 1), rr = hh * rnd(0.13, 0.3);
        sph(rr * 1.25, pick(canopy), x + Math.cos(a) * hh * 0.18, hh * rnd(0.52, 0.92), z + Math.sin(a) * hh * 0.16, { r: 0.85, flat, seg: 8, e: pick(canopy), ei: e });
      }
      sph(hh * 0.3, pick(canopy), x, hh * 0.95, z, { r: 0.85, flat, e: pick(canopy), ei: e });
    }
  }
  function sakuraTree(x, z, hh, o = {}) {
    const { trunk = '#3a2118', canopy = ['#ff6aa8', '#ff85bb', '#f05a98', '#ffa3cf'] } = o;
    cyl(hh * 0.06, hh * 0.1, hh * 0.55, trunk, x, hh * 0.275, z, { r: 0.9, rz: rnd(-0.06, 0.06) });
    for (let i = 0; i < 7; i++) {
      const a = rnd(TAU), rr = hh * rnd(0.13, 0.27), cc = pick(canopy);
      sph(rr * 1.3, cc, x + Math.cos(a) * hh * 0.24, hh * rnd(0.55, 1.0), z + Math.sin(a) * hh * 0.2, { r: 0.9, flat: true, e: cc, ei: 0.1 });
    }
    // cành vươn vào trong
    for (const s of [-1, 1]) {
      const c = new THREE.Mesh(G_CYL(0.04, 0.07, hh * 0.6, 6), std(trunk, { r: 0.9 })); c.position.set(x - s * hh * 0.22, hh * 0.82, z + 0.1); c.rotation.z = s * 0.95; c.rotation.x = 0.3; addEl(c);
      sph(hh * 0.13, pick(canopy), x - s * hh * 0.5, hh * 0.98, z + 0.42, { r: 0.9, flat: true, e: pick(canopy), ei: 0.1 });
    }
    glow('#ffb7d6', hh * 0.7, x, hh * 0.78, z, 0.1);
  }
  function bareTree(x, z, hh, color = '#241a22') {
    cyl(hh * 0.035, hh * 0.07, hh * 0.62, color, x, hh * 0.31, z, { r: 0.95 });
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * TAU + rnd(0, 0.6), len = hh * rnd(0.35, 0.55);
      const b = new THREE.Mesh(G_CYL(0.015, hh * 0.03, len, 6), std(color, { r: 0.95 }));
      b.position.set(x + Math.cos(a) * len * 0.32, hh * rnd(0.58, 0.76), z + Math.sin(a) * len * 0.25); b.rotation.z = Math.cos(a) * 0.85; b.rotation.x = -Math.sin(a) * 0.85; addEl(b);
      const c = new THREE.Mesh(G_CYL(0.01, 0.02, len * 0.6, 6), std(color, { r: 0.95 }));
      c.position.set(b.position.x + Math.cos(a) * len * 0.36, b.position.y + len * 0.22, b.position.z + Math.sin(a) * len * 0.28); c.rotation.z = Math.cos(a) * 1.15; c.rotation.x = -Math.sin(a) * 1.15; addEl(c);
    }
  }
  // đèn lồng 3D
  function lantern3D(x, y, z, o = {}) {
    const { color = C, accent = '#ffd77a', size = 0.26, rise = false, speed = 0.22, sway = 0.25, string = false, topY = 7, opacity = 1 } = o;
    const grp = new THREE.Group(); grp.position.set(x, y, z);
    const body = new THREE.Mesh(G_SPH(1, 14, 10), std(color, { e: color, ei: 1.1, r: 0.5, op: opacity < 1 ? opacity : undefined, transparent: opacity < 1 })); body.scale.set(size * 0.85, size, size * 0.85); grp.add(body);
    const capT = new THREE.Mesh(G_CYL(size * 0.42, size * 0.42, size * 0.16, 12), std(accent, { m: 0.6, r: 0.3, e: accent, ei: 0.3 })); capT.position.y = size * 0.94; grp.add(capT);
    const capB = capT.clone(); capB.position.y = -size * 0.94; grp.add(capB);
    const tassel = new THREE.Mesh(G_CYL(0.012, 0.02, size * 0.9, 6), std(accent, { r: 0.6, m: 0.4 })); tassel.position.y = -size * 1.5; grp.add(tassel);
    const gl = new THREE.Sprite(glowMat(color, 0.65)); gl.scale.set(size * 6.5, size * 6.5, 1); grp.add(gl);
    if (string && !rise) { const st = new THREE.Mesh(G_CYL(0.008, 0.008, Math.max(0.1, topY - (y + size)), 4), std('#1a1420', { r: 0.9 })); st.position.y = (topY - y) / 2 - size * 0.4; grp.add(st); }
    addEl(grp);
    if (rise) {
      const ph = rnd(TAU), sw = rnd(0.6, 1.2) * sway, sp = speed * rnd(0.7, 1.4);
      updaters.push((dt, ctx) => {
        grp.position.y += sp * dt;
        grp.position.x = x + Math.sin(ctx.et * 0.7 + ph) * sw;
        grp.position.z = z + Math.cos(ctx.et * 0.5 + ph) * 0.2;
        if (grp.position.y > topY) grp.position.y = size * 1.6;
      });
    } else if (!string) {
      const ph = rnd(TAU), sp = rnd(0.4, 0.9);
      updaters.push((dt, ctx) => { grp.rotation.z = Math.sin(ctx.et * sp + ph) * 0.12; grp.rotation.x = Math.cos(ctx.et * sp * 0.7 + ph) * 0.08; });
    }
    return grp;
  }
  // dây đèn nhiều bóng (võng nhẹ)
  function stringLights(x0, x1, y, z, o = {}) {
    const { sag = 0.5, count = 12, colors = ['#ffd77a', '#ff9ec7', '#9ff1ff'], size = 0.5, twinkle = true } = o;
    const bulbs = [];
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1), x = x0 + (x1 - x0) * t, yy = y - Math.sin(Math.PI * t) * sag, c = colors[i % colors.length];
      const { s, m } = glowDyn(c, size, x, yy, z, 0.95); bulbs.push({ m, ph: rnd(TAU) });
    }
    if (twinkle) updaters.push((dt, ctx) => { for (const b of bulbs) b.m.opacity = 0.55 + 0.45 * Math.sin(ctx.et * 2.4 + b.ph); });
  }
  // đèn chùm pha lê
  function chandelier(x, y, z, o = {}) {
    const { color = '#ffd77a', crystal = '#ffffff', scale = 1 } = o;
    const grp = new THREE.Group(); grp.position.set(x, y, z); addEl(grp);
    const stem = new THREE.Mesh(G_CYL(0.035, 0.035, 7 - y, 8), std(color, { m: 0.7, r: 0.25 })); stem.position.y = (7 - y) / 2; grp.add(stem);
    for (const [rr, yy, n] of [[0.95, 0, 16], [0.62, -0.42, 12], [0.32, -0.78, 8]]) {
      const ring = new THREE.Mesh(G_TORUS(rr * scale, 0.045 * scale, 8, 32), std(color, { m: 0.8, r: 0.2, e: color, ei: 0.4 })); ring.rotation.x = Math.PI / 2; ring.position.y = yy * scale; grp.add(ring);
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU, cx = Math.cos(a) * rr * scale, cz = Math.sin(a) * rr * scale;
        const cr = new THREE.Mesh(G_OCT(0.085 * scale), std(crystal, { m: 0.1, r: 0.05, e: crystal, ei: 0.7, op: 0.9 })); cr.position.set(cx, yy * scale - 0.16 * scale, cz); cr.scale.y = 1.9; grp.add(cr);
        const gs = new THREE.Sprite(glowMat(color, 0.55)); gs.position.set(cx, yy * scale + 0.04, cz); gs.scale.set(0.7 * scale, 0.7 * scale, 1); grp.add(gs);
      }
    }
    const g0 = new THREE.Sprite(glowMat(color, 0.7)); g0.position.y = -0.3 * scale; g0.scale.set(3.2 * scale, 3.2 * scale, 1); grp.add(g0);
    updaters.push((dt, ctx) => { grp.rotation.y = ctx.et * 0.35; });
  }
  // trống hội
  function drum(x, z, s = 1) {
    cyl(0.62 * s, 0.62 * s, 0.78 * s, '#c0392b', x, 0.78 * s, z, { r: 0.5, m: 0.2, e: '#7a1a10', ei: 0.25 });
    cyl(0.66 * s, 0.66 * s, 0.09 * s, '#ffd77a', x, 1.18 * s, z, { m: 0.75, r: 0.3, e: '#ffd77a', ei: 0.3 });
    cyl(0.66 * s, 0.66 * s, 0.09 * s, '#ffd77a', x, 0.38 * s, z, { m: 0.75, r: 0.3, e: '#ffd77a', ei: 0.3 });
    for (const [dx, dz] of [[-0.45, -0.2], [0.45, -0.2], [0, 0.45]]) cyl(0.045 * s, 0.055 * s, 0.5 * s, '#6b1f14', x + dx * s, 0.25 * s, z + dz * s, { r: 0.7 });
    glow('#ffb37a', 1.3 * s, x, 1.25 * s, z, 0.35);
  }
  // đuốc lửa
  function torch(x, z, o = {}) {
    const { color = '#ff8a2a', hh = 2.2, scale = 1 } = o;
    cyl(0.05 * scale, 0.08 * scale, hh, '#3b2a20', x, hh / 2, z, { r: 0.9 });
    cyl(0.2 * scale, 0.1 * scale, 0.2 * scale, '#2a1a14', x, hh + 0.08, z, { m: 0.5, r: 0.4 });
    const f1 = glowDyn('#ffd166', 1.4 * scale, x, hh + 0.4, z, 0.9), f2 = glowDyn(color, 2.4 * scale, x, hh + 0.45, z, 0.6);
    updaters.push((dt, ctx) => {
      const fl = 0.75 + 0.25 * Math.sin(ctx.et * 11 + x * 3) + 0.18 * ctx.pulse;
      f1.s.scale.setScalar(1.2 * scale * fl); f2.s.scale.setScalar(2.2 * scale * fl); f1.m.opacity = 0.7 * fl; f2.m.opacity = 0.5 * fl;
      f1.s.position.y = hh + 0.38 + Math.sin(ctx.et * 7 + x) * 0.05;
    });
  }
  // lều cắm trại
  function tent(x, z, o = {}) {
    const { color = '#ffb86b', accent = '#7a4a2a' } = o;
    cone(1.05, 1.4, color, x, 0.7, z, { r: 0.85, flat: true, seg: 4, ry: Math.PI / 4, e: color, ei: 0.18 });
    cone(1.02, 1.36, accent, x, 0.69, z - 0.02, { r: 0.85, flat: true, seg: 4, ry: Math.PI / 4, op: 0.0, basic: true });
    // cửa lều tối
    const door = new THREE.Mesh(G_PLANE(0.55, 0.8), track(new THREE.MeshBasicMaterial({ color: '#2a1a14', transparent: true, opacity: 0.85 })));
    door.position.set(x + 0.02, 0.42, z + 0.5); door.rotation.x = -0.42; addEl(door);
    glow('#ffcf8a', 2.2, x, 0.8, z, 0.3);
  }
  // khinh khí cầu
  function hotAirBalloon(x, y, z, color = '#ff8fb3', accent = '#ffe6a8', s = 1) {
    const grp = new THREE.Group(); grp.position.set(x, y, z); addEl(grp);
    const env = new THREE.Mesh(G_SPH(1, 18, 14), std(color, { e: color, ei: 0.35, r: 0.5, flat: true })); env.scale.set(0.75 * s, 0.9 * s, 0.75 * s); grp.add(env);
    for (const yy of [-0.35, 0, 0.35]) { const band = new THREE.Mesh(G_TORUS(0.74 * s * Math.cos(yy * 1.2), 0.035 * s, 6, 24), std(accent, { e: accent, ei: 0.5, r: 0.4 })); band.rotation.x = Math.PI / 2; band.position.y = yy * s; grp.add(band); }
    const basket = new THREE.Mesh(G_BOX(0.3 * s, 0.26 * s, 0.3 * s), std('#6b4423', { r: 0.8 })); basket.position.y = -1.28 * s; grp.add(basket);
    for (const [dx, dz] of [[-0.14, -0.14], [0.14, -0.14], [-0.14, 0.14], [0.14, 0.14]]) { const rope = new THREE.Mesh(G_CYL(0.01, 0.01, 0.45 * s, 4), std('#2a1a14', { r: 0.9 })); rope.position.set(dx * s, -1.0 * s, dz * s); grp.add(rope); }
    const gs = new THREE.Sprite(glowMat(color, 0.35)); gs.scale.set(3.4 * s, 3.4 * s, 1); grp.add(gs);
    const ph = rnd(TAU);
    updaters.push((dt, ctx) => { grp.position.y = y + Math.sin(ctx.et * 0.6 + ph) * 0.25; grp.position.x = x + Math.sin(ctx.et * 0.18 + ph) * 0.35; });
    return grp;
  }
  // khí cầu máy bay (taumay)
  function airship(x, y, z, color = '#ffe2a3', accent = '#54d9fc') {
    const grp = new THREE.Group(); grp.position.set(x, y, z); addEl(grp);
    const env = new THREE.Mesh(G_SPH(1, 18, 12), std(color, { e: color, ei: 0.22, r: 0.55, flat: true })); env.scale.set(2.1, 0.72, 0.72); grp.add(env);
    for (const zx of [-0.5, 0, 0.5]) { const stripe = new THREE.Mesh(G_TORUS(0.73, 0.05, 6, 26), std(accent, { e: accent, ei: 0.4, r: 0.4 })); stripe.rotation.y = Math.PI / 2; stripe.position.x = zx; stripe.scale.set(1, 1, 1); grp.add(stripe); }
    for (const [dy, rz] of [[0.65, 0], [-0.65, 0], [0, 0]]) { const fin = new THREE.Mesh(G_BOX(0.9, 0.08, 0.9), std(accent, { e: accent, ei: 0.3, r: 0.5 })); fin.position.set(-1.9, dy * 0.7, 0); fin.rotation.x = rz || (dy > 0 ? 0.5 : dy < 0 ? -0.5 : 1.57); grp.add(fin); }
    const gond = new THREE.Mesh(G_BOX(1.0, 0.42, 0.5), std('#7a4a2a', { r: 0.7 })); gond.position.y = -0.95; grp.add(gond);
    for (const x2 of [-0.35, 0.35]) { const rope = new THREE.Mesh(G_CYL(0.015, 0.015, 0.45, 4), std('#2a1a14')); rope.position.set(x2, -0.68, 0); grp.add(rope); }
    for (const x2 of [-0.32, -0.06, 0.2]) { const win = new THREE.Mesh(G_BOX(0.16, 0.14, 0.02), bas('#ffe9a8')); win.position.set(x2, -0.92, 0.26); grp.add(win); }
    const prop = new THREE.Mesh(G_BOX(0.05, 0.7, 0.05), std('#2a1a14', { r: 0.5 })); prop.position.set(-2.1, -0.9, 0); grp.add(prop);
    const gs = new THREE.Sprite(glowMat(accent, 0.35)); gs.scale.set(6, 3.5, 1); gs.position.y = 0.1; grp.add(gs);
    glow('#fff0c0', 0.8, 0.9, -0.95, 0.3, 0.9, grp); glow('#fff0c0', 0.8, -0.9, -0.95, 0.3, 0.9, grp);
    const ph = rnd(TAU);
    updaters.push((dt, ctx) => { grp.position.y = y + Math.sin(ctx.et * 0.55 + ph) * 0.22; grp.position.x = x + Math.sin(ctx.et * 0.16 + ph) * 0.5; prop.rotation.x = ctx.et * 16; grp.rotation.z = Math.sin(ctx.et * 0.5 + ph) * 0.04; });
    return grp;
  }
  // chùm bóng bay
  function balloonCluster(x, z, colors = ['#ff8fb3', '#ffd77a', '#9ff1ff', '#c9a7ff'], n = 6) {
    for (let i = 0; i < n; i++) {
      const bx = x + rnd(-0.7, 0.7), by = rnd(3.1, 4.7), bz = z + rnd(-0.5, 0.5), c = colors[i % colors.length];
      const grp = new THREE.Group(); grp.position.set(bx, by, bz); addEl(grp);
      const b = new THREE.Mesh(G_SPH(0.26, 14, 12), std(c, { e: c, ei: 0.35, r: 0.25, m: 0.1 })); b.scale.set(1, 1.25, 1); grp.add(b);
      const knot = new THREE.Mesh(G_CONE(0.07, 0.12, 8), std(c, { r: 0.4 })); knot.position.y = -0.36; grp.add(knot);
      const st = new THREE.Mesh(G_CYL(0.008, 0.008, by - 1.7, 4), std('#e8e2f0', { r: 0.8, op: 0.7 })); st.position.set(bx, (by + 1.7) / 2, bz); addEl(st);
      const ph = rnd(TAU), sp = rnd(0.5, 1.0);
      updaters.push((dt, ctx) => { grp.position.y = by + Math.sin(ctx.et * sp + ph) * 0.16; grp.rotation.z = Math.sin(ctx.et * sp * 0.8 + ph) * 0.12; });
      glow(c, 1.1, bx, by, bz, 0.3);
    }
  }
  // hộp quà
  function giftBox(x, z, s = 0.5, color = '#ff5d8f', accent = '#ffe27a') {
    box(s * 1.7, s * 1.4, s * 1.7, color, x, s * 0.7, z, { r: 0.5, m: 0.15, e: color, ei: 0.15, ry: rnd(-0.5, 0.5) });
    box(s * 1.78, s * 0.22, s * 1.78, accent, x, s * 0.82, z, { r: 0.4, m: 0.4, e: accent, ei: 0.3, ry: 0 });
    box(s * 0.24, s * 1.46, s * 1.8, accent, x, s * 0.72, z, { r: 0.4, m: 0.4, e: accent, ei: 0.3 });
    sph(s * 0.26, accent, x, s * 1.5, z, { r: 0.4, e: accent, ei: 0.3 });
    sph(s * 0.26, accent, x - s * 0.28, s * 1.5, z, { r: 0.4, e: accent, ei: 0.3 });
    sph(s * 0.26, accent, x + s * 0.28, s * 1.5, z, { r: 0.4, e: accent, ei: 0.3 });
  }
  // bánh sinh nhật 2 tầng
  function birthdayCake(x, z, s = 1) {
    cyl(1.15 * s, 1.15 * s, 0.08 * s, '#ffe9c9', x, 0.04 * s, z, { r: 0.5 });
    cyl(1.0 * s, 1.0 * s, 0.5 * s, '#ff9fc2', x, 0.33 * s, z, { r: 0.55, m: 0.05, e: '#ff6b9d', ei: 0.15 });
    cyl(0.72 * s, 0.72 * s, 0.42 * s, '#fff3e2', x, 0.8 * s, z, { r: 0.55, m: 0.05, e: '#ffe2b8', ei: 0.12 });
    for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; sph(0.09 * s, '#ff5d8f', x + Math.cos(a) * 1.0 * s, 0.6 * s, z + Math.sin(a) * 1.0 * s, { e: '#ff5d8f', ei: 0.3 }); }
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; sph(0.08 * s, '#ffd77a', x + Math.cos(a) * 0.72 * s, 1.03 * s, z + Math.sin(a) * 0.72 * s, { e: '#ffd77a', ei: 0.4 }); }
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * TAU, cx = x + Math.cos(a) * 0.42 * s, cz = z + Math.sin(a) * 0.42 * s, ch = 0.36 * s;
      cyl(0.035 * s, 0.035 * s, ch, '#fff7ea', cx, 1.02 * s + ch / 2, cz, { r: 0.6 });
      cyl(0.012 * s, 0.012 * s, 0.07 * s, '#3a2a20', cx, 1.02 * s + ch + 0.03 * s, cz);
      const { s: fs, m: fm } = glowDyn('#ffd166', 0.5 * s, cx, 1.02 * s + ch + 0.13 * s, cz, 0.95); glowDyn('#ff8a2a', 0.9 * s, cx, 1.02 * s + ch + 0.13 * s, cz, 0.5);
      const ph = rnd(TAU); updaters.push((dt, ctx) => { const fl = 0.85 + 0.25 * Math.sin(ctx.et * 10 + ph) + 0.15 * ctx.pulse; fs.scale.setScalar(0.5 * s * fl); fm.opacity = 0.7 * fl; });
    }
    glow('#ffd77a', 3.2 * s, x, 1.3 * s, z, 0.4);
  }
  // dây cờ tam giác
  function bunting(y, z, colors = ['#ff5d8f', '#ffd166', '#5ee0ff', '#a67cff', '#6fe39a']) {
    const n = 16;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), x = -3.6 + 7.2 * t, yy = y - Math.sin(Math.PI * t) * 0.55;
      const shape = new THREE.Shape(); shape.moveTo(-0.16, 0); shape.lineTo(0.16, 0); shape.lineTo(0, -0.42); shape.closePath();
      const flag = new THREE.Mesh(track(new THREE.ShapeGeometry(shape)), std(colors[i % colors.length], { e: colors[i % colors.length], ei: 0.35, r: 0.6, side: THREE.DoubleSide }));
      flag.position.set(x, yy, z); flag.rotation.z = (t - 0.5) * 0.5; addEl(flag);
    }
  }
  // tháp đồng hồ
  function clockTower(x, z, o = {}) {
    const { color = '#6a5a8a', accent = '#ffb659' } = o;
    const grp = new THREE.Group(); grp.position.set(x, 0, z); addEl(grp);
    const tw = new THREE.Mesh(G_BOX(1.9, 7.2, 1.9), std(hexMix(color, '#2a2040', 0.35), { r: 0.8, m: 0.1 })); tw.position.y = 3.6; grp.add(tw);
    const band = new THREE.Mesh(G_BOX(2.06, 0.28, 2.06), std(color, { r: 0.7 })); band.position.y = 6.9; grp.add(band);
    const roof = new THREE.Mesh(G_CONE(1.55, 2.4, 4), std(hexMix(color, '#1a1228', 0.5), { r: 0.7, flat: true })); roof.position.y = 8.2; roof.rotation.y = Math.PI / 4; grp.add(roof);
    const tip = new THREE.Mesh(G_CYL(0.03, 0.03, 0.9, 6), std(accent, { m: 0.7, r: 0.3, e: accent, ei: 0.5 })); tip.position.y = 9.6; grp.add(tip);
    const face = new THREE.Mesh(G_CYL(0.78, 0.78, 0.1, 28), std('#fff3da', { r: 0.5, e: '#ffe9c2', ei: 0.45 })); face.rotation.x = Math.PI / 2; face.position.set(0, 5.4, 0.98); grp.add(face);
    const rim = new THREE.Mesh(G_TORUS(0.8, 0.07, 8, 30), std(accent, { m: 0.7, r: 0.3, e: accent, ei: 0.6 })); rim.position.set(0, 5.4, 1.02); grp.add(rim);
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; const tick = new THREE.Mesh(G_BOX(0.045, 0.13, 0.03), bas('#3a2a20')); tick.position.set(Math.sin(a) * 0.64, 5.4 + Math.cos(a) * 0.64, 1.04); tick.rotation.z = -a; grp.add(tick); }
    const hHour = new THREE.Group(); hHour.position.set(0, 5.4, 1.06); grp.add(hHour);
    const hMin = new THREE.Group(); hMin.position.set(0, 5.4, 1.09); grp.add(hMin);
    const mkHand = (len, w, c, grp2) => { const m = new THREE.Mesh(G_BOX(w, len, 0.03), bas(c)); m.position.y = len / 2 - 0.05; grp2.add(m); };
    mkHand(0.42, 0.07, '#2a2040', hHour); mkHand(0.62, 0.045, '#2a2040', hMin);
    const secG = new THREE.Group(); secG.position.set(0, 5.4, 1.12); grp.add(secG); mkHand(0.68, 0.022, accent, secG);
    for (const [wx, wy] of [[-0.5, 2.6], [0.5, 2.6], [-0.5, 4.2], [0.5, 4.2]]) { const w = new THREE.Mesh(G_BOX(0.28, 0.62, 0.05), std('#2a2040', { e: accent, ei: 0.55, r: 0.5 })); w.position.set(wx, wy, 0.98); grp.add(w); }
    const gs = new THREE.Sprite(glowMat(accent, 0.45)); gs.position.set(0, 5.4, 1.2); gs.scale.set(3.4, 3.4, 1); grp.add(gs);
    updaters.push(() => { const d = new Date(); const sec = d.getSeconds() + d.getMilliseconds() / 1000, mn = d.getMinutes() + sec / 60, hr = (d.getHours() % 12) + mn / 60; hHour.rotation.z = -hr / 12 * TAU; hMin.rotation.z = -mn / 60 * TAU; secG.rotation.z = -sec / 60 * TAU; });
    return grp;
  }
  // máy arcade
  function arcade(x, z, color = '#2fe4ff', accent = '#ff3d9a', ry = 0) {
    const grp = new THREE.Group(); grp.position.set(x, 0, z); grp.rotation.y = ry; addEl(grp);
    const body = new THREE.Mesh(G_BOX(0.95, 1.85, 0.8), std('#1a1436', { r: 0.45, m: 0.35, e: color, ei: 0.12 })); body.position.y = 0.93; grp.add(body);
    const scrTex = track(tex(64, 48, (g, W, H) => { g.fillStyle = '#0a0618'; g.fillRect(0, 0, W, H); for (let yy = 0; yy < 6; yy++) for (let xx = 0; xx < 8; xx++) if (Math.random() < 0.45) { g.fillStyle = pick([color, accent, '#ffe27a', '#ffffff']); g.fillRect(xx * 8 + 1, yy * 8 + 1, 6, 6); } }));
    const screen = new THREE.Mesh(G_PLANE(0.68, 0.5), bas('#ffffff', { map: scrTex, tm: true })); screen.position.set(0, 1.28, 0.41); grp.add(screen);
    const marquee = new THREE.Mesh(G_BOX(0.95, 0.24, 0.12), std(accent, { e: accent, ei: 0.9, r: 0.4 })); marquee.position.set(0, 1.72, 0.38); grp.add(marquee);
    const deck = new THREE.Mesh(G_BOX(0.95, 0.12, 0.36), std('#2a2050', { r: 0.5, m: 0.3 })); deck.position.set(0, 0.96, 0.52); grp.add(deck);
    const stick = new THREE.Mesh(G_CYL(0.025, 0.03, 0.22, 6), std('#d8d8e8', { m: 0.6, r: 0.3 })); stick.position.set(-0.26, 1.1, 0.52); grp.add(stick);
    const ball = new THREE.Mesh(G_SPH(0.075, 10, 8), std(accent, { e: accent, ei: 0.9, r: 0.3 })); ball.position.set(-0.26, 1.24, 0.52); grp.add(ball);
    for (const bx of [0.08, 0.26]) { const btn = new THREE.Mesh(G_CYL(0.05, 0.05, 0.04, 10), std(pick([color, accent, '#ffe27a']), { e: color, ei: 0.6, r: 0.3 })); btn.position.set(bx, 1.03, 0.52); grp.add(btn); }
    const stripL = new THREE.Mesh(G_BOX(0.04, 1.5, 0.04), bas(color)); stripL.position.set(-0.48, 0.95, 0.42); grp.add(stripL);
    const stripR = stripL.clone(); stripR.material = bas(accent); stripR.position.x = 0.48; grp.add(stripR);
    const gs = new THREE.Sprite(glowMat(color, 0.45)); gs.position.set(0, 1.2, 0.6); gs.scale.set(2.4, 2.4, 1); grp.add(gs);
    return grp;
  }
  // loa
  function speaker(x, z, hh = 2.2, accent = A, color = '#1a1428') {
    const grp = new THREE.Group(); grp.position.set(x, 0, z); addEl(grp);
    const cab = new THREE.Mesh(G_BOX(0.75, hh, 0.62), std(color, { r: 0.6, m: 0.3, e: accent, ei: 0.08 })); cab.position.y = hh / 2; grp.add(cab);
    for (const [yy, rr] of [[hh * 0.3, 0.24], [hh * 0.72, 0.17]]) {
      const c = new THREE.Mesh(G_CYL(rr, rr, 0.06, 18), std('#0c0a16', { r: 0.4, m: 0.5 })); c.rotation.x = Math.PI / 2; c.position.set(0, yy, 0.32); grp.add(c);
      const ring = new THREE.Mesh(G_TORUS(rr, 0.03, 6, 20), std(accent, { e: accent, ei: 0.8, r: 0.4 })); ring.position.set(0, yy, 0.35); grp.add(ring);
    }
    glow(accent, hh * 0.7, x, hh * 0.5, z + 0.4, 0.22);
  }
  // cột equalizer nhảy theo nhạc
  function equalizer(o = {}) {
    const { count = 18, x0 = -3.4, x1 = 3.4, z = -4.2, colors = [C, A, '#ffe27a'], baseY = 0.2, maxH = 1.9 } = o;
    const bars = [];
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1), x = x0 + (x1 - x0) * t, c = colors[i % colors.length];
      const m = std(c, { e: c, ei: 0.9, r: 0.4, m: 0.1 });
      const bar = new THREE.Mesh(G_BOX(0.24, 1, 0.24), m); bar.position.set(x, baseY, z); addEl(bar);
      bars.push({ bar, ph: rnd(TAU), sp: rnd(2.2, 4.2), h0: rnd(0.25, 0.7) });
    }
    updaters.push((dt, ctx) => {
      for (const b of bars) {
        const hh = (b.h0 + 0.45 * Math.abs(Math.sin(ctx.et * b.sp * 0.6 + b.ph)) + 0.5 * ctx.pulse * Math.abs(Math.sin(b.ph * 3 + ctx.et * b.sp))) * maxH;
        b.bar.scale.y = Math.max(0.05, hh); b.bar.position.y = baseY + hh / 2;
      }
    });
  }
  // đĩa than + ban nhạc disco
  function vinyl(x, y, z, r = 1.1) {
    const grp = new THREE.Group(); grp.position.set(x, y, z); addEl(grp);
    const disc = new THREE.Mesh(G_CYL(r, r, 0.07, 40), std('#15121e', { r: 0.3, m: 0.5, e: '#000000' })); disc.rotation.x = Math.PI / 2; grp.add(disc);
    for (const rr of [r * 0.86, r * 0.68]) { const groove = new THREE.Mesh(G_TORUS(rr, 0.02, 4, 40), std('#3a3550', { r: 0.4, m: 0.6 })); groove.position.z = 0.04; grp.add(groove); }
    const label = new THREE.Mesh(G_CYL(r * 0.34, r * 0.34, 0.08, 28), std(C, { e: C, ei: 0.55, r: 0.4 })); label.rotation.x = Math.PI / 2; label.position.z = 0.045; grp.add(label);
    const hole = new THREE.Mesh(G_CYL(r * 0.06, r * 0.06, 0.1, 12), bas('#0a0812')); hole.rotation.x = Math.PI / 2; hole.position.z = 0.055; grp.add(hole);
    updaters.push((dt, ctx) => { grp.rotation.z = ctx.et * 0.4; });
    return grp;
  }
  function discoBall(x, y, z, r = 0.72) {
    const dt = track(tex(128, 64, (g, W, H) => { g.fillStyle = '#8f98b8'; g.fillRect(0, 0, W, H); for (let yy = 0; yy < H; yy += 8) for (let xx = 0; xx < W; xx += 8) { g.fillStyle = Math.random() < 0.35 ? '#ffffff' : pick([C, A, '#dfe6ff', '#8f98b8']); g.fillRect(xx + 1, yy + 1, 6, 6); } }));
    const m = std('#ffffff', { map: dt, e: '#ffffff', ei: 0.25, m: 0.6, r: 0.2 });
    const ball = mk(G_SPH(r, 22, 16), m, x, y, z); glow('#ffffff', r * 4.4, x, y, z, 0.4);
    updaters.push((dt2, ctx) => { ball.rotation.y = ctx.et * 0.6; });
    return ball;
  }
  // cầu vồng 3D (nửa vòng xuyến nhiều màu)
  function rainbow3D(x, y, z, r = 3.2, band = 0.16) {
    const cols = ['#ff5d73', '#ffa94d', '#ffe66d', '#69e08b', '#5bc8ff', '#b48cff'];
    cols.forEach((c, i) => { torus(r - i * band, band * 0.52, c, x, y, z, { arc: Math.PI, basic: true, add: true, op: 0.85, ts: 48 }); });
  }
  // tinh thể pha lê
  function crystals(list, color = C, accent = A) {
    const rocks = [];
    for (const [x, y, z, s, tint] of list) {
      const c = tint || pick([color, accent, hexLight(color, 0.4), '#ffffff']);
      const m = std(c, { e: c, ei: 0.36, m: 0.35, r: 0.06, flat: true, op: 0.94 });
      const cr = mk(G_OCT(1), m, x, y, z, rnd(-0.25, 0.25), rnd(TAU), rnd(-0.3, 0.3), s * 0.55, s * 1.7, s * 0.55); rocks.push({ cr, y, ph: rnd(TAU), sp: rnd(0.3, 0.8) });
      glow(c, s * 1.7, x, y, z, 0.2);
    }
    updaters.push((dt, ctx) => { for (const r of rocks) { r.cr.rotation.y = ctx.et * r.sp; r.cr.position.y = r.y + Math.sin(ctx.et * 0.9 + r.ph) * 0.08; } });
  }
  // đám mây 3D
  function cloudPuff(x, y, z, s = 1, color = '#ffffff', opacity = 0.9, mat2) {
    const grp = new THREE.Group(); grp.position.set(x, y, z);
    const mat = mat2 || std(color, { r: 1, m: 0, e: color, ei: 0.25, op: opacity, flat: true });
    for (let i = 0; i < 6; i++) { const b = new THREE.Mesh(G_SPH(1, 12, 10), mat); b.position.set(rnd(-1.3, 1.3) * s, rnd(-0.2, 0.35) * s, rnd(-0.5, 0.5) * s); const rr = rnd(0.5, 0.95) * s; b.scale.set(rr * 1.25, rr * 0.8, rr); grp.add(b); }
    addEl(grp); return grp;
  }
  function cloudBank(o = {}) {
    const { y = 4.5, z = -9, count = 6, s = 1.4, color = '#ffffff', opacity = 0.85, spread = 9, drift = 0.25 } = o;
    const puffs = [];
    for (let i = 0; i < count; i++) { const g = cloudPuff(rnd(-spread, spread), y + rnd(-1.4, 1.6), z + rnd(-2.5, 2.5), s * rnd(0.7, 1.3), color, opacity); puffs.push({ g, x: g.position.x, sp: rnd(0.5, 1.2) * drift }); }
    updaters.push((dt, ctx) => { for (const p of puffs) { p.g.position.x = ((p.x + ctx.et * p.sp + spread) % (spread * 2)) - spread; } });
  }
  // hàng rào mây quanh sàn (sàn mây)
  function cloudRing(o = {}) {
    const { radius = 3.25, count = 16, y = 0.05, s = 0.55, color = '#ffffff', opacity = 0.92 } = o;
    for (let i = 0; i < count; i++) {
      const a = i / count * TAU, sa = Math.sin(a);
      if (sa > 0.25) continue;   // không đặt mây phía trước nhân vật (tránh che sàn & nhân vật)
      cloudPuff(Math.cos(a) * radius, y + rnd(0, 0.12), sa * radius * 0.85 - 0.4, s * rnd(0.75, 1.1), color, opacity);
    }
  }
  // hàng cây phía xa (3D)
  function hills(list, o = {}) {
    const { color = '#16331f', e = 0.04 } = o;
    for (const [x, y, z, rx, ry, rz] of list) sph(1, color, x, y, z, { sx: rx, sy: ry, sz: rz, r: 0.95, flat: false, e: color, ei: e });
  }
  function mountains3D(list, o = {}) {
    const { color = '#1a2340', snow = null, z = -11 } = o;
    for (const [x, hh, rw] of list) {
      cone(rw, hh, color, x, hh / 2 - 0.2, z, { seg: 5, r: 0.95, flat: true, e: color, ei: 0.05 });
      if (snow) cone(rw * 0.45, hh * 0.3, snow, x, hh * 0.86, z, { seg: 5, flat: true, basic: true, op: 0.95 });
    }
  }
  // hào quang cực quang 3D (dải cong phát sáng)
  function auroraBands(colors = ['#7dffcf', '#7db8ff', '#c78cff'], z = -12, y0 = 6.5) {
    for (let k = 0; k < 3; k++) {
      const c = colors[k % colors.length];
      const t = track(tex(64, 256, (g, W, H) => { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, hexAlpha(c, 0)); gr.addColorStop(0.2, hexAlpha(c, 0.55)); gr.addColorStop(0.55, hexAlpha(c, 0.28)); gr.addColorStop(1, hexAlpha(c, 0)); g.fillStyle = gr; g.fillRect(0, 0, W, H); }));
      const m = track(new THREE.MeshBasicMaterial({ map: t, color: c, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }));
      const mesh = new THREE.Mesh(track(new THREE.PlaneGeometry(9, 4.2, 20, 1)), m);
      mesh.position.set(0, y0 + k * 0.5, z + k * 0.6); mesh.rotation.z = 0.18 + k * 0.08; addEl(mesh);
      const ph = k * 1.7;
      updaters.push((dt, ctx) => { mesh.position.x = Math.sin(ctx.et * 0.22 + ph) * 2.6; mesh.position.y = y0 + k * 0.5 + Math.sin(ctx.et * 0.5 + ph) * 0.25; m.opacity = 0.5 + 0.3 * Math.sin(ctx.et * 0.8 + ph); });
    }
  }
  // mưa sao băng (vệt lướt chéo)
  function shootingStars(o = {}) {
    const { count = 9, colors = ['#ffffff', '#9fd8ff', '#ffe9a8'], z0 = -9, z1 = -5, speed = 11 } = o;
    const pos = new Float32Array(count * 6), drops = [];
    for (let i = 0; i < count; i++) {
      const d = { x: rnd(-6, 6), y: rnd(3, 10), z: rnd(z0, z1), v: speed * rnd(0.7, 1.3), on: false, wait: rnd(0.2, 3.2), len: rnd(0.8, 1.8), dx: -0.55 };
      drops.push(d);
    }
    const g = track(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = track(new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, vertexColors: true, toneMapped: false, fog: false }));
    const col = new Float32Array(count * 6); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const lines = new THREE.LineSegments(g, m); lines.frustumCulled = false; G.add(lines);
    const cols = colors.map(c => new THREE.Color(c));
    updaters.push((dt, ctx) => {
      for (let i = 0; i < count; i++) {
        const d = drops[i];
        if (!d.on) { d.wait -= dt; if (d.wait <= 0) { d.on = true; d.x = rnd(-5, 6); d.y = rnd(6, 11); d.z = rnd(z0, z1); d.v = speed * rnd(0.7, 1.3); const c = pick(cols); col[i * 6] = c.r; col[i * 6 + 1] = c.g; col[i * 6 + 2] = c.b; col[i * 6 + 3] = c.r * 0.15; col[i * 6 + 4] = c.g * 0.15; col[i * 6 + 5] = c.b * 0.15; } else { pos[i * 6 + 1] = -50; pos[i * 6 + 4] = -50; } continue; }
        d.x += d.dx * d.v * dt; d.y -= d.v * dt;
        if (d.y < 0.5) { d.on = false; d.wait = rnd(1.2, 4.5); pos[i * 6 + 1] = -50; pos[i * 6 + 4] = -50; continue; }
        pos[i * 6] = d.x; pos[i * 6 + 1] = d.y; pos[i * 6 + 2] = d.z;
        pos[i * 6 + 3] = d.x - d.dx * d.len; pos[i * 6 + 4] = d.y + d.len * 0.9; pos[i * 6 + 5] = d.z;
      }
      g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true;
    });
  }
  // mưa (LineSegments)
  function rain(o = {}) {
    const { count = 420, color = '#9fc8ff', opacity = 0.34, speed = 13, len = 0.55, zMin = -7, zMax = 6 } = o;
    const pos = new Float32Array(count * 6), d = [];
    for (let i = 0; i < count; i++) d.push({ x: rnd(-7, 7), y: rnd(0, 12), z: rnd(zMin, zMax), v: speed * rnd(0.75, 1.25) });
    const g = track(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = track(new THREE.LineBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
    const lines = new THREE.LineSegments(g, m); lines.frustumCulled = false; G.add(lines);
    updaters.push((dt, ctx) => {
      for (let i = 0; i < count; i++) {
        const p = d[i]; p.y -= p.v * dt; p.x -= p.v * dt * 0.12;
        if (p.y < 0) { p.y = 12 + rnd(0, 2); p.x = rnd(-7, 7); p.z = rnd(zMin, zMax); }
        pos[i * 6] = p.x; pos[i * 6 + 1] = p.y; pos[i * 6 + 2] = p.z;
        pos[i * 6 + 3] = p.x + 0.05; pos[i * 6 + 4] = p.y + len; pos[i * 6 + 5] = p.z;
      }
      g.attributes.position.needsUpdate = true;
    });
  }
  // tia chớp + loé sáng toàn cảnh (samset)
  function lightningStrike(o = {}) {
    const { color = '#bfe4ff', count = 4, every = [1.6, 3.6] } = o;
    const bolts = [];
    for (let k = 0; k < count; k++) {
      const pts = [];
      let x = rnd(-3.4, 3.4), y = 8.4; const z = rnd(-6.2, -3.4);
      pts.push(x, y, z);
      for (let s = 0; s < 9; s++) { x += rnd(-0.7, 0.7); y -= rnd(0.55, 1.05); pts.push(x, y, z + rnd(-0.3, 0.3)); }
      const g = track(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const m = track(new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
      const line = new THREE.Line(g, m); line.visible = false; line.frustumCulled = false; G.add(line);
      bolts.push({ line, m, z });
    }
    // tấm loé sáng additive phủ cảnh
    const flashMat = track(new THREE.MeshBasicMaterial({ color: '#cfe4ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }));
    const flashPlane = new THREE.Mesh(track(new THREE.PlaneGeometry(16, 12)), flashMat); flashPlane.position.set(0, 3, -2.2); G.add(flashPlane);
    let timer = rnd(0.6, 1.6), strikeT = 0, cur = null, nextIn = 0;
    updaters.push((dt, ctx) => {
      timer -= dt;
      if (timer <= 0) {
        timer = rnd(every[0], every[1]); strikeT = 0.3; cur = pick(bolts); cur.line.visible = true; cur.m.opacity = 1; flashMat.opacity = 0.42 + 0.25 * ctx.pulse;
      }
      if (strikeT > 0) {
        strikeT -= dt; const k = Math.max(0, strikeT / 0.3);
        flashMat.opacity = k * k * (0.32 + 0.2 * Math.sin(ctx.et * 60));
        if (cur) { cur.m.opacity = k; if (k <= 0) cur.line.visible = false; }
      } else if (flashMat.opacity !== 0) flashMat.opacity = 0;
    });
  }
  // đám đông khán giả (chỉ thấy từ góc quay "back" / cận cảnh) + gậy phát sáng
  function crowd(o = {}) {
    const { count = 16, colors = [C, A, '#ffe27a'], z0 = 4.4, z1 = 6.8, stick = true } = o;
    const sticks = [];
    const keep = PAR; PAR = G;   // khán giả đứng phía trước sân (góc camera 'back' thấy họ) — toạ độ gốc, không nén
    for (let i = 0; i < count; i++) {
      const s = i % 2 ? 1 : -1, x = s * rnd(0.95, 3.6), z = rnd(z0, z1), hh = rnd(0.85, 1.15);
      const dark = hexMix('#0c0a16', A, 0.08);
      cyl(0.2, 0.3, hh * 0.62, dark, x, hh * 0.31, z, { r: 0.85 });
      sph(0.19, dark, x, hh * 0.78, z, { r: 0.8 });
      if (i % 3 === 0) { cyl(0.02, 0.02, 0.5, dark, x + 0.25, hh * 0.72, z, { rz: -0.5 }); }
      if (stick && i % 2 === 0) {
        const c = colors[i % colors.length]; const { s: sp, m } = glowDyn(c, 0.55, x + rnd(-0.3, 0.3), hh * 0.9 + rnd(0, 0.3), z, 0.85);
        sticks.push({ sp, m, ph: rnd(TAU), y: sp.position.y });
      }
    }
    PAR = keep;
    if (sticks.length) updaters.push((dt, ctx) => { for (const s of sticks) { s.sp.position.y = s.y + Math.sin(ctx.et * 3.2 + s.ph) * 0.14; s.m.opacity = 0.6 + 0.35 * ctx.pulse; } });
  }
  // trái tim 3D (Extrude)
  function heartMesh(size = 1, color = '#ff3380', x = 0, y = 2, z = 0, o = {}) {
    const sh = new THREE.Shape(); const k = size / 32;
    for (let i = 0; i <= 48; i++) { const t = i / 48 * TAU, px = 16 * Math.pow(Math.sin(t), 3) * k, py = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * k; if (i === 0) sh.moveTo(px, py); else sh.lineTo(px, py); }
    const g = track(new THREE.ExtrudeGeometry(sh, { depth: size * 0.16, bevelEnabled: true, bevelSize: size * 0.03, bevelThickness: size * 0.03, bevelSegments: 2, curveSegments: 4 }));
    const m = std(color, { e: color, ei: o.ei ?? 0.55, r: 0.3, m: 0.25, op: o.op });
    const mesh = mk(g, m, x, y, z, 0, o.ry || 0, 0, 1, 1, 1);
    return { mesh, m };
  }
  // cầu vòm gỗ đỏ (hội an / hồ cá)
  function bridge(x, z, w = 6, color = '#c0392b', accent = '#ffcf6a') {
    const grp = new THREE.Group(); grp.position.set(x, 0, z); addEl(grp);
    const n = 14;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), px = -w / 2 + w * t, py = 0.55 + Math.sin(Math.PI * t) * 1.15;
      const plank = new THREE.Mesh(G_BOX(w / n * 1.05, 0.09, 0.95), std(i % 2 ? '#7a3b22' : '#8c4a2a', { r: 0.7 })); plank.position.set(px, py, 0); plank.rotation.z = Math.cos(Math.PI * t) * 0.36; grp.add(plank);
      for (const pz of [-0.45, 0.45]) {
        const post = new THREE.Mesh(G_BOX(0.07, 0.6, 0.07), std(color, { r: 0.55, e: color, ei: 0.2 })); post.position.set(px, py + 0.33, pz); grp.add(post);
        if (i % 3 === 0) { const lamp = new THREE.Mesh(G_SPH(0.07, 8, 6), std(accent, { e: accent, ei: 1.1, r: 0.4 })); lamp.position.set(px, py + 0.7, pz); grp.add(lamp); const gs = new THREE.Sprite(glowMat(accent, 0.7)); gs.position.copy(lamp.position); gs.scale.set(0.8, 0.8, 1); grp.add(gs); }
      }
      if (i > 0 && i < n - 1 && i % 3 !== 0) { /* rail */ }
    }
    for (const pz of [-0.45, 0.45]) { const rail = new THREE.Mesh(G_CYL(0.035, 0.035, w, 8), std(color, { r: 0.55, e: color, ei: 0.25 })); rail.rotation.z = Math.PI / 2; rail.position.set(0, 1.28, pz); grp.add(rail); }
    return grp;
  }
  // sen + lá sen (hồ cá)
  function lotusFlower(x, y, z, s = 1, color = '#ff8fb8', accent = '#ffe27a') {
    for (let ring = 0; ring < 2; ring++) for (let i = 0; i < 6; i++) {
      const a = i / 6 * TAU + ring * 0.5, tilt = ring ? 0.75 : 0.4, px = Math.cos(a) * Math.sin(tilt) * 0.26 * s, pz = Math.sin(a) * Math.sin(tilt) * 0.26 * s;
      const petal = mk(G_SPH(1, 8, 6), std(color, { e: color, ei: 0.4, r: 0.5, op: 0.95 }), x + px, y + Math.cos(tilt) * 0.2 * s, z + pz, Math.sin(a) * tilt, 0, -Math.cos(a) * tilt, 0.09 * s, 0.32 * s, 0.05 * s);
    }
    sph(0.07 * s, accent, x, y + 0.16 * s, z, { e: accent, ei: 0.8, basic: true });
    glow(color, 1.3 * s, x, y + 0.2 * s, z, 0.35);
  }
  function lilyPad(x, z, r = 0.5, color = '#2f8f5f') {
    cyl(r, r, 0.03, color, x, 0.01, z, { r: 0.8, e: color, ei: 0.12, seg: 20 });
  }
  // cá koi bơi vòng
  function koi(o = {}) {
    const { x = 0, z = -4.5, rx = 2.6, rz = 1.1, color = '#ff7a3a', accent = '#ffffff', speed = 0.5, y = 0.06, s = 1 } = o;
    const grp = new THREE.Group(); addEl(grp);
    const body = new THREE.Mesh(G_SPH(1, 12, 8), std(color, { e: color, ei: 0.45, r: 0.45 })); body.scale.set(0.42 * s, 0.13 * s, 0.13 * s); grp.add(body);
    const patch = new THREE.Mesh(G_SPH(1, 10, 6), std(accent, { e: accent, ei: 0.4, r: 0.45 })); patch.scale.set(0.2 * s, 0.135 * s, 0.135 * s); patch.position.x = 0.1 * s; grp.add(patch);
    const tail = new THREE.Mesh(G_CONE(0.11 * s, 0.26 * s, 8), std(color, { e: color, ei: 0.4, r: 0.5 })); tail.rotation.z = Math.PI / 2; tail.position.x = -0.48 * s; tail.scale.z = 0.3; grp.add(tail);
    const ph = rnd(TAU);
    updaters.push((dt, ctx) => {
      const a = ctx.et * speed + ph, px = x + Math.cos(a) * rx, pz = z + Math.sin(a) * rz;
      grp.position.set(px, y + Math.sin(ctx.et * 1.3 + ph) * 0.03, pz);
      grp.rotation.y = -Math.atan2(Math.cos(a) * rz, -Math.sin(a) * rx) ; tail.rotation.y = Math.sin(ctx.et * 6 + ph) * 0.4;
    });
    return grp;
  }
  // san hô + rong biển
  function coral(x, z, s = 1, color = '#ff6b9d', accent = '#ffd166') {
    for (let i = 0; i < 5; i++) {
      const a = rnd(TAU), tilt = rnd(0.2, 0.8), len = rnd(0.6, 1.2) * s, c = i % 2 ? color : accent;
      const bx = x + Math.cos(a) * 0.15 * s, bz = z + Math.sin(a) * 0.15 * s;
      mk(G_CYL(0.045 * s, 0.08 * s, len, 7), std(c, { e: c, ei: 0.5, r: 0.5 }), bx, len * 0.5 * Math.cos(tilt) + 0.05, bz, Math.sin(a) * tilt, 0, -Math.cos(a) * tilt);
      const tipX = bx - Math.cos(a) * Math.sin(tilt) * len, tipY = 0.05 + Math.cos(tilt) * len, tipZ = bz - Math.sin(a) * Math.sin(tilt) * len;
      sph(0.1 * s, c, tipX, tipY, tipZ, { e: c, ei: 0.65, r: 0.5, basic: true });
    }
    glow(color, 2.2 * s, x, 0.5 * s, z, 0.25);
  }
  function seaweed(x, z, hh = 1.6, color = '#2fae7a') {
    const segs = [];
    for (let i = 0; i < 4; i++) {
      const seg = cone(0.07 * (1 - i * 0.12), hh / 3.6, color, x, hh / 4 * (i * 1.05 + 0.5), z, { r: 0.7, flat: true, e: color, ei: 0.25, seg: 6 });
      segs.push({ seg, ph: rnd(TAU), y: seg.position.y });
    }
    updaters.push((dt, ctx) => { for (const s of segs) { s.seg.rotation.z = Math.sin(ctx.et * 1.3 + s.ph) * 0.25; s.seg.position.x = x + Math.sin(ctx.et * 1.3 + s.ph) * 0.08 * (s.y / hh) * 3; } });
  }
  // nấm phát sáng (rừng đom đóm)
  function mushroom(x, z, s = 1, color = '#a26bff', accent = '#52ffec') {
    cyl(0.07 * s, 0.1 * s, 0.34 * s, '#e8e0d0', x, 0.17 * s, z, { r: 0.8 });
    sph(0.28 * s, color, x, 0.36 * s, z, { sx: 1, sy: 0.55, sz: 1, e: color, ei: 0.95, r: 0.5, flat: true });
    for (let i = 0; i < 4; i++) { const a = rnd(TAU); sph(0.045 * s, accent, x + Math.cos(a) * 0.17 * s, 0.47 * s, z + Math.sin(a) * 0.17 * s, { e: accent, ei: 1.2, basic: true }); }
    glow(color, 1.9 * s, x, 0.45 * s, z, 0.5);
  }
  // cây pháo hoa giấy / pháo Tết (dây pháo đỏ)
  function firecrackers(x, z, hh = 2.2) {
    for (let i = 0; i < 8; i++) {
      const a = rnd(TAU), len = rnd(0.28, 0.55), y = hh - i * 0.16;
      const c = mk(G_CYL(0.045, 0.045, len, 8), std('#e02a1e', { e: '#ff4030', ei: 0.5, r: 0.5 }), x + Math.cos(a) * 0.16, y, z + Math.sin(a) * 0.16, rnd(-0.8, 0.8), 0, rnd(-0.8, 0.8));
    }
    cyl(0.015, 0.015, hh + 0.4, '#3a2416', x, (hh + 0.4) / 2 + 0.6, z, { r: 0.8 });
    glow('#ff6a4a', 1.4, x, hh, z, 0.4);
  }
  // vòng / cung lớn qua sàn (trang trí)
  function bigRing(x, y, z, r, tube, color, o = {}) {
    return torus(r, tube, color, x, y, z, { e: color, ei: o.ei ?? 0.4, r: 0.3, m: 0.6, arc: o.arc ?? TAU, rx: o.rx ?? 0, ry: o.ry ?? 0, rz: o.rz ?? 0, ts: 56 });
  }
  // đèn lồng ngôi sao (trung thu) — khung 3D phát sáng
  function starLantern(x, y, z, color = '#ffb347', s = 1, rise = true) {
    const grp = new THREE.Group(); grp.position.set(x, y, z); addEl(grp);
    const body = new THREE.Mesh(G_OCT(0.24 * s), std(color, { e: color, ei: 1.2, r: 0.4 })); body.scale.set(1, 1.25, 1); grp.add(body);
    const gs = new THREE.Sprite(glowMat(color, 0.7)); gs.scale.set(1.8 * s, 1.8 * s, 1); grp.add(gs);
    for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; const tass = new THREE.Mesh(G_CYL(0.015, 0.03, 0.36 * s, 6), std('#ffd77a', { e: '#ffd77a', ei: 0.4, r: 0.5 })); tass.position.set(Math.cos(a) * 0.12 * s, -0.42 * s, Math.sin(a) * 0.12 * s); grp.add(tass); }
    if (rise) { const ph = rnd(TAU), sp = rnd(0.16, 0.34); updaters.push((dt, ctx) => { grp.position.y += sp * dt; grp.position.x = x + Math.sin(ctx.et * 0.6 + ph) * 0.3; if (grp.position.y > 6.6) grp.position.y = 1.2; grp.rotation.y = ctx.et * 0.5 + ph; }); }
    else { const ph = rnd(TAU); updaters.push((dt, ctx) => { grp.rotation.y = ctx.et * 0.4 + ph; grp.rotation.z = Math.sin(ctx.et * 0.8 + ph) * 0.1; }); }
    return grp;
  }
  // sóng nước lấp lánh (mặt hồ / sông) — plane gợn sóng bằng texture cuộn
  function waterStrip(o = {}) {
    const { y = -0.02, z = -6.5, w = 26, d = 8, color = '#39c6ff' } = o;
    const t = track(tex(128, 128, (g, W, H) => {
      g.fillStyle = hexMix(hexDark(color, 0.65), '#000010', 0.25); g.fillRect(0, 0, W, H);
      for (let i = 0; i < 26; i++) { g.strokeStyle = hexAlpha(color, rnd(0.15, 0.5)); g.lineWidth = rnd(1, 2.4); g.beginPath(); const yy = rnd(0, H); g.moveTo(rnd(-20, W), yy); g.quadraticCurveTo(W / 2, yy + rnd(-8, 8), rnd(W, W + 30), yy + rnd(-4, 4)); g.stroke(); }
    }));
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 2);
    const m = track(new THREE.MeshBasicMaterial({ map: t, color: '#b9b3d6', transparent: true, opacity: 0.95, fog: true }));
    const mesh = new THREE.Mesh(track(new THREE.PlaneGeometry(w, d)), m); mesh.rotation.x = -Math.PI / 2; mesh.position.set(0, y, z); G.add(mesh);
    updaters.push((dt, ctx) => { t.offset.x = (ctx.et * 0.03) % 1; t.offset.y = Math.sin(ctx.et * 0.4) * 0.03; });
    return mesh;
  }

  // phố / toà nhà 3D phía xa
  function cityBack(o = {}) {
    const { z = -10, n = 24, spread = 13, hMin = 1.6, hMax = 5.0, lit = ['#ffd27a', '#ff8fb3', '#7cf0ff'], dark = '#120e24', centerBoost = true } = o;
    for (let i = 0; i < n; i++) {
      const x = -spread + (i + rnd(-0.3, 0.3)) * (spread * 2 / n), w = rnd(0.75, 1.55), hh = rnd(hMin, hMax) * (centerBoost ? 1 + 0.45 * Math.cos(x * 0.26) : 1), d = rnd(0.6, 1.1), zz = z + rnd(-2.0, 0.8);
      const wt2 = track(windowTexture(dark, lit)); wt2.wrapS = wt2.wrapT = THREE.RepeatWrapping; wt2.repeat.set(Math.max(1, Math.round(w * 1.8)), Math.max(1, Math.round(hh * 0.62)));
      const m = track(new THREE.MeshBasicMaterial({ map: wt2, color: '#d6d0ee' }));
      mk(G_BOX(w, hh, d), m, x, hh / 2 - 0.02, zz);
    }
  }

  // ══════════════════════ ĐẠO CỤ RIÊNG CHO SÀN au06.online (clone từ au06.online) ══════════════════════
  function jellyfish(x, y, z, s = 1, color = '#7cf0ff') {
    const grp = new THREE.Group(); grp.position.set(x, y, z); addEl(grp);
    const cap2 = new THREE.Mesh(G_SPH(1, 14, 10), std(color, { e: color, ei: 0.85, r: 0.4, op: 0.86 })); cap2.scale.set(0.34 * s, 0.26 * s, 0.34 * s); grp.add(cap2);
    const gs = new THREE.Sprite(glowMat(color, 0.55)); gs.scale.set(2.4 * s, 2.4 * s, 1); grp.add(gs);
    const tents = [];
    for (let i = 0; i < 5; i++) { const a = i / 5 * TAU, t = new THREE.Mesh(G_CYL(0.012 * s, 0.02 * s, 0.7 * s, 5), std(color, { e: color, ei: 0.6, r: 0.5, op: 0.82 })); t.position.set(Math.cos(a) * 0.16 * s, -0.42 * s, Math.sin(a) * 0.16 * s); grp.add(t); tents.push(t); }
    const ph = rnd(TAU), sp = rnd(0.35, 0.7), x0 = x, z0 = z;
    updaters.push((dt, ctx) => {
      grp.position.y = y + Math.sin(ctx.et * sp + ph) * 0.28; grp.position.x = x0 + Math.sin(ctx.et * 0.35 + ph) * 0.3; grp.position.z = z0 + Math.cos(ctx.et * 0.3 + ph) * 0.15;
      cap2.scale.y = (0.23 + 0.06 * Math.sin(ctx.et * 2.2 + ph)) * s;
      for (let i = 0; i < tents.length; i++) tents[i].rotation.z = Math.sin(ctx.et * 2.4 + i + ph) * 0.4;
    });
    return grp;
  }
  function manta(x, z, s = 1, color = '#3ab8d8', y = 3.0, path = 2.2, speed = 0.35) {
    const grp = new THREE.Group(); addEl(grp);
    const mat = std(color, { e: color, ei: 0.5, r: 0.5, flat: true });
    const body = new THREE.Mesh(G_SPH(1, 12, 8), mat); body.scale.set(0.5 * s, 0.07 * s, 0.4 * s); grp.add(body);
    const wL = new THREE.Mesh(G_OCT(1), mat); wL.scale.set(0.5 * s, 0.028 * s, 0.36 * s); wL.position.x = -0.46 * s; grp.add(wL);
    const wR = new THREE.Mesh(G_OCT(1), mat); wR.scale.set(0.5 * s, 0.028 * s, 0.36 * s); wR.position.x = 0.46 * s; grp.add(wR);
    const tail = new THREE.Mesh(G_CYL(0.012 * s, 0.02 * s, 0.7 * s, 5), mat); tail.position.set(-0.5 * s, 0, 0); tail.rotation.z = 0.4; grp.add(tail);
    const ph = rnd(TAU), dir = Math.random() < 0.5 ? 1 : -1;
    updaters.push((dt, ctx) => {
      const a = ctx.et * speed * dir + ph;
      grp.position.set(x + Math.cos(a) * path, y + Math.sin(ctx.et * 0.9 + ph) * 0.35, z + Math.sin(a) * path * 0.55);
      grp.rotation.y = -Math.atan2(Math.cos(a) * path * 0.55, -Math.sin(a) * path);
      const f = Math.sin(ctx.et * 2.2 + ph) * 0.5; wL.rotation.z = f; wR.rotation.z = -f;
    });
    return grp;
  }
  function dolphin(o = {}) {
    const { x = 0, z = -5, rx = 2.6, rz = 1.4, y0 = 0.2, jump = 1.6, speed = 0.5, s = 1, color = '#8fd8ff' } = o;
    const grp = new THREE.Group(); addEl(grp);
    const mat = std(color, { e: color, ei: 0.45, r: 0.4 });
    const body = new THREE.Mesh(G_SPH(1, 14, 10), mat); body.scale.set(0.52 * s, 0.16 * s, 0.17 * s); grp.add(body);
    const belly = new THREE.Mesh(G_SPH(1, 10, 8), std('#e8f6ff', { e: '#e8f6ff', ei: 0.4, r: 0.5 })); belly.scale.set(0.4 * s, 0.12 * s, 0.15 * s); belly.position.y = -0.05 * s; grp.add(belly);
    const snout = new THREE.Mesh(G_CONE(0.07 * s, 0.26 * s, 8), mat); snout.rotation.z = -Math.PI / 2; snout.position.x = 0.6 * s; grp.add(snout);
    const fin = new THREE.Mesh(G_CONE(0.12 * s, 0.26 * s, 6), mat); fin.position.set(0.02, 0.18 * s, 0); fin.rotation.x = 0.2; grp.add(fin);
    const tail = new THREE.Mesh(G_CONE(0.14 * s, 0.32 * s, 6), mat); tail.rotation.z = Math.PI / 2; tail.position.x = -0.62 * s; tail.scale.z = 0.25; grp.add(tail);
    const ph = rnd(TAU);
    updaters.push((dt, ctx) => {
      const a = ctx.et * speed + ph, cyc = ((ctx.et * 0.3 + ph) % 1 + 1) % 1;
      const jp = Math.sin(Math.max(0, Math.min(1, (cyc - 0.55) / 0.35)) * Math.PI);
      grp.position.set(x + Math.cos(a) * rx, y0 + jp * jump, z + Math.sin(a) * rz);
      grp.rotation.y = -Math.atan2(Math.cos(a) * rz, -Math.sin(a) * rx);
      grp.rotation.z = jp > 0.02 ? Math.sin(a) * 0.7 : 0;
    });
    return grp;
  }
  function whale(x, y, z, s = 1, color = '#3a7aa8') {
    const grp = new THREE.Group(); grp.position.set(x, y, z); addEl(grp);
    const mat = std(color, { e: color, ei: 0.35, r: 0.6, flat: true });
    const body = new THREE.Mesh(G_SPH(1, 16, 10), mat); body.scale.set(1.4 * s, 0.6 * s, 0.62 * s); grp.add(body);
    const belly = new THREE.Mesh(G_SPH(1, 12, 8), std('#bfe6f2', { e: '#bfe6f2', ei: 0.3, r: 0.7 })); belly.scale.set(1.1 * s, 0.34 * s, 0.5 * s); belly.position.y = -0.28 * s; grp.add(belly);
    const tail = new THREE.Mesh(G_CONE(0.55 * s, 0.9 * s, 8), mat); tail.rotation.z = Math.PI / 2; tail.position.set(-1.65 * s, 0.1 * s, 0); tail.scale.z = 0.25; grp.add(tail);
    const fin = new THREE.Mesh(G_CONE(0.3 * s, 0.7 * s, 6), mat); fin.position.set(0.2 * s, -0.3 * s, 0.5 * s); fin.rotation.x = 2.4; grp.add(fin);
    glow('#7cf0ff', 4 * s, 0, 0, 0, 0.25, grp);
    const ph = rnd(TAU);
    updaters.push((dt, ctx) => { grp.position.y = y + Math.sin(ctx.et * 0.4 + ph) * 0.5; grp.position.x = x + Math.sin(ctx.et * 0.18 + ph) * 1.4; grp.rotation.y = Math.sin(ctx.et * 0.3 + ph) * 0.25; tail.rotation.y = Math.sin(ctx.et * 1.2 + ph) * 0.4; });
    return grp;
  }
  function turtle(z, s = 1, rx = 2.4, rz = 1.1, speed = 0.3) {
    const grp = new THREE.Group(); addEl(grp);
    const shell = new THREE.Mesh(G_SPH(1, 12, 8), std('#2f8a6a', { e: '#3fd8a8', ei: 0.4, r: 0.6, flat: true })); shell.scale.set(0.46 * s, 0.24 * s, 0.38 * s); grp.add(shell);
    const head = new THREE.Mesh(G_SPH(0.14 * s, 10, 8), std('#7fd8a8', { e: '#3fd8a8', ei: 0.4, r: 0.6 })); head.position.set(0.5 * s, 0.03 * s, 0); grp.add(head);
    for (const sx of [-0.28, 0.28]) for (const sz of [-0.34, 0.34]) { const fl = new THREE.Mesh(G_SPH(1, 8, 6), std('#7fd8a8', { e: '#3fd8a8', ei: 0.35, r: 0.6 })); fl.scale.set(0.2 * s, 0.05 * s, 0.14 * s); fl.position.set(sx * s, -0.04 * s, sz * s); fl.rotation.y = (sz > 0 ? -1 : 1) * 0.5; grp.add(fl); }
    glow('#3fd8a8', 2.2 * s, 0, 0, 0, 0.25, grp);
    const ph = rnd(TAU);
    updaters.push((dt, ctx) => { const a = ctx.et * speed + ph; grp.position.set(Math.cos(a) * rx, 0.55 + Math.sin(ctx.et * 0.8 + ph) * 0.1, z + Math.sin(a) * rz); grp.rotation.y = -Math.atan2(Math.cos(a) * rz, -Math.sin(a) * rx); });
    return grp;
  }
  function floatingLantern(x, z, s = 1, color = '#ffbc44', accent = '#fff1b8', rx = 2.2, rz = 1.0, speed = 0.12) {
    const grp = new THREE.Group(); addEl(grp);
    const base = new THREE.Mesh(G_CYL(0.24 * s, 0.18 * s, 0.08 * s, 12), std('#4fd8b0', { e: '#4fd8b0', ei: 0.4, r: 0.6 })); base.position.y = 0.04 * s; grp.add(base);
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, petal = new THREE.Mesh(G_SPH(1, 8, 6), std(i % 2 ? color : accent, { e: color, ei: 0.85, r: 0.5, op: 0.96 })); petal.scale.set(0.075 * s, 0.26 * s, 0.045 * s); petal.position.set(Math.cos(a) * 0.16 * s, 0.19 * s, Math.sin(a) * 0.16 * s); petal.rotation.set(Math.sin(a) * 0.55, 0, -Math.cos(a) * 0.55); grp.add(petal); }
    const core = new THREE.Mesh(G_SPH(0.08 * s, 8, 6), std('#fff3b0', { e: '#ffe27a', ei: 1.2, r: 0.4 })); core.position.y = 0.2 * s; grp.add(core);
    glow(color, 1.8 * s, 0, 0.24 * s, 0, 0.6, grp);
    const ph = rnd(TAU), sp = speed * rnd(0.7, 1.3);
    updaters.push((dt, ctx) => { const a = ctx.et * sp + ph; grp.position.set(x + Math.cos(a) * rx, 0.1 + Math.sin(ctx.et * 1.2 + ph) * 0.03, z + Math.sin(a) * rz); grp.rotation.y = a * 0.5; });
    return grp;
  }
  function ferrisWheel(x, y, z, R = 2.2, colors = ['#ff5a7a', '#ffd166', '#5ee0ff', '#6fe39a', '#c9a7ff']) {
    const grp = new THREE.Group(); grp.position.set(x, y, z); addEl(grp);
    const metal = std('#c8ccd8', { m: 0.45, r: 0.4 });
    for (const sx of [-0.9, 0.9]) for (const sz of [-1, 1]) { const leg = new THREE.Mesh(G_CYL(0.07, 0.1, y + 0.3, 8), metal); leg.position.set(sx, -(y + 0.3) / 2 + 0.1, sz * 0.4); leg.rotation.x = sz * 0.28; leg.rotation.z = sx * 0.1; grp.add(leg); }
    const wheel = new THREE.Group(); wheel.position.z = 0.5; grp.add(wheel);
    const rimM = std('#ffe9a8', { e: '#ffd166', ei: 0.6, m: 0.5, r: 0.3 });
    wheel.add(new THREE.Mesh(G_TORUS(R, 0.07, 8, 48), rimM));
    const rim2 = new THREE.Mesh(G_TORUS(R * 0.55, 0.05, 8, 36), std('#ffe9a8', { e: '#ffd166', ei: 0.5, m: 0.5, r: 0.3 })); wheel.add(rim2);
    for (let i = 0; i < 8; i++) { const sp = new THREE.Mesh(G_BOX(R * 2, 0.035, 0.035), metal); sp.rotation.z = i / 8 * TAU; wheel.add(sp); }
    const cabins = [];
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * TAU, c = colors[i % colors.length];
      const piv = new THREE.Group(); piv.position.set(Math.cos(a) * R, Math.sin(a) * R, 0); wheel.add(piv);
      const cab = new THREE.Mesh(G_BOX(0.42, 0.36, 0.36), std(c, { e: c, ei: 0.45, r: 0.5, m: 0.2 })); cab.position.y = -0.28; piv.add(cab);
      const roof = new THREE.Mesh(G_CONE(0.3, 0.22, 8), std('#ffffff', { e: '#ffffff', ei: 0.3, r: 0.5 })); roof.position.y = -0.04; piv.add(roof);
      const gl = new THREE.Sprite(glowMat(c, 0.55)); gl.scale.set(0.9, 0.9, 1); gl.position.y = -0.28; piv.add(gl);
      cabins.push({ piv });
    }
    const hub = new THREE.Mesh(G_CYL(0.18, 0.18, 0.5, 12), std('#ffd166', { e: '#ffd166', ei: 0.5, m: 0.5, r: 0.3 })); hub.rotation.x = Math.PI / 2; hub.position.z = 0.25; grp.add(hub);
    const gs = new THREE.Sprite(glowMat('#ffe9a8', 0.35)); gs.scale.set(R * 3.2, R * 3.2, 1); gs.position.z = 0.6; grp.add(gs);
    updaters.push((dt, ctx) => { const rot = ctx.et * 0.22; wheel.rotation.z = rot; for (const c of cabins) c.piv.rotation.z = -rot; });
    return grp;
  }
  function carousel(x, z, R = 1.25) {
    const grp = new THREE.Group(); grp.position.set(x, 0, z); addEl(grp);
    const base = new THREE.Mesh(G_CYL(R, R + 0.1, 0.22, 20), std('#ffe9c9', { e: '#ffd166', ei: 0.25, r: 0.5 })); base.position.y = 0.11; grp.add(base);
    const pole = new THREE.Mesh(G_CYL(0.1, 0.12, 2.6, 10), std('#ffd166', { m: 0.6, r: 0.3, e: '#ffd166', ei: 0.4 })); pole.position.y = 1.3; grp.add(pole);
    const rotor = new THREE.Group(); rotor.position.y = 0.22; grp.add(rotor);
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * TAU, px = Math.cos(a) * R * 0.72, pz = Math.sin(a) * R * 0.72;
      const p = new THREE.Mesh(G_CYL(0.03, 0.03, 2.1, 6), std('#ffe9a8', { m: 0.6, r: 0.3 })); p.position.set(px, 1.15, pz); rotor.add(p);
      const c = i % 2 ? '#ff8fb3' : '#ffffff';
      const h = new THREE.Mesh(G_SPH(0.16, 10, 8), std(c, { e: c, ei: 0.45, r: 0.4, flat: true })); h.scale.set(0.8, 1.25, 1.5); h.position.set(px, 0.95 + (i % 2) * 0.25, pz); rotor.add(h);
    }
    const canopy = new THREE.Mesh(G_CONE(R * 1.08, 0.95, 14), std('#e02a3a', { e: '#ff5a5a', ei: 0.3, r: 0.55 })); canopy.position.y = 2.7; grp.add(canopy);
    for (let i = 0; i < 10; i++) { const a = i / 10 * TAU, seg = new THREE.Mesh(G_BOX(0.36, 0.03, 0.36), std('#ffffff', { e: '#ffffff', ei: 0.35, r: 0.5 })); seg.position.set(Math.cos(a) * R * 0.42, 2.78, Math.sin(a) * R * 0.42); seg.rotation.y = a; seg.rotation.z = 0.52; grp.add(seg); }
    const top = new THREE.Mesh(G_SPH(0.16, 10, 8), std('#ffd166', { e: '#ffd166', ei: 0.8, m: 0.6, r: 0.3 })); top.position.y = 3.3; grp.add(top);
    for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; glow(i % 2 ? '#ffd166' : '#ff8fb3', 0.55, Math.cos(a) * R, 2.32, Math.sin(a) * R, 0.85, grp); }
    updaters.push((dt, ctx) => { rotor.rotation.y = ctx.et * 0.55; });
    return grp;
  }
  function reindeer(x, y, z, s = 1, color = '#8a5a3a', ry = 0) {
    const grp = new THREE.Group(); grp.position.set(x, y, z); grp.rotation.y = ry; addEl(grp);
    const mBody = std(color, { r: 0.8 }), mDark = std('#3a2418', { r: 0.8 }), mHorn = std('#e8d8b8', { r: 0.7 });
    const body = new THREE.Mesh(G_SPH(1, 12, 10), mBody); body.scale.set(0.62 * s, 0.36 * s, 0.32 * s); body.position.y = 0.95 * s; grp.add(body);
    const head = new THREE.Mesh(G_SPH(0.22 * s, 10, 8), mBody); head.position.set(0.62 * s, 1.32 * s, 0); grp.add(head);
    const nose = new THREE.Mesh(G_SPH(0.08 * s, 8, 6), std('#ff4a4a', { e: '#ff4a4a', ei: 0.8, r: 0.4 })); nose.position.set(0.82 * s, 1.28 * s, 0); grp.add(nose);
    const neck = new THREE.Mesh(G_CYL(0.14 * s, 0.2 * s, 0.6 * s, 8), mBody); neck.position.set(0.44 * s, 1.16 * s, 0); neck.rotation.z = -0.55; grp.add(neck);
    for (const sx of [-0.42, 0.42]) for (const sz of [-0.16, 0.16]) { const leg = new THREE.Mesh(G_CYL(0.05 * s, 0.04 * s, 0.72 * s, 6), mDark); leg.position.set(sx * s, 0.36 * s, sz * s); grp.add(leg); }
    for (const sz of [-0.1, 0.1]) { const ant = new THREE.Mesh(G_CYL(0.025 * s, 0.035 * s, 0.55 * s, 5), mHorn); ant.position.set(0.56 * s, 1.68 * s, sz * s); ant.rotation.z = 0.3; ant.rotation.x = sz * 2; grp.add(ant); const br = new THREE.Mesh(G_CYL(0.018 * s, 0.025 * s, 0.3 * s, 5), mHorn); br.position.set(0.68 * s, 1.82 * s, sz * s); br.rotation.z = 1.0; br.rotation.x = sz * 2; grp.add(br); }
    const tail = new THREE.Mesh(G_SPH(0.12 * s, 8, 6), std('#fff3e0', { r: 0.8 })); tail.position.set(-0.62 * s, 1.02 * s, 0); grp.add(tail);
    return grp;
  }
  function santaSleigh() {
    const grp = new THREE.Group(); addEl(grp);
    const red = std('#d92b2b', { e: '#ff4a4a', ei: 0.45, r: 0.5 }), white = std('#ffffff', { e: '#ffffff', ei: 0.35, r: 0.6 }), gold = std('#ffd166', { e: '#ffd166', ei: 0.6, m: 0.6, r: 0.3 });
    const sled = new THREE.Mesh(G_SPH(1, 12, 8), red); sled.scale.set(0.62, 0.26, 0.32); grp.add(sled);
    const runner = new THREE.Mesh(G_TORUS(0.34, 0.035, 6, 18, Math.PI), gold); runner.position.set(0.1, -0.26, 0); runner.rotation.z = Math.PI; grp.add(runner);
    const santa = new THREE.Group(); santa.position.set(-0.1, 0.28, 0); grp.add(santa);
    const torso = new THREE.Mesh(G_SPH(0.26, 10, 8), red); torso.scale.set(0.9, 1.05, 0.9); santa.add(torso);
    const belt = new THREE.Mesh(G_CYL(0.235, 0.235, 0.08, 12), std('#1a1418', { r: 0.5 })); belt.position.y = -0.04; santa.add(belt);
    const head = new THREE.Mesh(G_SPH(0.15, 10, 8), std('#ffd9b8', { r: 0.6 })); head.position.y = 0.36; santa.add(head);
    const beard = new THREE.Mesh(G_SPH(0.16, 10, 8), white); beard.scale.set(0.95, 1.15, 0.8); beard.position.set(0.07, 0.26, 0.02); santa.add(beard);
    const hat = new THREE.Mesh(G_CONE(0.15, 0.34, 10), red); hat.position.set(0, 0.6, 0); hat.rotation.z = -0.25; santa.add(hat);
    const brim = new THREE.Mesh(G_TORUS(0.14, 0.04, 6, 14), white); brim.rotation.x = Math.PI / 2; brim.position.y = 0.48; santa.add(brim);
    const pom = new THREE.Mesh(G_SPH(0.05, 8, 6), white); pom.position.set(-0.1, 0.74, 0); santa.add(pom);
    for (let i = 0; i < 2; i++) { const rd = reindeer(0, 0, 0, 0.55, '#8a5a3a', 0); try { rd.parent?.remove(rd); grp.add(rd); } catch { /* ignore */ } rd.position.set(0.98 + i * 0.85, -0.2, i ? 0.3 : -0.3); }
    const rope = new THREE.Mesh(G_CYL(0.012, 0.012, 1.2, 4), gold); rope.rotation.z = Math.PI / 2; rope.position.set(0.7, 0.05, 0); grp.add(rope);
    const gl = new THREE.Sprite(glowMat('#ffd166', 0.45)); gl.scale.set(3, 3, 1); gl.position.y = 0.3; grp.add(gl);
    updaters.push((dt, ctx) => {
      const a = ctx.et * 0.22 + 0.6;
      grp.position.set(Math.cos(a) * 4.0, 5.25 + Math.sin(ctx.et * 1.1) * 0.22, -7.2 + Math.sin(a) * 2.0);
      grp.rotation.y = -Math.atan2(Math.cos(a) * 2.0, -Math.sin(a) * 4.0);
      grp.rotation.z = Math.sin(ctx.et * 1.3) * 0.08;
      santa.position.y = 0.28 + Math.sin(ctx.et * 3) * 0.03;
    });
    return grp;
  }
  function westTrain() {
    const grp = new THREE.Group(); addEl(grp);
    const dark = std('#2a1a14', { r: 0.7, m: 0.3, e: '#ff7a2a', ei: 0.08 }), red = std('#8a2a1a', { r: 0.6, m: 0.2, e: '#ff5a2a', ei: 0.2 }), wheelM = std('#1a1418', { r: 0.5, m: 0.4 });
    const eng = new THREE.Group(); grp.add(eng);
    const boiler = new THREE.Mesh(G_CYL(0.34, 0.34, 1.1, 14), red); boiler.rotation.z = Math.PI / 2; boiler.position.set(0.25, 0.62, 0); eng.add(boiler);
    const cab = new THREE.Mesh(G_BOX(0.5, 0.6, 0.62), dark); cab.position.set(-0.42, 0.72, 0); eng.add(cab);
    const roof = new THREE.Mesh(G_BOX(0.62, 0.08, 0.72), red); roof.position.set(-0.42, 1.06, 0); eng.add(roof);
    const chim = new THREE.Mesh(G_CYL(0.09, 0.12, 0.42, 10), dark); chim.position.set(0.52, 1.02, 0); eng.add(chim);
    const lamp = new THREE.Sprite(glowMat('#ffd166', 0.9)); lamp.scale.set(1.4, 1.4, 1); lamp.position.set(0.88, 0.66, 0); eng.add(lamp);
    const wheelG = G_CYL(0.18, 0.18, 0.06, 14);
    for (const x of [-0.45, 0, 0.5]) for (const z of [-0.3, 0.3]) { const w = new THREE.Mesh(wheelG, wheelM); w.rotation.x = Math.PI / 2; w.position.set(x, 0.18, z); eng.add(w); }
    const cars = [eng];
    for (let i = 0; i < 2; i++) {
      const c = new THREE.Group();
      const body = new THREE.Mesh(G_BOX(1.0, 0.5, 0.58), i ? red : dark); body.position.y = 0.6; c.add(body);
      const top = new THREE.Mesh(G_BOX(1.08, 0.08, 0.66), std('#3a2418', { r: 0.8 })); top.position.y = 0.88; c.add(top);
      for (const x of [-0.3, 0.3]) for (const z of [-0.3, 0.3]) { const w = new THREE.Mesh(wheelG, wheelM); w.rotation.x = Math.PI / 2; w.scale.setScalar(0.8); w.position.set(x, 0.15, z); c.add(w); }
      for (const x of [-0.3, 0, 0.3]) { const win = new THREE.Mesh(G_BOX(0.18, 0.2, 0.02), bas('#ffd166')); win.position.set(x, 0.66, 0.3); c.add(win); }
      grp.add(c); cars.push(c);
    }
    const smokes = []; for (let i = 0; i < 4; i++) { const s = glowDyn('#d8c8b8', 0.8, 0, 0, 0, 0.5, grp); smokes.push(s); }
    const RX = 4.6, RZ = 1.7, CZ = -8.2;
    updaters.push((dt, ctx) => {
      cars.forEach((c, i) => { const a = ctx.et * 0.42 - i * 0.34; c.position.set(Math.cos(a) * RX, 0.15, CZ + Math.sin(a) * RZ); c.rotation.y = -Math.atan2(Math.cos(a) * RZ, -Math.sin(a) * RX); });
      const a0 = ctx.et * 0.42;
      smokes.forEach((s, i) => { const ph = ((ctx.et * 0.7 + i * 0.25) % 1 + 1) % 1; s.s.position.set(Math.cos(a0) * RX + 0.5, 1.35 + ph * 1.6, CZ + Math.sin(a0) * RZ); s.s.scale.setScalar(0.5 + ph * 1.6); s.m.opacity = (1 - ph) * 0.55; });
    });
    return grp;
  }
  function horse(x, z, ry = 0, color = '#5a3420') {
    const grp = new THREE.Group(); grp.position.set(x, 0, z); grp.rotation.y = ry; addEl(grp);
    const m = std(color, { r: 0.8 }), dk = std('#2a1a12', { r: 0.8 });
    const body = new THREE.Mesh(G_CAP(0.24, 0.7), m); body.rotation.z = Math.PI / 2; body.position.y = 0.95; grp.add(body);
    const neck = new THREE.Mesh(G_CYL(0.1, 0.15, 0.52, 8), m); neck.position.set(0.42, 1.3, 0); neck.rotation.z = -0.6; grp.add(neck);
    const head = new THREE.Mesh(G_SPH(1, 10, 8), m); head.scale.set(0.3, 0.16, 0.16); head.position.set(0.64, 1.55, 0); head.rotation.z = 0.3; grp.add(head);
    for (const sx of [-0.34, 0.3]) for (const sz of [-0.14, 0.14]) { const leg = new THREE.Mesh(G_CYL(0.05, 0.04, 0.8, 6), dk); leg.position.set(sx, 0.4, sz); grp.add(leg); }
    const tail = new THREE.Mesh(G_CYL(0.04, 0.08, 0.5, 6), dk); tail.position.set(-0.52, 0.9, 0); tail.rotation.z = 0.6; grp.add(tail);
    for (const s of [-0.09, 0.09]) { const ear = new THREE.Mesh(G_CONE(0.04, 0.14, 6), m); ear.position.set(0.56, 1.7, s); grp.add(ear); }
    const ph = rnd(TAU);
    updaters.push((dt, ctx) => { grp.position.y = Math.abs(Math.sin(ctx.et * 2.4 + ph)) * 0.12; grp.rotation.x = Math.sin(ctx.et * 2.4 + ph) * 0.05; });
    return grp;
  }
  function cowboyHat(x, y, z, color = '#8a5a30') {
    const grp = new THREE.Group(); grp.position.set(x, y, z); addEl(grp);
    const m = std(color, { r: 0.8, e: '#ff8a3d', ei: 0.15 });
    const crown = new THREE.Mesh(G_CYL(0.26, 0.32, 0.3, 14), m); crown.position.y = 0.12; grp.add(crown);
    grp.add(new THREE.Mesh(G_CYL(0.62, 0.66, 0.05, 18), m));
    const band = new THREE.Mesh(G_CYL(0.305, 0.305, 0.09, 14), std('#3a2418', { r: 0.6 })); band.position.y = 0.03; grp.add(band);
    const ph = rnd(TAU), sp = rnd(0.5, 1.0), y0 = y, x0 = x;
    updaters.push((dt, ctx) => { grp.position.y = y0 + Math.sin(ctx.et * sp + ph) * 0.35; grp.position.x = x0 + Math.sin(ctx.et * sp * 0.6 + ph) * 0.5; grp.rotation.y = ctx.et * sp + ph; grp.rotation.z = Math.sin(ctx.et * sp + ph) * 0.35; });
    return grp;
  }
  function cactus(x, z, s = 1) {
    const m = std('#2f8a4a', { r: 0.8, e: '#1f6a34', ei: 0.15 });
    const g = new THREE.Mesh(G_CAP(0.22 * s, 1.1 * s), m); g.position.set(x, 1.1 * s, z); addEl(g);
    for (const [sx, sy] of [[-0.42, 0.95], [0.44, 1.2]]) { const arm = new THREE.Mesh(G_CAP(0.15 * s, 0.5 * s), m); arm.position.set(x + sx * s, sy * s, z); addEl(arm); const up = new THREE.Mesh(G_CAP(0.14 * s, 0.38 * s), m); up.position.set(x + sx * 1.36 * s, (sy + 0.34) * s, z); addEl(up); }
  }
  function tumbleweed(z, s = 1) {
    const grp = new THREE.Group(); grp.position.set(0, 0.4 * s, z); addEl(grp);
    const m = std('#9a7a4a', { r: 0.9, flat: true, e: '#c89a5a', ei: 0.12 });
    grp.add(new THREE.Mesh(G_ICO(0.38 * s, 1), m));
    for (let i = 0; i < 6; i++) { const p = new THREE.Mesh(G_TORUS(0.36 * s, 0.025 * s, 5, 12), m); p.rotation.set(rnd(0, 3), rnd(0, 3), rnd(0, 3)); p.position.set(rnd(-0.1, 0.1), rnd(-0.1, 0.1), rnd(-0.1, 0.1)); grp.add(p); }
    const sp = rnd(1.4, 2.4), ph = rnd(TAU);
    updaters.push((dt, ctx) => { const t = ((ctx.et * sp + ph) % 9 + 9) % 9 / 9; grp.position.x = -4.2 + t * 8.4; grp.position.y = 0.4 * s + Math.abs(Math.sin(ctx.et * 5 + ph)) * 0.18; grp.rotation.z -= dt * 5; grp.rotation.x += dt * 1.4; });
    return grp;
  }
  function bambooCluster(x, z, h = 3.2) {
    const m = std('#3a9a5a', { r: 0.7, e: '#2a7a44', ei: 0.2 }), ml = std('#57b86a', { r: 0.8, flat: true, e: '#3a9a5a', ei: 0.15 });
    for (let i = 0; i < 5; i++) {
      const bx = x + rnd(-0.35, 0.35), bz = z + rnd(-0.3, 0.3), bh = h * rnd(0.7, 1.05);
      const st = new THREE.Mesh(G_CYL(0.045, 0.06, bh, 7), m); st.position.set(bx, bh / 2, bz); st.rotation.z = rnd(-0.08, 0.08); addEl(st);
      for (let k = 0; k < 4; k++) { const lf = new THREE.Mesh(G_SPH(0.28, 6, 4), ml); lf.scale.set(1, 0.12, 0.42); lf.position.set(bx + rnd(-0.25, 0.25), bh * rnd(0.7, 1.0), bz + rnd(-0.25, 0.25)); lf.rotation.set(rnd(-0.4, 0.4), rnd(0, 3), rnd(-0.5, 0.5)); addEl(lf); }
    }
  }

  let fx = null;

  // ══════════════════════════ 32 SÀN DIỄN ══════════════════════════

  if (id === 'mix') {
    // ── Sàn mix AU3D: hộp đêm neon vòm + đèn chùm + sàn grid nhấp nháy ──
    setSky({ top: '#100828', mid: '#2a1058', bot: '#4a1e7e', horizon: '#7a2f9e', ground: '#1a0c36', glow: C, glowY: 3.2, glowR: 1.15, glowA: 0.55, stars: 150 });
    addFloor({ style: 'neon', ground: 'grid', scroll: 1.2, emissive: 0.35, metal: 0.5 });
    bigRing(0, 2.6, -3.1, 3.2, 0.09, C, { arc: Math.PI, ei: 0.9 });
    bigRing(0, 2.9, -4.6, 3.9, 0.08, A, { arc: Math.PI, ei: 0.8 });
    bigRing(0, 3.2, -6.2, 4.6, 0.07, '#49e5ff', { arc: Math.PI, ei: 0.7 });
    chandelier(0, 5.5, -2.6, { color: '#ffe2a8', crystal: '#dff4ff', scale: 1.05 });
    speaker(-2.3, -1.7, 2.4, C); speaker(2.3, -1.7, 2.4, A);
    for (const s of [-1, 1]) { cyl(0.07, 0.07, 5.2, '#2a2050', s * 3.0, 2.6, -2.6, { m: 0.6, r: 0.3 }); glow(s < 0 ? C : A, 2.2, s * 3.0, 5.1, -2.6, 0.4); }
    crowd({ count: 18, colors: [C, A, '#49e5ff'] });
    beams({ colors: [C, A, '#49e5ff'], count: 6, opacity: 0.22, top: 6.4, z: -2.2 });
    starsField({ count: 120, z2: true, color: '#e8dcff' });
    cloudBank({ y: 5.2, z: -11, count: 6, s: 1.3, color: '#7a45c8', opacity: 0.35 });
    P_FALL('spark', ['#ff8fc7', '#9ad8ff', '#ffffff'], { count: 90, size: 0.2, blending: THREE.AdditiveBlending, area: [-3.8, 3.8, 0.2, 6.4, -4, 2.5], vMin: 0.1, vMax: 0.35, sway: 0.6 });
    P_FLOAT('glow', ['#ff7ac8', '#9a7cff', '#49e5ff'], { count: 60, size: 0.22, opacity: 0.55, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 1.0, 5.5, -3.8, 2.2], sway: 0.7, twinkle: true });
    fx = fireworks({ colors: [C, A, '#49e5ff', '#ffe27a'], style: 'chrysanthemum', every: 8 });
  } else if (id === 'gamethu') {
    // ── Phòng Game Thủ: phòng arcade neon, máy game, pixel rơi ──
    setSky({ top: '#0a0826', mid: '#1a1050', bot: '#33126a', horizon: '#5a1e9e', ground: '#0e0a28', glow: C, glowY: 2.4, glowR: 1.2, glowA: 0.5, stars: 120, sun: { x: 0, y: 3.3, r: 1.5, color: '#ff4fa3' }, stripes: { color: '#1a1050', alpha: 0.9, fromY: 2.4 } });
    addFloor({ style: 'neon', ground: 'grid', scroll: 1.6, metal: 0.5 });
    arcade(-2.35, -2.1, C, A, 0.35); arcade(2.35, -2.1, A, C, -0.35);
    for (const s of [-1, 1]) {
      mk(G_TORUS(2.3, 0.07, 6, 3), bas(s < 0 ? C : A, { add: true, op: 0.85 }), s * 3.35, 2.9, -6.2, 0, 0, s * 0.3);
      mk(G_TORUS(2.3, 0.06, 6, 3), bas(s < 0 ? A : C, { add: true, op: 0.55 }), s * 3.35, 2.9, -6.35, 0, 0, s * 0.3);
    }
    for (let i = 0; i < 5; i++) { const c = i % 2 ? C : A; box(0.5, 0.5, 0.5, c, -3.6 + i * 1.8, 0.45 + (i % 2) * 0.75, -4.2, { e: c, ei: 0.8, r: 0.4, m: 0.2 }); }
    for (const [yy, cc] of [[5.6, C], [6.1, A]]) box(6.4, 0.05, 0.05, cc, 0, yy, -4.6, { basic: true, add: true, op: 0.8 });
    beams({ colors: [C, A], count: 3, opacity: 0.13, top: 6.2, z: -2.6, radius: 0.9 });
    starsField({ count: 80, color: C });
    P_FALL('cube', [C, A, '#ffe27a', '#ffffff'], { count: 80, size: 0.2, area: [-3.6, 3.6, 0.2, 6.2, -4, 2.2], vMin: 0.3, vMax: 0.8, sway: 0.4 });
    particles({ tex: emojiTex('🎮'), count: 18, colors: ['#ffffff'], mode: 'float', size: 0.42, opacity: 0.95, area: [-3.0, 3.0, 1.5, 5.2, -3.2, 1.5], sway: 0.8 });
    fx = fireworks({ colors: [C, A, '#ffe27a', '#ffffff'], style: 'pixel', every: 8 });
  } else if (id === 'mualan') {
    // ── Hội Múa Lân: sân đình đỏ vàng, trống hội, đuốc, hai đầu lân ──
    setSky({ top: '#1a0608', mid: '#3a0c0c', bot: '#6a1410', horizon: '#a02a16', ground: '#1e0808', glow: '#ff8a3a', glowY: 2.0, glowR: 1.1, glowA: 0.55, stars: 60, starColor: '#ffd9a8' });
    addFloor({ style: 'red', ground: 'stone', emissive: 0.32 });
    columns([[-2.7, -2.4, 4.4], [2.7, -2.4, 4.4]], { color: '#c0392b', accent: '#ffd166', glowC: '#ffb347', r: 0.22 });
    for (const s of [-1, 1]) cyl(0.16, 0.18, 3.4, '#8e1c14', s * 1.15, 1.7, -5.2, { r: 0.7 });
    cone(2.6, 1.2, '#e0a02a', 0, 4.0, -5.2, { seg: 4, ry: Math.PI / 4, r: 0.6, flat: true, e: '#ffb347', ei: 0.25 }); box(3.4, 0.16, 0.5, '#8e1c14', 0, 4.62, -5.2);
    drum(0, -3.3, 1.05);
    torch(-3.3, -1.6, { hh: 2.3 }); torch(3.3, -1.6, { hh: 2.3 });
    for (const s of [-1, 1]) {
      const lx = s * 1.75, ly = 1.5, lz = -4.3;
      sph(0.55, '#d92b20', lx, ly, lz, { sx: 1.1, r: 0.5, e: '#ff4632', ei: 0.3, flat: true });
      for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; sph(0.2, '#ffc845', lx + Math.cos(a) * 0.56, ly + 0.32 + Math.sin(a) * 0.4, lz - 0.15, { r: 0.5, e: '#ffc845', ei: 0.35, flat: true }); }
      for (const e of [-1, 1]) { sph(0.15, '#ffffff', lx + e * 0.24, ly + 0.12, lz + 0.5, { basic: true }); sph(0.075, '#1a0a0a', lx + e * 0.24, ly + 0.12, lz + 0.6, { basic: true }); }
      glow('#ffb347', 2.4, lx, ly, lz, 0.25);
    }
    stringLights(-3.4, 3.4, 5.8, -2.6, { sag: 0.55, count: 13, colors: ['#ff4632', '#ffc845', '#ff7a3a'], size: 0.6 });
    bunting(5.2, -3.8, ['#ff4632', '#ffc845', '#ffe9a8']);
    for (const s of [-1, 1]) { for (let i = 0; i < 3; i++) box(0.06, 0.5, 0.02, i % 2 ? '#ffc845' : '#ff4632', s * (3.1 + i * 0.42), 3.4 - i * 0.25, -3.2, { rz: s * 0.35, basic: true }); cyl(0.03, 0.03, 3.8, '#3a2416', s * 3.1, 1.9, -3.2); }
    beams({ colors: ['#ff4632', '#ffc845'], count: 4, opacity: 0.2, top: 6.2, z: -2.2 });
    P_FALL('spark', ['#ffd166', '#ff7a3a', '#ff4632'], { count: 110, size: 0.18, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.2, 6.2, -3.8, 2.2], vMin: 0.9, vMax: 2.2, sway: 0.25 });
    P_FALL('petal', ['#ffc845', '#ffe9a8', '#ff6a4a'], { count: 60, size: 0.18, area: [-3.6, 3.6, 0.2, 6.0, -3.5, 2.0], vMin: 0.25, vMax: 0.5, sway: 0.3 });
    fx = fireworks({ colors: ['#ff4632', '#ffc845', '#ffe9a8', '#ffffff'], style: 'crackle', every: 6 });
  } else if (id === 'chill') {
    // ── Đồi Chill: hoàng hôn đồi hoa, lều cắm trại, dây đèn, khinh khí cầu ──
    setSky({ top: '#3a2a6a', mid: '#8a4a7a', bot: '#ff8f6b', horizon: '#ffc78a', ground: '#5a3a3a', glow: '#ffd9a0', glowY: 1.4, glowR: 1.15, glowA: 0.8, sun: { x: 0, y: 2.8, r: 1.7, color: '#ffe0a0' }, stars: 40, clouds: [{ y: 6.2, color: '#ffd9c2', alpha: 0.4, n: 5 }, { y: 4.2, color: '#ffb7a0', alpha: 0.35, n: 4 }] });
    addFloor({ style: 'wood', ground: 'grass', groundBright: '#7a8a6a', emissive: 0.25 });
    hills([[-4.5, 0.2, -11, 5.5, 1.7, 3], [4.2, 0.2, -12, 6, 2.1, 3], [0.4, 0.1, -15, 7, 2.6, 3.5]], { color: '#5a3a4e' });
    roundTrees([[-2.6, -2.6, 2.9], [2.9, -3.2, 3.3]], { canopy: ['#3f8f5a', '#2f7a4c', '#6a9a4a'], e: 0.08 });
    torch(-3.0, -1.7, { hh: 0.3, scale: 0.7, color: '#ffb347' });
    tent(2.15, -2.4, { color: '#ffb86b' });
    stringLights(-3.4, 3.4, 5.2, -2.4, { sag: 0.6, count: 12, colors: ['#ffd9a0', '#ffe9c4', '#ffb98a'], size: 0.5 });
    stringLights(-3.0, 3.0, 4.5, -3.4, { sag: 0.45, count: 10, colors: ['#ffe9c4', '#ffd9a0'], size: 0.45 });
    hotAirBalloon(-2.7, 5.6, -9.5, '#ff8fb3', '#ffe6a8', 1.2);
    hotAirBalloon(3.2, 6.4, -12, '#ffd166', '#ff9ec7', 0.9);
    glow('#ffd9a0', 6.5, 0, 2.4, -10, 0.4);
    P_FALL('petal', ['#ffd9a0', '#ffb98a', '#ffe9c4'], { count: 40, size: 0.18, area: [-3.6, 3.6, 0.2, 5.5, -3.5, 2], vMin: 0.15, vMax: 0.35, sway: 0.4 });
    P_FLOAT('glow', ['#fff3b0', '#ffd166', '#ffe9a8'], { count: 50, size: 0.2, opacity: 0.8, blending: THREE.AdditiveBlending, area: [-3.2, 3.2, 0.6, 4.5, -3.5, 1.8], sway: 0.8, twinkle: true });
    beams({ colors: ['#ffd9a0', '#ffb98a'], count: 2, opacity: 0.1, top: 6.4, z: -3, spread: 2.2 });
    fx = fireworks({ colors: ['#ffd9a0', '#ffb98a', '#fff3c4'], style: 'willow', every: 16, calm: true });
  } else if (id === 'sinhnhat') {
    // ── Sinh Nhật: bánh 2 tầng nến lửa, bóng bay, quà, cờ, phố đêm ──
    setSky({ top: '#0a0828', mid: '#231050', bot: '#4a1a6a', horizon: '#7a2a7a', ground: '#120c2a', glow: C, glowY: 2.6, glowR: 1.1, glowA: 0.55, stars: 150, moon: { x: 4.0, y: 8.0, r: 0.6, color: '#fff3d6', crescent: true } });
    addFloor({ style: 'stone', ground: 'cobble', emissive: 0.3 });
    cityBack({ z: -11, n: 22, spread: 12, hMin: 1.6, hMax: 4.8, lit: ['#ffd27a', '#ff8fb3', '#7cf0ff'], dark: '#150f2e' });
    birthdayCake(0, -3.1, 1.15);
    balloonCluster(-2.4, -2.2, ['#ff8fb3', '#ffd77a', '#9ff1ff', '#c9a7ff', '#ffb86b'], 6);
    balloonCluster(2.4, -2.4, ['#c9a7ff', '#ff8fb3', '#6fe39a', '#ffe27a'], 6);
    giftBox(-2.0, -1.6, 0.55, '#ff5d8f', '#ffe27a'); giftBox(2.05, -1.5, 0.6, '#5ee0ff', '#ff8fb3'); giftBox(2.6, -0.9, 0.42, '#ffd166', '#ff5d8f'); giftBox(-2.65, -0.9, 0.42, '#a67cff', '#ffe27a');
    bunting(6.0, -2.8, ['#ff5d8f', '#ffd166', '#5ee0ff', '#a67cff', '#6fe39a']);
    stringLights(-3.4, 3.4, 5.4, -3.6, { sag: 0.5, count: 12, colors: ['#ffd166', '#ff8fb3', '#9ff1ff'], size: 0.55 });
    beams({ colors: [C, A, '#7cf0ff'], count: 4, opacity: 0.2, top: 6.4, z: -2.2 });
    P_FALL('confetti', ['#ff5d8f', '#ffd166', '#5ee0ff', '#ffffff', '#a67cff'], { count: 120, size: 0.2, area: [-3.6, 3.6, 0.2, 6.4, -3.8, 2.2], vMin: 0.35, vMax: 0.9, sway: 0.5 });
    P_FLOAT('glow', ['#ffd166', '#ff8fb3', '#ffffff'], { count: 40, size: 0.22, opacity: 0.6, blending: THREE.AdditiveBlending, area: [-3.4, 3.4, 1, 5.2, -3.5, 1.8], sway: 0.6, twinkle: true });
    fx = fireworks({ colors: ['#ff5d8f', '#ffd166', '#5ee0ff', '#ffffff', '#a67cff'], style: 'star', every: 8 });
  } else if (id === 'nguyetdo') {
    // ── Nguyệt Đỏ: trăng đỏ khổng lồ, cây khô, lá phong đỏ, hoa bỉ ngạn ──
    setSky({ top: '#16040c', mid: '#340a16', bot: '#6a1020', horizon: '#a81c2c', ground: '#1a050a', glow: '#ff2447', glowY: 2.4, glowR: 1.2, glowA: 0.6, moon: { x: -0.4, y: 6.3, r: 2.3, color: '#ff4a5c' }, stars: 50, starColor: '#ffd9c0', clouds: [{ y: 4.6, color: '#3a0c16', alpha: 0.55, n: 6 }] });
    addFloor({ style: 'obsidian', ground: 'stone', emissive: 0.35, groundBright: '#7a5a6a' });
    bareTree(-2.7, -2.8, 3.9, '#1e1218'); bareTree(2.8, -3.1, 4.3, '#1e1218'); bareTree(-3.6, -5.2, 3.4, '#1a0f14');
    for (const [bx, by, bz] of [[-2.70, 3.25, -2.55], [-2.2, 2.85, -2.5], [-3.2, 3.05, -2.6], [2.80, 3.55, -2.85], [2.3, 3.15, -2.8], [3.3, 3.4, -2.9]]) { sph(0.42, '#c81e35', bx, by, bz, { e: '#ff2447', ei: 0.5, r: 0.7, flat: true, op: 0.92 }); glow('#ff2447', 1.6, bx, by, bz, 0.3); }
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { const x = s * (2.2 + i * 0.2), z = -1.2 - i * 0.35; cyl(0.02, 0.025, 0.6, '#2a5a2a', x, 0.3, z); for (let k = 0; k < 5; k++) { const a = k / 5 * TAU; sph(0.07, '#ff2447', x + Math.cos(a) * 0.1, 0.64 + Math.sin(a) * 0.06, z + Math.sin(a) * 0.1, { e: '#ff4a5c', ei: 0.9, r: 0.5, basic: true }); } glow('#ff2447', 0.7, x, 0.62, z, 0.4); }
    bigRing(0, 2.4, -3.4, 2.9, 0.06, '#ff2447', { arc: Math.PI, ei: 0.6 });
    beams({ colors: ['#ff2447', '#ffd28a'], count: 2, opacity: 0.16, top: 6.4, z: -2.6, spread: 2.4 });
    P_FALL('maple', ['#ff2447', '#ff5a6a', '#ffd28a', '#c81e35'], { count: 110, size: 0.24, area: [-3.6, 3.6, 0.2, 6.6, -3.8, 2.4], vMin: 0.3, vMax: 0.75, sway: 0.7 });
    P_FLOAT('glow', ['#ff4a5c', '#ff8a8a'], { count: 40, size: 0.22, opacity: 0.55, blending: THREE.AdditiveBlending, area: [-3.5, 3.5, 0.5, 5, -4, 1.5], sway: 0.8, twinkle: true });
    fx = fireworks({ colors: ['#ff2447', '#ff5a6a', '#ffd28a'], style: 'willow', every: 12 });
  } else if (id === 'thiennga') {
    // ── Hồ Thiên Nga: trăng lưỡi liềm, lâu đài, đôi thiên nga bơi trên hồ ──
    setSky({ top: '#060b24', mid: '#10204e', bot: '#23407e', horizon: '#5a7ac0', ground: '#0a1430', glow: '#a8c4ff', glowY: 1.8, glowR: 1.0, glowA: 0.5, moon: { x: -3.2, y: 7.2, r: 1.2, color: '#fff3da', crescent: true }, stars: 180, starColor: '#dbe8ff', clouds: [{ y: 4.0, color: '#9fb8e8', alpha: 0.3, n: 5 }] });
    addFloor({ style: 'water', ground: 'water', emissive: 0.32, metal: 0.4 });
    for (const [tx, th, tw] of [[-3.4, 5.2, 0.7], [3.6, 5.8, 0.8], [-1.9, 3.6, 0.55], [1.9, 3.9, 0.55], [0, 4.6, 0.9]]) { cyl(tw * 0.5, tw * 0.55, th, '#7a8cc8', tx, th / 2, -9.2, { r: 0.7, e: '#5068b0', ei: 0.18 }); cone(tw * 0.62, 1.1, '#3e559c', tx, th + 0.5, -9.2, { r: 0.6, flat: true, e: '#6c86d0', ei: 0.25 }); for (let i = 0; i < 3; i++) box(0.1, 0.16, 0.02, '#ffe9a8', tx + rnd(-0.2, 0.2), th * rnd(0.35, 0.85), -9.2 + tw * 0.56, { basic: true }); }
    for (const [sx, sz, dir, sc] of [[-1.9, -4.3, 1, 1.15], [2.0, -4.9, -1, 1.0]]) {
      const grp = new THREE.Group(); grp.position.set(sx, 0.1, sz); grp.scale.setScalar(sc); addEl(grp);
      const wmat = std('#ffffff', { e: '#ffffff', ei: 0.5, r: 0.5 });
      const body = new THREE.Mesh(G_SPH(1, 14, 10), wmat); body.scale.set(0.5, 0.24, 0.3); grp.add(body);
      const wing = new THREE.Mesh(G_SPH(1, 12, 8), std('#f2f6ff', { e: '#ffffff', ei: 0.4, r: 0.5, flat: true })); wing.position.set(-0.08, 0.17, 0); wing.scale.set(0.34, 0.2, 0.26); grp.add(wing);
      const neck1 = new THREE.Mesh(G_CYL(0.045, 0.06, 0.42, 8), wmat); neck1.position.set(dir * 0.34, 0.3, 0); neck1.rotation.z = -dir * 0.35; grp.add(neck1);
      const neck2 = new THREE.Mesh(G_CYL(0.04, 0.048, 0.3, 8), wmat); neck2.position.set(dir * 0.52, 0.52, 0); neck2.rotation.z = dir * 0.55; grp.add(neck2);
      const head = new THREE.Mesh(G_SPH(0.075, 10, 8), wmat); head.position.set(dir * 0.62, 0.64, 0); grp.add(head);
      const beak = new THREE.Mesh(G_CONE(0.035, 0.16, 8), std('#ff9a3a', { e: '#ff9a3a', ei: 0.5, r: 0.4 })); beak.position.set(dir * 0.74, 0.62, 0); beak.rotation.z = -dir * Math.PI / 2; grp.add(beak);
      glow('#cfe0ff', 2.2, 0, 0.3, 0, 0.28, grp);
      const ph = rnd(TAU); updaters.push((dt, ctx) => { grp.position.y = 0.08 + Math.sin(ctx.et * 1.1 + ph) * 0.025; grp.rotation.y = Math.sin(ctx.et * 0.3 + ph) * 0.2; });
    }
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const x = s * (2.7 + rnd(0, 0.8)), z = -1.6 - i * 0.55; cyl(0.015, 0.02, rnd(0.6, 1.0), '#3a6a6a', x, 0.4, z, { r: 0.8 }); sph(0.06, '#e8f2ff', x, 0.86, z, { e: '#fff3da', ei: 0.5 }); }
    bigRing(0, 2.9, -4.4, 3.0, 0.05, '#bcd4ff', { arc: Math.PI, ei: 0.5 });
    beams({ colors: ['#85aeff', '#fff3da', '#bcd4ff'], count: 4, opacity: 0.17, top: 6.4, z: -2.6 });
    P_FALL('feather', ['#ffffff', '#dbe8ff', '#fff3da'], { count: 80, size: 0.22, area: [-3.6, 3.6, 0.2, 6.4, -4, 2.2], vMin: 0.2, vMax: 0.5, sway: 0.6 });
    P_FLOAT('glow', ['#dbe8ff', '#fff3da'], { count: 40, size: 0.2, opacity: 0.6, blending: THREE.AdditiveBlending, area: [-3.4, 3.4, 0.8, 5.4, -4, 1.6], sway: 0.7, twinkle: true });
    fx = fireworks({ colors: ['#85aeff', '#fff3da', '#ffffff'], style: 'willow', every: 12 });
  } else if (id === 'hoian') {
    // ── Hội An Đêm Lụa: phố cổ mái ngói, đèn lồng lụa, thuyền đèn trên sông ──
    setSky({ top: '#0c0826', mid: '#22124a', bot: '#4a2060', horizon: '#a8503a', ground: '#120a1e', glow: '#ff8a4a', glowY: 1.8, glowR: 1.0, glowA: 0.55, stars: 120, moon: { x: 3.4, y: 7.4, r: 0.7, color: '#ffe9b8', crescent: true } });
    addFloor({ style: 'wood', ground: 'water', groundBright: '#7a8aa0', emissive: 0.28 });
    waterStrip({ y: -0.02, z: -7.6, w: 30, d: 9, color: '#ff8a4a' });
    for (const [hx, hz, hw, hh] of [[-3.6, -6.4, 3.0, 2.6], [-0.1, -8.6, 3.2, 3.1], [3.6, -6.6, 3.0, 2.8]]) {
      box(hw, hh, 1.8, '#4a2a2a', hx, hh / 2, hz, { r: 0.8, e: '#ff8a4a', ei: 0.1 });
      cone(hw * 0.78, 1.15, '#c8622a', hx, hh + 0.55, hz, { seg: 4, ry: Math.PI / 4, r: 0.7, flat: true, e: '#ffb347', ei: 0.22 });
      for (let k = 0; k < 3; k++) box(0.5, 0.6, 0.03, '#ffcf8a', hx + rnd(-0.9, 0.9), rnd(0.9, hh - 0.4), hz + 0.92, { basic: true });
    }
    stringLights(-3.6, 3.6, 5.6, -2.6, { sag: 0.6, count: 11, colors: ['#ff6740', '#ffd470', '#ff3a2a', '#ffb347'], size: 0.72 });
    stringLights(-3.2, 3.2, 4.7, -4.4, { sag: 0.5, count: 9, colors: ['#ffd470', '#ff6740', '#ff9a4a'], size: 0.62 });
    for (let i = 0; i < 9; i++) lantern3D(-2.9 + i * 0.72, 5.6 - Math.sin(Math.PI * i / 8) * 0.6, -2.6 + rnd(-0.08, 0.08), { color: pick(['#ff6740', '#ffd470', '#ffb347', '#ff3a2a']), size: 0.3 });
    for (let i = 0; i < 7; i++) {
      const bx = -4.5 + i * 1.5 + rnd(-0.3, 0.3), bz = -7.2 + rnd(-1.2, 1.2);
      box(0.9, 0.16, 0.34, '#3a2418', bx, 0.06, bz, { r: 0.8 }); box(0.1, 0.06, 0.1, '#ffd470', bx + rnd(-0.2, 0.2), 0.2, bz, { basic: true }); glow('#ffb347', 1.1, bx, 0.3, bz, 0.75);
    }
    for (let i = 0; i < 10; i++) lantern3D(rnd(-3.2, 3.2), rnd(0.3, 3.5), rnd(-6.8, -4.2), { color: pick(['#ffb347', '#ffd470', '#ff6740']), size: 0.2, rise: true, speed: 0.14, sway: 0.18, topY: 4.8 });
    bigRing(0, 2.6, -4.8, 2.8, 0.06, '#ffb347', { arc: Math.PI, ei: 0.55 });
    beams({ colors: ['#ff6740', '#ffd470'], count: 2, opacity: 0.13, top: 6.4, z: -2.8, spread: 2.6 });
    P_RISE('lantern', ['#ffb347', '#ffd470', '#ff6740'], { count: 46, size: 0.24, area: [-3.6, 3.6, 0.2, 6.2, -5.4, 0.8], vMin: 0.2, vMax: 0.5, sway: 0.35 });
    fx = fireworks({ colors: ['#ff6740', '#ffd470', '#ffb347', '#ffffff'], style: 'willow', every: 12 });
  } else if (id === 'taumay') {
    // ── Chuyến Tàu Mây: bình minh biển mây, khí cầu, thuyền bay, cầu vồng ──
    setSky({ top: '#1c3a8a', mid: '#4a7ad0', bot: '#e8b890', horizon: '#ffe0b0', ground: '#6a7ac0', glow: '#fff0c0', glowY: 1.4, glowR: 1.2, glowA: 0.6, sun: { x: 0, y: 2.6, r: 1.5, color: '#fff3c4' }, stars: 20, clouds: [{ y: 6.8, color: '#ffffff', alpha: 0.5, n: 6, scale: 1.2 }, { y: 4.4, color: '#ffe0b8', alpha: 0.42, n: 5 }, { y: 9.0, color: '#ffffff', alpha: 0.4, n: 5 }] });
    addFloor({ style: 'cloud', ground: 'cloud', groundBright: '#bfb8e0', emissive: 0.28, groundTile: 6 });
    cloudRing({ radius: 3.2, count: 18, y: 0.05, s: 0.52, color: '#ffeef8', opacity: 0.92 });
    cloudBank({ y: 1.3, z: -8.4, count: 6, s: 0.95, color: '#ffe4f0', opacity: 0.8, spread: 10, drift: 0.4 });
    cloudBank({ y: 4.2, z: -11.5, count: 6, s: 1.25, color: '#fff0f8', opacity: 0.72, spread: 11, drift: 0.25 });
    airship(-1.9, 4.9, -6.8, '#ffe2a3', '#54d9fc');
    hotAirBalloon(2.9, 6.6, -9.5, '#ff9ec7', '#fff0c4', 1.1);
    hotAirBalloon(-3.6, 7.2, -12, '#7cf0ff', '#ffffff', 0.85);
    rainbow3D(3.4, 1.4, -11.5, 4.2, 0.22);
    for (let i = 0; i < 6; i++) glow('#fff0c0', rnd(0.6, 1.2), rnd(-4, 4), rnd(3, 7), rnd(-9, -4), 0.5);
    P_RISE('spark', ['#ffffff', '#ffeeaa', '#9fe8ff'], { count: 70, size: 0.2, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.2, 6.2, -4, 2], vMin: 0.15, vMax: 0.4, sway: 0.6 });
    P_FLOAT('glow', ['#ffffff', '#ffe9a8', '#bfe8ff'], { count: 40, size: 0.22, opacity: 0.6, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.8, 5.6, -4, 1.6], sway: 0.8, twinkle: true });
    beams({ colors: ['#ffe2a3', '#9fe8ff'], count: 2, opacity: 0.1, top: 6.6, z: -3, spread: 2.4 });
    fx = fireworks({ colors: ['#ffe2a3', '#ffffff', '#7cf0ff'], style: 'chrysanthemum', every: 16, calm: true });
  } else if (id === 'hoca') {
    // ── Hồ Cá Koi: cầu son, sen hồng, cá koi bơi, đèn đá ──
    setSky({ top: '#04161e', mid: '#0a3a44', bot: '#156a66', horizon: '#2a9a84', ground: '#07222a', glow: '#4eedbd', glowY: 2.0, glowR: 1.1, glowA: 0.55, moon: { x: -3.6, y: 7.6, r: 0.9, color: '#fff3da' }, stars: 120, starColor: '#d6fff4', treeline: { color: '#0a2a2a', h: 1.8, y: 0.2 } });
    addFloor({ style: 'wood', ground: 'water', groundBright: '#7a9aa0', emissive: 0.3 });
    waterStrip({ y: -0.01, z: -7.4, w: 32, d: 10, color: '#4eedbd' });
    bridge(0, -5.6, 7.4, '#c0392b', '#ffbc70');
    for (const [lx, lz, lr] of [[-2.7, -1.2, 0.5], [-3.0, -2.4, 0.42], [2.7, -1.1, 0.52], [3.0, -2.6, 0.4], [-2.5, -3.6, 0.46], [2.4, -3.8, 0.5], [0.4, -4.1, 0.4], [-0.8, -4.2, 0.36], [1.7, -1.4, 0.34]]) lilyPad(lx, lz, lr, pick(['#2f8f5f', '#3aa66a', '#257a52']));
    lotusFlower(-2.6, 0.03, -1.3, 1.15, '#ff8fb8', '#ffe27a'); lotusFlower(2.8, 0.03, -2.5, 1.05, '#ffb7d6', '#ffe27a'); lotusFlower(-2.5, 0.03, -3.6, 0.95, '#ff7fb3', '#ffe27a'); lotusFlower(2.5, 0.03, -3.8, 1.1, '#ffc0da', '#ffe27a'); lotusFlower(0.5, 0.03, -4.1, 0.8, '#ff9ec7', '#ffe27a');
    koi({ z: -4.6, rx: 2.4, rz: 1.2, color: '#ff7a3a', accent: '#ffffff', speed: 0.45, s: 1.2 });
    koi({ z: -5.2, rx: 3.0, rz: 1.4, color: '#ff5a3a', accent: '#ffe9c4', speed: -0.35, s: 1.0 });
    koi({ z: -4.2, rx: 1.7, rz: 0.8, color: '#ffffff', accent: '#ff7a3a', speed: 0.6, s: 0.9 });
    for (const s of [-1, 1]) for (const zz of [-1.9, -3.4]) { box(0.3, 0.9, 0.3, '#6a7a80', s * 3.2, 0.45, zz, { r: 0.8 }); box(0.44, 0.14, 0.44, '#8a9aa0', s * 3.2, 0.97, zz, { r: 0.8 }); box(0.26, 0.26, 0.26, '#ffe9b0', s * 3.2, 1.17, zz, { basic: true }); cone(0.32, 0.22, '#6a7a80', s * 3.2, 1.41, zz, { seg: 4, ry: Math.PI / 4 }); glow('#ffbc70', 1.5, s * 3.2, 1.2, zz, 0.55); }
    roundTrees([[-3.7, -4.6, 3.1], [3.8, -4.9, 3.4]], { canopy: ['#1f6a4a', '#2f8a5a', '#3aa66a'], e: 0.14 });
    beams({ colors: ['#4eedbd', '#ffbc70'], count: 2, opacity: 0.12, top: 6.4, z: -2.8, spread: 2.6 });
    P_RISE('bubble', ['#9ff7ff', '#ffffff', '#4eedbd'], { count: 90, size: 0.26, opacity: 0.85, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.1, 6.2, -4.4, 2], vMin: 0.3, vMax: 0.9, sway: 0.4 });
    P_FALL('petal', ['#ff9ec7', '#ffd0e2', '#ffffff'], { count: 46, size: 0.2, area: [-3.6, 3.6, 0.2, 5.8, -4, 2], vMin: 0.15, vMax: 0.4, sway: 0.5 });
    fx = fireworks({ colors: ['#4eedbd', '#ffbc70', '#ffffff', '#9ff7ff'], style: 'chrysanthemum', every: 12 });
  } else if (id === 'tocdo') {
    // ── Đường Đua Neon: phố neon, cổng đèn, vệt tốc độ, caro ──
    setSky({ top: '#08051e', mid: '#1a0c44', bot: '#3a1060', horizon: '#8a1a6a', ground: '#0c0820', glow: '#ff3189', glowY: 2.2, glowR: 1.15, glowA: 0.6, stars: 110, sun: { x: 0, y: 3.4, r: 1.4, color: '#ff5aa8' }, stripes: { color: '#1a0c44', alpha: 0.9, fromY: 2.6 } });
    addFloor({ style: 'neon', ground: 'grid', scroll: 2.6, metal: 0.55, emissive: 0.4 });
    cityBack({ z: -10.5, n: 26, spread: 13, hMin: 1.8, hMax: 4.6, lit: ['#ff3189', '#60f4ff', '#ffd166'], dark: '#100a26' });
    for (const [gz, gc, gs] of [[-4.0, '#ff3189', 2.6], [-6.6, '#60f4ff', 3.2]]) for (const s of [-1, 1]) { cyl(0.07, 0.09, gs, '#2a2050', s * 3.1, gs / 2, gz, { m: 0.6, r: 0.3, e: gc, ei: 0.5 }); glow(gc, 1.3, s * 3.1, gs, gz, 0.5); }
    for (const [gz, gc, gy] of [[-4.0, '#ff3189', 2.62], [-6.6, '#60f4ff', 3.2]]) box(6.3, 0.12, 0.12, gc, 0, gy, gz, { basic: true, add: true, op: 0.9 });
    const streaks = [];
    for (let i = 0; i < 14; i++) {
      const c = pick(['#ff3189', '#60f4ff', '#ffe27a', '#ffffff']); const bx = (i % 2 ? 1 : -1) * rnd(2.0, 4.2), by = rnd(0.3, 5.2), bz = rnd(-9, -2.5);
      const m = track(new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
      const bar = mk(G_BOX(rnd(0.9, 2.2), 0.05, 0.05), m, bx, by, bz); streaks.push({ bar, m, sp: rnd(6, 14) * (i % 2 ? 1 : -1), x0: bx });
    }
    updaters.push((dt, ctx) => { for (const s of streaks) { s.bar.position.x = (((s.x0 + ctx.et * s.sp) % 10) + 15) % 10 - 5; s.m.opacity = 0.5 + 0.45 * ctx.pulse; } });
    const caroTex = track(tex(128, 32, (g) => { for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 16; xx++) { g.fillStyle = (xx + yy) % 2 ? '#ffffff' : '#141022'; g.fillRect(xx * 8, yy * 8, 8, 8); } }));
    const cMesh = new THREE.Mesh(G_PLANE(4.4, 0.7), track(new THREE.MeshBasicMaterial({ map: caroTex, transparent: true, opacity: 0.9, side: THREE.DoubleSide, fog: false }))); cMesh.position.set(0, 3.0, -8.6); addEl(cMesh);
    beams({ colors: ['#ff3189', '#60f4ff'], count: 6, opacity: 0.2, top: 6.4, z: -2.2, speed: 0.7 });
    P_RISE('spark', ['#ff5aa8', '#60f4ff', '#ffe27a', '#ffffff'], { count: 100, size: 0.2, blending: THREE.AdditiveBlending, area: [-3.8, 3.8, 0.2, 6.4, -4.4, 1.6], vMin: 0.5, vMax: 1.6, sway: 0.25 });
    fx = fireworks({ colors: ['#ff3189', '#60f4ff', '#ffe27a', '#ffffff'], style: 'crackle', every: 6 });
  } else if (id === 'dongho') {
    // ── Hẹn Lúc Nửa Đêm: tháp đồng hồ quay kim thật, sương tím, đèn phố, hoa hồng ──
    setSky({ top: '#0e0a24', mid: '#231a44', bot: '#3a2a5a', horizon: '#6a4a7a', ground: '#120e24', glow: '#ffb659', glowY: 2.4, glowR: 0.95, glowA: 0.4, moon: { x: 3.8, y: 7.4, r: 0.9, color: '#ffeac3', crescent: true }, stars: 110, starColor: '#ffeac3', clouds: [{ y: 4.2, color: '#5a4a7a', alpha: 0.45, n: 6 }, { y: 6.8, color: '#4a3a6a', alpha: 0.35, n: 5 }] });
    addFloor({ style: 'stone', ground: 'cobble', emissive: 0.3 });
    clockTower(0.2, -7.4);
    for (const s of [-1, 1]) for (const zz of [-2.5, -4.6]) { cyl(0.05, 0.07, 2.4, '#2a2040', s * 3.0, 1.2, zz, { m: 0.5, r: 0.4 }); sph(0.2, '#ffeac3', s * 3.0, 2.55, zz, { e: '#ffb659', ei: 1.0, r: 0.4 }); cone(0.24, 0.2, '#2a2040', s * 3.0, 2.8, zz, { seg: 6 }); glow('#ffb659', 2.2, s * 3.0, 2.55, zz, 0.6); }
    for (const [sx, sz] of [[-2.7, -1.6], [2.7, -1.7], [-2.5, -0.8], [2.5, -0.9]]) {
      sph(0.42, '#2a5a3a', sx, 0.36, sz, { r: 0.85, flat: true, e: '#1a3a26', ei: 0.1 });
      for (let k = 0; k < 6; k++) { const a = rnd(TAU); sph(0.1, pick(['#ff4a6a', '#ff8fa8', '#d92b4a']), sx + Math.cos(a) * 0.34, 0.4 + rnd(0, 0.32), sz + Math.sin(a) * 0.34, { e: '#ff4a6a', ei: 0.45, r: 0.5 }); }
    }
    bigRing(0, 2.6, -4.6, 2.9, 0.05, '#ffb659', { arc: Math.PI, ei: 0.5 });
    beams({ colors: ['#ffb659', '#ffeac3'], count: 2, opacity: 0.14, top: 6.4, z: -2.6, spread: 2.5 });
    P_FALL('rose', ['#ff4a6a', '#ff8fa8', '#ffd0c0', '#d92b4a'], { count: 80, size: 0.24, area: [-3.6, 3.6, 0.2, 6.4, -4.2, 2.2], vMin: 0.22, vMax: 0.55, sway: 0.55 });
    P_FLOAT('glow', ['#ffb659', '#ffeac3'], { count: 36, size: 0.2, opacity: 0.5, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.6, 4.8, -4.4, 1.4], sway: 0.8, twinkle: true });
    fx = fireworks({ colors: ['#ffb659', '#ffeac3', '#ff8fa8'], style: 'chrysanthemum', every: 12 });
  } else if (id === 'domdom') {
    // ── Rừng Đom Đóm: đại thụ, suối, nấm phát sáng, đom đóm bay ──
    setSky({ top: '#050f1a', mid: '#0a2236', bot: '#0e3a3c', horizon: '#1a5a44', ground: '#06141a', glow: '#52ffec', glowY: 1.8, glowR: 1.0, glowA: 0.45, moon: { x: 3.2, y: 8.0, r: 0.85, color: '#e8fff4', crescent: true }, stars: 140, starColor: '#c8fff0' });
    addFloor({ style: 'grass', ground: 'forest', groundBright: '#8a9a8a', emissive: 0.3 });
    waterStrip({ y: -0.015, z: -6.3, w: 22, d: 6, color: '#52ffec' });
    for (const [tx, tz, th] of [[-3.1, -3.0, 4.6], [3.2, -3.4, 5.0], [-3.9, -5.8, 4.4], [4.1, -6.2, 4.8], [-1.6, -6.8, 4.2], [1.8, -7.2, 4.4]]) {
      cyl(th * 0.09, th * 0.15, th * 0.62, '#1c2a22', tx, th * 0.31, tz, { r: 0.9 });
      for (let k = 0; k < 5; k++) { const a = k / 5 * TAU + rnd(0, 0.8), rr = th * rnd(0.2, 0.42); sph(rr, pick(['#123a2c', '#0e2e24', '#1a4a36']), tx + Math.cos(a) * th * 0.22, th * rnd(0.75, 1.12), tz + Math.sin(a) * th * 0.2, { r: 0.9, flat: true, e: '#0e3a2c', ei: 0.12 }); }
    }
    for (const [mx, mz, ms, mc] of [[-2.6, -1.5, 1.15, '#a26bff'], [-2.9, -2.3, 0.8, '#7c8cff'], [2.6, -1.4, 1.05, '#8a6bff'], [2.95, -2.4, 0.85, '#52ffec'], [-2.2, -3.6, 0.9, '#b07cff'], [2.3, -3.8, 1.0, '#6a8cff']]) mushroom(mx, mz, ms, mc, '#52ffec');
    for (let i = 0; i < 6; i++) { const x = -3.4 + i * 1.35 + rnd(-0.2, 0.2); cyl(0.02, 0.025, rnd(1.6, 2.4), '#1c3a2c', x, 1.6, -4.8 + rnd(-0.4, 0.4), { r: 0.8 }); glow('#52ffec', 0.6, x, rnd(0.8, 1.8), -4.6, 0.7); }
    beams({ colors: ['#a26bff', '#52ffec'], count: 2, opacity: 0.12, top: 6.4, z: -2.8, spread: 2.5 });
    P_FLOAT('glow', ['#fff7a8', '#d8ffa0', '#52ffec', '#ffe27a'], { count: 110, size: 0.22, opacity: 0.95, blending: THREE.AdditiveBlending, area: [-3.8, 3.8, 0.4, 5.4, -4.6, 2.2], sway: 1.2, twinkle: true });
    P_FLOAT('spark', ['#52ffec', '#a26bff', '#fff7a8'], { count: 36, size: 0.2, opacity: 0.7, blending: THREE.AdditiveBlending, area: [-3.4, 3.4, 0.8, 5.2, -4, 1.5], sway: 0.8, twinkle: true });
    fx = fireworks({ colors: ['#52ffec', '#a26bff', '#fff7a8'], style: 'willow', every: 16, calm: true });
  } else if (id === 'giangsinh') {
    // ── Giáng Sinh: cực quang, thông tuyết đèn màu, người tuyết, quà ──
    setSky({ top: '#071026', mid: '#102048', bot: '#1e3a6a', horizon: '#4a6aa0', ground: '#0a1430', glow: '#9fd0ff', glowY: 2.0, glowR: 1.0, glowA: 0.45, moon: { x: -3.4, y: 7.4, r: 1.0, color: '#fff6e0' }, stars: 170, starColor: '#e8f2ff' });
    auroraBands(['#7dffcf', '#7db8ff', '#c78cff'], -13, 7.4);
    addFloor({ style: 'snow', ground: 'snow', groundBright: '#a9b6d6', emissive: 0.3 });
    pines([[-3.1, -3.1, 3.9], [3.15, -3.4, 4.3], [-3.9, -5.2, 4.4], [4.1, -5.6, 4.6], [-1.7, -6.2, 3.8], [1.9, -6.6, 4.0]], { leaf: '#1a6646', leaf2: '#124a34', snowCap: true, lights: ['#ff4a4a', '#ffe27a', '#5ee0ff', '#6fe39a', '#ffffff', '#ff8fb3'] });
    const sx = 2.3, sz = -1.9; sph(0.44, '#f4f9ff', sx, 0.4, sz, { r: 0.6, e: '#bfe0ff', ei: 0.25 }); sph(0.32, '#f4f9ff', sx, 0.94, sz, { r: 0.6, e: '#bfe0ff', ei: 0.25 }); sph(0.23, '#ffffff', sx, 1.33, sz, { r: 0.6, e: '#ffffff', ei: 0.3 });
    cone(0.05, 0.18, '#ff7a2a', sx, 1.34, sz + 0.26, { rx: Math.PI / 2, r: 0.5, e: '#ff7a2a', ei: 0.4 }); for (const e of [-0.09, 0.09]) sph(0.035, '#1a1420', sx + e, 1.4, sz + 0.2, { basic: true });
    cyl(0.3, 0.3, 0.05, '#1a1420', sx, 1.57, sz); cyl(0.18, 0.2, 0.26, '#1a1420', sx, 1.7, sz); torus(0.2, 0.04, '#d92b3a', sx, 1.15, sz, { rx: Math.PI / 2 });
    giftBox(-2.2, -1.7, 0.55, '#ff4a5a', '#ffe27a'); giftBox(-2.8, -1.2, 0.42, '#3aa66a', '#ffffff'); giftBox(-2.1, -1.0, 0.36, '#5ee0ff', '#ff8fb3'); giftBox(2.75, -1.2, 0.42, '#ffd166', '#d92b3a');
    stringLights(-3.6, 3.6, 5.6, -2.5, { sag: 0.65, count: 15, colors: ['#ff4a4a', '#6fe39a', '#ffe27a', '#5ee0ff', '#ffffff'], size: 0.55 });
    stringLights(-3.3, 3.3, 4.7, -3.9, { sag: 0.5, count: 12, colors: ['#ffe27a', '#ff4a4a', '#6fe39a'], size: 0.5 });
    beams({ colors: ['#9fd0ff', '#ff4a5a', '#6fe39a'], count: 4, opacity: 0.14, top: 6.4, z: -2.8 });
    P_FALL('snow', ['#ffffff', '#dcecff', '#bfe0ff'], { count: 190, size: 0.18, area: [-3.8, 3.8, 0.2, 6.6, -4.4, 2.6], vMin: 0.35, vMax: 0.9, sway: 0.5 });
    P_FLOAT('glow', ['#ffe27a', '#ffffff', '#bfe0ff'], { count: 36, size: 0.22, opacity: 0.55, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.8, 5.4, -4, 1.6], sway: 0.7, twinkle: true });
    fx = fireworks({ colors: ['#ffffff', '#ff4a5a', '#6fe39a', '#ffe27a'], style: 'chrysanthemum', every: 12 });
  } else if (id === 'tet' || id === 'au06fx-tet') {
    // ── Tết: cổng tam quan đỏ, cột son, mai vàng, pháo, đồng xu ──
    setSky({ top: '#140a1e', mid: '#34101e', bot: '#6a1c1c', horizon: '#b03a20', ground: '#1a0a10', glow: '#ffcf5a', glowY: 2.2, glowR: 1.1, glowA: 0.5, stars: 80, starColor: '#ffe9b8', moon: { x: 3.6, y: 7.6, r: 0.8, color: '#ffe9b8', crescent: true } });
    addFloor({ style: 'red', ground: 'stone', groundBright: '#9a8a8a', emissive: 0.34 });
    for (const [cx, ch] of [[-1.8, 3.6], [0, 4.2], [1.8, 3.6]]) { cyl(0.17, 0.2, ch, '#b02a1c', cx, ch / 2, -5.4, { r: 0.6, e: '#ff4030', ei: 0.16 }); box(0.5, 0.2, 0.5, '#ffcf5a', cx, 0.1, -5.4, { m: 0.5, r: 0.4 }); }
    for (const [cx, cw, cy] of [[-1.8, 2.2, 3.75], [1.8, 2.2, 3.75], [0, 2.6, 4.35]]) { cone(cw * 0.62, 0.7, '#e0a02a', cx, cy + 0.32, -5.4, { seg: 4, ry: Math.PI / 4, r: 0.55, flat: true, e: '#ffcf5a', ei: 0.2 }); box(cw + 0.3, 0.14, 0.34, '#8e1c14', cx, cy - 0.04, -5.4); }
    box(5.9, 0.22, 0.3, '#b02a1c', 0, 3.45, -5.4);
    columns([[-2.9, -2.4, 4.4], [2.9, -2.4, 4.4]], { color: '#c0281c', accent: '#ffd166', glowC: '#ffcf5a', r: 0.2 });
    for (const s of [-1, 1]) lantern3D(s * 2.9, 5.1, -2.4, { color: '#ff3a2a', size: 0.34 });
    stringLights(-3.4, 3.4, 5.7, -3.0, { sag: 0.65, count: 13, colors: ['#ff403c', '#ffd95b', '#ff7a3a'], size: 0.66 });
    sakuraTree(-3.2, -4.2, 3.6, { canopy: ['#ffc21a', '#ffcf3a', '#ffaa00', '#ffdc5a'] }); sakuraTree(3.25, -4.5, 3.9, { canopy: ['#ffc21a', '#ffcf3a', '#ffaa00', '#ffdc5a'] });
    firecrackers(-2.2, -3.3, 2.4); firecrackers(2.2, -3.4, 2.4);
    for (const s of [-1, 1]) { const px = s * 2.5, pz = -1.5; cyl(0.3, 0.24, 0.4, '#8a3a1a', px, 0.2, pz, { r: 0.7 }); for (let k = 0; k < 7; k++) sph(rnd(0.3, 0.5), '#1f6a3a', px + rnd(-0.25, 0.25), 0.8 + rnd(0, 0.55), pz + rnd(-0.2, 0.2), { r: 0.85, flat: true, e: '#1f6a3a', ei: 0.15 }); for (let k = 0; k < 9; k++) sph(0.08, '#ff8a1a', px + rnd(-0.34, 0.34), 0.72 + rnd(0, 0.6), pz + 0.26 + rnd(-0.06, 0.06), { e: '#ff8a1a', ei: 0.6, r: 0.5 }); }
    beams({ colors: ['#ff403c', '#ffd95b'], count: 4, opacity: 0.16, top: 6.4, z: -2.2 });
    P_FALL('coin', ['#ffd23a', '#ffe27a', '#ffb300'], { count: 70, size: 0.2, area: [-3.6, 3.6, 0.2, 6.2, -3.8, 2.2], vMin: 0.3, vMax: 0.8, sway: 0.4 });
    P_FALL('petal', ['#ffe066', '#ffd23a', '#fff2a0'], { count: 60, size: 0.2, area: [-3.6, 3.6, 0.2, 6.0, -3.6, 2.2], vMin: 0.2, vMax: 0.5, sway: 0.55 });
    fx = fireworks({ colors: ['#ff403c', '#ffd95b', '#ffe9a8', '#ffffff'], style: 'willow', every: 8 });
  } else if (id === 'trungthu') {
    // ── Trung Thu: trăng rằm vàng, đèn ông sao, lầu trăng, thỏ ngọc, bánh trung thu ──
    setSky({ top: '#0c0a24', mid: '#1c1848', bot: '#3a2a5e', horizon: '#7a5a5a', ground: '#100c22', glow: '#ffcf6a', glowY: 2.4, glowR: 1.05, glowA: 0.5, moon: { x: 0, y: 6.6, r: 2.2, color: '#fff1aa' }, stars: 120, starColor: '#fff1cc' });
    addFloor({ style: 'wood', ground: 'water', groundBright: '#8a96a6', emissive: 0.3 });
    waterStrip({ y: -0.015, z: -7.6, w: 30, d: 8, color: '#ffab35' });
    bridge(0, -6.0, 7.2, '#8e4a2a', '#ffcf6a');
    const tx = 0, tz = -9.6;
    cyl(1.15, 1.25, 0.35, '#8a8a9a', tx, 0.17, tz, { r: 0.8 }); cyl(0.16, 0.2, 3.0, '#b02a1c', tx - 0.85, 1.6, tz, { r: 0.6 }); cyl(0.16, 0.2, 3.0, '#b02a1c', tx + 0.85, 1.6, tz, { r: 0.6 });
    cone(1.7, 0.85, '#c0392b', tx, 3.4, tz, { seg: 4, ry: Math.PI / 4, r: 0.6, flat: true, e: '#ffb347', ei: 0.25 }); box(2.6, 0.16, 1.6, '#b02a1c', tx, 2.98, tz);
    cyl(0.5, 0.55, 0.12, '#8a8a9a', tx, 3.86, tz); cone(1.0, 0.65, '#c0392b', tx, 4.22, tz, { seg: 4, ry: Math.PI / 4, r: 0.6, flat: true, e: '#ffb347', ei: 0.25 });
    glow('#ffe9a8', 2.2, tx, 2.2, tz + 0.6, 0.45);
    for (let i = 0; i < 6; i++) starLantern(-2.9 + i * 1.16, 5.6 - Math.sin(Math.PI * i / 5) * 0.5, -2.8 + rnd(-0.1, 0.1), i % 3 === 0 ? '#ff4fa3' : (i % 3 === 1 ? '#ffab35' : '#ffe066'), 1.0, false);
    for (let i = 0; i < 9; i++) starLantern(rnd(-3.2, 3.2), rnd(0.8, 3.6), rnd(-6.8, -4.4), pick(['#ffab35', '#ffe066', '#ffd166', '#ff7a3a']), 0.7, true);
    starLantern(0, 6.1, -4.4, '#ffd166', 2.4, false); glow('#ffcf6a', 5.5, 0, 6.0, -4.4, 0.35);
    const rx = 2.2, rz = -3.1; sph(0.34, '#fff8ea', rx, 0.38, rz, { sx: 0.9, r: 0.6, e: '#fff1aa', ei: 0.35 }); sph(0.24, '#fff8ea', rx + 0.2, 0.72, rz, { r: 0.6, e: '#fff1aa', ei: 0.35 });
    for (const e of [-0.08, 0.08]) { sph(0.07, '#fff8ea', rx + 0.22 + e, 1.08, rz, { sx: 0.7, sy: 1.8, sz: 0.5, r: 0.6, e: '#fff1aa', ei: 0.35 }); sph(0.035, '#ff8fb3', rx + 0.22 + e, 1.1, rz + 0.04, { sx: 0.6, sy: 1.7, sz: 0.4, e: '#ff8fb3', ei: 0.5 }); }
    sph(0.03, '#ff4a6a', rx + 0.38, 0.75, rz + 0.17, { basic: true }); sph(0.04, '#fff8ea', rx - 0.24, 0.4, rz - 0.2, { r: 0.6 }); glow('#ffe9a8', 1.8, rx, 0.6, rz, 0.3);
    cyl(0.5, 0.5, 0.06, '#ffd166', -2.2, 0.5, -2.6, { r: 0.5, m: 0.4, e: '#ffab35', ei: 0.3 }); for (let k = 0; k < 3; k++) { const a = k / 3 * TAU; cyl(0.14, 0.16, 0.09, '#d98a2a', -2.2 + Math.cos(a) * 0.24, 0.58, -2.6 + Math.sin(a) * 0.24, { r: 0.5, e: '#ffab35', ei: 0.25 }); }
    beams({ colors: ['#ffab35', '#fff1aa'], count: 2, opacity: 0.14, top: 6.6, z: -2.8, spread: 2.6 });
    P_RISE('star', ['#ffd166', '#ffe9a8', '#ffab35', '#ffffff'], { count: 72, size: 0.24, opacity: 0.9, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.2, 6.2, -5, 1.6], vMin: 0.2, vMax: 0.55, sway: 0.4 });
    P_FALL('petal', ['#ffe9a8', '#ffd166', '#fff1aa'], { count: 40, size: 0.2, area: [-3.6, 3.6, 0.2, 5.8, -4, 2], vMin: 0.15, vMax: 0.4, sway: 0.5 });
    fx = fireworks({ colors: ['#ffab35', '#fff1aa', '#ff7a3a', '#ffffff'], style: 'star', every: 8 });
  } else if (id === 'traitim') {
    // ── Trái Tim: vòm tim hồng khổng lồ đập theo nhạc, cột tim, tim bay ──
    setSky({ top: '#1e0820', mid: '#4a1038', bot: '#8a1c4a', horizon: '#d83a6a', ground: '#200a18', glow: '#ff6aa8', glowY: 2.2, glowR: 1.1, glowA: 0.6, stars: 90, starColor: '#ffd9e8', clouds: [{ y: 5.5, color: '#ff9ec7', alpha: 0.3, n: 5 }] });
    addFloor({ style: 'candy', ground: 'stone', groundBright: '#a88a9a', emissive: 0.34 });
    const { mesh: bigHeart, m: hm } = heartMesh(2.4, '#ff3380', 0, 3.0, -4.6, { ei: 0.55 });
    glow('#ff5a9a', 6.0, 0, 3.0, -5, 0.4);
    updaters.push((dt, ctx) => { hm.emissiveIntensity = 0.45 + 0.35 * ctx.pulse; bigHeart.scale.setScalar(1 + 0.04 * ctx.pulse); });
    for (const s of [-1, 1]) for (const [zz, hh] of [[-2.5, 4.0], [-4.4, 4.6]]) {
      cyl(0.05, 0.07, hh, '#ff7fb0', s * 3.0, hh / 2, zz, { e: '#ff3380', ei: 0.4, r: 0.4, m: 0.3 });
      heartMesh(0.55, '#ff6aa8', s * 3.0, hh + 0.25, zz, { ei: 0.8 });
      glow('#ff5a9a', 1.8, s * 3.0, hh + 0.25, zz, 0.5);
    }
    for (let i = 0; i < 9; i++) { const x = -3.2 + i * 0.8, y = 5.7 - Math.sin(Math.PI * i / 8) * 0.55; heartMesh(0.34, i % 2 ? '#ff3380' : '#ff8fb8', x, y, -2.6, { ei: 0.85 }); glow(i % 2 ? '#ff3380' : '#ffb5da', 1.0, x, y, -2.6, 0.55); }
    columns([[-2.6, -2.3, 3.6], [2.6, -2.3, 3.6]], { color: '#ff8fb8', accent: '#ffd0e2', glowC: '#ff6aa8', r: 0.17 });
    beams({ colors: ['#ff3380', '#ffb5da', '#ff6aa8'], count: 4, opacity: 0.2, top: 6.4, z: -2.2 });
    P_RISE('heart', ['#ff3380', '#ff6aa8', '#ffb5da', '#ffffff'], { count: 90, size: 0.26, area: [-3.6, 3.6, 0.2, 6.2, -4, 2.2], vMin: 0.25, vMax: 0.7, sway: 0.5 });
    P_FLOAT('glow', ['#ff6aa8', '#ffb5da', '#ffffff'], { count: 44, size: 0.24, opacity: 0.6, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.8, 5.4, -4, 1.6], sway: 0.7, twinkle: true });
    fx = fireworks({ colors: ['#ff3380', '#ff8fb8', '#ffb5da', '#ffffff'], style: 'heart', every: 8 });
  } else if (id === 'comayman') {
    // ── Cỏ May Mắn: đồi xanh, cỏ bốn lá khổng lồ, nồi vàng, đồng xu ──
    setSky({ top: '#061a22', mid: '#0c3a34', bot: '#1a6a4a', horizon: '#6ac26a', ground: '#081a14', glow: '#c8ff7a', glowY: 2.0, glowR: 1.05, glowA: 0.55, moon: { x: 3.5, y: 7.6, r: 0.85, color: '#fff9d0', crescent: true }, stars: 90, starColor: '#e8ffe0' });
    addFloor({ style: 'grass', ground: 'grass', groundBright: '#8aa68a', emissive: 0.3 });
    hills([[-4.6, 0.4, -10, 5.5, 1.9, 3], [4.6, 0.4, -11, 6, 2.2, 3], [0, 0.3, -14, 7, 2.6, 3.4], [-2.4, 0.2, -8, 3, 1.1, 2]], { color: '#1e5a3a' });
    roundTrees([[-3.2, -3.4, 3.2], [3.3, -3.6, 3.5], [-4.2, -5.5, 3.0], [4.3, -5.8, 3.3]], { canopy: ['#2f8a4a', '#3aa65a', '#57c26a'], e: 0.16 });
    for (const [cx, cz, cs] of [[-2.7, -1.8, 1.5], [2.75, -1.9, 1.6], [-3.1, -3.3, 1.2], [3.2, -3.4, 1.25]]) {
      for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + 0.78; sph(0.34 * cs, '#3ddc84', cx + Math.cos(a) * 0.34 * cs, 0.95 + Math.sin(a) * 0.3 * cs, cz, { sx: 1, sy: 1, sz: 0.28, r: 0.6, e: '#53ff91', ei: 0.5, flat: true }); }
      cyl(0.04, 0.06, 0.85, '#1f6a3a', cx, 0.42, cz, { r: 0.8, rz: 0.12 }); glow('#53ff91', 2.4, cx, 0.95, cz, 0.35);
    }
    cyl(0.55, 0.42, 0.6, '#b8862a', 0, 0.3, -3.4, { r: 0.4, m: 0.7, e: '#ffd166', ei: 0.35 }); cyl(0.5, 0.5, 0.1, '#ffe066', 0, 0.64, -3.4, { r: 0.4, m: 0.6, e: '#ffe066', ei: 0.7 }); for (let i = 0; i < 6; i++) { const a = rnd(TAU); cyl(0.11, 0.11, 0.03, '#ffd23a', Math.cos(a) * 0.3, 0.72 + rnd(0, 0.16), -3.4 + Math.sin(a) * 0.3, { rx: rnd(-0.6, 0.6), rz: rnd(-0.6, 0.6), r: 0.4, m: 0.6, e: '#ffd23a', ei: 0.6 }); }
    glow('#ffe066', 2.2, 0, 0.8, -3.4, 0.5);
    rainbow3D(3.6, 3.6, -11.5, 4.4, 0.22);
    beams({ colors: ['#53ff91', '#fff776'], count: 2, opacity: 0.12, top: 6.4, z: -2.8, spread: 2.6 });
    P_FALL('coin', ['#ffd23a', '#ffe066', '#fff9c0', '#ffb300'], { count: 90, size: 0.22, area: [-3.6, 3.6, 0.2, 6.2, -3.8, 2.2], vMin: 0.3, vMax: 0.85, sway: 0.4 });
    P_RISE('clover', ['#53ff91', '#3ddc84', '#c8ff7a'], { count: 50, size: 0.24, area: [-3.6, 3.6, 0.2, 6, -3.8, 1.8], vMin: 0.15, vMax: 0.4, sway: 0.5 });
    P_FLOAT('glow', ['#fff776', '#c8ff7a', '#53ff91'], { count: 36, size: 0.22, opacity: 0.55, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.7, 5.2, -4, 1.5], sway: 0.7, twinkle: true });
    fx = fireworks({ colors: ['#53ff91', '#fff776', '#ffd23a', '#ffffff'], style: 'chrysanthemum', every: 12 });
  } else if (id === 'tuyetroi' || id === 'au06fx-tuyet') {
    // ── Lâu Đài Băng: lâu đài pha lê, núi tuyết, cực quang, thông tuyết, tinh thể băng ──
    setSky({ top: '#081428', mid: '#1e3c6a', bot: '#6a8ec0', horizon: '#e6c8dc', ground: '#2a4a76', glow: '#dff2ff', glowY: 1.8, glowR: 1.1, glowA: 0.42, moon: { x: -3.6, y: 7.2, r: 1.0, color: '#f2e8e0' }, stars: 120, starColor: '#eef8ff', aurora: [['#8fe8ff', 8.4, 0.9, 0.4], ['#ffb7e6', 9.6, 0.7, 2.1]], mountains: [{ color: '#5878aa', y: 0.5, h: 5.2, peaks: 9, snow: '#e4f0fc' }, { color: '#32528a', y: 0, h: 3.5, peaks: 11, snow: '#cfe4f8' }] });
    addFloor({ style: 'snow', ground: 'ice', groundBright: '#98a8c8', emissive: 0.26, metal: 0.35 });
    for (const [tx, th, tw, tz] of [[-1.4, 4.2, 0.7, -9.2], [0.2, 5.6, 0.9, -10.2], [1.7, 4.4, 0.72, -9.4], [2.9, 3.4, 0.55, -8.6], [-2.7, 3.5, 0.58, -8.8]]) {
      cyl(tw * 0.55, tw * 0.62, th, '#bfe4ff', tx, th / 2, tz, { r: 0.3, m: 0.2, e: '#70dfff', ei: 0.35, op: 0.94 });
      cone(tw * 0.8, tw * 2.2, '#e4fcff', tx, th + tw * 1.1, tz, { seg: 6, r: 0.25, e: '#bff0ff', ei: 0.5, op: 0.95 });
      glow('#bff0ff', tw * 4, tx, th + 0.4, tz, 0.4);
      for (let k = 0; k < 3; k++) box(0.16, 0.3, 0.04, '#ffe9a8', tx + rnd(-0.25, 0.25), th * rnd(0.35, 0.8), tz + tw * 0.58, { basic: true });
    }
    pines([[-3.3, -3.2, 3.4], [3.3, -3.5, 3.7], [-4.1, -5.4, 3.8], [4.2, -5.7, 4.0]], { leaf: '#2a6a8a', leaf2: '#1e4e6c', snowCap: true, glowC: '#bff0ff' });
    crystals([[-2.75, 0.55, -1.6, 1.1, '#dff6ff'], [-3.1, 0.35, -2.3, 0.65, '#a8e8ff'], [2.8, 0.6, -1.7, 1.2, '#e8f8ff'], [3.15, 0.35, -2.5, 0.7, '#b0e8ff'], [-1.9, 0.4, -3.7, 0.8, '#c8f2ff'], [2.0, 0.4, -3.9, 0.85, '#c8f2ff']]);
    const sx = 2.15, sz = -1.35; sph(0.36, '#f4f9ff', sx, 0.34, sz, { r: 0.5, e: '#bfe0ff', ei: 0.3 }); sph(0.26, '#f4f9ff', sx, 0.78, sz, { r: 0.5 }); sph(0.19, '#ffffff', sx, 1.1, sz, { r: 0.5 }); cone(0.04, 0.15, '#ff8a2a', sx, 1.1, sz + 0.21, { rx: Math.PI / 2, r: 0.5 }); cyl(0.16, 0.18, 0.2, '#2a3a5a', sx, 1.34, sz); cyl(0.24, 0.24, 0.04, '#2a3a5a', sx, 1.24, sz);
    bigRing(0, 2.8, -4.6, 3.0, 0.05, '#bff0ff', { arc: Math.PI, ei: 0.55 });
    beams({ colors: ['#70dfff', '#e4fcff'], count: 4, opacity: 0.1, top: 6.4, z: -2.8 });
    P_FALL('snow', ['#ffffff', '#dff2ff', '#bfe0ff'], { count: 190, size: 0.18, area: [-3.8, 3.8, 0.2, 6.6, -4.4, 2.6], vMin: 0.3, vMax: 0.85, sway: 0.5 });
    P_FALL('diamond', ['#ffffff', '#bff0ff', '#e4fcff'], { count: 44, size: 0.22, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.4, 6.2, -4, 2], vMin: 0.15, vMax: 0.4, sway: 0.6 });
    fx = fireworks({ colors: ['#70dfff', '#e4fcff', '#ffffff', '#ffb7e6'], style: 'star', every: 12 });
  } else if (id === 'nganha' || id === 'au06fx-nganha') {
    // ── Dải Ngân Hà: thiên hà xoắn ốc 3D, hành tinh có vành, sao băng, tinh thể vũ trụ ──
    setSky({ top: '#04030f', mid: '#0c0a2a', bot: '#1e1450', horizon: '#3a2a7a', ground: '#07061c', glow: '#a17bff', glowY: 2.6, glowR: 1.2, glowA: 0.5, stars: 320, milkyWay: { x: -1, y: 7.5, color: '#b79cff' }, moon: { x: 3.6, y: 8.2, r: 0.7, color: '#ffbded' } });
    addFloor({ style: 'obsidian', ground: 'space', groundBright: '#8a86a8', emissive: 0.38, metal: 0.5 });
    const galN = 260, gpos = new Float32Array(galN * 3), gcol = new Float32Array(galN * 3), gcols = ['#a17bff', '#ffbded', '#ffffff', '#6c8cff'].map(c => new THREE.Color(c));
    for (let i = 0; i < galN; i++) { const arm = i % 3, r = rnd(0.3, 3.4), a = r * 1.15 + arm * TAU / 3 + rnd(-0.25, 0.25); gpos[i * 3] = Math.cos(a) * r; gpos[i * 3 + 1] = rnd(-0.16, 0.16); gpos[i * 3 + 2] = Math.sin(a) * r * 0.55; const c = pick(gcols); gcol[i * 3] = c.r; gcol[i * 3 + 1] = c.g; gcol[i * 3 + 2] = c.b; }
    const gg = track(new THREE.BufferGeometry()); gg.setAttribute('position', new THREE.BufferAttribute(gpos, 3)); gg.setAttribute('color', new THREE.BufferAttribute(gcol, 3));
    const gm = track(new THREE.PointsMaterial({ map: spriteTex('glow'), size: 0.2, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false, fog: false }));
    const gal = new THREE.Points(gg, gm); gal.position.set(0, 4.6, -9.2); gal.rotation.set(0.9, 0, -0.35); addEl(gal);
    updaters.push((dt, ctx) => { gal.rotation.y = ctx.et * 0.08; });
    const planet = (px, py, pz, pr, pc, rc) => { sph(pr, pc, px, py, pz, { e: pc, ei: 0.55, r: 0.5, flat: true }); torus(pr * 1.75, 0.05, rc, px, py, pz, { rx: 1.15, rz: 0.3, e: rc, ei: 0.6, r: 0.5, op: 0.9, basic: true, add: true }); glow(pc, pr * 5, px, py, pz, 0.35); };
    planet(-2.6, 5.4, -7.6, 0.72, '#8a6bff', '#ffbded'); planet(2.8, 3.4, -8.4, 0.5, '#ffbded', '#a17bff'); planet(1.3, 6.6, -9.5, 0.34, '#6c8cff', '#ffffff');
    bigRing(0, 2.4, -4.8, 3.2, 0.045, '#a17bff', { arc: Math.PI, ei: 0.7 }); bigRing(0, 2.4, -5.4, 4.2, 0.03, '#ffbded', { arc: Math.PI, ei: 0.5 });
    crystals([[-2.9, 0.5, -1.9, 0.9, '#a17bff'], [2.95, 0.55, -2.0, 1.0, '#ffbded'], [-2.2, 0.35, -3.4, 0.6, '#6c8cff'], [2.3, 0.4, -3.6, 0.65, '#b48cff']], '#a17bff', '#ffbded');
    beams({ colors: ['#a17bff', '#ffbded', '#6c8cff'], count: 4, opacity: 0.18, top: 6.4, z: -2.4 });
    P_FLOAT('spark', ['#ffffff', '#a17bff', '#ffbded', '#6c8cff'], { count: 110, size: 0.2, opacity: 0.9, blending: THREE.AdditiveBlending, area: [-3.8, 3.8, 0.3, 6.2, -4.6, 2.2], sway: 0.6, twinkle: true });
    shootingStars({ count: 6, colors: ['#ffffff', '#b79cff', '#ffbded'], z0: -9, z1: -6, speed: 10 });
    fx = fireworks({ colors: ['#a17bff', '#ffbded', '#ffffff', '#6c8cff'], style: 'star', every: 8 });
  } else if (id === 'giaidieu' || id === 'au06fx-edm') {
    // ── Giai Điệu: cột equalizer nhảy theo nhạc, khuông nhạc neon, đĩa than, banh disco, nốt nhạc bay ──
    setSky({ top: '#080a24', mid: '#141248', bot: '#2a1a6a', horizon: '#4a2a9a', ground: '#0a0a22', glow: '#36cfff', glowY: 2.4, glowR: 1.1, glowA: 0.55, stars: 100 });
    addFloor({ style: 'neon', ground: 'grid', scroll: 1.0, metal: 0.5, emissive: 0.36 });
    equalizer({ count: 20, x0: -3.5, x1: 3.5, z: -4.8, colors: ['#36cfff', '#ff4cbf', '#ffe27a', '#a67cff'], maxH: 2.2 });
    for (let i = 0; i < 5; i++) box(7.2, 0.03, 0.03, i % 2 ? '#ff4cbf' : '#36cfff', 0, 3.1 + i * 0.26, -5.4, { basic: true, add: true, op: 0.55 });
    discoBall(0, 6.0, -2.6, 0.68);
    vinyl(-2.7, 1.5, -3.3, 1.05);
    speaker(2.55, -1.9, 2.6, '#36cfff'); speaker(-2.55, -1.9, 2.6, '#ff4cbf');
    crowd({ count: 16, colors: ['#36cfff', '#ff4cbf', '#ffe27a'] });
    beams({ colors: ['#36cfff', '#ff4cbf', '#ffe27a'], count: 6, opacity: 0.22, top: 6.4, z: -2.2 });
    particles({ tex: emojiTex('🎵'), count: 16, colors: ['#ffffff'], mode: 'rise', size: 0.4, opacity: 0.95, area: [-3.2, 3.2, 0.2, 5.6, -3.6, 1.6], vMin: 0.25, vMax: 0.6, sway: 0.5 });
    P_FLOAT('note', ['#36cfff', '#ff4cbf', '#ffe27a', '#ffffff'], { count: 46, size: 0.26, opacity: 0.85, blending: THREE.AdditiveBlending, area: [-3.5, 3.5, 0.8, 5.6, -4, 1.8], sway: 0.8, twinkle: true });
    P_RISE('spark', ['#36cfff', '#ff4cbf', '#ffe27a'], { count: 50, size: 0.18, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.2, 6, -4, 1.6], vMin: 0.2, vMax: 0.6, sway: 0.5 });
    fx = fireworks({ colors: ['#36cfff', '#ff4cbf', '#ffe27a', '#ffffff'], style: 'chrysanthemum', every: 8 });
  } else if (id === 'anhdao' || id === 'au06fx-anhdao') {
    // ── Anh Đào: cổng torii đỏ, rừng hoa anh đào, cánh hoa rơi, đèn đá ──
    setSky({ top: '#1a0c2e', mid: '#4a1e58', bot: '#a84a86', horizon: '#ffb7d6', ground: '#2a1430', glow: '#ffb7d6', glowY: 1.8, glowR: 1.1, glowA: 0.6, moon: { x: 3.6, y: 7.0, r: 1.25, color: '#ffe6f2' }, stars: 100, starColor: '#ffe0ee', clouds: [{ y: 4.6, color: '#ffc0da', alpha: 0.32, n: 5 }] });
    addFloor({ style: 'marble', ground: 'stone', groundBright: '#c8b8d0', emissive: 0.3 });
    torii(0, -5.0, 3.4, 3.4, '#d93a4a', '#2a1a20');
    sakuraTree(-2.9, -2.9, 4.0); sakuraTree(3.0, -3.2, 4.3); sakuraTree(-3.9, -5.2, 3.8); sakuraTree(4.0, -5.5, 4.1);
    for (const [bx, by, bz] of [[-2.2, 4.9, -2.2], [-1.6, 5.3, -2.6], [2.2, 5.1, -2.4], [1.5, 5.4, -2.8]]) { sph(0.5, pick(['#ff9ec7', '#ffb7d6', '#ff7fb3']), bx, by, bz, { r: 0.85, flat: true, e: '#ff9ec7', ei: 0.28 }); }
    for (const s of [-1, 1]) { const x = s * 2.5, z = -1.5; box(0.3, 0.8, 0.3, '#8a8a9a', x, 0.4, z, { r: 0.85 }); box(0.5, 0.14, 0.5, '#a8a8b8', x, 0.86, z, { r: 0.85 }); box(0.28, 0.3, 0.28, '#ffe9c0', x, 1.08, z, { basic: true }); cone(0.42, 0.28, '#8a8a9a', x, 1.38, z, { seg: 4, ry: Math.PI / 4, flat: true }); glow('#ffd9a8', 1.6, x, 1.1, z, 0.55); }
    beams({ colors: ['#ff82b7', '#ffedfa'], count: 2, opacity: 0.12, top: 6.4, z: -2.8, spread: 2.6 });
    P_FALL('sakura', ['#ff9ec7', '#ffb7d6', '#ff7fb3', '#ffe0ee'], { count: 150, size: 0.24, area: [-3.8, 3.8, 0.2, 6.6, -4.2, 2.6], vMin: 0.28, vMax: 0.7, sway: 0.7 });
    P_FLOAT('glow', ['#ffc0da', '#ffe0ee', '#ffffff'], { count: 36, size: 0.2, opacity: 0.55, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.8, 5.4, -4, 1.6], sway: 0.7, twinkle: true });
    fx = fireworks({ colors: ['#ff82b7', '#ffc0da', '#ffe9a8', '#ffffff'], style: 'willow', every: 12 });
  } else if (id === 'hoadang') {
    // ── Đêm Hoa Đăng: cầu gỗ, sông hoa đăng khổng lồ, đèn hoa đăng bay lên ──
    setSky({ top: '#080a26', mid: '#161a4a', bot: '#2a2a66', horizon: '#6a4a7a', ground: '#0a0c22', glow: '#ffbc44', glowY: 1.8, glowR: 1.0, glowA: 0.5, moon: { x: -3.4, y: 7.6, r: 1.0, color: '#fff3da', crescent: true }, stars: 170, starColor: '#e8f0ff' });
    addFloor({ style: 'stone', ground: 'water', groundBright: '#7a86a8', emissive: 0.28 });
    waterStrip({ y: -0.015, z: -7.2, w: 32, d: 10, color: '#ffbc44' });
    bridge(0, -5.8, 7.2, '#8a5a3a', '#ffcf8a');
    for (const [lx, lz, ls, lc] of [[-2.6, -4.6, 1.0, '#ffbc44'], [-1.3, -5.0, 0.8, '#ff90cd'], [0.2, -4.9, 0.9, '#ffd27a'], [1.6, -5.1, 0.85, '#ff90cd'], [2.8, -4.5, 1.0, '#ffbc44'], [-3.2, -3.2, 0.75, '#ffd27a'], [3.2, -3.1, 0.8, '#ffbc44']]) {
      cyl(ls * 0.52, ls * 0.42, ls * 0.16, '#ffd77a', lx, 0.07, lz, { r: 0.5, m: 0.4, e: '#ffcf6a', ei: 0.5, seg: 18 });
      lotusFlower(lx, 0.12, lz, ls * 1.5, lc, '#fff1b8');
    }
    for (const s of [-1, 1]) for (const zz of [-2.2, -3.8]) { cyl(0.05, 0.07, 2.2, '#3a3550', s * 3.0, 1.1, zz, { m: 0.4, r: 0.5 }); sph(0.22, '#ffcf8a', s * 3.0, 2.3, zz, { e: '#ffbc44', ei: 1.0, r: 0.4 }); glow('#ffbc44', 2.0, s * 3.0, 2.3, zz, 0.6); }
    for (let i = 0; i < 16; i++) lantern3D(rnd(-3.4, 3.4), rnd(0.6, 4.4), rnd(-7, -3.6), { color: pick(['#ffbc44', '#ff90cd', '#ffd27a', '#ff7a9a']), size: rnd(0.16, 0.26), rise: true, speed: 0.16, sway: 0.2, topY: 6.2 });
    bigRing(0, 2.4, -4.8, 3.0, 0.045, '#ffbc44', { arc: Math.PI, ei: 0.5 });
    beams({ colors: ['#ffbc44', '#ff90cd'], count: 2, opacity: 0.12, top: 6.4, z: -2.8, spread: 2.6 });
    P_RISE('lantern', ['#ffbc44', '#ffd27a', '#ff90cd', '#fff1b8'], { count: 80, size: 0.26, area: [-3.8, 3.8, 0.2, 6.2, -5.4, 1.6], vMin: 0.2, vMax: 0.55, sway: 0.4 });
    P_FLOAT('glow', ['#ffbc44', '#ffe9a8'], { count: 40, size: 0.2, opacity: 0.55, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.6, 4.8, -4.6, 1.4], sway: 0.6, twinkle: true });
    fx = fireworks({ colors: ['#ffbc44', '#ff90cd', '#fff1b8', '#ffffff'], style: 'willow', every: 12 });
  } else if (id === 'phuonglua') {
    // ── Phượng Lửa: cánh phượng hoàng lửa vỗ nhẹ, đuốc, đất dung nham, tro bay ──
    setSky({ top: '#140404', mid: '#340808', bot: '#6a1408', horizon: '#c83a0a', ground: '#1a0606', glow: '#ff8a1a', glowY: 1.6, glowR: 1.15, glowA: 0.7, stars: 30, starColor: '#ffb37a', clouds: [{ y: 5.2, color: '#5a1a0a', alpha: 0.5, n: 6 }] });
    addFloor({ style: 'lava', ground: 'lava', groundBright: '#c89a8a', emissive: 0.42, metal: 0.25 });
    for (const s of [-1, 1]) for (const zz of [-1.8, -3.6]) torch(s * 2.85, zz, { hh: 2.2, scale: 1.15, color: '#ff6a1a' });
    for (const s of [-1, 1]) {
      const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.bezierCurveTo(s * 1.2, 1.8, s * 3.0, 2.6, s * 2.2, 0.4); sh.bezierCurveTo(s * 2.9, 0.6, s * 3.3, -0.3, s * 2.4, -0.7); sh.bezierCurveTo(s * 2.0, -1.0, s * 1.4, -1.5, s * 0.6, -2.0); sh.bezierCurveTo(s * 0.4, -1.0, s * 0.2, -0.5, 0, 0);
      const wingM = track(new THREE.MeshBasicMaterial({ color: s < 0 ? '#ff6a1a' : '#ffb02a', transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }));
      const wing = new THREE.Mesh(track(new THREE.ShapeGeometry(sh)), wingM); wing.position.set(s * 0.3, 4.4, -4.6); wing.rotation.z = s * 0.1; addEl(wing);
      const wing2 = new THREE.Mesh(track(new THREE.ShapeGeometry(sh)), track(new THREE.MeshBasicMaterial({ color: '#ffd166', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }))); wing2.position.set(s * 0.3, 4.4, -4.5); wing2.scale.setScalar(0.7); addEl(wing2);
      const ph = s * 0.8;
      updaters.push((dt, ctx) => { wing.rotation.z = s * 0.1 + Math.sin(ctx.et * 1.4 + ph) * 0.07 + ctx.pulse * 0.04 * s; wingM.opacity = 0.45 + 0.3 * ctx.pulse; wing2.rotation.z = wing.rotation.z; });
      glow('#ff8a1a', 5.0, s * 1.8, 4.6, -4.8, 0.5);
    }
    bigRing(0, 2.4, -4.2, 2.8, 0.06, '#ff6a1a', { arc: Math.PI, ei: 0.8 });
    beams({ colors: ['#ff5419', '#ffdf5a', '#ff8a1a'], count: 4, opacity: 0.2, top: 6.4, z: -2.4 });
    P_RISE('flame', ['#ff5419', '#ffb02a', '#ffdf5a', '#ff7a1a'], { count: 130, size: 0.26, opacity: 0.95, blending: THREE.AdditiveBlending, area: [-3.8, 3.8, 0.15, 6.2, -4.2, 2.2], vMin: 0.5, vMax: 1.4, sway: 0.35 });
    P_RISE('spark', ['#ffdf5a', '#ffb02a', '#ff7a1a'], { count: 80, size: 0.2, opacity: 0.9, blending: THREE.AdditiveBlending, area: [-3.8, 3.8, 0.2, 6.4, -4.2, 2.2], vMin: 0.8, vMax: 2.0, sway: 0.3, twinkle: true });
    fx = fireworks({ colors: ['#ff5419', '#ffb02a', '#ffdf5a', '#ffffff'], style: 'willow', every: 8 });
  } else if (id === 'canhbuom') {
    // ── Rừng Bươm Bướm: vòm cánh bướm khổng lồ vỗ nhẹ, hoa phát sáng, bướm bay ──
    setSky({ top: '#0e0826', mid: '#24124e', bot: '#3a206e', horizon: '#6a3a9a', ground: '#120c24', glow: '#bc70ff', glowY: 2.2, glowR: 1.05, glowA: 0.55, moon: { x: 3.6, y: 7.6, r: 0.8, color: '#e8f6ff', crescent: true }, stars: 150, starColor: '#e8e0ff', clouds: [{ y: 5.0, color: '#8a5ad0', alpha: 0.3, n: 5 }] });
    addFloor({ style: 'grass', ground: 'grass', groundBright: '#8a7aa8', emissive: 0.32 });
    for (const s of [-1, 1]) {
      const sh = new THREE.Shape(); sh.moveTo(0, 0.2); sh.bezierCurveTo(s * 0.6, 2.6, s * 2.6, 3.2, s * 2.9, 1.2); sh.bezierCurveTo(s * 3.0, 0.2, s * 2.2, -0.2, s * 1.9, 0.1); sh.bezierCurveTo(s * 2.3, -0.9, s * 1.5, -2.2, s * 0.8, -1.5); sh.bezierCurveTo(s * 0.4, -1.0, s * 0.2, -0.4, 0, 0.2);
      const m1 = track(new THREE.MeshBasicMaterial({ color: '#bc70ff', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }));
      const w1 = new THREE.Mesh(track(new THREE.ShapeGeometry(sh)), m1); w1.position.set(0.2 * s, 3.3, -4.8); addEl(w1);
      const m2 = track(new THREE.MeshBasicMaterial({ color: '#72faff', transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }));
      const w2 = new THREE.Mesh(track(new THREE.ShapeGeometry(sh)), m2); w2.position.set(0.2 * s, 3.3, -4.7); w2.scale.setScalar(0.72); addEl(w2);
      const ph0 = s; updaters.push((dt, ctx) => { const f = Math.sin(ctx.et * 1.6 + ph0) * 0.09 + ctx.pulse * 0.05; w1.rotation.y = s * f; w2.rotation.y = s * f; w1.rotation.z = s * -0.08; w2.rotation.z = s * -0.08; m1.opacity = 0.38 + 0.25 * ctx.pulse; });
    }
    for (const [flx, flz, flc] of [[-2.7, -1.8, '#bc70ff'], [2.75, -1.9, '#72faff'], [-3.1, -3.3, '#ff8fe0'], [3.15, -3.4, '#bc70ff'], [-2.0, -3.8, '#72faff'], [2.1, -3.9, '#ff8fe0']]) {
      cyl(0.03, 0.045, 0.9, '#2f7a5a', flx, 0.45, flz, { r: 0.7 });
      for (let k = 0; k < 5; k++) { const a = k / 5 * TAU; sph(0.16, flc, flx + Math.cos(a) * 0.15, 1.0, flz + Math.sin(a) * 0.1, { sx: 1, sy: 1, sz: 0.4, r: 0.6, e: flc, ei: 0.75, flat: true }); }
      sph(0.09, '#fff3a8', flx, 1.01, flz + 0.04, { e: '#fff3a8', ei: 1.0, basic: true }); glow(flc, 1.7, flx, 1.0, flz, 0.5);
    }
    for (const s of [-1, 1]) { const pts = []; for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push(new THREE.Vector3(s * 1.2 + s * Math.sin(t * Math.PI) * 2.4, 0.2 + t * 4.8, -3.2)); } const curve = new THREE.CatmullRomCurve3(pts); const tube = new THREE.Mesh(track(new THREE.TubeGeometry(curve, 30, 0.045, 6, false)), std('#2f7a4a', { r: 0.7 })); addEl(tube); for (let i = 0; i < 7; i++) { const p = curve.getPoint(rnd(0.1, 1)); sph(0.1, i % 2 ? '#ff8fe0' : '#72faff', p.x, p.y, p.z, { e: '#ff8fe0', ei: 0.8, basic: true }); glow(i % 2 ? '#ff8fe0' : '#72faff', 0.8, p.x, p.y, p.z, 0.5); } }
    roundTrees([[-3.8, -5.4, 3.4], [3.9, -5.6, 3.6]], { canopy: ['#2f5a6e', '#3a6a8a', '#3a4f8a'], e: 0.12 });
    beams({ colors: ['#bc70ff', '#72faff'], count: 4, opacity: 0.16, top: 6.4, z: -2.6 });
    P_FLOAT('butterfly', ['#bc70ff', '#72faff', '#ff8fe0', '#ffe27a'], { count: 46, size: 0.3, opacity: 0.95, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.4, 5.6, -4.2, 2.2], sway: 1.1 });
    P_FLOAT('glow', ['#bc70ff', '#72faff', '#fff3a8'], { count: 40, size: 0.2, opacity: 0.55, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.6, 5.2, -4, 1.6], sway: 0.7, twinkle: true });
    fx = fireworks({ colors: ['#bc70ff', '#72faff', '#ff8fe0', '#ffffff'], style: 'chrysanthemum', every: 12 });
  } else if (id === 'kimcuong') {
    // ── Kim Cương: cung điện pha lê, tinh thể xoay lấp lánh, kim cương khổng lồ lơ lửng ──
    setSky({ top: '#050c20', mid: '#0c1e44', bot: '#1c386e', horizon: '#4a78b8', ground: '#081226', glow: '#9fdfff', glowY: 2.2, glowR: 1.1, glowA: 0.4, moon: { x: -3.5, y: 7.7, r: 1.0, color: '#dfeaff' }, stars: 200, starColor: '#dceeff', clouds: [{ y: 5.8, color: '#7aa0e0', alpha: 0.25, n: 5 }] });
    addFloor({ style: 'ice', ground: 'ice', groundBright: '#8ea4c8', emissive: 0.26, metal: 0.45 });
    crystals([[-2.9, 1.5, -2.9, 2.6, '#7fd4ff'], [-3.5, 0.8, -3.4, 1.5, '#8a9aff'], [-2.4, 0.5, -2.4, 0.9, '#b48cff'], [2.95, 1.6, -3.0, 2.7, '#8fe0ff'], [3.55, 0.85, -3.5, 1.5, '#e08cff'], [2.4, 0.5, -2.4, 0.9, '#7fd0ff'], [-1.3, 0.8, -4.9, 1.6, '#8fc8ff'], [1.3, 0.9, -5.0, 1.7, '#b49cff'], [0, 0.7, -5.7, 1.35, '#a8dcff']], '#7fd4ff', '#e08cff');
    const dia = mk(G_OCT(1), std('#a8e0ff', { e: '#5fc8ff', ei: 0.5, m: 0.5, r: 0.05, flat: true, op: 0.94 }), 0, 5.9, -3.6, 0.2, 0, 0.25, 0.5, 0.85, 0.5); glow('#9fdfff', 3.6, 0, 5.9, -3.6, 0.28);
    const dia2 = mk(G_OCT(1), std('#d8b8ff', { e: '#c48cff', ei: 0.5, m: 0.5, r: 0.05, flat: true, op: 0.94 }), -1.75, 6.4, -5.2, 0, 0, 0, 0.28, 0.5, 0.28); const dia3 = mk(G_OCT(1), std('#a8e0ff', { e: '#5fc8ff', ei: 0.5, m: 0.5, r: 0.05, flat: true, op: 0.94 }), 1.8, 6.5, -5.3, 0, 0, 0, 0.3, 0.52, 0.3);
    updaters.push((dt, ctx) => { dia.rotation.y = ctx.et * 0.5; dia.position.y = 6.2 + Math.sin(ctx.et * 0.7) * 0.16; dia2.rotation.y = -ctx.et * 0.7; dia3.rotation.y = ctx.et * 0.6; dia2.position.y = 6.8 + Math.sin(ctx.et * 0.8 + 1) * 0.14; dia3.position.y = 6.9 + Math.sin(ctx.et * 0.9 + 2) * 0.14; });
    columns([[-2.55, -2.1, 3.4], [2.55, -2.1, 3.4]], { color: '#9fc8ff', accent: '#d8ecff', glowC: '#7fd4ff', r: 0.16 });
    beams({ colors: ['#5fc8ff', '#c48cff', '#bfe8ff'], count: 4, opacity: 0.11, top: 6.4, z: -2.4 });
    P_FALL('diamond', ['#ffffff', '#cfefff', '#f2c0ff', '#9fdfff'], { count: 90, size: 0.24, blending: THREE.AdditiveBlending, area: [-3.8, 3.8, 0.2, 6.4, -4.2, 2.2], vMin: 0.15, vMax: 0.45, sway: 0.6 });
    P_FLOAT('spark', ['#ffffff', '#cfefff', '#f2c0ff'], { count: 60, size: 0.22, opacity: 0.85, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.8, 5.6, -4, 1.8], sway: 0.6, twinkle: true });
    fx = fireworks({ colors: ['#9fdfff', '#f2c0ff', '#ffffff'], style: 'star', every: 8 });
  } else if (id === 'bongbong') {
    // ── Đại Dương: dưới đáy biển, tia sáng, san hô, rong biển, đàn cá, bong bóng ──
    setSky({ top: '#062a44', mid: '#0c4a6a', bot: '#1a7a96', horizon: '#5ae0e0', ground: '#072a3a', glow: '#2fffe6', glowY: 3.2, glowR: 1.3, glowA: 0.6, stars: 0, clouds: [{ y: 7.6, color: '#bff7ff', alpha: 0.35, n: 5 }] });
    addFloor({ style: 'water', ground: 'underwater', groundBright: '#9ac8d8', emissive: 0.34, metal: 0.3 });
    beams({ colors: ['#2fffe6', '#88caff', '#bff7ff'], count: 5, opacity: 0.13, top: 8.2, z: -3.4, radius: 1.5, spread: 3.6, speed: 0.2 });
    for (const [cx2, cz2, cs, cc, ac] of [[-2.9, -2.0, 1.25, '#ff6b9d', '#ffd166'], [2.95, -2.2, 1.35, '#ff9a5a', '#ff6bd6'], [-3.3, -4.2, 1.1, '#ffd166', '#2fffe6'], [3.4, -4.4, 1.2, '#c07aff', '#ff9a5a'], [-2.0, -4.9, 0.95, '#ff6bd6', '#ffd166'], [2.1, -5.0, 1.0, '#2fffe6', '#88caff']]) coral(cx2, cz2, cs, cc, ac);
    for (const [sx, sz, sh] of [[-3.5, -1.2, 1.7], [-3.9, -2.6, 2.1], [3.6, -1.3, 1.8], [4.0, -2.8, 2.2], [-3.0, -5.4, 2.0], [3.1, -5.5, 2.1], [-1.6, -6.0, 1.6], [1.7, -6.2, 1.7]]) seaweed(sx, sz, sh, pick(['#2fae7a', '#3ac28a', '#1f8f6a', '#4fd09a']));
    for (const [rx2, rz2, rs] of [[-2.4, -3.4, 0.45], [2.5, -3.5, 0.5], [-1.3, -2.1, 0.3], [1.4, -2.2, 0.34], [0, -5.5, 0.6]]) sph(rs, '#1a4a66', rx2, rs * 0.55, rz2, { r: 0.9, flat: true, e: '#1a4a66', ei: 0.2, sx: 1.2, sy: 0.75, sz: 1 });
    for (const [fz, fr, fs, fcc] of [[-4.6, 2.7, 1.05, '#ffd166'], [-5.4, 3.3, 0.9, '#ff8fb3'], [-4.0, 2.1, 0.8, '#bff7ff']]) koi({ z: fz, rx: fr, rz: fr * 0.42, color: fcc, accent: '#ffffff', speed: 0.4, y: 0.9, s: fs });
    P_RISE('bubble', ['#bff7ff', '#ffffff', '#2fffe6', '#88caff'], { count: 130, size: 0.28, opacity: 0.85, blending: THREE.AdditiveBlending, area: [-3.8, 3.8, 0.1, 6.6, -4.6, 2.4], vMin: 0.35, vMax: 1.1, sway: 0.4 });
    P_FLOAT('glow', ['#88caff', '#2fffe6', '#ffffff'], { count: 36, size: 0.24, opacity: 0.5, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.6, 5.4, -4.4, 1.6], sway: 0.8, twinkle: true });
    fx = fireworks({ colors: ['#2fffe6', '#88caff', '#ffffff', '#bff7ff'], style: 'bubbles', every: 8 });
  } else if (id === 'saobang') {
    // ── Sao Băng: núi tuyết, hồ phản chiếu, mưa sao băng lướt ngang trời ──
    setSky({ top: '#04081c', mid: '#0c1840', bot: '#1e3470', horizon: '#4a6ab8', ground: '#08122e', glow: '#9fd0ff', glowY: 1.8, glowR: 1.0, glowA: 0.45, stars: 280, starColor: '#e8f2ff', milkyWay: { x: -1.5, y: 8.2, color: '#9fc0ff' }, moon: { x: 3.4, y: 7.8, r: 0.85, color: '#fff6dc', crescent: true }, mountains: [{ color: '#3a5696', y: 0.6, h: 5.6, peaks: 7, snow: '#e8f4ff' }, { color: '#1e3466', y: 0, h: 3.8, peaks: 9, snow: '#b8d4ff' }] });
    addFloor({ style: 'obsidian', ground: 'water', groundBright: '#6a8ab8', emissive: 0.32, metal: 0.45 });
    waterStrip({ y: -0.012, z: -8.0, w: 34, d: 12, color: '#63b9ff' });
    mountains3D([[-5.2, 6.4, 3.6], [5.4, 7.0, 3.8], [-1.6, 4.8, 2.8], [2.2, 5.2, 2.9], [7.5, 4.2, 2.8], [-7.6, 4.4, 2.9]], { color: '#16264e', snow: '#dff0ff', z: -12.5 });
    pines([[-3.3, -3.2, 3.6], [3.4, -3.5, 3.9], [-4.2, -5.4, 3.6], [4.3, -5.7, 3.8]], { leaf: '#163a52', leaf2: '#0f2a3e', snowCap: true });
    tent(2.25, -2.2, { color: '#ffb86b' });
    torch(-2.5, -1.9, { hh: 0.3, scale: 0.8, color: '#ffb347' });
    bigRing(0, 2.6, -4.8, 3.1, 0.045, '#9fd0ff', { arc: Math.PI, ei: 0.5 });
    beams({ colors: ['#63b9ff', '#ffeda9'], count: 2, opacity: 0.12, top: 6.4, z: -2.8, spread: 2.6 });
    shootingStars({ count: 12, colors: ['#ffffff', '#9fd8ff', '#ffe9a8'], z0: -10, z1: -4.5, speed: 12 });
    P_FLOAT('spark', ['#ffffff', '#9fd8ff', '#ffe9a8'], { count: 90, size: 0.2, opacity: 0.85, blending: THREE.AdditiveBlending, area: [-3.8, 3.8, 0.4, 6.2, -4.6, 2.2], sway: 0.6, twinkle: true });
    fx = fireworks({ colors: ['#63b9ff', '#ffeda9', '#ffffff'], style: 'star', every: 12 });
  } else if (id === 'hoanggia' || id === 'au06fx-hoanggia') {
    // ── Hoàng Gia: đại sảnh cột vàng, vòm vàng, đèn chùm pha lê, rèm nhung, vương miện ──
    setSky({ top: '#160c1e', mid: '#33180e', bot: '#5e3412', horizon: '#a86a20', ground: '#1c1008', glow: '#ffcf5a', glowY: 2.4, glowR: 1.05, glowA: 0.5, stars: 70, starColor: '#ffe9b8' });
    addFloor({ style: 'gold', ground: 'cobble', groundBright: '#b89a7a', emissive: 0.36, metal: 0.5 });
    const gm = new THREE.Mesh(G_PLANE(1.9, 10), track(new THREE.MeshBasicMaterial({ color: '#8a1420' }))); gm.rotation.x = -Math.PI / 2; gm.position.set(0, -0.02, -5.6); addEl(gm);
    columns([[-2.5, -2.2, 4.4], [2.5, -2.2, 4.4], [-3.0, -4.4, 4.8], [3.0, -4.4, 4.8]], { color: '#e8c87a', accent: '#fff1b8', glowC: '#ffe9a8', r: 0.23 });
    arch(0, -4.4, 6.0, 2.9, { color: '#e8c87a', accent: '#ffd77a', r: 0.12, glowC: '#ffe9a8', legs: false });
    arch(0, -2.2, 5.0, 3.4, { color: '#e8c87a', accent: '#fff1b8', r: 0.1, glowC: '#ffe9a8', legs: false });
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) cyl(0.16, 0.22, 5.6, i % 2 ? '#8a1420' : '#a81a28', s * (3.35 - i * 0.12), 2.8, -3.2 - i * 0.1, { r: 0.75, e: '#c0283a', ei: 0.12, seg: 10 });
    chandelier(-1.55, 5.6, -2.7, { color: '#ffe2a8', crystal: '#fff6d8', scale: 0.9 });
    chandelier(1.55, 5.6, -2.7, { color: '#ffe2a8', crystal: '#fff6d8', scale: 0.9 });
    const crown = mk(G_TORUS(0.6, 0.09, 8, 24), std('#ffd166', { e: '#ffcf5a', ei: 0.8, m: 0.8, r: 0.2 }), 0, 6.4, -3.3, Math.PI / 2, 0, 0);
    for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; cone(0.12, 0.42, '#ffd166', Math.cos(a) * 0.6, 6.4 + 0.24, -3.3 + Math.sin(a) * 0.6 * 0.3, { e: '#ffcf5a', ei: 0.8, m: 0.8, r: 0.2 }); }
    glow('#ffe9a8', 3.4, 0, 6.4, -3.3, 0.5);
    updaters.push((dt, ctx) => { crown.rotation.z = ctx.et * 0.2; });
    bunting(6.6, -3.4, ['#8a1420', '#ffd166', '#fff1b8', '#e8c87a']);
    beams({ colors: ['#ffb631', '#fff8c0', '#ffd166'], count: 4, opacity: 0.18, top: 6.6, z: -2.0 });
    P_FALL('spark', ['#ffe9a8', '#ffd166', '#fff8c0', '#ffffff'], { count: 100, size: 0.22, blending: THREE.AdditiveBlending, area: [-3.8, 3.8, 0.2, 6.4, -4.2, 2.4], vMin: 0.12, vMax: 0.4, sway: 0.6 });
    P_FLOAT('glow', ['#ffe9a8', '#ffd166'], { count: 50, size: 0.24, opacity: 0.55, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.8, 5.6, -4, 1.8], sway: 0.7, twinkle: true });
    fx = fireworks({ colors: ['#ffb631', '#fff8c0', '#ffd166', '#ffffff'], style: 'willow', every: 8 });
  } else if (id === 'samset') {
    // ── Sấm Sét: phố bão, mây giông 3D, tia chớp loé sáng, mưa ──
    setSky({ top: '#060a1a', mid: '#0e1a3a', bot: '#1c2e5e', horizon: '#3a5a9a', ground: '#080e1e', glow: '#61fdff', glowY: 2.4, glowR: 1.0, glowA: 0.4, stars: 30, starColor: '#cfe4ff', clouds: [{ y: 6.4, color: '#1a2648', alpha: 0.7, n: 7, scale: 1.4 }, { y: 8.4, color: '#101a36', alpha: 0.8, n: 7, scale: 1.7 }] });
    addFloor({ style: 'neon', ground: 'cobble', groundBright: '#5a6a9a', emissive: 0.34, metal: 0.5 });
    cityBack({ z: -10.5, n: 28, spread: 13, hMin: 1.8, hMax: 5.6, lit: ['#9fd8ff', '#61fdff', '#ffd166'], dark: '#0c1428', centerBoost: false });
    for (const s of [-1, 1]) { cyl(0.07, 0.1, 5.2, '#1a2440', s * 3.0, 2.6, -2.9, { m: 0.6, r: 0.4, e: '#5286ff', ei: 0.4 }); cyl(0.02, 0.03, 0.9, '#9fd8ff', s * 3.0, 5.6, -2.9, { e: '#61fdff', ei: 1.0, basic: true }); glow('#61fdff', 2.0, s * 3.0, 5.9, -2.9, 0.6); }
    cloudBank({ y: 6.9, z: -8.2, count: 9, s: 1.9, color: '#24345c', opacity: 0.95, spread: 11, drift: 0.5 });
    bigRing(0, 2.5, -4.6, 3.0, 0.05, '#5286ff', { arc: Math.PI, ei: 0.7 });
    lightningStrike({ color: '#cfe8ff', count: 5, every: [1.2, 2.8] });
    beams({ colors: ['#5286ff', '#61fdff'], count: 4, opacity: 0.2, top: 6.6, z: -2.2, speed: 0.8 });
    rain({ count: 460, color: '#9fc8ff', opacity: 0.36, speed: 15 });
    P_RISE('spark', ['#61fdff', '#9fd8ff', '#ffffff'], { count: 50, size: 0.2, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.2, 5.6, -4, 2], vMin: 0.4, vMax: 1.2, sway: 0.3 });
    fx = fireworks({ colors: ['#5286ff', '#61fdff', '#cfe8ff', '#ffffff'], style: 'crackle', every: 8 });
  } else if (id === 'cauvong') {
    // ── Cầu Vồng: trời kẹo ngọt, cầu vồng 3D rực rỡ, mây hồng, kẹo mút, sao ──
    setSky({ top: '#241c66', mid: '#5a3fa8', bot: '#e070b8', horizon: '#ffd0e8', ground: '#8a5ab8', glow: '#fff0fa', glowY: 1.8, glowR: 1.15, glowA: 0.5, stars: 130, starColor: '#ffffff', rainbow: { x: 0, y: 0.8, r: 6.2, alpha: 0.5, band: 0.36 }, clouds: [{ y: 7.2, color: '#ffffff', alpha: 0.45, n: 5, scale: 1.1 }, { y: 4.8, color: '#ffd0ee', alpha: 0.36, n: 5 }] });
    addFloor({ style: 'candy', ground: 'candy', groundBright: '#d8a8d8', emissive: 0.3 });
    rainbow3D(0, 1.4, -10.8, 5.0, 0.26);
    cloudRing({ radius: 3.25, count: 16, y: 0.05, s: 0.5, color: '#ffe8f6', opacity: 0.92 });
    cloudBank({ y: 1.4, z: -8.4, count: 6, s: 0.9, color: '#ffd8ee', opacity: 0.78, spread: 10, drift: 0.4 });
    cloudBank({ y: 4.4, z: -11.5, count: 6, s: 1.2, color: '#ffe8f6', opacity: 0.7, spread: 11, drift: 0.25 });
    for (const [sx, sz, sc, sw] of [[-2.9, -1.9, 1.1, '#ff8fd0'], [2.95, -2.1, 1.2, '#7effff'], [-3.3, -3.8, 0.95, '#ffe066'], [3.35, -4.0, 1.0, '#ffa8e8']]) {
      cyl(0.05, 0.06, 1.8 * sc, '#ffffff', sx, 0.9 * sc, sz, { r: 0.4, e: '#ffffff', ei: 0.2 });
      sph(0.42 * sc, sw, sx, 1.9 * sc, sz, { r: 0.35, e: sw, ei: 0.5, flat: true }); torus(0.28 * sc, 0.05 * sc, '#ffffff', sx, 1.9 * sc, sz, { e: '#ffffff', ei: 0.5, r: 0.4, ry: 0.4 }); glow(sw, 1.9 * sc, sx, 1.9 * sc, sz, 0.45);
    }
    for (let i = 0; i < 9; i++) { const x = -3.2 + i * 0.8, y = 5.8 - Math.sin(Math.PI * i / 8) * 0.5; sph(0.16, i % 2 ? '#ffe066' : '#7effff', x, y, -2.7, { e: i % 2 ? '#ffe066' : '#7effff', ei: 1.0, r: 0.4, flat: true, sy: 1.15 }); glow(i % 2 ? '#ffe066' : '#7effff', 1.0, x, y, -2.7, 0.55); }
    beams({ colors: ['#ff91d3', '#7effff', '#ffe066', '#c9a7ff'], count: 4, opacity: 0.16, top: 6.4, z: -2.6 });
    P_FALL('star', ['#ffffff', '#ffd0ee', '#bff7ff', '#fff3a8', '#e0d0ff'], { count: 110, size: 0.24, opacity: 0.9, blending: THREE.AdditiveBlending, area: [-3.8, 3.8, 0.2, 6.4, -4, 2.4], vMin: 0.15, vMax: 0.45, sway: 0.6 });
    P_FLOAT('glow', ['#ffd0ee', '#bff7ff', '#fff3a8', '#ffffff'], { count: 44, size: 0.24, opacity: 0.6, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.8, 5.4, -4, 1.6], sway: 0.7, twinkle: true });
    fx = fireworks({ colors: ['#ff91d3', '#7effff', '#ffe066', '#c9a7ff', '#ffffff'], style: 'chrysanthemum', every: 8 });
  } else if (id === 'lethanhhon') {
    // ── Lễ Thành Hôn: vòm hoa cưới, cột trắng, rèm voan bay, nhẫn vàng, hồ hoàng hôn ──
    setSky({ top: '#22225c', mid: '#644a8a', bot: '#e89888', horizon: '#ffe0b0', ground: '#6a5282', glow: '#ffe9b0', glowY: 1.6, glowR: 1.15, glowA: 0.48, sun: { x: 0.4, y: 2.4, r: 1.5, color: '#ffeec0' }, stars: 50, starColor: '#fff6e0', clouds: [{ y: 6.0, color: '#e8c8c0', alpha: 0.38, n: 5, scale: 1.1 }, { y: 7.8, color: '#d8c0f0', alpha: 0.3, n: 5 }] });
    addFloor({ style: 'marble', ground: 'cloud', groundBright: '#c4b8d4', emissive: 0.28 });
    waterStrip({ y: -0.012, z: -7.8, w: 34, d: 10, color: '#ffad96' });
    arch(0, -4.9, 5.0, 3.2, { color: '#fff3ea', accent: '#ffd9c8', r: 0.16, flowers: ['#ffffff', '#ffd0e0', '#ffadc0', '#fff0c0', '#ffc0d8'], glowC: '#ffe9d8' });
    columns([[-2.75, -2.2, 4.0], [2.75, -2.2, 4.0], [-3.1, -4.2, 4.4], [3.1, -4.2, 4.4]], { color: '#f6efe6', accent: '#ffd9c8', glowC: '#ffe9d8', r: 0.19 });
    for (const s of [-1, 1]) {
      const curtTex = track(tex(64, 128, (g, W, H) => { const gr = g.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, 'rgba(255,245,235,.05)'); gr.addColorStop(.5, 'rgba(255,245,235,.42)'); gr.addColorStop(1, 'rgba(255,245,235,.05)'); g.fillStyle = gr; g.fillRect(0, 0, W, H); for (let i = 0; i < W; i += 8) { g.strokeStyle = 'rgba(255,230,220,.22)'; g.beginPath(); g.moveTo(i, 0); g.lineTo(i + Math.sin(i) * 4, H); g.stroke(); } }));
      const cm = track(new THREE.MeshBasicMaterial({ map: curtTex, color: s < 0 ? '#fff0e8' : '#ffe4f0', transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false }));
      const mesh = new THREE.Mesh(track(new THREE.PlaneGeometry(1.5, 5.2, 8, 1)), cm); mesh.position.set(s * 2.45, 2.7, -3.1); mesh.rotation.y = -s * 0.5; addEl(mesh);
      const ph = s; updaters.push((dt, ctx) => { mesh.rotation.y = -s * 0.5 + Math.sin(ctx.et * 0.7 + ph) * 0.12; });
    }
    for (const [sx, sz, sy, sr, sc] of [[-2.75, -1.7, 1.5, 0.5, '#ffcf6a'], [2.85, -1.8, 1.75, 0.56, '#ffe2a0']]) {
      const rg = torus(sr, 0.07, sc, sx, sy, sz, { e: sc, ei: 0.8, m: 0.85, r: 0.2, ry: 0.4 });
      glow(sc, sr * 5, sx, sy, sz, 0.45);
      updaters.push((dt, ctx) => { rg.rotation.y = ctx.et * 0.6 + sx; rg.position.y = sy + Math.sin(ctx.et * 0.9 + sx) * 0.12; });
    }
    for (const [bx, bz, bc] of [[-2.95, -3.3, '#ffd0e0'], [3.0, -3.4, '#fff0c0'], [-2.3, -1.2, '#ffadc0'], [2.35, -1.2, '#ffffff']]) {
      cyl(0.32, 0.26, 0.44, '#fff3ea', bx, 0.22, bz, { r: 0.6, m: 0.1 }); for (let k = 0; k < 7; k++) sph(rnd(0.18, 0.3), bc, bx + rnd(-0.26, 0.26), 0.55 + rnd(0, 0.38), bz + rnd(-0.2, 0.2), { r: 0.85, flat: true, e: bc, ei: 0.25 }); for (let k = 0; k < 5; k++) sph(rnd(0.14, 0.24), '#3f8f5a', bx + rnd(-0.3, 0.3), 0.45 + rnd(0, 0.2), bz + rnd(-0.2, 0.2), { r: 0.85, flat: true, e: '#3f8f5a', ei: 0.15 }); glow(bc, 2.2, bx, 0.75, bz, 0.3);
    }
    bigRing(0, 2.8, -5.4, 3.2, 0.045, '#fff0c0', { arc: Math.PI, ei: 0.45 });
    beams({ colors: ['#ffad96', '#fff0b8', '#ffd0e0'], count: 4, opacity: 0.09, top: 6.4, z: -2.4 });
    P_FALL('petal', ['#ffd0e0', '#ffffff', '#ffadc0', '#fff0c0'], { count: 130, size: 0.22, area: [-3.8, 3.8, 0.2, 6.4, -4.2, 2.4], vMin: 0.22, vMax: 0.6, sway: 0.65 });
    P_FLOAT('glow', ['#fff0c0', '#ffd0e0', '#ffffff'], { count: 44, size: 0.22, opacity: 0.6, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.8, 5.6, -4, 1.6], sway: 0.7, twinkle: true });
    fx = fireworks({ colors: ['#ffad96', '#fff0b8', '#ffd0e0', '#ffffff'], style: 'willow', every: 12 });
  } else if (id === 'au06-atlantis') {
    // ── Atlantis dưới đáy biển (au06.online): cung điện dưới biển, Poseidon giơ đinh ba gọi sét, sứa/cá heo/cá đuối/rùa/cá voi phát sáng ──
    setSky({ top: '#02101e', mid: '#062a4a', bot: '#0a4a6a', horizon: '#1a8aa8', ground: '#041826', glow: '#5fe8ff', glowY: 2.2, glowR: 1.2, glowA: 0.6, stars: 0, clouds: [{ y: 8.6, color: '#123e6e', alpha: 0.65, n: 8, scale: 1.6 }, { y: 6.6, color: '#0c3058', alpha: 0.6, n: 7, scale: 1.4 }, { y: 10.2, color: '#1a4e86', alpha: 0.45, n: 6, scale: 1.8 }] });
    addFloor({ style: 'water', ground: 'underwater', groundBright: '#8ac6d8', emissive: 0.34, metal: 0.3 });
    waterStrip({ y: -0.02, z: -8.6, w: 34, d: 8, color: '#22d3ee' });
    box(6.4, 0.5, 2.4, '#2e6a80', 0, 0.5, -6.6, { r: 0.6, e: '#5fd8ff', ei: 0.22 });
    columns([[-2.7, -5.4, 4.6], [-1.6, -5.6, 5.2], [1.6, -5.6, 5.2], [2.7, -5.4, 4.6]], { color: '#7fb8c8', accent: '#ffd27a', glowC: '#7cf0ff', r: 0.22 });
    box(5.6, 0.45, 2.0, '#245a70', 0, 5.55, -5.8, { r: 0.5, e: '#5fd8ff', ei: 0.25 });
    cone(2.3, 1.6, '#d9a441', 0, 6.55, -5.8, { seg: 4, ry: Math.PI / 4, r: 0.45, flat: true, e: '#ffd27a', ei: 0.35 });
    for (const s of [-1, 1]) { cyl(0.5, 0.62, 4.2, '#5fa0b8', s * 2.3, 2.6, -6.9, { r: 0.5, e: '#5fd8ff', ei: 0.25 }); cone(0.75, 1.1, '#d9a441', s * 2.3, 5.25, -6.9, { seg: 6, r: 0.45, flat: true, e: '#ffd27a', ei: 0.35 }); }
    glow('#7cf0ff', 5.5, 0, 3.0, -6.8, 0.4);
    const pc = '#5aa8c8', px = -0.8, pz = -8.4;
    cyl(1.15, 1.55, 3.4, pc, px, 2.0, pz, { r: 0.65, e: '#2f8ab8', ei: 0.3, m: 0.15 });
    sph(0.86, pc, px, 4.25, pz, { r: 0.65, e: '#2f8ab8', ei: 0.3 });
    for (let i = 0; i < 5; i++) cone(0.17, 0.72, '#ffd27a', px - 0.68 + i * 0.34, 5.22 + (i % 2) * 0.14, pz, { e: '#ffd27a', ei: 0.8, m: 0.6, r: 0.3 });
    mk(G_CYL(0.32, 0.42, 2.4, 10), std(pc, { r: 0.6, e: '#2f8ab8', ei: 0.3 }), px + 1.15, 3.35, pz + 0.15, 0, 0, -0.95);
    const tx2 = px + 2.28, tz2 = pz + 0.55;
    cyl(0.09, 0.12, 5.4, '#ffd27a', tx2, 4.5, tz2, { e: '#ffe27a', ei: 0.85, m: 0.7, r: 0.25 });
    for (const [off, hh, yy] of [[0, 2.0, 7.55], [0.36, 1.5, 7.3], [-0.36, 1.5, 7.3]]) cyl(0.05, 0.075, hh, '#ffd27a', tx2 + off, yy, tz2, { e: '#ffe27a', ei: 0.95, m: 0.7, r: 0.25 });
    box(0.92, 0.12, 0.12, '#ffd27a', tx2, 6.85, tz2, { e: '#ffe27a', ei: 0.9, m: 0.7 });
    glow('#ffe27a', 3.4, tx2, 7.2, tz2, 0.6);
    jellyfish(-2.3, 4.4, -4.6, 1.1, '#7cf0ff'); jellyfish(2.5, 3.6, -4.9, 1.2, '#c9a7ff'); jellyfish(-1.2, 5.6, -6.4, 0.85, '#7cffd9'); jellyfish(1.6, 5.2, -6.8, 0.9, '#ff9ad8'); jellyfish(3.3, 4.9, -6.0, 0.7, '#9fe8ff'); jellyfish(-3.3, 5.8, -6.0, 0.75, '#7cf0ff');
    manta(-1.6, -4.4, 1.15, '#3ab8d8', 3.9, 2.2, 0.32); manta(1.8, -5.2, 1.0, '#6a9af0', 4.6, 2.0, -0.28); manta(0.2, -6.2, 0.85, '#8fd8ff', 5.4, 1.6, 0.24);
    dolphin({ x: 0, z: -4.0, rx: 2.3, rz: 1.1, y0: 0.35, jump: 1.9, speed: 0.55, s: 1.15, color: '#7fd8ff' });
    dolphin({ x: 0, z: -5.2, rx: 2.9, rz: 1.3, y0: 0.3, jump: 1.5, speed: -0.42, s: 0.95, color: '#9fe8ff' });
    turtle(-6.4, 1.05, 2.6, 1.0, 0.26); turtle(-7.4, 0.85, 3.2, 1.2, -0.2);
    whale(-2.6, 5.4, -10.8, 2.2, '#2f6a98'); whale(3.2, 6.6, -12.0, 1.6, '#3a7ab0');
    crystals([[-2.9, 0.8, -2.4, 1.6, '#7cf0ff'], [2.95, 0.9, -2.5, 1.7, '#c9a7ff'], [-3.4, 0.5, -3.4, 1.0, '#7cffd9'], [3.45, 0.55, -3.5, 1.05, '#9fe8ff'], [0, 0.6, -4.9, 1.1, '#bff7ff']], '#7cf0ff', '#c9a7ff');
    lightningStrike({ color: '#cfe8ff', count: 5, every: [1.0, 2.4] });
    beams({ colors: ['#22d3ee', '#7c5cff', '#7cf0ff'], count: 5, opacity: 0.14, top: 8.0, z: -3.2, radius: 1.3, spread: 3.2, speed: 0.25 });
    P_RISE('bubble', ['#bff7ff', '#ffffff', '#22d3ee', '#c9a7ff'], { count: 130, size: 0.26, opacity: 0.85, blending: THREE.AdditiveBlending, area: [-3.8, 3.8, 0.1, 6.4, -4.8, 2.2], vMin: 0.35, vMax: 1.1, sway: 0.4 });
    P_FLOAT('glow', ['#7cf0ff', '#c9a7ff', '#ffffff'], { count: 44, size: 0.22, opacity: 0.55, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.6, 5.6, -4.4, 1.6], sway: 0.8, twinkle: true });
    fx = fireworks({ colors: ['#22d3ee', '#7c5cff', '#bff7ff', '#ffffff'], style: 'bubbles', every: 8 });
  } else if (id === 'au06-west') {
    // ── Cowboy hoàng hôn (au06.online): sa mạc dưới hoàng hôn đỏ, mặt trời vàng khổng lồ, saloon, tàu hỏa, ngựa, xương rồng, mũ cao bồi ──
    setSky({ top: '#2a0820', mid: '#7a1a24', bot: '#ff5a1a', horizon: '#ffb02a', ground: '#5a1a12', glow: '#ffcf5a', glowY: 2.2, glowR: 1.25, glowA: 0.85, sun: { x: 0, y: 3.2, r: 2.1, color: '#ffd166' }, stars: 0, clouds: [{ y: 6.6, color: '#ff8a3d', alpha: 0.4, n: 6, scale: 1.3 }, { y: 8.6, color: '#c83a3a', alpha: 0.35, n: 6, scale: 1.5 }], mountains: [{ color: '#6a2418', y: 0.2, h: 3.2, peaks: 7, profile: (t) => 0.75 + 0.25 * Math.cos(t * 6) }, { color: '#3a1410', y: 0, h: 2.0, peaks: 9 }] });
    addFloor({ style: 'wood', ground: 'sand', groundBright: '#b88a5a', emissive: 0.3 });
    const sz0 = -6.2;
    box(5.6, 2.7, 2.2, '#6a3a22', 0, 1.35, sz0, { r: 0.85, e: '#ff7a2a', ei: 0.1 });
    box(6.2, 0.35, 2.6, '#3a2014', 0, 2.85, sz0, { r: 0.85, e: '#ff8a3d', ei: 0.12 });
    box(6.3, 0.16, 2.8, '#8a4a2a', 0, 3.08, sz0 + 0.05, { r: 0.8 });
    for (const cx of [-2.7, -0.9, 0.9, 2.7]) cyl(0.09, 0.11, 2.5, '#4a2a18', cx, 1.25, sz0 + 1.2, { r: 0.85 });
    box(6.0, 0.14, 1.3, '#7a3f24', 0, 2.55, sz0 + 0.9, { r: 0.8, rx: 0.12 });
    box(0.9, 1.7, 0.08, '#2a140c', 0, 1.0, sz0 + 1.12);
    for (const wx of [-1.9, 1.9]) box(0.9, 0.8, 0.06, '#ffcf6a', wx, 1.55, sz0 + 1.12, { e: '#ffb347', ei: 0.9, r: 0.5 });
    box(3.0, 0.7, 0.12, '#2a140c', 0, 3.55, sz0 + 1.15, { r: 0.8 });
    const signTex = track(tex(256, 64, (g, W, H) => { g.fillStyle = '#2a140c'; g.fillRect(0, 0, W, H); g.strokeStyle = '#ffd166'; g.lineWidth = 4; g.strokeRect(4, 4, W - 8, H - 8); g.font = 'bold 40px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffd166'; g.shadowColor = '#ff8a3d'; g.shadowBlur = 12; g.fillText('SALOON', W / 2, H / 2 + 2); }));
    const sign = new THREE.Mesh(track(new THREE.PlaneGeometry(2.9, 0.66)), track(new THREE.MeshBasicMaterial({ map: signTex, transparent: true, toneMapped: false, fog: false })));
    sign.position.set(0, 3.55, sz0 + 1.23); addEl(sign);
    glow('#ffb347', 5.0, 0, 2.2, sz0 + 1.3, 0.35);
    cactus(-2.85, -1.9, 1.1); cactus(2.95, -2.1, 1.2); cactus(-3.5, -4.2, 0.95); cactus(3.6, -4.4, 1.0); cactus(-1.9, -4.9, 0.7);
    horse(-2.2, -3.1, 0.5, '#5a3420'); horse(2.25, -3.3, -0.5, '#7a4a2a'); horse(0.6, -4.4, 0.1, '#3a2418');
    cowboyHat(-1.5, 4.2, -2.4, '#8a5a30'); cowboyHat(1.3, 4.7, -2.9, '#6a4426'); cowboyHat(0.2, 5.0, -3.3, '#a06a3a'); cowboyHat(2.4, 4.1, -2.2, '#7a4a28');
    tumbleweed(-1.6, 0.9); tumbleweed(-2.6, 0.65);
    westTrain();
    beams({ colors: ['#ff8a3d', '#ffd166'], count: 3, opacity: 0.14, top: 6.4, z: -2.6, spread: 2.8 });
    P_FALL('petal', ['#ffb347', '#ff8a3d', '#e8c48a'], { count: 80, size: 0.17, area: [-3.8, 3.8, 0.2, 6.0, -4, 2.4], vMin: 0.2, vMax: 0.55, sway: 0.5 });
    P_FLOAT('glow', ['#ffd166', '#ff8a3d', '#ffb347'], { count: 36, size: 0.2, opacity: 0.5, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.6, 5.2, -4.2, 1.4], sway: 0.7, twinkle: true });
    fx = fireworks({ colors: ['#ff8a3d', '#ffd166', '#ff5a1a', '#fff1b8'], style: 'chrysanthemum', every: 12 });
  } else if (id === 'au06-tetpond') {
    // ── Hồ sen hoa đăng (au06.online): đêm giao thừa trên hồ sen, hoa đăng trôi quanh chân, cổng Tết, mai đào nở rộ, pháo hoa ──
    setSky({ top: '#0a0a28', mid: '#1e1a52', bot: '#3a2a6a', horizon: '#8a3a52', ground: '#100c24', glow: '#ff5a4a', glowY: 2.0, glowR: 1.1, glowA: 0.5, moon: { x: 0, y: 6.9, r: 1.7, color: '#fff3c4' }, stars: 170, starColor: '#ffe9c8' });
    addFloor({ style: 'red', ground: 'water', groundBright: '#8a94a8', emissive: 0.32 });
    waterStrip({ y: -0.02, z: -7.4, w: 34, d: 11, color: '#ffbc44' });
    for (const s of [-1, 1]) { cyl(0.2, 0.24, 4.3, '#c0281c', s * 1.9, 2.15, -6.2, { r: 0.6, e: '#ff4030', ei: 0.2 }); box(0.55, 0.24, 0.55, '#ffd166', s * 1.9, 0.12, -6.2, { m: 0.5, r: 0.4 }); }
    box(4.7, 0.28, 0.34, '#b02a1c', 0, 4.42, -6.2); box(4.2, 0.22, 0.3, '#ffcf5a', 0, 4.72, -6.2, { m: 0.4, r: 0.4, e: '#ffcf5a', ei: 0.3 });
    for (const [cx, cw, cy] of [[-1.9, 2.0, 4.55], [1.9, 2.0, 4.55], [0, 1.9, 5.0]]) cone(cw * 0.62, 0.72, '#e0a02a', cx, cy + 0.3, -6.2, { seg: 4, ry: Math.PI / 4, r: 0.55, flat: true, e: '#ffcf5a', ei: 0.25 });
    box(2.2, 0.12, 0.3, '#b02a1c', 0, 4.98, -6.2);
    for (const s of [-1, 1]) lantern3D(s * 1.9, 5.3, -5.9, { color: '#ff3a2a', size: 0.32 });
    stringLights(-3.4, 3.4, 5.7, -3.0, { sag: 0.65, count: 13, colors: ['#ff403c', '#ffd95b', '#ff7a3a'], size: 0.62 });
    sakuraTree(-2.95, -3.5, 3.7, { canopy: ['#ffc21a', '#ffcf3a', '#ffaa00', '#ffdc5a'] });
    sakuraTree(3.0, -3.7, 3.8, { canopy: ['#ff6aa8', '#ff85bb', '#f05a98', '#ffa3cf'] });
    sakuraTree(-3.8, -5.4, 3.4, { canopy: ['#ff6aa8', '#ff85bb', '#f05a98', '#ffa3cf'] });
    bridge(0, -5.6, 7.2, '#8e4a2a', '#ffcf6a');
    for (const [lx, lz, lr] of [[-2.6, -4.2, 0.46], [2.7, -4.3, 0.5], [-1.2, -5.0, 0.4], [1.3, -5.1, 0.42], [0.2, -3.9, 0.36], [-3.3, -3.0, 0.4], [3.35, -3.1, 0.42]]) lilyPad(lx, lz, lr, pick(['#2f8f5f', '#3aa66a', '#257a52']));
    lotusFlower(-2.5, 0.03, -4.2, 1.1, '#ff8fb8', '#ffe27a'); lotusFlower(2.6, 0.03, -4.3, 1.05, '#ffc0da', '#ffe27a'); lotusFlower(-1.2, 0.03, -5.0, 0.9, '#ff7fb3', '#ffe27a'); lotusFlower(1.35, 0.03, -5.1, 0.95, '#ffb7d6', '#ffe27a'); lotusFlower(0.2, 0.03, -3.9, 0.85, '#ff9ec7', '#ffe27a');
    for (let i = 0; i < 12; i++) floatingLantern(rnd(-2.4, 2.4), rnd(-5.6, -3.6), rnd(0.75, 1.05), pick(['#ffbc44', '#ff90cd', '#ffd27a', '#ff5a4a']), '#fff1b8', rnd(1.2, 2.2), rnd(0.4, 0.8), rnd(0.08, 0.16));
    for (let i = 0; i < 10; i++) lantern3D(rnd(-3.2, 3.2), rnd(0.6, 4.0), rnd(-6.8, -4.2), { color: pick(['#ffbc44', '#ff5a4a', '#ffd27a', '#ff90cd']), size: rnd(0.16, 0.24), rise: true, speed: 0.15, sway: 0.18, topY: 5.6 });
    bigRing(0, 2.6, -4.8, 3.0, 0.05, '#ffcf6a', { arc: Math.PI, ei: 0.5 });
    beams({ colors: ['#ff5a4a', '#ffcf6a'], count: 2, opacity: 0.12, top: 6.4, z: -2.8, spread: 2.6 });
    P_RISE('lantern', ['#ffbc44', '#ff5a4a', '#ffd27a', '#fff1b8'], { count: 56, size: 0.24, area: [-3.8, 3.8, 0.2, 6.0, -5.4, 1.4], vMin: 0.2, vMax: 0.5, sway: 0.4 });
    P_FALL('petal', ['#ff8fb8', '#ffe066', '#ffc0da', '#fff1b8'], { count: 70, size: 0.2, area: [-3.8, 3.8, 0.2, 6.0, -4.2, 2.4], vMin: 0.2, vMax: 0.5, sway: 0.6 });
    P_FLOAT('glow', ['#ffbc44', '#ffe9a8', '#ff90cd'], { count: 36, size: 0.2, opacity: 0.55, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.6, 5.0, -4.6, 1.4], sway: 0.7, twinkle: true });
    fx = fireworks({ colors: ['#ff5a4a', '#ffcf6a', '#ff90cd', '#ffffff'], style: 'willow', every: 8 });
  } else if (id === 'au06-tettown') {
    // ── Giao thừa ấm (au06.online): phố cổ đèn lồng bên ao nước ngọc lục, tre, đá rêu, đom đóm, lì xì rơi ──
    setSky({ top: '#07161e', mid: '#0e2e36', bot: '#1a4a46', horizon: '#3a6a4a', ground: '#08161a', glow: '#ffb347', glowY: 2.0, glowR: 0.95, glowA: 0.45, moon: { x: 3.5, y: 7.6, r: 0.8, color: '#fff3da', crescent: true }, stars: 160, starColor: '#e8f6e0' });
    addFloor({ style: 'stone', ground: 'grass', groundBright: '#7a9a8a', emissive: 0.28 });
    waterStrip({ y: -0.015, z: -6.6, w: 18, d: 5.6, color: '#2adf9a' });
    for (const [hx, hz, hw, hh] of [[-3.4, -6.0, 2.8, 2.5], [0.1, -8.0, 3.0, 2.9], [3.5, -6.2, 2.8, 2.6]]) {
      box(hw, hh, 1.7, '#3a2a26', hx, hh / 2, hz, { r: 0.85, e: '#ff8a3a', ei: 0.1 });
      cone(hw * 0.78, 1.05, '#5a3a2a', hx, hh + 0.5, hz, { seg: 4, ry: Math.PI / 4, r: 0.75, flat: true, e: '#ffb347', ei: 0.18 });
      for (let k = 0; k < 3; k++) box(0.46, 0.56, 0.03, '#ffcf8a', hx + rnd(-0.8, 0.8), rnd(0.8, hh - 0.4), hz + 0.87, { basic: true });
    }
    stringLights(-3.5, 3.5, 5.5, -2.7, { sag: 0.6, count: 11, colors: ['#ff5a4a', '#ffd166', '#ff9a3a'], size: 0.68 });
    for (let i = 0; i < 9; i++) lantern3D(-2.9 + i * 0.72, 5.5 - Math.sin(Math.PI * i / 8) * 0.6, -2.7 + rnd(-0.08, 0.08), { color: pick(['#ff5a4a', '#ffd166', '#ff9a3a', '#ff3a2a']), size: 0.28 });
    bambooCluster(-3.2, -3.3, 4.2); bambooCluster(3.3, -3.5, 4.4); bambooCluster(-3.8, -5.0, 3.8); bambooCluster(3.9, -5.2, 4.0);
    for (const [rx2, rz2, rs] of [[-2.5, -5.0, 0.5], [2.6, -5.1, 0.55], [-1.4, -6.1, 0.4], [1.5, -6.2, 0.42], [0.2, -5.6, 0.36]]) sph(rs, '#3a6a4a', rx2, rs * 0.5, rz2, { r: 0.9, flat: true, sx: 1.25, sy: 0.7, sz: 1, e: '#2a8a5a', ei: 0.2 });
    for (const [lx, lz] of [[-2.4, -4.5], [2.5, -4.6], [-1.2, -5.2], [1.3, -5.3]]) lilyPad(lx, lz, 0.42, '#2f8f5f');
    koi({ z: -5.4, rx: 1.8, rz: 0.8, color: '#ff7a3a', accent: '#ffffff', speed: 0.45, s: 0.9 });
    bigRing(0, 2.5, -4.8, 2.9, 0.05, '#ffcf6a', { arc: Math.PI, ei: 0.5 });
    beams({ colors: ['#ff5a4a', '#ffcf6a'], count: 2, opacity: 0.11, top: 6.4, z: -2.8, spread: 2.6 });
    P_FLOAT('glow', ['#fff7a8', '#d8ffa0', '#ffd166'], { count: 70, size: 0.2, opacity: 0.9, blending: THREE.AdditiveBlending, area: [-3.8, 3.8, 0.4, 5.0, -4.6, 2.0], sway: 1.1, twinkle: true });
    P_FALL('confetti', ['#e02a1e', '#ff4030', '#ffd166', '#ffcf5a'], { count: 70, size: 0.18, area: [-3.8, 3.8, 0.2, 6.0, -4.0, 2.2], vMin: 0.3, vMax: 0.75, sway: 0.6 });
    fx = fireworks({ colors: ['#ff5a4a', '#ffd166', '#ff9a3a', '#ffffff'], style: 'willow', every: 12 });
  } else if (id === 'au06-noel3') {
    // ── Lâu đài băng Giáng Sinh (au06.online): sàn băng dưới cực quang, cây thông lớn, lâu đài băng, nhà gỗ, ông già Noel + xe trượt bay ──
    setSky({ top: '#06122c', mid: '#0e2a5a', bot: '#1e4a8a', horizon: '#7ac0ff', ground: '#081a36', glow: '#9fe0ff', glowY: 2.0, glowR: 1.1, glowA: 0.5, moon: { x: -3.5, y: 7.6, r: 0.95, color: '#f2f8ff' }, stars: 180, starColor: '#e8f4ff', aurora: [['#7dffcf', 8.6, 0.9, 0.4], ['#7db8ff', 9.8, 0.7, 2.1], ['#c78cff', 8.9, 0.6, 4.0]] });
    auroraBands(['#7dffcf', '#7db8ff', '#c78cff'], -13, 7.4);
    addFloor({ style: 'ice', ground: 'snow', groundBright: '#a8b8d8', emissive: 0.3, metal: 0.35 });
    for (const [tx, th, tw, tz] of [[-2.9, 4.6, 0.72, -8.2], [-1.8, 3.4, 0.5, -7.4], [2.9, 4.8, 0.74, -8.4], [1.9, 3.5, 0.52, -7.6]]) {
      cyl(tw * 0.55, tw * 0.62, th, '#bfe4ff', tx, th / 2, tz, { r: 0.3, m: 0.2, e: '#70dfff', ei: 0.35, op: 0.94 });
      cone(tw * 0.8, tw * 2.1, '#e4fcff', tx, th + tw * 1.05, tz, { seg: 6, r: 0.25, e: '#bff0ff', ei: 0.5, op: 0.95 });
      glow('#bff0ff', tw * 4, tx, th + 0.4, tz, 0.4);
      for (let k = 0; k < 2; k++) box(0.14, 0.26, 0.04, '#ffe9a8', tx + rnd(-0.2, 0.2), th * rnd(0.4, 0.8), tz + tw * 0.58, { basic: true });
    }
    (() => {
      const cx = 0.1, cz = -5.6, h = 5.2;
      pines([[cx, cz, h]], { leaf: '#1a6a48', leaf2: '#114a34', snowCap: true, lights: ['#ff4a4a', '#ffe27a', '#5ee0ff', '#6fe39a', '#ff8fb3', '#ffffff'] });
      const star = new THREE.Mesh(G_OCT(0.34), std('#ffe27a', { e: '#ffd166', ei: 1.1, m: 0.5, r: 0.3 })); star.position.set(cx, 1.02 * h + 0.2, cz); star.scale.set(1, 1.35, 1); addEl(star);
      glow('#ffe27a', 3.0, cx, 1.02 * h + 0.25, cz, 0.65);
    })();
    const hx = 2.45, hz = -4.4;
    box(1.7, 1.25, 1.3, '#6a4426', hx, 0.62, hz, { r: 0.85, e: '#ff8a3d', ei: 0.12 });
    cone(1.35, 0.85, '#f4fbff', hx, 1.62, hz, { seg: 4, ry: Math.PI / 4, r: 0.85, flat: true, e: '#ffffff', ei: 0.3 });
    box(0.34, 0.5, 0.04, '#ffcf7a', hx - 0.3, 0.62, hz + 0.67, { basic: true }); box(0.34, 0.44, 0.04, '#ffcf7a', hx + 0.32, 0.68, hz + 0.67, { basic: true });
    glow('#ffb347', 2.0, hx, 0.9, hz + 0.8, 0.4);
    santaSleigh();
    crystals([[-3.2, 0.55, -1.8, 0.9, '#dff6ff'], [3.2, 0.6, -1.9, 0.95, '#e8f8ff'], [-2.3, 0.35, -3.6, 0.62, '#bff0ff'], [2.3, 0.4, -3.8, 0.66, '#c8f2ff']]);
    pines([[-3.7, -3.6, 2.9], [3.8, -3.8, 3.1]], { leaf: '#1c6a52', leaf2: '#124a3e', snowCap: true, lights: ['#ff4a4a', '#ffe27a', '#5ee0ff'] });
    giftBox(-2.1, -1.7, 0.5, '#ff4a5a', '#ffe27a'); giftBox(-2.65, -1.25, 0.38, '#3aa66a', '#ffffff'); giftBox(2.2, -2.4, 0.42, '#5ee0ff', '#ff8fb3');
    const sx2 = 1.55, sz2 = -2.2; sph(0.3, '#f4f9ff', sx2, 0.3, sz2, { r: 0.6, e: '#bfe0ff', ei: 0.25 }); sph(0.22, '#f4f9ff', sx2, 0.72, sz2, { r: 0.6 }); sph(0.16, '#ffffff', sx2, 1.0, sz2, { r: 0.6 }); cone(0.035, 0.13, '#ff8a2a', sx2, 1.0, sz2 + 0.18, { rx: Math.PI / 2, r: 0.5 }); cyl(0.14, 0.16, 0.18, '#2a3a5a', sx2, 1.21, sz2); cyl(0.2, 0.2, 0.04, '#2a3a5a', sx2, 1.12, sz2);
    bigRing(0, 2.8, -4.6, 3.0, 0.05, '#bff0ff', { arc: Math.PI, ei: 0.5 });
    beams({ colors: ['#4aa8ff', '#e0f2fe', '#ff5a5a'], count: 4, opacity: 0.11, top: 6.4, z: -2.8 });
    P_FALL('snow', ['#ffffff', '#dff2ff', '#bfe0ff'], { count: 190, size: 0.18, area: [-3.8, 3.8, 0.2, 6.6, -4.4, 2.6], vMin: 0.3, vMax: 0.85, sway: 0.5 });
    P_FLOAT('glow', ['#ffe27a', '#ffffff', '#bfe0ff'], { count: 36, size: 0.22, opacity: 0.55, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.8, 5.4, -4, 1.6], sway: 0.7, twinkle: true });
    fx = fireworks({ colors: ['#ffffff', '#ff4a5a', '#6fe39a', '#ffe27a'], style: 'chrysanthemum', every: 10 });
  } else if (id === 'au06-noel2') {
    // ── Hội chợ Giáng Sinh (au06.online): vòng quay khổng lồ, vòng xoay ngựa gỗ, pháo hoa quanh sàn băng bông tuyết phát sáng ──
    setSky({ top: '#08102c', mid: '#16225a', bot: '#2a2a7a', horizon: '#6a4aa0', ground: '#0a1230', glow: '#ff9ad8', glowY: 2.2, glowR: 1.1, glowA: 0.5, moon: { x: 3.4, y: 8.0, r: 0.75, color: '#fff3d8', crescent: true }, stars: 190, starColor: '#e8ecff', aurora: [['#ff8fd0', 8.8, 0.7, 0.6], ['#7db8ff', 9.6, 0.6, 2.4]] });
    auroraBands(['#ff8fd0', '#7db8ff', '#c78cff'], -13.5, 7.6);
    addFloor({ style: 'snow', ground: 'snow', groundBright: '#9fb4dc', emissive: 0.32, metal: 0.3 });
    ferrisWheel(-1.5, 4.3, -8.0, 2.25);
    carousel(2.1, -4.6, 1.15);
    pines([[-3.6, -3.4, 3.2], [3.75, -6.0, 3.4], [-3.9, -5.8, 3.5], [3.6, -2.6, 2.7]], { leaf: '#1a6650', leaf2: '#114a3c', snowCap: true, lights: ['#ff4a4a', '#ffe27a', '#5ee0ff', '#6fe39a', '#ff8fb3', '#ffffff'] });
    const tx3 = -2.6, tz3 = -5.2;
    box(1.2, 0.9, 0.9, '#f4f0ea', tx3, 0.45, tz3, { r: 0.7 }); box(1.26, 0.16, 0.96, '#d92b3a', tx3, 0.9, tz3, { r: 0.6, e: '#ff4a5a', ei: 0.2 });
    for (let k = 0; k < 4; k++) box(0.26, 0.28, 0.05, k % 2 ? '#ff8fb3' : '#ffe27a', tx3 - 0.42 + k * 0.28, 1.08, tz3 + 0.5, { rz: k % 2 ? 0.6 : -0.6, basic: true });
    giftBox(2.05, -2.4, 0.5, '#ff4a5a', '#ffe27a'); giftBox(2.6, -2.0, 0.4, '#3aa66a', '#ffffff'); giftBox(-2.0, -1.8, 0.45, '#ffd166', '#5ee0ff');
    const sx3 = 2.85, sz3 = -1.35; sph(0.34, '#f4f9ff', sx3, 0.34, sz3, { r: 0.6, e: '#bfe0ff', ei: 0.25 }); sph(0.25, '#f4f9ff', sx3, 0.82, sz3, { r: 0.6 }); sph(0.18, '#ffffff', sx3, 1.14, sz3, { r: 0.6 }); cone(0.04, 0.15, '#ff8a2a', sx3, 1.14, sz3 + 0.2, { rx: Math.PI / 2, r: 0.5 }); cyl(0.15, 0.17, 0.18, '#2a3a5a', sx3, 1.36, sz3); cyl(0.22, 0.22, 0.04, '#2a3a5a', sx3, 1.27, sz3);
    bigRing(0, 2.8, -4.6, 3.0, 0.05, '#ffd0e8', { arc: Math.PI, ei: 0.5 });
    beams({ colors: ['#ff8fd0', '#7db8ff', '#ffe066'], count: 4, opacity: 0.12, top: 6.6, z: -2.8 });
    P_FALL('snow', ['#ffffff', '#dff2ff', '#ffd0ee'], { count: 170, size: 0.18, area: [-3.8, 3.8, 0.2, 6.6, -4.4, 2.6], vMin: 0.3, vMax: 0.8, sway: 0.5 });
    P_FLOAT('glow', ['#ffe27a', '#ff8fd0', '#9fe8ff'], { count: 40, size: 0.22, opacity: 0.55, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.8, 5.4, -4, 1.6], sway: 0.7, twinkle: true });
    fx = fireworks({ colors: ['#ff5a7a', '#7ee0ff', '#ffe066', '#ffffff'], style: 'chrysanthemum', every: 8 });
  } else if (id === 'au06-noel') {
    // ── Cung điện mùa đông (au06.online): cung điện băng trang trí ruy băng đỏ, tuần lộc và hàng thông, sàn băng vân sáng xanh ──
    setSky({ top: '#06122e', mid: '#10285a', bot: '#1e4a8a', horizon: '#8ac8ff', ground: '#081a36', glow: '#bfe8ff', glowY: 2.0, glowR: 1.1, glowA: 0.5, moon: { x: 3.4, y: 7.8, r: 0.9, color: '#f4faff' }, stars: 190, starColor: '#e8f4ff', aurora: [['#8fe8ff', 8.8, 0.8, 0.5], ['#ffb7e6', 9.8, 0.6, 2.2]] });
    auroraBands(['#8fe8ff', '#ffb7e6', '#b49cff'], -13.5, 7.5);
    addFloor({ style: 'ice', ground: 'snow', groundBright: '#8ea8d8', emissive: 0.3, metal: 0.4 });
    for (const [tx, th, tw, tz] of [[-2.1, 5.2, 0.8, -8.6], [-0.7, 6.2, 0.86, -9.4], [0.8, 6.0, 0.84, -9.4], [2.2, 5.0, 0.8, -8.7], [-3.1, 3.8, 0.6, -7.8], [3.2, 3.9, 0.62, -7.9]]) {
      cyl(tw * 0.55, tw * 0.62, th, '#c8ecff', tx, th / 2, tz, { r: 0.3, m: 0.2, e: '#70dfff', ei: 0.38, op: 0.94 });
      cone(tw * 0.82, tw * 2.2, '#e8fbff', tx, th + tw * 1.1, tz, { seg: 6, r: 0.25, e: '#bff0ff', ei: 0.55, op: 0.95 });
      glow('#bff0ff', tw * 4, tx, th + 0.4, tz, 0.42);
      for (let k = 0; k < 3; k++) box(0.14, 0.28, 0.04, '#ffe9a8', tx + rnd(-0.22, 0.22), th * rnd(0.35, 0.82), tz + tw * 0.58, { basic: true });
      const rib = new THREE.Mesh(G_TORUS(tw * 0.68, 0.06, 6, 18), std('#e02a3a', { e: '#ff4a5a', ei: 0.6, r: 0.5 })); rib.rotation.x = Math.PI / 2; rib.position.set(tx, th * 0.55, tz); addEl(rib);
    }
    arch(0, -4.8, 4.4, 3.0, { color: '#dceeff', accent: '#ff4a5a', r: 0.16, glowC: '#ffb7c8' });
    for (const s of [-1, 1]) { sph(0.26, '#e02a3a', s * 0.55, 4.05, -4.7, { e: '#ff4a5a', ei: 0.6, r: 0.5, flat: true }); sph(0.2, '#e02a3a', s * 0.78, 3.95, -4.7, { e: '#ff4a5a', ei: 0.6, r: 0.5, flat: true }); sph(0.16, '#ffd0d8', s * 0.55, 4.05, -4.6, { e: '#ffd0d8', ei: 0.6, r: 0.5 }); }
    pines([[-3.0, -3.4, 3.4], [-3.7, -5.2, 3.8], [3.05, -3.5, 3.5], [3.75, -5.4, 3.9], [-2.2, -6.2, 3.1], [2.3, -6.3, 3.2]], { leaf: '#1d6a58', leaf2: '#124a40', snowCap: true, lights: ['#ff4a4a', '#ffe27a', '#5ee0ff', '#ffffff'] });
    reindeer(-2.15, 0, -2.1, 0.72, '#8a5a3a', 0.4); reindeer(2.2, 0, -2.25, 0.68, '#7a4a2a', -0.4);
    giftBox(-2.7, -1.4, 0.42, '#e02a3a', '#ffe27a'); giftBox(2.65, -1.5, 0.44, '#5ee0ff', '#ffffff');
    crystals([[-3.3, 0.5, -1.9, 0.8, '#dff6ff'], [3.3, 0.52, -2.0, 0.85, '#cfefff'], [-2.4, 0.32, -3.3, 0.55, '#bff0ff'], [2.45, 0.34, -3.4, 0.58, '#e0f0ff']]);
    beams({ colors: ['#6ac8ff', '#ffd0dc', '#ff4a5a'], count: 4, opacity: 0.11, top: 6.4, z: -2.8 });
    P_FALL('snow', ['#ffffff', '#dff2ff', '#bfe0ff'], { count: 190, size: 0.18, area: [-3.8, 3.8, 0.2, 6.6, -4.4, 2.6], vMin: 0.3, vMax: 0.85, sway: 0.5 });
    P_FLOAT('glow', ['#ffffff', '#bfe0ff', '#ffd0dc'], { count: 36, size: 0.22, opacity: 0.55, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.8, 5.4, -4, 1.6], sway: 0.7, twinkle: true });
    fx = fireworks({ colors: ['#6ac8ff', '#ff4a5a', '#ffffff', '#ffd0dc'], style: 'star', every: 12 });
  } else if (id.startsWith('au06-platform')) {
    // ── Sàn đứng Audition 3D (au06.online): model GLB thật được trang stage tải & đặt làm mặt sàn; đây là sân khấu + hiệu ứng quanh bệ ──
    setSky({ top: '#08061c', mid: '#1a0c3e', bot: '#33146a', horizon: '#6a2aa0', ground: '#0c0820', glow: C, glowY: 2.6, glowR: 1.15, glowA: 0.6, stars: 150, sun: { x: 0, y: 3.7, r: 1.3, color: A }, stripes: { color: '#1a0c3e', alpha: 0.88, fromY: 2.9 } });
    addFloor({ hideDisc: true, ground: 'grid', scroll: 1.3, groundBright: '#6a5a9a' });
    for (const [rr, cc, op] of [[2.78, C, 0.9], [2.93, A, 0.6], [3.08, C, 0.35]]) {
      const ring = new THREE.Mesh(track(new THREE.RingGeometry(rr, rr + 0.075, 88)), track(new THREE.MeshBasicMaterial({ color: cc, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false })));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; G.add(ring);
    }
    beams({ colors: [C, A, '#ffffff'], count: 6, opacity: 0.17, top: 6.4, z: -2.4, speed: 0.4 });
    equalizer({ count: 16, x0: -3.2, x1: 3.2, z: -5.0, colors: [C, A, '#ffe27a'], maxH: 1.7 });
    speaker(-2.5, -1.8, 2.3, C); speaker(2.5, -1.8, 2.3, A);
    crowd({ count: 14, colors: [C, A, '#49e5ff'] });
    P_RISE('spark', [C, A, '#ffffff', '#ffe27a'], { count: 80, size: 0.2, blending: THREE.AdditiveBlending, area: [-3.6, 3.6, 0.1, 6.2, -4.2, 1.8], vMin: 0.25, vMax: 0.8, sway: 0.35 });
    P_FLOAT('glow', [C, A, '#ffffff'], { count: 36, size: 0.22, opacity: 0.55, blending: THREE.AdditiveBlending, area: [-3.4, 3.4, 0.8, 5.2, -4, 1.5], sway: 0.7, twinkle: true });
    fx = fireworks({ colors: [C, A, '#ffe27a', '#ffffff'], style: 'star', every: 8 });
  } else {
    // sàn lạ chưa có công thức riêng → cảnh neon tổng quát theo màu sân
    setSky({ top: '#0c0824', mid: '#1e1248', bot: '#3a1e6a', horizon: '#6a3a9a', ground: '#120c2a', glow: C, glowY: 2.6, glowR: 1.1, glowA: 0.55, stars: 140 });
    addFloor({ style: 'neon', ground: 'grid', scroll: 1.2, emissive: 0.34, metal: 0.5 });
    bigRing(0, 2.6, -3.6, 3.2, 0.08, C, { arc: Math.PI, ei: 0.8 }); bigRing(0, 2.9, -5.2, 4.0, 0.06, A, { arc: Math.PI, ei: 0.6 });
    beams({ colors: [C, A], count: 4, opacity: 0.2, top: 6.4, z: -2.4 });
    crowd({ count: 14, colors: [C, A] });
    P_FALL('spark', [C, A, '#ffffff'], { count: 80, size: 0.2, blending: THREE.AdditiveBlending, area: [-3.8, 3.8, 0.2, 6.2, -4, 2.2], vMin: 0.15, vMax: 0.45, sway: 0.6 });
    fx = fireworks({ colors: [C, A, '#ffffff', '#ffe27a'], style: 'chrysanthemum', every: 8 });
  }
  return { id, group: G, update, trigger, dispose, get bg() { return bgColor; }, get fog() { return fogColor; } };

  function update(dt, ctx) {
    const c = { ...ctx, et: ctx.et ?? 0, beat: ctx.beat ?? 0, pulse: ctx.pulse ?? 0 };
    for (const fn of updaters) { try { fn(dt, c); } catch { /* ignore */ } }
  }
  function trigger(kind) {
    try { if (fx && fx.trigger) fx.trigger(kind === 'gift' ? 3 : 2); } catch { /* ignore */ }
  }
  function dispose() {
    try { for (const o of disposables) o.dispose?.(); } catch { /* ignore */ }
    try { G.removeFromParent(); G.traverse(o => { o.geometry?.dispose?.(); }); } catch { /* ignore */ }
  }
}

// helper export để trang stage biết id nào có cảnh 3D riêng (tất cả id trong /stages.json)
export const WORLD_IDS = ['mix', 'gamethu', 'mualan', 'chill', 'sinhnhat', 'nguyetdo', 'thiennga', 'hoian', 'taumay', 'hoca', 'tocdo', 'dongho', 'domdom', 'giangsinh', 'tet', 'trungthu', 'traitim', 'comayman', 'tuyetroi', 'nganha', 'giaidieu', 'anhdao', 'hoadang', 'phuonglua', 'canhbuom', 'kimcuong', 'bongbong', 'saobang', 'hoanggia', 'samset', 'cauvong', 'lethanhhon'];
