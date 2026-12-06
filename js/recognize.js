import {
  PAGE, MARKERS, MARKER_SIZE, ORIENT_MARK, ID_BITS, ID_REF, ORIGIN,
  blankSamplePoints, glassSdf, glassBounds, templateByCode,
} from './layout.js';

const WORK_MAX = 2200; // 인식에 쓰는 사진 최대 변 길이(px)

// ---------- 사진 불러오기 ----------
export async function loadPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error('사진을 열 수 없어요.'));
      im.src = url;
    });
    return imageToCanvas(img);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function imageToCanvas(img) {
  const w0 = img.naturalWidth || img.width;
  const h0 = img.naturalHeight || img.height;
  const s = Math.min(1, WORK_MAX / Math.max(w0, h0));
  const c = document.createElement('canvas');
  c.width = Math.round(w0 * s);
  c.height = Math.round(h0 * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}

// ---------- 표식 찾기 ----------
// 돌려주는 값: 사진 좌표의 네 점 [왼위, 오른위, 오른아래, 왼아래] 또는 null
export function detectCorners(canvas) {
  const s = Math.min(1, 900 / Math.max(canvas.width, canvas.height));
  const w = Math.round(canvas.width * s);
  const h = Math.round(canvas.height * s);
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const sctx = small.getContext('2d');
  sctx.drawImage(canvas, 0, 0, w, h);
  const data = sctx.getImageData(0, 0, w, h).data;
  const N = w * h;

  const gray = new Float32Array(N);
  for (let i = 0; i < N; i++) gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];

  // 적분 영상으로 주변 평균 밝기를 구해 어두운 곳만 고른다
  const W1 = w + 1;
  const integ = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x];
      integ[(y + 1) * W1 + x + 1] = integ[y * W1 + x + 1] + row;
    }
  }
  const rad = Math.round(Math.max(w, h) / 12);
  const dark = new Uint8Array(N);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - rad), y1 = Math.min(h, y + rad + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - rad), x1 = Math.min(w, x + rad + 1);
      const sum = integ[y1 * W1 + x1] - integ[y0 * W1 + x1] - integ[y1 * W1 + x0] + integ[y0 * W1 + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      const g = gray[y * w + x];
      if (g < mean * 0.62 && g < 120) dark[y * w + x] = 1;
    }
  }

  // 덩어리 나누기
  const label = new Int32Array(N).fill(-1);
  const stack = new Int32Array(N);
  const blobs = [];
  for (let i = 0; i < N; i++) {
    if (!dark[i] || label[i] >= 0) continue;
    let sp = 0, n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
    stack[sp++] = i;
    label[i] = blobs.length;
    while (sp) {
      const p = stack[--sp];
      const px = p % w, py = (p / w) | 0;
      n++; sx += px; sy += py; sxx += px * px; syy += py * py; sxy += px * py;
      if (px > 0 && dark[p - 1] && label[p - 1] < 0) { label[p - 1] = blobs.length; stack[sp++] = p - 1; }
      if (px < w - 1 && dark[p + 1] && label[p + 1] < 0) { label[p + 1] = blobs.length; stack[sp++] = p + 1; }
      if (py > 0 && dark[p - w] && label[p - w] < 0) { label[p - w] = blobs.length; stack[sp++] = p - w; }
      if (py < h - 1 && dark[p + w] && label[p + w] < 0) { label[p + w] = blobs.length; stack[sp++] = p + w; }
    }
    blobs.push({ n, sx, sy, sxx, syy, sxy });
  }

  const cands = [];
  for (const b of blobs) {
    if (b.n < N * 0.00006 || b.n > N * 0.02) continue;
    const mx = b.sx / b.n, my = b.sy / b.n;
    const vxx = b.sxx / b.n - mx * mx, vyy = b.syy / b.n - my * my, vxy = b.sxy / b.n - mx * my;
    const tr = vxx + vyy, det = vxx * vyy - vxy * vxy;
    const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
    const l1 = tr / 2 + disc, l2 = tr / 2 - disc;
    if (l2 <= 0) continue;
    if (Math.sqrt(l1 / l2) > 1.9) continue; // 길쭉하면 표식이 아니다
    const solidity = b.n / (12 * Math.sqrt(l1 * l2)); // 꽉 찬 사각형이면 1 근처
    if (solidity < 0.78 || solidity > 1.2) continue;
    cands.push({ x: mx / s, y: my / s, area: b.n });
  }
  if (cands.length < 4) return null;

  // 크기가 비슷하고 가장 넓은 사각형을 이루는 네 개를 고른다
  cands.sort((a, b) => b.area - a.area);
  const C = cands.slice(0, 24);
  let best = null, bestScore = 0;
  for (let a = 0; a < C.length; a++)
    for (let b = a + 1; b < C.length; b++)
      for (let c = b + 1; c < C.length; c++)
        for (let d = c + 1; d < C.length; d++) {
          const q = [C[a], C[b], C[c], C[d]];
          const areas = q.map((p) => p.area);
          if (Math.max(...areas) / Math.min(...areas) > 3) continue;
          const ord = orderCyclic(q);
          if (!isConvex(ord)) continue;
          const A = polyArea(ord);
          if (A > bestScore) { bestScore = A; best = ord; }
        }
  if (!best) return null;
  return orientCorners(canvas, best);
}

