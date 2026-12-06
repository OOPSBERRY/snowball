// 첫 화면의 크리스마스 스노우볼. 아이들 그림과 같은 방식(말랑한 입체 장식)으로 코드에서 그려 만든다.
import { TEMPLATES, glassBounds } from './layout.js';
import { SnowGlobe } from './scene.js';

const CELL = 200; // 도안 동그라미 지름에 해당하는 픽셀 수

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// draw(ctx)로 그린 그림 한 장을 오너먼트 조각으로 바꾼다.
// edge: 그림 바깥을 채울 색(입체 옆면에 보이는 색)
function piece(w, h, edge, draw) {
  const shape = canvas(w, h);
  draw(shape.getContext('2d'));
  const px = shape.getContext('2d').getImageData(0, 0, w, h).data;
  const alpha = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) alpha[i] = px[i * 4 + 3] / 255;

  const color = canvas(w, h);
  const g = color.getContext('2d');
  g.fillStyle = edge;
  g.fillRect(0, 0, w, h);
  g.drawImage(shape, 0, 0);
  return { color, alpha, w, h, scale: Math.max(w, h) / CELL };
}

const star = (g, cx, cy, R, r, fill) => {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r : R;
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.closePath();
  g.fillStyle = fill;
  g.fill();
};
const dot = (g, x, y, r, fill) => {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
};

function tree() {
  return piece(130, 170, '#2f7a4f', (g) => {
    g.fillStyle = '#6b4426';
    g.fillRect(56, 140, 18, 28);
    g.fillStyle = '#2f7a4f';
    g.beginPath();
    g.moveTo(65, 18); g.lineTo(100, 66); g.lineTo(86, 66); g.lineTo(118, 108); g.lineTo(100, 108);
    g.lineTo(128, 146); g.lineTo(2, 146); g.lineTo(30, 108); g.lineTo(12, 108); g.lineTo(44, 66);
    g.lineTo(30, 66); g.closePath();
    g.fill();
    g.fillStyle = '#3f9a64';
    g.beginPath(); g.moveTo(65, 18); g.lineTo(82, 42); g.lineTo(65, 60); g.closePath(); g.fill();
    star(g, 65, 20, 18, 8, '#e8b931');
    [[48, 84, '#d6453d'], [80, 96, '#e8b931'], [60, 122, '#4f7fd8'], [96, 130, '#d6453d'], [34, 130, '#e8b931']]
      .forEach(([x, y, c]) => dot(g, x, y, 6, c));
  });
}

