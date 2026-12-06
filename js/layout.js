// 도안 좌표(단위 mm, A4 가로 297×210). 인쇄 도안·사진 인식·3D가 모두 이 값을 쓴다.

export const PAGE = { w: 297, h: 210 };

// 네 모서리 표식(검은 정사각형). 순서: 왼위, 오른위, 오른아래, 왼아래
export const MARKER_SIZE = 12;
export const MARKERS = [
  { x: 16, y: 16 },
  { x: 281, y: 16 },
  { x: 281, y: 194 },
  { x: 16, y: 194 },
];

// 왼위 표식 옆의 작은 네모. 사진이 돌아가 있어도 위아래를 알 수 있게 한다.
export const ORIENT_MARK = { x: 29, y: 16, size: 5 };

// 오른위 표식 옆 작은 네모 두 칸: 있으면 1, 없으면 0. 어떤 도안인지 알려 준다.
export const ID_BITS = [
  { x: 257, y: 16 },
  { x: 266, y: 16 },
];
export const ID_SIZE = 5;
export const ID_REF = { x: 261, y: 28 }; // 비교용 빈 종이 자리

// 3D 좌표로 바꿀 때 기준점과 단위(46mm = 1)
export const ORIGIN = { x: 70, y: 86 };
export const UNIT = 46;

// 오너먼트 칸: 앞모습·뒷모습 한 쌍씩, 3줄 × 2쌍 (모든 도안 공통)
const ORN_R = 16;
const PAIR_X = [[140, 176], [220, 256]];
const ROW_Y = [62, 104, 146];
const pairs = [];
for (const y of ROW_Y)
  for (const [fx, bx] of PAIR_X)
    pairs.push({ front: { cx: fx, cy: y, r: ORN_R }, back: { cx: bx, cy: y, r: ORN_R } });

const TEXT_BOXES = [
  { x: 34, y: 12, w: 62, h: 18 },
  { x: 195, y: 13, w: 56, h: 11 },
  { x: 28, y: 170, w: 244, h: 30 },
];

// 별: 꼭짓점 다섯 개
function starPoints(cx, cy, R, r) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r : R;
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  return pts;
}

// 트리: 세 층
function treePoints() {
  const right = [[70, 30], [88, 58], [81, 58], [100, 86], [92, 86], [112, 112]];
  const left = right.slice(1).reverse().map(([x, y]) => [140 - x, y]);
  return [...right, ...left];
}

// glass.type
//   lathe: 세로축(x=cx)을 중심으로 돌린 원들의 합. 구·눈사람.
//   prism: 다각형을 앞뒤로 두께(depth mm)만큼 늘인 모양. 별·트리.
// floor: 유리 속 눈 바닥 높이(mm). ornScale: 오너먼트 크기 배율.
export const TEMPLATES = {
  sphere: {
    id: 'sphere',
    code: 0,
    name: '구 모양',
    glass: { type: 'lathe', cx: 70, circles: [{ cy: 86, r: 46 }] },
    floor: 109,
    base: { top: 123, bottom: 165, topHalf: 31, bottomHalf: 42 },
    ornScale: 1,
  },
  star: {
    id: 'star',
    code: 1,
    name: '별 모양',
    glass: { type: 'prism', points: starPoints(70, 80, 50, 23), depth: 44 },
    floor: 99,
    // 받침 윗선을 아래쪽 두 꼭짓점 사이 홈보다 낮게 두어 다리 부분을 덮는다
    base: { top: 106, bottom: 150, topHalf: 35, bottomHalf: 44 },
    ornScale: 0.78,
  },
  tree: {
    id: 'tree',
    code: 2,
    name: '트리 모양',
    glass: { type: 'prism', points: treePoints(), depth: 44 },
    // 나무와 받침 사이를 줄기로 띄운다(줄기도 색칠할 수 있다)
    floor: 107,
    neck: { half: 8, top: 112, bottom: 123 },
    base: { top: 123, bottom: 163, topHalf: 30, bottomHalf: 40 },
    ornScale: 0.8,
  },
  snowman: {
    id: 'snowman',
    code: 3,
    name: '눈사람 모양',
    glass: { type: 'lathe', cx: 70, circles: [{ cy: 96, r: 31 }, { cy: 51, r: 21 }] },
    floor: 109,
    base: { top: 119, bottom: 164, topHalf: 28, bottomHalf: 39 },
    ornScale: 0.74,
  },
};
for (const t of Object.values(TEMPLATES)) {
  t.ornaments = pairs;
  t.textBoxes = TEXT_BOXES;
}
export const TEMPLATE_LIST = Object.values(TEMPLATES).sort((a, b) => a.code - b.code);
export const templateByCode = (c) => TEMPLATE_LIST.find((t) => t.code === c) || TEMPLATES.sphere;

