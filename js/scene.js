import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildOrnamentMesh } from './ornament3d.js';
import { makeContainer } from './container.js';
import { ORIGIN, UNIT } from './layout.js';

// 좌표: 46mm = 1, y는 위쪽. 유리 모양은 도안마다 container.js가 정한다.
const WALL = 0.05; // 알갱이가 유리 벽에서 떨어져 있을 거리

export class SnowGlobe {
  constructor(container, template) {
    this.container = container;
    this.template = template;
    this.box = makeContainer(template);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1f2933');
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    this.camera.position.set(0, 0.05, 6.6);
    this.camera.lookAt(0, -0.4, 0);

    this.scene.add(new THREE.HemisphereLight('#ffffff', '#3a4450', 0.9));
    const key = new THREE.DirectionalLight('#fff6ea', 1.6);
    key.position.set(2.5, 4, 3);
    this.scene.add(key);

    // 흔들리는 부분 전체(유리구 + 받침)
    this.rig = new THREE.Group();
    this.scene.add(this.rig);
    this.inner = new THREE.Group(); // 유리 안쪽
    this.rig.add(this.inner);

    this.rigPos = new THREE.Vector2();
    this.rigVel = new THREE.Vector2();
    this.target = new THREE.Vector2();
    this.dragging = false;
    this.energy = 0;
    this.time = 0;
    this.pendingKick = 0;

    this.buildStatic();
    this.buildParticles();
    this.ornaments = [];

    this.bindInput();
    this.resize();
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    this.clock = new THREE.Clock();
    this.running = true;
    this.renderer.setAnimationLoop(() => this.tick());
  }

