import * as THREE from 'three';

// 평면 그림을 말랑하게 부풀린 입체로 만든다.
// 앞모습 그림의 테두리 모양을 기준으로, 테두리에서 멀수록(안쪽일수록) 두껍게.
// orn: { front: {color, alpha, w, h, scale}, back: 같은 꼴 또는 null }
// height: 3D에서 그림의 긴 변 길이
export function buildOrnamentMesh(orn, height) {
  const f = orn.front;
  const { w, h, alpha } = f;
  const GRID = 76; // 긴 변을 몇 칸으로 나눌지(클수록 매끈, 무거움)
  const step = Math.max(w, h) / GRID;
  const gw = Math.ceil(w / step) + 2;
  const gh = Math.ceil(h / step) + 2;

  // 칸마다 그림 안쪽인지
  const inside = new Uint8Array(gw * gh);
  for (let j = 1; j < gh - 1; j++)
    for (let i = 1; i < gw - 1; i++) {
      const px = Math.min(w - 1, Math.floor((i - 1 + 0.5) * step));
      const py = Math.min(h - 1, Math.floor((j - 1 + 0.5) * step));
      if (alpha[py * w + px] > 0.5) inside[j * gw + i] = 1;
    }
  removeSpecks(inside, gw, gh);

  // 바깥까지의 거리(챔퍼 거리)
  const INF = 1e9;
  const dist = new Float32Array(gw * gh);
  for (let k = 0; k < dist.length; k++) dist[k] = inside[k] ? INF : 0;
  const D1 = 1, D2 = Math.SQRT2;
  for (let j = 1; j < gh; j++)
    for (let i = 1; i < gw - 1; i++) {
      const k = j * gw + i;
      if (!inside[k]) continue;
      dist[k] = Math.min(dist[k], dist[k - 1] + D1, dist[k - gw] + D1, dist[k - gw - 1] + D2, dist[k - gw + 1] + D2);
    }
  for (let j = gh - 2; j >= 0; j--)
    for (let i = gw - 2; i >= 1; i--) {
      const k = j * gw + i;
      if (!inside[k]) continue;
      dist[k] = Math.min(dist[k], dist[k + 1] + D1, dist[k + gw] + D1, dist[k + gw + 1] + D2, dist[k + gw - 1] + D2);
    }
  let dmax = 1;
  for (let k = 0; k < dist.length; k++) if (inside[k]) dmax = Math.max(dmax, dist[k]);

  // 두께: 가장자리는 둥글게 말리고 가운데는 볼록
  const R = Math.max(1.5, dmax * 0.85);
  const thick = new Float32Array(gw * gh);
  for (let k = 0; k < thick.length; k++) {
    if (!inside[k]) continue;
    const d = Math.min(dist[k] - 0.5, R);
    const t = d / R;
    thick[k] = R * Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t)));
  }

  const s = height / Math.max(w, h); // 그림 1px 당 3D 길이
  const zScale = 0.55; // 너무 공처럼 되지 않게 납작하게
  const cx = gw / 2, cy = gh / 2;
  const hasBack = !!orn.back;

  // 꼭짓점: 앞면(0..n-1), 뒷면(n..2n-1)
  const index = new Int32Array(gw * gh).fill(-1);
  let n = 0;
  for (let k = 0; k < inside.length; k++) if (inside[k]) index[k] = n++;
  const pos = new Float32Array(n * 2 * 3);
  const uv = new Float32Array(n * 2 * 2);
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      const k = j * gw + i;
      const v = index[k];
      if (v < 0) continue;
      const x = (i - cx) * step * s;
      const y = -(j - cy) * step * s;
      const z = thick[k] * step * s * zScale;
      const u0 = ((i - 1 + 0.5) * step) / w;
      const v0 = 1 - ((j - 1 + 0.5) * step) / h;
      pos.set([x, y, z], v * 3);
      pos.set([x, y, -z], (v + n) * 3);
      uv.set([u0, v0], v * 2);
      // 뒷모습을 그렸다면 뒤에서 볼 때 바로 보이도록 좌우를 뒤집어 입힌다
      uv.set([hasBack ? 1 - u0 : u0, v0], (v + n) * 2);
    }

  // 면: 2×2 칸마다 삼각형. 앞에서 볼 때 반시계 방향.
  const front = [];
  const back = [];
  const edges = new Map();
  const addTri = (a, b, c) => {
    front.push(a, b, c);
    back.push(a + n, c + n, b + n);
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const key = p < q ? p * n + q : q * n + p;
      const e = edges.get(key);
      if (e) e.count++;
      else edges.set(key, { p, q, count: 1 });
    }
  };
  for (let j = 0; j < gh - 1; j++)
    for (let i = 0; i < gw - 1; i++) {
      const A = index[j * gw + i], B = index[j * gw + i + 1];
      const C = index[(j + 1) * gw + i], D = index[(j + 1) * gw + i + 1];
      // 반시계 순서: 왼위 A → 왼아래 C → 오른아래 D → 오른위 B
      const ring = [A, C, D, B].filter((v) => v >= 0);
      if (ring.length === 4) {
        addTri(A, C, D);
        addTri(A, D, B);
      } else if (ring.length === 3) {
        addTri(ring[0], ring[1], ring[2]);
      }
    }
  // 테두리: 한 번만 쓰인 모서리에 옆면을 붙여 앞뒤를 닫는다
  const side = [];
  for (const e of edges.values()) {
    if (e.count !== 1) continue;
    const { p, q } = e;
    side.push(p, p + n, q, q, p + n, q + n);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const all = [...front, ...side, ...back];
  geo.setIndex(all);
  geo.addGroup(0, front.length + side.length, 0);
  geo.addGroup(front.length + side.length, back.length, 1);
  geo.computeVertexNormals();
  geo.computeBoundingBox();

  const frontTex = texture(f.color);
  let backTex = frontTex;
  if (hasBack) {
    // 뒷모습 그림을 앞모습 크기에 맞춰 늘인다
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d').drawImage(orn.back.color, 0, 0, w, h);
    backTex = texture(c);
  }
  const mat = (map) =>
    new THREE.MeshStandardMaterial({
      map,
      roughness: 0.6,
      metalness: 0,
      emissive: 0xffffff,
      emissiveMap: map,
      emissiveIntensity: 0.22,
    });
  const mesh = new THREE.Mesh(geo, [mat(frontTex), mat(backTex)]);

  const bb = geo.boundingBox;
  return {
    mesh,
    w: bb.max.x - bb.min.x,
    h: bb.max.y - bb.min.y,
    depth: bb.max.z - bb.min.z,
  };
}

function texture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// 아주 작은 조각(먼지·번진 점)은 뺀다
function removeSpecks(inside, gw, gh) {
  const seen = new Uint8Array(inside.length);
  const comps = [];
  let total = 0;
  for (let k = 0; k < inside.length; k++) {
    if (!inside[k] || seen[k]) continue;
    const cells = [];
    const stack = [k];
    seen[k] = 1;
    while (stack.length) {
      const p = stack.pop();
      cells.push(p);
      for (const q of [p - 1, p + 1, p - gw, p + gw]) {
        if (q < 0 || q >= inside.length || seen[q] || !inside[q]) continue;
        seen[q] = 1;
        stack.push(q);
      }
    }
    comps.push(cells);
    total += cells.length;
  }
  for (const c of comps) if (c.length < Math.max(6, total * 0.015)) for (const p of c) inside[p] = 0;
}