function orderCyclic(pts) {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  return [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
}

function polyArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i].x * q.y - q.x * p[i].y;
  }
  return Math.abs(a) / 2;
}

function isConvex(p) {
  let sign = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], c = p[(i + 2) % p.length];
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (z === 0) return false;
    if (!sign) sign = Math.sign(z);
    else if (Math.sign(z) !== sign) return false;
  }
  return true;
}

// 네 점의 시작 위치를 바꿔 가며 방향 표식이 검게 보이는 쪽을 고른다
function orientCorners(canvas, cyc) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let best = null, bestDark = -1;
  for (let r = 0; r < 4; r++) {
    const pts = [0, 1, 2, 3].map((i) => cyc[(i + r) % 4]);
    const H = homography(MARKERS, pts);
    const darkAt = (mx, my) => {
      const p = applyH(H, mx, my);
      return 255 - sampleGray(img, p.x, p.y);
    };
    const o = ORIENT_MARK;
    // 방향 표식 자리의 어두움 - 그 옆 빈 종이의 어두움
    const score = darkAt(o.x, o.y) - darkAt(o.x + 8, o.y);
    if (score > bestDark) { bestDark = score; best = pts; }
  }
  return best.map((p) => ({ x: p.x, y: p.y }));
}

function sampleGray(img, x, y) {
  const xi = Math.round(x), yi = Math.round(y);
  if (xi < 1 || yi < 1 || xi >= img.width - 1 || yi >= img.height - 1) return 255;
  let s = 0;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const i = ((yi + dy) * img.width + xi + dx) * 4;
      s += 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
    }
  return s / 9;
}

// ---------- 원근 변환 ----------
export function homography(src, dst) {
  const A = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let piv = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
    }
  }
  const h = A.map((row, i) => row[8] / row[i]);
  return [...h, 1];
}

export function applyH(H, x, y) {
  const d = H[6] * x + H[7] * y + H[8];
  return { x: (H[0] * x + H[1] * y + H[2]) / d, y: (H[3] * x + H[4] * y + H[5]) / d };
}

// ---------- 도안에서 그림 잘라 내기 ----------
// corners: 사진 좌표의 표식 중심 네 점(왼위부터 시계 방향)
export function extractDrawing(canvas, corners, t) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const src = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const H = homography(MARKERS, corners);
  const light = fitIllumination(src, H, t);

  const sampler = (mx, my) => {
    const p = applyH(H, mx, my);
    const c = bilinear(src, p.x, p.y);
    const L = light(mx, my);
    return [Math.min(1, (c[0] / L[0]) * 1.04), Math.min(1, (c[1] / L[1]) * 1.04), Math.min(1, (c[2] / L[2]) * 1.04)];
  };

  return {
    background: extractGlobe(sampler, t),
    base: extractBase(sampler, t),
    neck: t.neck ? extractNeckColor(sampler, t) : null,
    ornaments: t.ornaments
      .map((p) => {
        const front = extractPiece(sampler, p.front);
        const back = extractPiece(sampler, p.back);
        if (!front && !back) return null;
        // 뒷모습만 그렸다면 그것을 앞모습으로 쓴다
        if (!front) return { front: back, back: null };
        return { front, back };
      })
      .filter(Boolean),
  };
}