  // ---------- 고정된 모양 ----------
  buildStatic() {
    // 유리: 환경 반사 + 가장자리 빛
    const box = this.box;
    const glassGeo = box.glassGeo();
    this.glass = new THREE.Mesh(
      glassGeo,
      new THREE.MeshPhysicalMaterial({
        color: '#ffffff',
        roughness: 0.04,
        metalness: 0,
        clearcoat: 1,
        clearcoatRoughness: 0.03,
        transparent: true,
        opacity: 0.16,
        envMapIntensity: 1.6,
        depthWrite: false,
      })
    );
    this.glass.renderOrder = 10;
    this.rig.add(this.glass);

    const rim = new THREE.Mesh(
      glassGeo,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `varying vec3 vN; varying vec3 vV;
          void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0);
          vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `varying vec3 vN; varying vec3 vV;
          void main(){ float f = pow(1.0 - max(dot(vN, vV), 0.0), 3.0);
          gl_FragColor = vec4(vec3(0.75, 0.85, 1.0) * f * 0.55, 1.0); }`,
      })
    );
    rim.renderOrder = 11;
    this.rig.add(rim);

    // 받침(원뿔대). 정면에서 비추듯 그림을 입힌다.
    this.baseGroup = new THREE.Group();
    this.rig.add(this.baseGroup);

    // 눈 언덕
    const mound = new THREE.Mesh(
      box.moundGeo(),
      new THREE.MeshStandardMaterial({ color: '#f4f6f8', roughness: 0.95, side: THREE.DoubleSide })
    );
    this.inner.add(mound);

    // 받침 아래 그림자
    const sc = document.createElement('canvas');
    sc.width = sc.height = 128;
    const sx = sc.getContext('2d');
    const grd = sx.createRadialGradient(64, 64, 10, 64, 64, 64);
    grd.addColorStop(0, 'rgba(0,0,0,0.55)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    sx.fillStyle = grd;
    sx.fillRect(0, 0, 128, 128);
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2 * Math.max(0.8, box.halfW), 1.1),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = box.baseBotY - 0.03;
    this.scene.add(shadow);
    this.shadow = shadow;
  }

  // 사진에서 만든 그림을 입힌다
  setDrawing({ background, base, ornaments }) {
    const box = this.box;
    const b = this.template.base;
    const topY = box.baseTopY;
    const botY = box.baseBotY;
    const rTop = b.topHalf / UNIT;
    const rBot = b.bottomHalf / UNIT;

    // 받침
    this.baseGroup.clear();
    const baseTex = canvasTexture(base.canvas);
    const avg = averageColor(base.canvas);
    // LatheGeometry는 아래에서 위로 이어야 겉면이 바깥을 향한다
    const prof = [
      new THREE.Vector2(0, botY),
      new THREE.Vector2(rBot, botY),
      new THREE.Vector2(rTop, topY),
    ];
    const lathe = new THREE.LatheGeometry(prof, 96);
    const pos = lathe.attributes.position;
    const uv = lathe.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, 0.5 + pos.getX(i) / (2 * rBot), (pos.getY(i) - botY) / (topY - botY));
    }
    lathe.computeVertexNormals();
    this.baseGroup.add(
      new THREE.Mesh(lathe, new THREE.MeshStandardMaterial({ map: baseTex, roughness: 0.6, metalness: 0.0 }))
    );
    // 유리와 받침 사이 테두리
    const collarColor = avg.clone().multiplyScalar(0.78);
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(rTop * 0.97, 0.035, 12, 96),
      new THREE.MeshStandardMaterial({ color: collarColor, roughness: 0.35, metalness: 0.3 })
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = topY + 0.01;
    this.baseGroup.add(collar);
    // 받침 윗면은 테두리 색으로 막는다
    const cap = new THREE.Mesh(
      new THREE.CircleGeometry(rTop, 64),
      new THREE.MeshStandardMaterial({ color: collarColor, roughness: 0.5 })
    );
    cap.rotation.x = -Math.PI / 2;
    cap.position.y = topY;
    this.baseGroup.add(cap);

    // 유리 속 배경: 안쪽 뒷면에만 보이게
    if (this.bgMesh) {
      this.inner.remove(this.bgMesh);
      this.bgMesh.geometry.dispose();
    }
    if (background && background.coverage > 0.03) {
      // 도안에서 잘라 낸 영역(mm)에 맞춰 정면에서 비추듯 입힌다
      const geo = box.bgGeo();
      const bb = background.bounds;
      const p = geo.attributes.position;
      const u = geo.attributes.uv;
      for (let i = 0; i < p.count; i++) {
        const mx = p.getX(i) * UNIT + ORIGIN.x;
        const my = ORIGIN.y - p.getY(i) * UNIT;
        u.setXY(i, (mx - bb.x0) / (bb.x1 - bb.x0), 1 - (my - bb.y0) / (bb.y1 - bb.y0));
      }
      this.bgMesh = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          map: canvasTexture(background.canvas),
          side: THREE.BackSide,
          transparent: true,
          depthWrite: false,
        })
      );
      this.bgMesh.renderOrder = -1;
      this.inner.add(this.bgMesh);
    } else {
      this.bgMesh = null;
    }

    // 오너먼트
    for (const o of this.ornaments) {
      this.inner.remove(o.mesh);
      o.mesh.geometry.dispose();
      o.mesh.material.forEach((m) => { m.map?.dispose(); m.dispose(); });
    }
    this.ornaments = [];
    const n = ornaments.length;
    const spots = restSpots(n, box);
    ornaments.forEach((orn, i) => {
      const hgt = (0.3 + 0.28 * Math.min(1, orn.front.scale)) * box.ornScale;
      const { mesh, w, h } = buildOrnamentMesh(orn, hgt);
      const s = spots[i];
      const o = {
        mesh, w, h,
        rad: Math.max(w, h) / 2,
        pos: new THREE.Vector3(s.x, box.floorAt(s.x, s.z) + h / 2, s.z),
        vel: new THREE.Vector3(),
        rot: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
        home: s,
        buoy: 0.85 + Math.random() * 0.3,
        seed: i * 2.39 + Math.random(),
      };
      mesh.position.copy(o.pos);
      this.inner.add(mesh);
      this.ornaments.push(o);
    });

    this.kick(1.0);
  }

  // ---------- 눈송이와 반짝이 ----------
  buildParticles() {
    const SNOW = 900, GLIT = 520;
    const N = SNOW + GLIT;
    this.pN = N;
    this.pPos = new Float32Array(N * 3);
    this.pVel = new Float32Array(N * 3);
    this.pFall = new Float32Array(N);
    const size = new Float32Array(N);
    const color = new Float32Array(N * 3);
    const phase = new Float32Array(N);
    const kind = new Float32Array(N);
    const glitterColors = ['#ffd76a', '#ffffff', '#cfe8ff', '#ffb3c7', '#b8f0d8', '#e6d2ff'].map((c) => new THREE.Color(c));
    const box = this.box;
    for (let i = 0; i < N; i++) {
      // 유리 안쪽, 바닥 위의 아무 자리
      let x, y, z;
      for (let k = 0; k < 200; k++) {
        x = (Math.random() * 2 - 1) * box.halfW;
        y = box.floorY + Math.random() * (box.top - box.floorY);
        z = (Math.random() * 2 - 1) * box.zHalf;
        if (box.sdf(x, y, z) < -0.08) break;
      }
      this.pPos[i * 3] = x;
      this.pPos[i * 3 + 1] = y;
      this.pPos[i * 3 + 2] = z;
      phase[i] = Math.random() * 100;
      if (i < SNOW) {
        size[i] = 0.035 + Math.random() * 0.05;
        color.set([1, 1, 1], i * 3);
        this.pFall[i] = 0.1 + Math.random() * 0.08;
        kind[i] = 0;
      } else {
        size[i] = 0.04 + Math.random() * 0.045;
        const c = glitterColors[(Math.random() * glitterColors.length) | 0];
        color.set([c.r, c.g, c.b], i * 3);
        this.pFall[i] = 0.16 + Math.random() * 0.1;
        kind[i] = 1;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geo.setAttribute('phase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('kind', new THREE.BufferAttribute(kind, 1));
    this.pMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { time: { value: 0 }, scale: { value: 600 } },
      vertexShader: `
        attribute float size; attribute vec3 color; attribute float phase; attribute float kind;
        uniform float time; uniform float scale;
        varying vec3 vColor; varying float vKind; varying float vTw; varying float vRot;
        void main(){
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * scale / -mv.z;
          gl_Position = projectionMatrix * mv;
          vColor = color; vKind = kind;
          float s = abs(sin(time * 2.4 + phase));
          vTw = kind > 0.5 ? 0.35 + 0.65 * pow(s, 6.0) : 1.0;
          vRot = phase + time * 1.5 * kind;
        }`,
      fragmentShader: `
        varying vec3 vColor; varying float vKind; varying float vTw; varying float vRot;
        void main(){
          vec2 p = gl_PointCoord - 0.5;
          float a;
          if (vKind < 0.5) {
            a = smoothstep(0.5, 0.15, length(p)) * 0.92;
          } else {
            float c = cos(vRot), s = sin(vRot);
            vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
            a = step(abs(q.x) + abs(q.y) * 1.6, 0.42);
          }
          if (a < 0.02) discard;
          gl_FragColor = vec4(vColor * (0.7 + 0.6 * vTw), a * (vKind < 0.5 ? 1.0 : vTw));
        }`,
    });
    this.points = new THREE.Points(geo, this.pMat);
    this.points.renderOrder = 5;
    this.points.frustumCulled = false;
    this.inner.add(this.points);
  }

  // ---------- 입력 ----------
  bindInput() {
    const el = this.renderer.domElement;
    el.style.touchAction = 'none';
    let start = null;
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      this.dragging = true;
      start = { x: e.clientX, y: e.clientY };
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const h = el.clientHeight || 1;
      const dx = ((e.clientX - start.x) / h) * 3.2;
      const dy = (-(e.clientY - start.y) / h) * 3.2;
      const len = Math.hypot(dx, dy);
      const m = 0.55;
      const k = len > m ? m / len : 1;
      this.target.set(dx * k, dy * k);
    });
    const end = () => {
      this.dragging = false;
      this.target.set(0, 0);
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);

    this._onMotion = (e) => {
      const a = e.acceleration;
      if (!a || a.x == null) return;
      const mag = Math.hypot(a.x, a.y, a.z);
      if (mag > 6) {
        // 기기를 흔든 방향으로 유리구도 살짝 밀어 준다
        this.rigVel.x += Math.max(-3, Math.min(3, -a.x * 0.12));
        this.rigVel.y += Math.max(-3, Math.min(3, -a.y * 0.12));
        this.energy = Math.min(2.2, this.energy + mag * 0.01);
      }
    };
    window.addEventListener('devicemotion', this._onMotion);
  }

  // 버튼 등으로 한 번에 흔들기
  kick(power = 1) {
    this.pendingKick = power;
  }

  // ---------- 매 프레임 ----------
  tick() {
    if (!this.running) return;
    const dt = Math.min(0.033, this.clock.getDelta());
    this.time += dt;

    if (this.pendingKick) {
      const p = this.pendingKick;
      this.pendingKick = 0;
      this.rigVel.x += (Math.random() < 0.5 ? -1 : 1) * 2.4 * p;
      this.rigVel.y += 1.6 * p;
      this.energy = Math.min(2.2, this.energy + 1.4 * p);
    }

    // 유리구 스프링 움직임
    const kSp = this.dragging ? 260 : 90;
    const damp = this.dragging ? 26 : 7;
    const ax = (this.target.x - this.rigPos.x) * kSp - this.rigVel.x * damp;
    const ay = (this.target.y - this.rigPos.y) * kSp - this.rigVel.y * damp;
    this.rigVel.x += ax * dt;
    this.rigVel.y += ay * dt;
    this.rigPos.x += this.rigVel.x * dt;
    this.rigPos.y += this.rigVel.y * dt;
    this.rig.position.set(this.rigPos.x, this.rigPos.y, 0);
    this.rig.rotation.z = -this.rigPos.x * 0.35;
    this.shadow.position.x = this.rigPos.x;
    this.shadow.material.opacity = 1 - Math.min(0.6, Math.max(0, this.rigPos.y) * 1.2);

    // 유리구가 움직인 만큼 물속 알갱이는 반대로 밀린다
    const accMag = Math.hypot(ax, ay);
    this.energy = Math.min(2.2, this.energy + Math.min(accMag, 80) * dt * 0.035);
    this.energy *= Math.exp(-dt * 0.45);
    const fx = -Math.max(-40, Math.min(40, ax)) * 0.05;
    const fy = -Math.max(-40, Math.min(40, ay)) * 0.05;
    // 유리구가 기울어진 만큼 힘 방향도 돌린다
    const rz = -this.rig.rotation.z;
    const lfx = fx * Math.cos(rz) - fy * Math.sin(rz);
    const lfy = fx * Math.sin(rz) + fy * Math.cos(rz);

    this.stepParticles(dt, lfx, lfy);
    this.stepOrnaments(dt, lfx, lfy);

    this.pMat.uniforms.time.value = this.time;
    this.renderer.render(this.scene, this.camera);
    if (this.onFrame) this.onFrame();
  }

  swirl(x, y, z, t, out) {
    out[0] = Math.sin(y * 3.1 + t * 1.3) * Math.cos(z * 2.3) - z * 0.6;
    out[1] = Math.sin(z * 2.7 + t * 0.9) * Math.cos(x * 2.9) + 0.25;
    out[2] = Math.sin(x * 3.3 - t * 1.1) * Math.cos(y * 2.1) + x * 0.6;
  }

  stepParticles(dt, fx, fy) {
    const P = this.pPos, V = this.pVel, E = this.energy, t = this.time;
    const box = this.box;
    const sw = [0, 0, 0];
    const n = [0, 0, 0];
    const drag = Math.exp(-dt * 1.6);
    for (let i = 0; i < this.pN; i++) {
      const j = i * 3;
      let x = P[j], y = P[j + 1], z = P[j + 2];
      const fl = box.floorAt(x, z) + 0.015;
      const resting = y <= fl + 0.002;
      // 바닥에 쌓인 알갱이는 세게 흔들 때만 다시 떠오른다
      if (!resting || E > 0.35) {
        this.swirl(x * 1.7 + i * 0.001, y * 1.7, z * 1.7, t, sw);
        const turb = E * 2.2;
        V[j] += (fx + sw[0] * turb) * dt;
        V[j + 1] += (fy + sw[1] * turb - this.pFall[i] * (resting ? 0 : 1) * 1.6) * dt;
        V[j + 2] += sw[2] * turb * dt;
        if (resting && E > 0.35) V[j + 1] += Math.random() * E * 1.5 * dt * 10;
      }
      V[j] *= drag; V[j + 1] *= drag; V[j + 2] *= drag;
      // 물속에서는 천천히 떨어진다(종단 속도)
      const term = -this.pFall[i];
      if (V[j + 1] < term) V[j + 1] += (term - V[j + 1]) * Math.min(1, dt * 4);
      x += V[j] * dt; y += V[j + 1] * dt; z += V[j + 2] * dt;
      const d = box.sdf(x, y, z);
      if (d > -WALL) {
        // 유리 벽에 닿으면 안쪽으로 밀고 튕긴다
        box.normal(x, y, z, n);
        const push = d + WALL;
        x -= n[0] * push; y -= n[1] * push; z -= n[2] * push;
        const vn = V[j] * n[0] + V[j + 1] * n[1] + V[j + 2] * n[2];
        if (vn > 0) {
          V[j] -= vn * n[0] * 1.3; V[j + 1] -= vn * n[1] * 1.3; V[j + 2] -= vn * n[2] * 1.3;
        }
      }
      const fl2 = box.floorAt(x, z) + 0.015;
      if (y < fl2) {
        y = fl2;
        V[j + 1] = Math.max(0, V[j + 1]);
        V[j] *= 0.6; V[j + 2] *= 0.6;
      }
      P[j] = x; P[j + 1] = y; P[j + 2] = z;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }

  stepOrnaments(dt, fx, fy) {
    const E = this.energy, t = this.time;
    const box = this.box;
    const sw = [0, 0, 0];
    const nn = [0, 0, 0];
    const drag = Math.exp(-dt * 2.2);
    for (const o of this.ornaments) {
      const p = o.pos, v = o.vel;
      const fl = box.floorAt(p.x, p.z) + o.h / 2;
      const onFloor = p.y <= fl + 0.005;
      // 오너먼트마다 다른 물결을 받아 한곳에 몰리지 않게
      this.swirl(p.x * 1.3 + o.seed, p.y * 1.3 - o.seed * 0.7, p.z * 1.3 + o.seed * 0.4, t * 0.8 + o.seed, sw);
      v.x += (fx * 0.8 + sw[0] * E * 1.2) * dt;
      v.z += sw[2] * E * 1.2 * dt;
      // 흔들리면 떠오르고, 잠잠해지면 천천히 가라앉는다
      v.y += (fy * 0.8 + sw[1] * E * 0.8 + E * 0.9 * o.buoy - 0.55) * dt;
      // 잠잠할 때는 제자리 쪽으로 살짝 돌아간다
      if (E < 0.4) {
        const pull = 1.6 * (1 - E / 0.4);
        v.x += (o.home.x - p.x) * pull * dt;
        v.z += (o.home.z - p.z) * pull * dt;
      }
      v.multiplyScalar(drag);
      if (v.y < -0.32) v.y += (-0.32 - v.y) * Math.min(1, dt * 4);
      p.addScaledVector(v, dt);

      const margin = 0.04 + o.rad * 0.8;
      const d = box.sdf(p.x, p.y, p.z);
      if (d > -margin) {
        box.normal(p.x, p.y, p.z, nn);
        const n = new THREE.Vector3(nn[0], nn[1], nn[2]);
        p.addScaledVector(n, -(d + margin));
        const vn = v.dot(n);
        if (vn > 0) v.addScaledVector(n, -vn * 1.4);
      }
      const fl2 = box.floorAt(p.x, p.z) + o.h / 2;
      if (p.y < fl2) {
        p.y = fl2;
        if (v.y < 0) v.y *= -0.15;
        if (onFloor) { v.x *= Math.exp(-dt * 6); v.z *= Math.exp(-dt * 6); }
      }

      // 회전: 떠 있을 때는 빙글, 바닥에서는 정면으로 돌아온다
      // 떠 있을 때는 한 바퀴씩 돌아 뒷모습도 보이고, 내려앉으면 가까운 정면으로 돌아온다
      const face = Math.round(o.rot.y / (Math.PI * 2)) * Math.PI * 2;
      const back = (o.rot.y - face) * (onFloor ? 6 : E > 0.25 ? 0 : 0.8);
      o.rotVel.y += (sw[0] * E * 4 - back) * dt;
      o.rotVel.z += (sw[2] * E * 1.2 - o.rot.z * 5) * dt;
      o.rotVel.multiplyScalar(Math.exp(-dt * 2.5));
      o.rot.addScaledVector(o.rotVel, dt);
      o.rot.z = Math.max(-0.5, Math.min(0.5, o.rot.z));
    }
    // 서로 겹치지 않게 밀어 낸다
    for (let a = 0; a < this.ornaments.length; a++)
      for (let b = a + 1; b < this.ornaments.length; b++) {
        const A = this.ornaments[a], B = this.ornaments[b];
        const dx = B.pos.x - A.pos.x, dy = B.pos.y - A.pos.y, dz = (B.pos.z - A.pos.z) * 1.6;
        const d = Math.hypot(dx, dy, dz) || 0.001;
        const min = (A.rad + B.rad) * 0.62;
        if (d < min) {
          const push = (min - d) * 0.5;
          A.pos.x -= (dx / d) * push; A.pos.z -= (dz / d) * push * 0.6; A.pos.y -= (dy / d) * push * 0.3;
          B.pos.x += (dx / d) * push; B.pos.z += (dz / d) * push * 0.6; B.pos.y += (dy / d) * push * 0.3;
        }
      }
    for (const o of this.ornaments) {
      o.mesh.position.copy(o.pos);
      o.mesh.rotation.set(0, o.rot.y, o.rot.z);
    }
  }

  resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
    this.camera.aspect = w / h;
    // 화면이 좁으면 뒤로 물러나 전체가 보이게 한다
    const box = this.box;
    const fitH = box.top - box.baseBotY + 0.6;
    const fitW = Math.max(box.halfW, this.template.base.bottomHalf / UNIT) * 2 + 0.25;
    const midY = (box.top + box.baseBotY) / 2;
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const distH = fitH / 2 / Math.tan(vfov / 2);
    const distW = fitW / 2 / (Math.tan(vfov / 2) * this.camera.aspect);
    const dist = Math.max(distH, distW) + 0.9;
    this.camera.position.set(0, midY + 0.5, dist);
    this.camera.lookAt(0, midY, 0);
    this.camera.updateProjectionMatrix();
    this.pMat.uniforms.scale.value = h * this.renderer.getPixelRatio() * 0.9;
  }

  // 지금 화면을 PNG로
  snapshot() {
    this.renderer.render(this.scene, this.camera);
    return new Promise((res) => this.renderer.domElement.toBlob(res, 'image/png'));
  }

  get canvas() {
    return this.renderer.domElement;
  }

  dispose() {
    this.running = false;
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('devicemotion', this._onMotion);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

function canvasTexture(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function averageColor(c) {
  const s = document.createElement('canvas');
  s.width = s.height = 8;
  const x = s.getContext('2d');
  x.drawImage(c, 0, 0, 8, 8);
  const d = x.getImageData(0, 0, 8, 8).data;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < 64; i++) { r += d[i * 4]; g += d[i * 4 + 1]; b += d[i * 4 + 2]; }
  return new THREE.Color().setRGB(r / 64 / 255, g / 64 / 255, b / 64 / 255, THREE.SRGBColorSpace);
}

// 오너먼트가 바닥에 서 있을 자리(유리 모양의 바닥 넓이에 맞춰 늘이거나 줄인다)
function restSpots(n, box) {
  const kx = Math.min(1.15, Math.max(0.3, (box.floorHalfW - 0.1) / 0.62));
  const kz = Math.min(1.15, Math.max(0.2, (box.floorHalfD - 0.06) / 0.32));
  // 앞에서 봤을 때 덜 가리도록 좌우로 펼치고 앞뒤만 살짝 엇갈리게
  const layouts = {
    1: [[0, 0.1]],
    2: [[-0.28, 0.1], [0.28, 0.1]],
    3: [[-0.42, 0.05], [0, 0.22], [0.42, 0.05]],
    4: [[-0.52, 0.0], [-0.17, 0.25], [0.18, -0.05], [0.52, 0.18]],
    5: [[-0.56, 0.0], [-0.28, 0.28], [0.0, -0.12], [0.28, 0.28], [0.56, 0.0]],
    6: [[-0.58, 0.0], [-0.35, 0.3], [-0.12, -0.15], [0.12, 0.3], [0.35, -0.15], [0.58, 0.05]],
  };
  const L = layouts[Math.min(6, n)] || [];
  return Array.from({ length: n }, (_, i) => {
    const s = L[i] || [(Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.6];
    return { x: s[0] * kx, z: s[1] * kz };
  });
}
