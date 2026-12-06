import * as THREE from 'three';
import { ORIGIN, UNIT, polygonSdf } from './layout.js';

// 도안 하나의 유리 모양을 3D로: 안쪽 공간(부호 거리), 눈 바닥, 유리·배경·눈 언덕 모양.
// 3D 좌표: x 오른쪽, y 위쪽, 단위는 46mm.
export const toX = (x) => (x - ORIGIN.x) / UNIT;
export const toY = (y) => -(y - ORIGIN.y) / UNIT;

export function makeContainer(t) {
  const g = t.glass;
  const floorY = toY(t.floor);
  const baseTopY = toY(t.base.top);
  const baseBotY = toY(t.base.bottom);
  return g.type === 'lathe' ? latheContainer(t, floorY, baseTopY, baseBotY) : prismContainer(t, floorY, baseTopY, baseBotY);
}

// ---------- 구·눈사람: 세로축으로 돌린 원들 ----------
function latheContainer(t, floorY, baseTopY, baseBotY) {
  const circles = t.glass.circles.map((c) => ({ cy: toY(c.cy), r: c.r / UNIT }));
  const sdf = (x, y, z) => {
    let d = Infinity;
    for (const c of circles) d = Math.min(d, Math.sqrt(x * x + (y - c.cy) ** 2 + z * z) - c.r);
    return d;
  };
  // 바닥이 놓인 원(가장 아래 원)
  const low = circles.reduce((a, b) => (b.cy < a.cy ? b : a));
  const fr = Math.sqrt(Math.max(0.01, low.r * low.r - (floorY - low.cy) ** 2)) * 0.97;
  const floorAt = (x, z) => floorY - 0.08 * Math.min(1, (x * x + z * z) / (fr * fr));

  // 윤곽(합쳐진 원들의 바깥선)
  const profile = (inset) => {
    const pts = [];
    for (const c of circles) {
      const r = c.r - inset;
      for (let i = 0; i <= 96; i++) {
        const th = (i / 96) * Math.PI;
        const x = Math.sin(th) * r, y = c.cy + Math.cos(th) * r;
        const hidden = circles.some((o) => o !== c && Math.hypot(x, y - o.cy) < o.r - inset - 1e-4);
        if (!hidden) pts.push(new THREE.Vector2(Math.max(0, x), y));
      }
    }
    // 아래에서 위로(LatheGeometry 겉면이 바깥을 향하게)
    pts.sort((a, b) => a.y - b.y);
    return pts;
  };

  const mound = () => {
    const pts = [];
    for (let i = 0; i <= 16; i++) {
      const r = (i / 16) * fr;
      pts.push(new THREE.Vector2(r, floorAt(r, 0)));
    }
    for (let y = floorAt(fr, 0) - 0.02; y > baseTopY - 0.05; y -= 0.03) {
      pts.push(new THREE.Vector2(Math.sqrt(Math.max(0, low.r * low.r - (y - low.cy) ** 2)) * 0.985, y));
    }
    return new THREE.LatheGeometry(pts.reverse(), 64);
  };

  const top = Math.max(...circles.map((c) => c.cy + c.r));
  const halfW = Math.max(...circles.map((c) => c.r));
  return finish({
    sdf, floorY, floorAt, baseTopY, baseBotY, top, halfW, zHalf: halfW,
    glassGeo: () => new THREE.LatheGeometry(profile(0), 96),
    bgGeo: () => new THREE.LatheGeometry(profile(0.025), 96),
    moundGeo: mound,
  }, t);
}

// ---------- 별·트리: 다각형을 앞뒤로 늘인 모양 ----------
function prismContainer(t, floorY, baseTopY, baseBotY) {
  const pts = t.glass.points.map(([x, y]) => [toX(x), toY(y)]);
  const hd = t.glass.depth / 2 / UNIT;
  const sdf = (x, y, z) => Math.max(polygonSdf(pts, x, y), Math.abs(z) - hd);
  const floorAt = () => floorY;

  const extrude = (poly, halfDepth, bevel) => {
    const shape = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y)));
    const bt = bevel ? 0.06 : 0;
    const depth = halfDepth * 2 - bt * 2;
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: bevel,
      bevelThickness: bt,
      bevelSize: bevel ? 0.035 : 0,
      bevelSegments: 4,
      curveSegments: 1,
    });
    geo.translate(0, 0, -depth / 2);
    geo.computeVertexNormals();
    return geo;
  };
  // 다각형을 무게중심 쪽으로 살짝 줄인다
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const shrink = (poly, k) => poly.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);

  const top = Math.max(...pts.map((p) => p[1]));
  const halfW = Math.max(...pts.map((p) => Math.abs(p[0])));
  return finish({
    sdf, floorY, floorAt, baseTopY, baseBotY, top, halfW, zHalf: hd,
    glassGeo: () => extrude(pts, hd, true),
    bgGeo: () => extrude(shrink(pts, 0.985), hd - 0.025, false),
    moundGeo: () => extrude(clipBelow(shrink(pts, 0.99), floorY), hd - 0.015, false),
  }, t);
}

// 다각형에서 y <= limit 인 부분만 남긴다
function clipBelow(poly, limit) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ain = a[1] <= limit, bin = b[1] <= limit;
    if (ain) out.push(a);
    if (ain !== bin) {
      const k = (limit - a[1]) / (b[1] - a[1]);
      out.push([a[0] + (b[0] - a[0]) * k, limit]);
    }
  }
  return out;
}

// 공통: 벽에서 밀어 내기, 오너먼트가 설 자리 크기
function finish(c, t) {
  const eps = 0.004;
  c.normal = (x, y, z, out) => {
    const nx = c.sdf(x + eps, y, z) - c.sdf(x - eps, y, z);
    const ny = c.sdf(x, y + eps, z) - c.sdf(x, y - eps, z);
    const nz = c.sdf(x, y, z + eps) - c.sdf(x, y, z - eps);
    const l = Math.hypot(nx, ny, nz) || 1;
    out[0] = nx / l; out[1] = ny / l; out[2] = nz / l;
    return out;
  };
  // 바닥 조금 위에서 좌우·앞뒤로 얼마나 넓은지
  const yProbe = c.floorY + 0.15;
  let w = 0;
  while (w < 2 && c.sdf(w + 0.01, yProbe, 0) < -0.12) w += 0.01;
  let d = 0;
  while (d < 2 && c.sdf(0, yProbe, d + 0.01) < -0.08) d += 0.01;
  c.floorHalfW = w;
  c.floorHalfD = d;
  c.ornScale = t.ornScale || 1;
  return c;
}
