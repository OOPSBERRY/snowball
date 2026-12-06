import { templateSVG } from './template.js';
import { PAGE, ORIGIN, glassBounds, glassSdf } from './layout.js';

// 도안마다 예시 색
const LOOKS = {
  sphere: { sky: '#3b6fb6', hill: '#5e9e6e', dots: '#ffe27a', base: '#c0392b' },
  star: { sky: '#4b3f8f', hill: null, dots: '#ffe27a', base: '#27408b' },
  tree: { sky: '#2f8a57', hill: null, dots: '#ffd24a', base: '#8a5a33', neck: '#5a3a22' },
  snowman: { sky: '#8fcbe8', hill: null, dots: '#f2c230', base: '#2e7d6b' },
};

// 색칠을 마친 도안을 찍은 것처럼 보이는 예시 사진을 만든다.
// tilt: 기울기(라디안), shade: 그림자 세기(0~1)
export async function makeSamplePhoto(t, { tilt = -0.06, shade = 0.35 } = {}) {
  const ppm = 5;
  const W = PAGE.w * ppm, H = PAGE.h * ppm;
  const page = document.createElement('canvas');
  page.width = W;
  page.height = H;
  const c = page.getContext('2d');

  const svg = templateSVG(t, { forPrint: false });
  const img = await new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
  c.drawImage(img, 0, 0, W, H);
  c.scale(ppm, ppm);

  // 색연필처럼 살짝 거칠게 칠하기
  const crayon = (path, color, alpha = 0.85) => {
    c.save();
    c.clip(path);
    c.globalAlpha = alpha;
    c.strokeStyle = color;
    c.lineWidth = 1.1;
    const b = 120;
    for (let i = -b; i < b * 2; i += 0.9) {
      c.beginPath();
      c.moveTo(i, 0);
      c.lineTo(i - 60 + Math.random() * 2, 300);
      c.stroke();
    }
    c.restore();
  };

  const g = t.glass;
  const bb = glassBounds(g);
  const cx = ORIGIN.x;
  const look = LOOKS[t.id] || LOOKS.sphere;

  // 유리 속 배경
  const glassPath = new Path2D();
  if (g.type === 'lathe') {
    for (const k of g.circles) {
      glassPath.moveTo(g.cx + k.r - 0.5, k.cy);
      glassPath.arc(g.cx, k.cy, k.r - 0.5, 0, Math.PI * 2);
    }
  } else {
    g.points.forEach(([x, y], i) => (i ? glassPath.lineTo(x, y) : glassPath.moveTo(x, y)));
    glassPath.closePath();
  }
  crayon(glassPath, look.sky);
  if (look.hill) {
    const hy = t.floor - 4;
    const hill = new Path2D();
    hill.moveTo(bb.x0, hy);
    hill.quadraticCurveTo(cx - 15, hy - 14, cx + 10, hy - 2);
    hill.quadraticCurveTo(cx + 30, hy - 12, bb.x1, hy - 4);
    hill.lineTo(bb.x1, bb.y1);
    hill.lineTo(bb.x0, bb.y1);
    hill.closePath();
    c.save();
    c.clip(glassPath);
    crayon(hill, look.hill, 0.9);
    c.restore();
  }
  // 별·달: 유리 안쪽에 들어가는 것만
  c.fillStyle = look.dots;
  const spots = [[-0.55, 0.3, 1.6], [0.25, 0.18, 1.2], [0.6, 0.42, 1.4], [-0.1, 0.12, 1], [-0.3, 0.5, 1.3], [0.1, 0.6, 1.1]];
  for (const [fx, fy, r] of spots) {
    const x = cx + fx * (bb.x1 - bb.x0) / 2, y = bb.y0 + fy * (t.floor - bb.y0);
    if (glassSdf(g, x, y) > -3) continue;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }

  // 받침: 바탕색 + 노란 띠 + 글자
  const b = t.base;
  const basePath = new Path2D();
  basePath.moveTo(cx - b.topHalf, b.top);
  basePath.lineTo(cx + b.topHalf, b.top);
  basePath.lineTo(cx + b.bottomHalf, b.bottom - 4);
  basePath.quadraticCurveTo(cx, b.bottom + 4, cx - b.bottomHalf, b.bottom - 4);
  basePath.closePath();
  crayon(basePath, look.base, 0.9);
  if (t.neck && look.neck) {
    const nk = new Path2D();
    nk.rect(cx - t.neck.half, t.neck.top, t.neck.half * 2, t.neck.bottom - t.neck.top);
    crayon(nk, look.neck, 0.9);
  }
  c.save();
  c.clip(basePath);
  c.fillStyle = '#f4c542';
  c.fillRect(0, b.top + 8, 210, 5);
  c.fillRect(0, b.bottom - 14, 210, 3);
  c.restore();

  // 오너먼트 그림
  const P = t.ornaments;
  // 칸이 작아졌으니 그림을 조금 줄여 그린다
  const inCell = (o, fn) => {
    c.save();
    c.translate(o.cx, o.cy);
    c.scale(0.82, 0.82);
    c.translate(-o.cx, -o.cy);
    fn(o);
    c.restore();
  };
  inCell(P[0].front, (o) => drawTree(c, o));
  inCell(P[0].back, (o) => drawTree(c, o, false)); // 뒷모습: 장식 없는 나무
  inCell(P[1].front, (o) => drawSnowman(c, o));
  inCell(P[1].back, (o) => drawSnowman(c, o, false)); // 뒷모습: 얼굴 없이 목도리만
  inCell(P[2].front, (o) => drawStar(c, o)); // 뒷모습은 비워 둔다(앞모습이 비쳐 보임)
  inCell(P[3].front, (o) => drawGift(c, o));
  inCell(P[3].back, (o) => drawGiftBack(c, o));
  inCell(P[4].front, (o) => drawHeart(c, o));
  // 여섯째 쌍은 비워 둔다

  c.setTransform(1, 0, 0, 1, 0, 0);

  // 사진처럼: 책상 위에 살짝 기울여 놓고 그림자
  const out = document.createElement('canvas');
  out.width = 2000;
  out.height = 1500;
  const o = out.getContext('2d');
  o.fillStyle = '#7a6a58';
  o.fillRect(0, 0, out.width, out.height);
  o.translate(out.width / 2, out.height / 2);
  o.rotate(tilt);
  const s = 1780 / W;
  o.drawImage(page, (-W * s) / 2, (-H * s) / 2, W * s, H * s);
  o.setTransform(1, 0, 0, 1, 0, 0);
  if (shade > 0) {
    const sg = o.createLinearGradient(0, 0, out.width, out.height * 0.6);
    sg.addColorStop(0, `rgba(0,0,0,${shade})`);
    sg.addColorStop(0.6, 'rgba(0,0,0,0)');
    o.fillStyle = sg;
    o.fillRect(0, 0, out.width, out.height);
  }
  return out;
}