// ---------- 유리 모양 계산(mm) ----------

// 유리 윤곽까지의 부호 거리. 안쪽이면 음수.
export function glassSdf(g, x, y) {
  if (g.type === 'lathe') {
    let d = Infinity;
    for (const c of g.circles) d = Math.min(d, Math.hypot(x - g.cx, y - c.cy) - c.r);
    return d;
  }
  return polygonSdf(g.points, x, y);
}

export function polygonSdf(pts, x, y) {
  let d = Infinity;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[j], [bx, by] = pts[i];
    const ex = bx - ax, ey = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));
    d = Math.min(d, Math.hypot(x - ax - ex * t, y - ay - ey * t));
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside ? -d : d;
}

// 유리 윤곽을 감싸는 사각형(mm)
export function glassBounds(g) {
  if (g.type === 'lathe') {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const c of g.circles) {
      x0 = Math.min(x0, g.cx - c.r); x1 = Math.max(x1, g.cx + c.r);
      y0 = Math.min(y0, c.cy - c.r); y1 = Math.max(y1, c.cy + c.r);
    }
    return { x0, x1, y0, y1 };
  }
  const xs = g.points.map((p) => p[0]), ys = g.points.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

// 그리기용 윤곽 선들(mm). lathe는 다른 원에 가리지 않는 호만 남긴다.
export function glassOutlineRuns(g) {
  if (g.type === 'prism') return [[...g.points, g.points[0]]];
  const runs = [];
  for (const c of g.circles) {
    let run = [];
    const N = 720;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const x = g.cx + Math.cos(a) * c.r, y = c.cy + Math.sin(a) * c.r;
      const hidden = g.circles.some((o) => o !== c && Math.hypot(x - g.cx, y - o.cy) < o.r - 0.05);
      if (hidden) {
        if (run.length > 1) runs.push(run);
        run = [];
      } else run.push([x, y]);
    }
    if (run.length > 1) runs.push(run);
  }
  return runs;
}

// 빈 종이로 남아 있을 자리들: 조명(종이 밝기) 추정에 쓴다.
export function blankSamplePoints(t) {
  const pts = [];
  const clear = 4;
  const nearCircle = (x, y, c, pad) => Math.hypot(x - c.cx, y - c.cy) < c.r + pad;
  const circles = t.ornaments.flatMap((p) => [p.front, p.back]);
  const nearBox = (x, y, cx, cy, half) => Math.abs(x - cx) < half + clear && Math.abs(y - cy) < half + clear;
  for (let y = 8; y <= PAGE.h - 8; y += 6) {
    for (let x = 8; x <= PAGE.w - 8; x += 6) {
      if (MARKERS.some((m) => nearBox(x, y, m.x, m.y, MARKER_SIZE / 2))) continue;
      if (nearBox(x, y, ORIENT_MARK.x, ORIENT_MARK.y, ORIENT_MARK.size / 2)) continue;
      if (ID_BITS.some((b) => nearBox(x, y, b.x, b.y, ID_SIZE / 2))) continue;
      if (glassSdf(t.glass, x, y) < clear) continue;
      // 칸 위의 "앞·뒤" 글자까지 피하려고 조금 넉넉히
      if (circles.some((o) => nearCircle(x, y, o, clear + 3))) continue;
      const nk = t.neck;
      if (nk && y > nk.top - clear && y < nk.bottom + clear && Math.abs(x - ORIGIN.x) < nk.half + clear) continue;
      const b = t.base;
      if (y > b.top - clear && y < b.bottom + clear && Math.abs(x - ORIGIN.x) < b.bottomHalf + clear) continue;
      if (t.textBoxes.some((r) => x > r.x - clear && x < r.x + r.w + clear && y > r.y - clear && y < r.y + r.h + clear)) continue;
      pts.push({ x, y });
    }
  }
  return pts;
}