// 빈 종이 자리의 밝기로 2차 곡면을 맞춰 그림자·조명 차이를 없앤다
function fitIllumination(src, H, t) {
  const pts = [];
  for (const p of blankSamplePoints(t)) {
    const q = applyH(H, p.x, p.y);
    if (q.x < 2 || q.y < 2 || q.x > src.width - 3 || q.y > src.height - 3) continue;
    const c = [0, 0, 0];
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const v = bilinear(src, q.x + dx, q.y + dy);
        c[0] += v[0]; c[1] += v[1]; c[2] += v[2];
      }
    pts.push({ x: p.x / PAGE.w, y: p.y / PAGE.h, c: c.map((v) => v / 25) });
  }
  if (pts.length < 12) {
    const avg = [230, 230, 230];
    return () => avg;
  }
  const basis = (x, y) => [1, x, y, x * x, x * y, y * y];
  let use = pts;
  let coefs;
  for (let iter = 0; iter < 3; iter++) {
    coefs = [0, 1, 2].map((ch) => leastSquares(use.map((p) => basis(p.x, p.y)), use.map((p) => p.c[ch])));
    // 낙서 등으로 어두운 점은 빼고 다시 맞춘다
    const res = use.map((p) => {
      const b = basis(p.x, p.y);
      return Math.max(...[0, 1, 2].map((ch) => dot(coefs[ch], b) - p.c[ch]));
    });
    const sorted = [...res].sort((a, b) => a - b);
    const cut = Math.max(12, sorted[Math.floor(sorted.length * 0.85)]);
    const next = use.filter((_, i) => res[i] <= cut);
    if (next.length < 12) break;
    use = next;
  }
  return (mx, my) => {
    const b = basis(mx / PAGE.w, my / PAGE.h);
    return [0, 1, 2].map((ch) => Math.max(40, dot(coefs[ch], b)));
  };
}

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function leastSquares(X, y) {
  const k = X[0].length;
  const M = Array.from({ length: k }, () => new Array(k + 1).fill(0));
  for (let i = 0; i < X.length; i++)
    for (let a = 0; a < k; a++) {
      for (let b = 0; b < k; b++) M[a][b] += X[i][a] * X[i][b];
      M[a][k] += X[i][a] * y[i];
    }
  for (let a = 0; a < k; a++) M[a][a] += 1e-6;
  for (let c = 0; c < k; c++) {
    let piv = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < k; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let j = c; j <= k; j++) M[r][j] -= f * M[c][j];
    }
  }
  return M.map((row, i) => row[k] / row[i]);
}

function bilinear(img, x, y) {
  const w = img.width, h = img.height, d = img.data;
  x = Math.max(0, Math.min(w - 1.001, x));
  y = Math.max(0, Math.min(h - 1.001, y));
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const i00 = (y0 * w + x0) * 4, i10 = i00 + 4, i01 = i00 + w * 4, i11 = i01 + 4;
  const out = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    out[c] = (d[i00 + c] * (1 - fx) + d[i10 + c] * fx) * (1 - fy) + (d[i01 + c] * (1 - fx) + d[i11 + c] * fx) * fy;
  }
  return out;
}

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// 색이 칠해진 정도(0~1). 연필 회색은 약하게, 색연필 색은 강하게 잡는다.
function inkOf(c) {
  const mn = Math.min(c[0], c[1], c[2]);
  const mx = Math.max(c[0], c[1], c[2]);
  return Math.max(1 - mn, (mx - mn) * 1.4);
}

function boost(c, amt = 1.18) {
  const l = (c[0] + c[1] + c[2]) / 3;
  return c.map((v) => Math.max(0, Math.min(1, l + (v - l) * amt)));
}

function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// 유리 속 배경: 윤곽 안쪽만 읽고, 바깥은 안쪽 가장자리 색을 늘여 채운다. 칠하지 않은 곳은 투명.
function extractGlobe(sampler, t) {
  const g = t.glass;
  const bb = glassBounds(g);
  const ppm = 5;
  const W = Math.round((bb.x1 - bb.x0) * ppm), H = Math.round((bb.y1 - bb.y0) * ppm);
  const data = new Float32Array(W * H * 4);
  const filled = new Uint8Array(W * H);
  let inked = 0, total = 0, inkSum = 0;
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const mx = bb.x0 + (px + 0.5) / ppm;
      let my = bb.y0 + (py + 0.5) / ppm;
      // 받침에 가려지는 아래쪽은 받침 윗선 바로 위 색을 쓴다
      if (my > t.base.top - 1.5) my = t.base.top - 1.5;
      if (glassSdf(g, mx, my) > -1.8) continue;
      const i = py * W + px;
      const c = sampler(mx, my);
      const ink = inkOf(c);
      const a = smooth(0.1, 0.32, ink);
      inkSum += ink;
      total++;
      if (a > 0.5) inked++;
      const cc = boost(c);
      data.set([cc[0], cc[1], cc[2], a], i * 4);
      filled[i] = 1;
    }
  }
  extendColors(data, filled, W, H, 4);
  const cv = newCanvas(W, H);
  const ctx = cv.getContext('2d');
  const out = ctx.createImageData(W, H);
  for (let i = 0; i < W * H * 4; i++) out.data[i] = data[i] * 255;
  ctx.putImageData(out, 0, 0);
  // strength: 칠한 진하기 평균(0 흰 종이 ~ 1 아주 진함)
  return { canvas: cv, bounds: bb, coverage: inked / Math.max(1, total), strength: inkSum / Math.max(1, total) };
}

