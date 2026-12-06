import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildOrnamentMesh } from './ornament3d.js';
import { makeContainer } from './container.js';
import { ORIGIN, UNIT } from './layout.js';

// 좌표: 46mm = 1, y는 위쪽. 유리 모양은 도안마다 container.js가 정한다.
const WALL = 0.05; // 알갱이가 유리 벽에서 떨어져 있을 거리

// 메모리 2GB 이하이거나 코어가 2개 이하면 약한 기기로 본다
function guessLowEnd() {
  const mem = navigator.deviceMemory;
  const cores = navigator.hardwareConcurrency;
  return (mem && mem <= 2) || (cores && cores <= 2);
}
function pixelRatioFor(level) {
  const dpr = window.devicePixelRatio || 1;
  return [Math.min(dpr, 2), Math.min(dpr, 1.25), Math.min(dpr, 1)][level];
}

// 무대 색: 해 질 녘처럼 어스름한 금속빛 보라
const STAGE_COLOR = '#3d365c';
const BACKDROP = '#2c2645'; // 무대 너머(아주 먼 곳)

function castShadow(mesh) {
  mesh.castShadow = true;
  return mesh;
}

// 바닥(앞쪽) → 둥근 모서리 → 뒷벽으로 이어지는 한 장짜리 면
function sweepGeometry(floorY) {
  const W = 90, FRONT = 40, BACK = -2.2, R = 2.4, H = 30;
  const pts = [];
  const N = 72;
  const arcLen = (Math.PI / 2) * R;
  const total = (FRONT - BACK) + arcLen + H;
  for (let i = 0; i <= N; i++) {
    const d = (i / N) * total;
    let y, z;
    if (d <= FRONT - BACK) {
      z = FRONT - d; y = floorY;
    } else if (d <= FRONT - BACK + arcLen) {
      const a = (d - (FRONT - BACK)) / R;
      z = BACK - Math.sin(a) * R; y = floorY + R - Math.cos(a) * R;
    } else {
      z = BACK - R; y = floorY + R + (d - (FRONT - BACK) - arcLen);
    }
    pts.push([y, z]);
  }
  const geo = new THREE.PlaneGeometry(W, 1, 8, N);
  const pos = geo.attributes.position;
  // PlaneGeometry는 위(y=+0.5)에서 아래로 줄이 이어진다: 위쪽 줄을 뒷벽 꼭대기로
  for (let i = 0; i < pos.count; i++) {
    const row = Math.round((0.5 - pos.getY(i)) * N);
    const [y, z] = pts[N - row];
    pos.setXYZ(i, pos.getX(i), y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

export class SnowGlobe {
  // opts.framing: 'stage'(기본, 전체가 보이게) | 'hero'(첫 화면, 유리를 화면 가득)
  constructor(container, template, opts = {}) {
    this.framing = opts.framing || 'stage';
    this.spinAnim = null;
    this.container = container;
    this.template = template;
    this.box = makeContainer(template);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: false });
    // 기기가 약해 보이면 처음부터 가볍게 시작하고, 돌려 보며 느리면 한 단계씩 더 가볍게 한다
    this.level = guessLowEnd() ? 1 : 0;
    this.perf = { t: 0, frames: [] };
    this.renderer.setPixelRatio(pixelRatioFor(this.level));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = this.level === 0;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(BACKDROP);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    this.camera.position.set(0, 0.05, 6.6);
    this.camera.lookAt(0, -0.4, 0);

    // 어스름한 방: 바깥 빛은 낮추고 유리 속 불빛이 주인공이 되게
    this.scene.add(new THREE.HemisphereLight('#cfc6ff', '#2c2645', 0.4));
    const key = new THREE.DirectionalLight('#f1e9ff', 1.05);
    key.position.set(2.6, 4.2, 3.2);
    key.castShadow = true;
    this.key = key;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -4;
    key.shadow.camera.right = 4;
    key.shadow.camera.top = 4;
    key.shadow.camera.bottom = -4;
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 14;
    key.shadow.bias = -0.0008;
    key.shadow.radius = 5;
    this.scene.add(key);
    // 뒤에서 가장자리를 비추는 차가운 빛
    const rimLight = new THREE.DirectionalLight('#b8a6ff', 1.1);
    rimLight.position.set(-3, 2.5, -3);
    this.scene.add(rimLight);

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
        // 비눗방울처럼 보는 각도에 따라 색이 비치는 얇은 막
        iridescence: 1,
        iridescenceIOR: 1.32,
        iridescenceThicknessRange: [180, 620],
        depthWrite: false,
      })
    );
    this.glass.renderOrder = 10;
    this.rig.add(this.glass);

    this.rimMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { time: { value: 0 }, shake: { value: 0 } },
      vertexShader: `varying vec3 vN; varying vec3 vV; varying float vH;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vH = position.y;
        gl_Position = projectionMatrix * mv; }`,
      // 가장자리로 갈수록 보라·청록·금빛이 천천히 흘러가며 비친다(흔들면 더 진하게)
      fragmentShader: `varying vec3 vN; varying vec3 vV; varying float vH;
        uniform float time; uniform float shake;
        void main(){ float f = pow(1.0 - max(dot(vN, vV), 0.0), 2.6);
          float k = f * 1.3 + vH * 0.35 + time * 0.035;
          vec3 film = vec3(0.62, 0.52, 0.95) + vec3(0.28, 0.3, 0.06) * cos(6.2831 * (k + vec3(0.0, 0.36, 0.7)));
          vec3 c = mix(vec3(0.78, 0.82, 1.0), film, 0.6);
          gl_FragColor = vec4(c * f * (0.6 + 0.45 * shake), 1.0); }`,
    });
    const rim = new THREE.Mesh(glassGeo, this.rimMat);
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

    // 금속 느낌의 연보라 무대: 바닥이 둥글게 꺾여 뒷벽으로 이어진다
    const stage = new THREE.Mesh(
      sweepGeometry(box.baseBotY - 0.035),
      new THREE.MeshStandardMaterial({ color: STAGE_COLOR, metalness: 0.6, roughness: 0.5, envMapIntensity: 0.55 })
    );
    stage.receiveShadow = true;
    this.scene.add(stage);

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

    this.buildGlow();
    this.buildMist();
    this.buildMotes();
    this.buildTouchLight();
  }

  // ---------- 신비한 빛 ----------
  // 유리 속 작은 불빛: 장식을 따뜻하게 비추고, 숨 쉬듯 천천히 밝아졌다 어두워진다
  buildGlow() {
    const box = this.box;
    this.innerLight = new THREE.PointLight('#ffd9a8', 1.5, box.halfW * 3.2, 1.6);
    this.innerLight.position.set(0, box.floorY + (box.top - box.floorY) * 0.6, 0.1);
    this.inner.add(this.innerLight);
    // 유리에서 새어 나온 빛이 무대 바닥에 고인다
    this.poolLight = new THREE.PointLight('#b9a4ff', 1.6, 3.6, 1.4);
    this.poolLight.position.set(0, box.baseBotY + 0.55, 0.3);
    this.scene.add(this.poolLight);
    // 유리 뒤 뒷벽에 번지는 빛무리(그림이 아니라 빛이라 셰이더로 계산한다)
    const size = box.halfW * 4.4;
    this.haloMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { strength: { value: 0.32 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec2 vUv; uniform float strength;
        void main(){ float d = length(vUv - 0.5) * 2.0;
          float a = exp(-d * d * 4.5) * strength;
          gl_FragColor = vec4(vec3(0.72, 0.62, 1.0) * a + vec3(0.25, 0.18, 0.05) * a * a, 1.0); }`,
    });
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(size, size), this.haloMat);
    this.halo.position.set(0, box.top - box.halfW, -box.zHalf - 0.35);
    this.halo.renderOrder = -2;
    this.scene.add(this.halo);
  }

  // 유리 속 안개: 처음 열 때 뿌옇다가 눈이 가라앉으며 걷힌다
  buildMist() {
    this.mistMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { amount: { value: 0 }, time: { value: 0 } },
      vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position;
        gl_Position = projectionMatrix * mv; }`,
      // 가운데가 두껍고, 천천히 소용돌이치는 얼룩이 있는 안개
      fragmentShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
        uniform float amount; uniform float time;
        void main(){
          float facing = max(dot(vN, vV), 0.0);
          float swirl = sin(vP.x * 5.0 + time * 0.9) * sin(vP.y * 4.0 - time * 0.7) * sin(vP.z * 3.0 + vP.x * 2.0 + time * 0.5);
          float a = amount * (0.7 + 0.3 * facing) * (0.86 + 0.14 * swirl);
          gl_FragColor = vec4(mix(vec3(0.86, 0.83, 0.97), vec3(1.0, 0.95, 0.86), 0.5 + 0.5 * swirl), a);
        }`,
    });
    this.mist = new THREE.Mesh(this.box.glassGeo(), this.mistMat);
    this.mist.scale.setScalar(0.975);
    this.mist.renderOrder = 9;
    this.mist.visible = false;
    this.rig.add(this.mist);
    this.mistAnim = null;
  }

  // 스노우볼 바깥 공기 중에 떠다니는 빛가루(몇 개만)
  buildMotes() {
    const box = this.box;
    const N = 18;
    const pos = new Float32Array(N * 3);
    const seed = new Float32Array(N * 4); // 크기, 위상, 오르는 빠르기, 금빛 여부
    const yLo = box.baseBotY + 0.1, yHi = box.top + 0.9;
    for (let i = 0; i < N; i++) {
      const side = i % 2 ? 1 : -1;
      // 유리와 겹치지 않게 양옆과 앞쪽 공기 중에
      const x = side * (box.halfW + 0.12 + Math.random() * 1.1);
      pos.set([x, yLo + Math.random() * (yHi - yLo), -0.6 + Math.random() * 1.6], i * 3);
      seed.set([0.05 + Math.random() * 0.06, Math.random() * 100, 0.04 + Math.random() * 0.05, Math.random() < 0.45 ? 1 : 0], i * 4);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    this.moteMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { time: { value: 0 }, scale: { value: 600 }, yLo: { value: yLo }, span: { value: yHi - yLo } },
      vertexShader: `attribute vec4 seed; uniform float time; uniform float scale; uniform float yLo; uniform float span;
        varying float vA; varying float vGold;
        void main(){
          vec3 p = position;
          float rise = mod(p.y - yLo + time * seed.z, span);
          p.y = yLo + rise;
          p.x += sin(time * 0.35 + seed.y) * 0.12;
          p.z += cos(time * 0.27 + seed.y * 1.7) * 0.1;
          float edge = smoothstep(0.0, 0.25, rise / span) * smoothstep(1.0, 0.75, rise / span);
          vA = edge * (0.35 + 0.65 * pow(abs(sin(time * 0.8 + seed.y)), 3.0));
          vGold = seed.w;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = seed.x * scale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying float vA; varying float vGold;
        void main(){ float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = (exp(-d * d * 6.0) + 0.6 * smoothstep(0.18, 0.0, d)) * vA;
          if (a < 0.01) discard;
          vec3 c = mix(vec3(0.86, 0.82, 1.0), vec3(1.0, 0.84, 0.5), vGold);
          gl_FragColor = vec4(c * a, 1.0); }`,
    });
    this.motes = new THREE.Points(geo, this.moteMat);
    this.motes.frustumCulled = false;
    this.motes.renderOrder = 14;
    this.scene.add(this.motes);
  }

  // 손가락을 댄 자리에 생기는 작은 빛
  buildTouchLight() {
    this.touchLight = new THREE.PointLight('#ffe7c2', 0, 2.6, 2);
    this.scene.add(this.touchLight);
    this.touchGlowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      uniforms: { strength: { value: 0 }, time: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec2 vUv; uniform float strength; uniform float time;
        void main(){ vec2 q = vUv - 0.5; float d = length(q) * 2.0;
          float ang = atan(q.y, q.x);
          float rays = pow(abs(cos(ang * 3.0 + time * 0.6)), 24.0) * smoothstep(1.0, 0.1, d) * 0.5;
          float a = (exp(-d * d * 9.0) + rays) * strength;
          gl_FragColor = vec4(vec3(1.0, 0.92, 0.78) * a, 1.0); }`,
    });
    this.touchGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), this.touchGlowMat);
    this.touchGlow.renderOrder = 15;
    this.touchGlow.visible = false;
    this.scene.add(this.touchGlow);
    this.touchOn = 0;
    this.touchPoint = new THREE.Vector3();
    this._ray = new THREE.Raycaster();
    this._plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -(this.box.zHalf + 0.3));
  }

  // 화면 좌표 → 유리 바로 앞 평면 위의 점
  setTouchPoint(clientX, clientY) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this._ray.setFromCamera(ndc, this.camera);
    this._ray.ray.intersectPlane(this._plane, this.touchPoint);
  }

  // 안개 속에서 그림이 드러나는 연출
  reveal(duration = 3.2) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) duration = 0.8;
    this.mistAnim = { t: 0, duration };
    this.mist.visible = true;
    this.mistMat.uniforms.amount.value = 0.92;
    this.energy = 2.2;
  }

  // 사진에서 만든 그림을 입힌다
  setDrawing({ background, base, neck, ornaments }) {
    const box = this.box;
    const b = this.template.base;
    const topY = box.baseTopY;
    const botY = box.baseBotY;
    const rTop = b.topHalf / UNIT;
    const rBot = b.bottomHalf / UNIT;

    // 받침
    this.baseGroup.clear();
    // 받침 그림 위에 이름을 새길 수 있게 따로 그린 판을 쓴다
    this.baseSource = base.canvas;
    this.baseCanvas = document.createElement('canvas');
    this.baseCanvas.width = base.canvas.width;
    this.baseCanvas.height = base.canvas.height;
    const baseTex = canvasTexture(this.baseCanvas);
    this.baseTex = baseTex;
    this.drawBaseLabel();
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
      castShadow(new THREE.Mesh(lathe, new THREE.MeshStandardMaterial({ map: baseTex, roughness: 0.6, metalness: 0.0 })))
    );
    // 유리와 받침 사이 테두리
    const collarColor = avg.clone().multiplyScalar(0.78);
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(rTop * 0.97, 0.035, 12, 96),
      new THREE.MeshStandardMaterial({ color: collarColor, roughness: 0.35, metalness: 0.3 })
    );
    collar.castShadow = true;
    collar.rotation.x = Math.PI / 2;
    collar.position.y = topY + 0.01;
    this.baseGroup.add(collar);
    // 트리: 유리와 받침 사이 줄기
    const nk = this.template.neck;
    if (nk) {
      const y0 = -(nk.top - ORIGIN.y) / UNIT;
      const y1 = topY;
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(nk.half / UNIT, nk.half / UNIT * 1.08, y0 - y1 + 0.02, 40),
        new THREE.MeshStandardMaterial({
          color: neck ? new THREE.Color().setRGB(neck[0], neck[1], neck[2], THREE.SRGBColorSpace) : collarColor,
          roughness: 0.7,
        })
      );
      trunk.position.y = (y0 + y1) / 2;
      trunk.castShadow = true;
      this.baseGroup.add(trunk);
    }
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
      // 눈과 반짝이를 고루 섞어 두어, 가볍게 할 때 앞에서부터 줄여도 비율이 유지되게
      if ((i * 0.6180339887) % 1 < SNOW / N) {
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
    this.pTotal = N;
    this.applyParticleBudget();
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
      this.setTouchPoint(e.clientX, e.clientY);
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.setTouchPoint(e.clientX, e.clientY);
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

    this.tilt = 0;
    this._onMotion = (e) => {
      // 기기를 기울이면 떨어지는 눈이 그쪽으로 쏠린다(중력 방향을 화면 가로 방향으로 바꿔 쓴다)
      const g = e.accelerationIncludingGravity;
      if (g && g.x != null) {
        const ang = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * Math.PI / 180;
        const sx = -(g.x * Math.cos(ang) - g.y * Math.sin(ang)) / 9.8;
        const t = Math.max(-1, Math.min(1, sx));
        this.tilt += (Math.abs(t) < 0.08 ? 0 : t - this.tilt) * 0.2;
        if (Math.abs(t) < 0.08) this.tilt *= 0.8;
      }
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
  // 받침 앞면에 이름을 새긴다(빈 글자면 그림만)
  setBaseLabel(text) {
    this.baseLabel = (text || '').trim();
    this.drawBaseLabel();
    // 글꼴이 늦게 불러와지면 다시 그린다
    if (this.baseLabel && document.fonts && !document.fonts.check(`300 40px KkakdugiDrafting`)) {
      document.fonts.load('300 40px KkakdugiDrafting').then(() => this.drawBaseLabel());
    }
  }

  drawBaseLabel() {
    if (!this.baseCanvas) return;
    const c = this.baseCanvas.getContext('2d');
    const W = this.baseCanvas.width, H = this.baseCanvas.height;
    c.clearRect(0, 0, W, H);
    c.drawImage(this.baseSource, 0, 0);
    const text = this.baseLabel;
    if (text) {
      const b = this.template.base;
      // 정면에서 보이는 폭 안에 들어가게 글자 크기를 맞춘다
      const maxW = W * (b.topHalf / b.bottomHalf) * 0.8;
      let size = H * 0.24;
      const font = (s) => `300 ${s}px KkakdugiDrafting, 'Apple SD Gothic Neo', sans-serif`;
      c.font = font(size);
      const w = c.measureText(text).width;
      if (w > maxW) size *= maxW / w;
      c.font = font(size);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const x = W / 2, y = H * 0.5;
      // 글자 자리 바탕이 밝으면 진한 글씨, 어두우면 밝은 글씨
      const lum = regionLuminance(this.baseSource, x - maxW / 2, y - size * 0.6, maxW, size * 1.2);
      const light = lum < 0.58;
      // 살짝 파인 듯한 입체감: 아래쪽 그림자 + 위쪽 빛
      c.fillStyle = light ? 'rgba(0, 0, 0, 0.35)' : 'rgba(255, 255, 255, 0.55)';
      c.fillText(text, x, y + Math.max(1.5, size * 0.04));
      c.fillStyle = light ? '#fff6e0' : '#2a2440';
      c.fillText(text, x, y);
    }
    if (this.baseTex) this.baseTex.needsUpdate = true;
  }

  // 처음 1초는 건너뛰고 90프레임을 재서, 한 프레임이 25ms(초당 40장)보다 오래 걸리면 가볍게 한다
  watchSpeed(dt) {
    const p = this.perf;
    if (this.level >= 2 || document.hidden) return;
    p.t += dt;
    if (p.t < 1) return;
    p.frames.push(dt);
    if (p.frames.length < 90) return;
    const sorted = p.frames.slice().sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1];
    p.frames = [];
    p.t = 0;
    if (median > 0.025) this.setLevel(this.level + 1);
  }

  // 0: 보통 / 1: 그림자 끄고 화면 해상도·알갱이 줄임 / 2: 더 줄임
  setLevel(level) {
    this.level = Math.min(2, level);
    this.renderer.setPixelRatio(pixelRatioFor(this.level));
    const shadows = this.level === 0;
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      this.scene.traverse((o) => {
        if (!o.material) return;
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => (m.needsUpdate = true));
      });
    }
    this.applyParticleBudget();
    this.resize();
  }

  applyParticleBudget() {
    const keep = [1, 0.65, 0.4][this.level];
    this.pN = Math.round(this.pTotal * keep);
    this.points.geometry.setDrawRange(0, this.pN);
  }

  // 첫 화면 등장: 멀리서 빙글빙글 돌며 다가와 정면에서 멈춘다.
  // title을 주면 유리 둘레를 따라 글자가 돌다가 함께 멈춘다(위쪽에 둥글게 읽히는 자리).
  playIntro({ turns = 2, duration = 4.2, dolly = 4.5, title = '', titleTurns = 1.25 } = {}) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) duration = 0;
    if (title) this.makeTitleRing(title);
    this.spinAnim = { t: 0, turns, duration, dolly, titleTurns };
  }

  // 유리구를 세로축으로 빙글빙글 돌리다 정면에서 멈춘다
  spin(turns = 2, duration = 3.6) {
    this.spinAnim = { t: 0, turns, duration, dolly: 1, titleTurns: 0 };
  }

  makeTitleRing(text) {
    const box = this.box;
    const h = 0.34; // 글자 높이
    const R = box.halfW + 0.2 + h / 2; // 유리 바깥 둘레
    this.ringY = box.top - box.halfW; // 유리 둥근 부분의 가운데 높이
    const group = new THREE.Group();
    const PX = 128, FS = 104;
    const measure = document.createElement('canvas').getContext('2d');
    const font = `300 ${FS}px KkakdugiDrafting, 'Apple SD Gothic Neo', sans-serif`;
    measure.font = font;
    const chars = [...text];
    const adv = chars.map((ch) => (ch === ' ' ? h * 0.42 : (measure.measureText(ch).width / FS) * h * 0.96 + h * 0.06));
    const total = adv.reduce((a, b) => a + b, 0);
    let cum = 0;
    const start = Math.PI / 2 + total / (2 * R);
    chars.forEach((ch, i) => {
      const theta = start - (cum + adv[i] / 2) / R;
      cum += adv[i];
      if (ch === ' ') return;
      const cv = document.createElement('canvas');
      cv.width = cv.height = PX;
      const g = cv.getContext('2d');
      g.font = font;
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(ch, PX / 2, PX / 2 + 4);
      const tex = canvasTexture(cv);
      const geo = new THREE.PlaneGeometry(h * 1.15, h * 1.15);
      const letter = new THREE.Group();
      // 그림자 글자를 살짝 아래·뒤에 깔아 떠 있는 느낌을 준다
      const shade = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, color: '#120e22', transparent: true, opacity: 0.45, depthWrite: false }));
      shade.position.set(0.012, -0.022, -0.01);
      const face = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, color: '#f6efe0', transparent: true, depthWrite: false }));
      shade.renderOrder = 12;
      face.renderOrder = 13;
      letter.add(shade, face);
      letter.position.set(Math.cos(theta) * R, Math.sin(theta) * R, 0);
      letter.rotation.z = theta - Math.PI / 2;
      group.add(letter);
    });
    if (this.titleRing) this.scene.remove(this.titleRing);
    this.titleRing = group;
    this.scene.add(group);
  }

  kick(power = 1) {
    this.pendingKick = power;
  }

  // ---------- 매 프레임 ----------
  tick() {
    if (!this.running) return;
    const rawDt = this.clock.getDelta();
    this.watchSpeed(rawDt);
    const dt = Math.min(0.033, rawDt);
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
    let ringTurn = 0;
    if (this.spinAnim) {
      const s = this.spinAnim;
      s.t += dt;
      const p = s.duration > 0 ? Math.min(1, s.t / s.duration) : 1;
      const ease = 1 - Math.pow(1 - p, 3); // 빠르게 돌다가 천천히 멈춘다
      this.rig.rotation.y = s.turns * Math.PI * 2 * ease;
      // 멀리서 다가오며 커진다(카메라가 다가간다)
      if (s.dolly > 1 && this.camHome) {
        const f = 1 + (s.dolly - 1) * (1 - ease);
        this.camera.position.copy(this.camLook).addScaledVector(this.camOffset, f);
        this.camera.lookAt(this.camLook);
      }
      // 제목은 유리 둘레를 거꾸로 돌다가 함께 멈춘다
      ringTurn = s.titleTurns * Math.PI * 2 * (1 - ease);
      // 도는 동안 반짝이가 소용돌이치게
      this.energy = Math.max(this.energy, 1.6 * (1 - p));
      if (p >= 1) {
        this.rig.rotation.y = 0;
        ringTurn = 0;
        if (this.camHome) {
          this.camera.position.copy(this.camHome);
          this.camera.lookAt(this.camLook);
        }
        this.spinAnim = null;
      }
    }
    if (this.titleRing) {
      this.titleRing.position.set(this.rigPos.x, this.ringY + this.rigPos.y, 0);
      this.titleRing.rotation.z = this.rig.rotation.z + ringTurn;
    }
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

    // 기울기는 떨어지는 눈·반짝이만 살짝 민다
    const tx = (this.tilt || 0) * 0.9;
    this.stepParticles(dt, lfx + tx, lfy);
    this.stepOrnaments(dt, lfx + tx * 0.4, lfy);

    this.stepLights(dt);
    // 세게 흔들리기 시작하면 알린다(소리 등)
    if (this.onShake && this.energy - (this._prevEnergy || 0) > 0.06 && this.energy > 0.8 && this.time - (this._lastShake || -9) > 1.1) {
      this._lastShake = this.time;
      this.onShake(Math.min(1, this.energy / 2.2));
    }
    this._prevEnergy = this.energy;

    this.pMat.uniforms.time.value = this.time;
    this.renderer.render(this.scene, this.camera);
    if (this.onFrame) this.onFrame();
  }

  stepLights(dt) {
    const t = this.time;
    const E = Math.min(1, this.energy / 2.2);
    // 숨 쉬듯 밝아졌다 어두워지고, 흔들면 조금 더 밝아진다
    const breath = 0.86 + 0.14 * Math.sin(t * 1.1) + 0.05 * Math.sin(t * 2.7 + 1.3);
    this.innerLight.intensity = 1.5 * breath + 0.9 * E;
    this.poolLight.intensity = 1.6 * breath + 0.6 * E;
    this.poolLight.position.x = this.rigPos.x;
    this.haloMat.uniforms.strength.value = 0.3 * breath + 0.12 * E;
    this.halo.position.x = this.rigPos.x * 0.6;
    this.rimMat.uniforms.time.value = t;
    this.rimMat.uniforms.shake.value = E;
    this.moteMat.uniforms.time.value = t;

    // 손가락 빛
    this.touchOn += ((this.dragging ? 1 : 0) - this.touchOn) * (1 - Math.exp(-dt * (this.dragging ? 10 : 4)));
    const on = this.touchOn > 0.01;
    this.touchGlow.visible = on;
    this.touchLight.intensity = this.touchOn * 2.2;
    if (on) {
      this.touchLight.position.copy(this.touchPoint);
      this.touchGlow.position.copy(this.touchPoint);
      this.touchGlow.quaternion.copy(this.camera.quaternion);
      this.touchGlowMat.uniforms.strength.value = this.touchOn * 0.85;
      this.touchGlowMat.uniforms.time.value = t;
    }

    // 안개 걷히기: 잠깐 짙게 머물렀다가 천천히 걷힌다
    if (this.mistAnim) {
      const m = this.mistAnim;
      m.t += dt;
      const p = m.duration > 0 ? Math.min(1, m.t / m.duration) : 1;
      const hold = 0.22;
      const q = p < hold ? 0 : (p - hold) / (1 - hold);
      const fade = q * q * (3 - 2 * q);
      this.mistMat.uniforms.amount.value = 0.92 * (1 - fade);
      this.mistMat.uniforms.time.value = t;
      // 안개가 걷힐 때 유리 속 불빛이 한 번 환하게
      this.innerLight.intensity += 2.5 * Math.sin(Math.PI * q) * (1 - q * 0.5);
      if (p >= 1) {
        this.mist.visible = false;
        this.mistAnim = null;
      }
    }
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

      this.confine(o, true, onFloor, dt);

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
    // 서로 겹치지 않게 밀어 낸다. 좁은 곳에서 벽과 서로 밀고 당기며 떨지 않도록
    // 조금씩 여러 번 나누어 밀고, 매번 벽 안으로 되돌린다(벽이 항상 이긴다).
    const list = this.ornaments;
    for (let it = 0; it < 4; it++) {
      for (let a = 0; a < list.length; a++)
        for (let b = a + 1; b < list.length; b++) {
          const A = list[a], B = list[b];
          const dx = B.pos.x - A.pos.x, dy = B.pos.y - A.pos.y, dz = (B.pos.z - A.pos.z) * 1.6;
          const d = Math.hypot(dx, dy, dz) || 0.001;
          const min = (A.rad + B.rad) * 0.62;
          if (d >= min) continue;
          const push = (min - d) * 0.25;
          const ux = dx / d, uy = dy / d, uz = dz / d;
          A.pos.x -= ux * push; A.pos.z -= uz * push * 0.6; A.pos.y -= uy * push * 0.3;
          B.pos.x += ux * push; B.pos.z += uz * push * 0.6; B.pos.y += uy * push * 0.3;
          // 서로 다가오는 속도는 없앤다(튕겨 나가며 다시 부딪히지 않게)
          if (it === 0) {
            const rv = (B.vel.x - A.vel.x) * ux + (B.vel.y - A.vel.y) * uy + (B.vel.z - A.vel.z) * uz;
            if (rv < 0) {
              const h = rv * 0.5;
              A.vel.x += ux * h; A.vel.y += uy * h; A.vel.z += uz * h;
              B.vel.x -= ux * h; B.vel.y -= uy * h; B.vel.z -= uz * h;
            }
          }
        }
      for (const o of list) this.confine(o, false);
    }
    // 화면에는 부드럽게 따라가게 그린다
    const follow = 1 - Math.exp(-dt * 30);
    for (const o of list) {
      o.mesh.position.lerp(o.pos, follow);
      o.mesh.rotation.set(0, o.rot.y, o.rot.z);
    }
  }

  // 유리 벽과 바닥 안으로 되돌린다. withVel이면 벽으로 향하는 속도도 정리한다.
  confine(o, withVel, onFloor = false, dt = 0) {
    const box = this.box;
    const p = o.pos, v = o.vel;
    const margin = 0.04 + o.rad * 0.8;
    const d = box.sdf(p.x, p.y, p.z);
    if (d > -margin) {
      const nn = this._nn || (this._nn = [0, 0, 0]);
      box.normal(p.x, p.y, p.z, nn);
      p.x -= nn[0] * (d + margin); p.y -= nn[1] * (d + margin); p.z -= nn[2] * (d + margin);
      if (withVel) {
        const vn = v.x * nn[0] + v.y * nn[1] + v.z * nn[2];
        if (vn > 0) { v.x -= nn[0] * vn * 1.1; v.y -= nn[1] * vn * 1.1; v.z -= nn[2] * vn * 1.1; }
      }
    }
    const fl = box.floorAt(p.x, p.z) + o.h / 2;
    if (p.y < fl) {
      p.y = fl;
      if (withVel) {
        if (v.y < 0) v.y *= -0.15;
        if (onFloor) { v.x *= Math.exp(-dt * 6); v.z *= Math.exp(-dt * 6); }
      }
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
    const hero = this.framing === 'hero';
    // hero: 유리구와 받침 윗부분이 화면을 채우고, 위아래에 제목·버튼 자리를 조금 남긴다
    const headroom = hero ? 0.62 : 0.4; // 위쪽 이름(제목) 자리
    const bottomY = hero ? box.baseBotY - 0.32 : box.baseBotY - 0.6;
    const fitH = box.top + headroom - bottomY;
    const fitW = hero ? box.halfW * 2 + 0.12 : Math.max(box.halfW, this.template.base.bottomHalf / UNIT) * 2 + 0.25;
    const midY = (box.top + headroom + bottomY) / 2;
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const distH = fitH / 2 / Math.tan(vfov / 2);
    const distW = fitW / 2 / (Math.tan(vfov / 2) * this.camera.aspect);
    const dist = Math.max(distH, distW) + (hero ? 0.6 : 0.9);
    this.camera.position.set(0, midY + 0.5, dist);
    this.camera.lookAt(0, midY, 0);
    this.camera.updateProjectionMatrix();
    // 다가오는 연출에 쓰는 기준 자리
    this.camHome = this.camera.position.clone();
    this.camLook = new THREE.Vector3(0, midY, 0);
    this.camOffset = this.camHome.clone().sub(this.camLook);
    this.pMat.uniforms.scale.value = h * this.renderer.getPixelRatio() * 0.9;
    if (this.moteMat) this.moteMat.uniforms.scale.value = h * this.renderer.getPixelRatio() * 0.9;
  }

  // 지금 화면을 바로 그린다(그린 직후에 캔버스를 읽을 때)
  renderNow() {
    this.renderer.render(this.scene, this.camera);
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

function regionLuminance(src, x, y, w, h) {
  const s = document.createElement('canvas');
  s.width = s.height = 8;
  const g = s.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, Math.max(0, x), Math.max(0, y), Math.max(1, w), Math.max(1, h), 0, 0, 8, 8);
  const d = g.getImageData(0, 0, 8, 8).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
  return sum / 64;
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