function gift() {
  return piece(130, 130, '#c33b3b', (g) => {
    g.fillStyle = '#c33b3b';
    g.fillRect(8, 40, 114, 86);
    g.fillStyle = '#a62f31';
    g.fillRect(8, 40, 114, 16);
    g.fillStyle = '#e8b931';
    g.fillRect(56, 40, 18, 86);
    g.fillRect(8, 74, 114, 16);
    g.strokeStyle = '#e8b931';
    g.lineWidth = 9;
    g.beginPath(); g.ellipse(46, 26, 20, 12, -0.3, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.ellipse(84, 26, 20, 12, 0.3, 0, Math.PI * 2); g.stroke();
    // 리본 고리 안쪽도 막아 하나의 덩어리로
    g.fillStyle = '#e8b931';
    g.fillRect(58, 26, 14, 16);
  });
}

function snowman() {
  return piece(120, 170, '#f4f6fb', (g) => {
    dot(g, 60, 116, 46, '#f4f6fb');
    dot(g, 60, 50, 32, '#f4f6fb');
    g.strokeStyle = '#8d88a6';
    g.lineWidth = 3;
    g.beginPath(); g.arc(60, 116, 45, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(60, 50, 31, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#4b3c7a';
    g.fillRect(30, 74, 60, 12);
    g.fillRect(70, 74, 12, 32);
    g.fillStyle = '#221d33';
    g.fillRect(34, 2, 52, 10);
    g.fillRect(42, 0, 36, 24);
    dot(g, 49, 44, 4, '#221d33');
    dot(g, 71, 44, 4, '#221d33');
    g.fillStyle = '#e8892b';
    g.beginPath(); g.moveTo(60, 52); g.lineTo(84, 58); g.lineTo(60, 60); g.closePath(); g.fill();
    [104, 124, 144].forEach((y) => dot(g, 60, y, 5, '#221d33'));
  });
}

function goldStar() {
  return piece(140, 140, '#e8b931', (g) => {
    star(g, 70, 74, 66, 30, '#e8b931');
    star(g, 70, 74, 34, 15, '#f3d36b');
  });
}

function ornamentBall() {
  return piece(110, 130, '#4b3c7a', (g) => {
    g.fillStyle = '#a58a3a';
    g.fillRect(43, 4, 24, 20);
    dot(g, 55, 74, 52, '#4b3c7a');
    g.fillStyle = '#e8b931';
    g.fillRect(4, 62, 102, 10);
    [[30, 96], [55, 100], [80, 96]].forEach(([x, y]) => dot(g, x, y, 5, '#f3d36b'));
    dot(g, 36, 50, 9, '#7b6aae');
  });
}

// 유리 속 배경: 밤하늘, 별, 눈 언덕
function background(t) {
  const bb = glassBounds(t.glass);
  const ppm = 5;
  const W = Math.round((bb.x1 - bb.x0) * ppm), H = Math.round((bb.y1 - bb.y0) * ppm);
  const cv = canvas(W, H);
  const g = cv.getContext('2d');
  g.fillStyle = '#2c2553';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#3a3168';
  g.fillRect(0, H * 0.45, W, H * 0.55);
  let seed = 7;
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  for (let i = 0; i < 90; i++) dot(g, rnd() * W, rnd() * H * 0.7, 0.8 + rnd() * 1.6, rnd() < 0.2 ? '#f3d36b' : '#ffffff');
  dot(g, W * 0.74, H * 0.2, 26, '#f5ecc8');
  dot(g, W * 0.77, H * 0.18, 22, '#2c2553');
  // 멀리 보이는 작은 나무들
  g.fillStyle = '#1f6b47';
  for (const [x, s] of [[0.14, 1], [0.26, 0.7], [0.86, 0.9], [0.62, 0.6]]) {
    const cx = W * x, by = H * 0.74, h = 90 * s;
    g.beginPath(); g.moveTo(cx, by - h); g.lineTo(cx + h * 0.36, by); g.lineTo(cx - h * 0.36, by); g.closePath(); g.fill();
  }
  g.fillStyle = '#eef0f8';
  g.beginPath();
  g.ellipse(W * 0.3, H * 0.82, W * 0.5, H * 0.14, 0, 0, Math.PI * 2);
  g.ellipse(W * 0.8, H * 0.86, W * 0.45, H * 0.14, 0, 0, Math.PI * 2);
  g.fill();
  return { canvas: cv, bounds: bb, coverage: 1 };
}

// 받침: 진보라에 금색 띠와 별
function base(t) {
  const b = t.base;
  const ppm = 6;
  const W = Math.round(b.bottomHalf * 2 * ppm), H = Math.round((b.bottom - b.top) * ppm);
  const cv = canvas(W, H);
  const g = cv.getContext('2d');
  g.fillStyle = '#4b3c7a';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#d4a63a';
  g.fillRect(0, H * 0.12, W, H * 0.07);
  g.fillRect(0, H * 0.8, W, H * 0.07);
  for (let i = 0; i < 7; i++) star(g, W * (0.2 + i * 0.1), H * 0.5, 14, 6, '#e8b931');
  return { canvas: cv };
}

export async function makeIntroGlobe(container) {
  // 제목 글꼴이 준비된 뒤에 시작한다(늦어도 1.5초 뒤에는 시작)
  if (document.fonts) {
    await Promise.race([document.fonts.load('300 104px KkakdugiDrafting'), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
  }
  const t = TEMPLATES.sphere;
  const globe = new SnowGlobe(container, t, { framing: 'hero' });
  globe.setDrawing({
    background: background(t),
    base: base(t),
    neck: null,
    ornaments: [tree(), gift(), snowman(), goldStar(), ornamentBall()].map((front) => ({ front, back: null })),
  });
  globe.playIntro({ title: '나만의 스노우볼' });
  return globe;
}