// 사진 속 도안이 어떤 모양인지: 오른위 작은 네모 두 칸을 읽는다
export function identifyTemplate(canvas, corners) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const H = homography(MARKERS, corners);
  const gray = (p) => {
    const q = applyH(H, p.x, p.y);
    return sampleGray(img, q.x, q.y);
  };
  const ref = Math.max(60, gray(ID_REF));
  let code = 0;
  ID_BITS.forEach((b, i) => {
    if (gray(b) < ref * 0.6) code |= 1 << i;
  });
  return templateByCode(code);
}

// 받침: 사다리꼴 안쪽만 쓰고 바깥은 가장자리 색으로 채운다
// 줄기 칸의 평균 색. 칠하지 않았으면 null
function extractNeckColor(sampler, t) {
  const nk = t.neck;
  const sum = [0, 0, 0];
  let n = 0, inked = 0;
  for (let y = nk.top + 1.5; y <= nk.bottom - 1.5; y += 0.8) {
    for (let x = ORIGIN.x - nk.half + 1.5; x <= ORIGIN.x + nk.half - 1.5; x += 0.8) {
      const c = sampler(x, y);
      const mx = Math.max(...c), mn = Math.min(...c);
      n++;
      if (1 - mn < 0.12 && mx - mn < 0.08) continue; // 빈 종이
      inked++;
      sum[0] += c[0]; sum[1] += c[1]; sum[2] += c[2];
    }
  }
  if (!n || inked / n < 0.3) return null;
  return boost(sum.map((v) => v / inked), 1.12);
}

function extractBase(sampler, t) {
  const b = t.base;
  const g = { cx: ORIGIN.x };
  const ppm = 6;
  const wmm = b.bottomHalf * 2, hmm = b.bottom - b.top;
  const W = Math.round(wmm * ppm), H = Math.round(hmm * ppm);
  const cv = newCanvas(W, H);
  const ctx = cv.getContext('2d');
  const out = ctx.createImageData(W, H);
  const inset = 1.6;
  let inkSum = 0, inkN = 0;
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const fy = (py + 0.5) / H;
      let my = b.top + fy * hmm;
      let dx = (px + 0.5) / ppm - b.bottomHalf;
      // 바깥은 사다리꼴 안쪽 가장자리 색으로 채운다(도안 선이 묻지 않게 조금 안쪽)
      const k = Math.min(1, Math.abs(dx) / b.bottomHalf);
      const bottomY = b.bottom - 4 + 4 * (1 - k * k);
      my = Math.max(b.top + inset, Math.min(bottomY - inset, my));
      const half = b.topHalf + ((my - b.top) / hmm) * (b.bottomHalf - b.topHalf) - inset;
      dx = Math.max(-half, Math.min(half, dx));
      const raw = sampler(g.cx + dx, my);
      inkSum += inkOf(raw);
      inkN++;
      const c = boost(raw, 1.12);
      const i = (py * W + px) * 4;
      out.data[i] = c[0] * 255;
      out.data[i + 1] = c[1] * 255;
      out.data[i + 2] = c[2] * 255;
      out.data[i + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return { canvas: cv, strength: inkSum / Math.max(1, inkN) };
}

// 오너먼트 한 칸: 칠한 부분의 모양(alpha)과 색을 잘라 낸다
function extractPiece(sampler, o) {
  const ppm = 8;
  const S = Math.round(o.r * 2 * ppm);
  const inner = o.r - 2;
  const col = new Float32Array(S * S * 3);
  let alpha = new Float32Array(S * S);
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      let dx = (px + 0.5) / ppm - o.r, dy = (py + 0.5) / ppm - o.r;
      const i = py * S + px;
      const d = Math.hypot(dx, dy);
      const inside = d <= inner;
      if (!inside) { dx *= inner / d; dy *= inner / d; } // 바깥은 가장자리 색만 빌려 온다
      const c = sampler(o.cx + dx, o.cy + dy);
      const cc = boost(c, 1.25);
      col[i * 3] = cc[0]; col[i * 3 + 1] = cc[1]; col[i * 3 + 2] = cc[2];
      alpha[i] = inside ? smooth(0.14, 0.34, inkOf(c)) : 0;
    }
  }
  // 색연필 틈을 메운다(닫기 연산)
  alpha = erode(dilate(dilate(alpha, S), S), S);
  alpha = erode(alpha, S);
  alpha = dilate(alpha, S);
  fillHoles(alpha, S);

  let minX = S, minY = S, maxX = -1, maxY = -1, count = 0;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++)
      if (alpha[y * S + x] > 0.5) {
        count++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
  const circleArea = Math.PI * (inner * ppm) ** 2;
  if (count < circleArea * 0.02 || maxX - minX < 10 || maxY - minY < 10) return null;

  const w = maxX - minX + 1, h = maxY - minY + 1;
  const a = new Float32Array(w * h);
  const rgb = new Float32Array(w * h * 3);
  const filled = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const si = (y + minY) * S + x + minX;
      const di = y * w + x;
      a[di] = alpha[si];
      if (alpha[si] > 0.5) {
        filled[di] = 1;
        rgb[di * 3] = col[si * 3]; rgb[di * 3 + 1] = col[si * 3 + 1]; rgb[di * 3 + 2] = col[si * 3 + 2];
      }
    }
  extendColors(rgb, filled, w, h);

  // 3D 표면에 입힐 색(그림 바깥은 가장자리 색으로 채워 불투명하게)
  const color = newCanvas(w, h);
  const cctx = color.getContext('2d');
  const id = cctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    id.data[i * 4] = rgb[i * 3] * 255;
    id.data[i * 4 + 1] = rgb[i * 3 + 1] * 255;
    id.data[i * 4 + 2] = rgb[i * 3 + 2] * 255;
    id.data[i * 4 + 3] = 255;
  }
  cctx.putImageData(id, 0, 0);

  return {
    color,
    alpha: a,
    w,
    h,
    // 칸 지름에 대한 그림 크기(3D 크기 비율로 쓴다)
    scale: Math.max(w, h) / S,
  };
}