function drawTree(c, o, deco = true) {
  c.fillStyle = '#7a4b2a';
  c.fillRect(o.cx - 2, o.cy + 6, 4, 7);
  c.fillStyle = '#2e8b57';
  for (const [y, w] of [[-12, 8], [-5, 11], [2, 14]]) {
    c.beginPath();
    c.moveTo(o.cx, o.cy + y - 4);
    c.lineTo(o.cx + w, o.cy + y + 7);
    c.lineTo(o.cx - w, o.cy + y + 7);
    c.closePath();
    c.fill();
  }
  if (!deco) return;
  c.fillStyle = '#e63946';
  for (const [x, y] of [[-4, 0], [5, 4], [-6, 7], [2, -6]]) {
    c.beginPath();
    c.arc(o.cx + x, o.cy + y, 1.2, 0, Math.PI * 2);
    c.fill();
  }
}

// 몸통은 칠하지 않고 연필 테두리만: 흰 부분이 채워지는지 확인용
function drawSnowman(c, o, face = true) {
  c.strokeStyle = '#333';
  c.lineWidth = 0.7;
  c.beginPath();
  c.arc(o.cx, o.cy + 6, 8, 0, Math.PI * 2);
  c.stroke();
  c.beginPath();
  c.arc(o.cx, o.cy - 7, 5.5, 0, Math.PI * 2);
  c.stroke();
  c.fillStyle = '#c0392b';
  c.fillRect(o.cx - 6, o.cy - 2.5, 12, 2.4);
  if (!face) return;
  c.fillStyle = '#222';
  c.beginPath(); c.arc(o.cx - 2, o.cy - 8, 0.8, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.arc(o.cx + 2, o.cy - 8, 0.8, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#f08a24';
  c.beginPath();
  c.moveTo(o.cx, o.cy - 6.5);
  c.lineTo(o.cx + 5, o.cy - 5.5);
  c.lineTo(o.cx, o.cy - 4.8);
  c.fill();
}

function drawStar(c, o) {
  c.fillStyle = '#f2c230';
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 5.5 : 13;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    c.lineTo(o.cx + Math.cos(a) * r, o.cy + Math.sin(a) * r);
  }
  c.closePath();
  c.fill();
}

function drawGift(c, o) {
  c.fillStyle = '#3d7dd8';
  c.fillRect(o.cx - 10, o.cy - 6, 20, 16);
  c.fillStyle = '#f2c230';
  c.fillRect(o.cx - 1.8, o.cy - 6, 3.6, 16);
  c.fillRect(o.cx - 10, o.cy, 20, 3.4);
  c.strokeStyle = '#f2c230';
  c.lineWidth = 2;
  c.beginPath();
  c.ellipse(o.cx - 4, o.cy - 9, 4, 2.5, -0.3, 0, Math.PI * 2);
  c.ellipse(o.cx + 4, o.cy - 9, 4, 2.5, 0.3, 0, Math.PI * 2);
  c.stroke();
}

function drawGiftBack(c, o) {
  c.fillStyle = '#3d7dd8';
  c.fillRect(o.cx - 10, o.cy - 6, 20, 16);
  c.fillStyle = '#f2c230';
  c.fillRect(o.cx - 1.8, o.cy - 6, 3.6, 16);
  c.fillStyle = '#ffffff';
  c.fillRect(o.cx + 2.5, o.cy + 2, 6, 5);
  c.strokeStyle = '#333';
  c.lineWidth = 0.4;
  c.strokeRect(o.cx + 2.5, o.cy + 2, 6, 5);
}

function drawHeart(c, o) {
  c.fillStyle = '#e86a92';
  c.beginPath();
  c.moveTo(o.cx, o.cy + 11);
  c.bezierCurveTo(o.cx - 16, o.cy, o.cx - 9, o.cy - 13, o.cx, o.cy - 5);
  c.bezierCurveTo(o.cx + 9, o.cy - 13, o.cx + 16, o.cy, o.cx, o.cy + 11);
  c.fill();
}