// 칠한 곳의 색을 바깥으로 번지게 해서, 3D 가장자리에 종이 흰색이 묻지 않게 한다
function extendColors(px, filled, w, h, ch = 3) {
  let frontier = filled.slice();
  const acc = new Float32Array(ch);
  for (let pass = 0; pass < 40; pass++) {
    const next = frontier.slice();
    let changed = false;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (frontier[i]) continue;
        acc.fill(0);
        let n = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            const j = yy * w + xx;
            if (!frontier[j]) continue;
            for (let c = 0; c < ch; c++) acc[c] += px[j * ch + c];
            n++;
          }
        if (n) {
          for (let c = 0; c < ch; c++) px[i * ch + c] = acc[c] / n;
          next[i] = 1;
          changed = true;
        }
      }
    frontier = next;
    if (!changed) break;
  }
  // 그래도 남은 곳은 평균색
  acc.fill(0);
  let n = 0;
  for (let i = 0; i < w * h; i++) if (filled[i]) { for (let c = 0; c < ch; c++) acc[c] += px[i * ch + c]; n++; }
  n = Math.max(1, n);
  for (let i = 0; i < w * h; i++) if (!frontier[i]) for (let c = 0; c < ch; c++) px[i * ch + c] = acc[c] / n;
}

// 테두리로 둘러싸인 흰 부분(눈사람 몸통 등)은 종이가 아니라 그림으로 본다
function fillHoles(a, S) {
  const outside = new Uint8Array(S * S);
  const stack = [];
  for (let i = 0; i < S; i++) stack.push(i, (S - 1) * S + i, i * S, i * S + S - 1);
  while (stack.length) {
    const p = stack.pop();
    if (outside[p] || a[p] >= 0.5) continue;
    outside[p] = 1;
    const x = p % S, y = (p / S) | 0;
    if (x > 0) stack.push(p - 1);
    if (x < S - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - S);
    if (y < S - 1) stack.push(p + S);
  }
  for (let i = 0; i < S * S; i++) if (!outside[i] && a[i] < 0.5) a[i] = 1;
}

function dilate(a, S) {
  const o = new Float32Array(a.length);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      let m = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= S) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= S) continue;
          const v = a[yy * S + xx];
          if (v > m) m = v;
        }
      }
      o[y * S + x] = m;
    }
  return o;
}

function erode(a, S) {
  const o = new Float32Array(a.length);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      let m = 1;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const v = yy < 0 || yy >= S || xx < 0 || xx >= S ? 0 : a[yy * S + xx];
          if (v < m) m = v;
        }
      }
      o[y * S + x] = m;
    }
  return o;
}

export { MARKER_SIZE };
