import { TEMPLATES } from './layout.js';
import { loadPhoto, detectCorners, extractDrawing, identifyTemplate } from './recognize.js';
import { SnowGlobe } from './scene.js';

const $ = (s) => document.querySelector(s);
let template = TEMPLATES.sphere; // 사진에서 알아낸 도안

let photo = null; // 인식에 쓰는 사진 캔버스
let corners = null; // 사진 좌표의 네 점
let globe = null;

// ---------- 화면 전환 ----------
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  if (id !== 'globe' && globe) {
    globe.dispose();
    globe = null;
  }
  if (id === 'check') requestAnimationFrame(drawCheck);
}
document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));

function busy(on, text) {
  $('#busy').hidden = !on;
  if (text) $('#busy-text').textContent = text;
}

let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

// ---------- 사진 올리기 ----------
async function onFile(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  busy(true, '사진을 살펴보고 있어요');
  await nextFrame();
  try {
    photo = await loadPhoto(file);
    await startCheck();
  } catch (err) {
    console.error(err);
    toast('사진을 열지 못했어요. 다른 사진으로 해 볼까요?');
  } finally {
    busy(false);
  }
}
$('#file-camera').addEventListener('change', onFile);
$('#file-album').addEventListener('change', onFile);

async function startCheck() {
  const found = detectCorners(photo);
  if (found) {
    corners = found;
    template = identifyTemplate(photo, corners);
    $('#check-msg').textContent = `${template.name} 도안을 찾았어요. 점이 맞는지 확인해요.`;
  } else {
    const w = photo.width, h = photo.height;
    corners = [
      { x: w * 0.15, y: h * 0.12 },
      { x: w * 0.85, y: h * 0.12 },
      { x: w * 0.85, y: h * 0.88 },
      { x: w * 0.15, y: h * 0.88 },
    ];
    $('#check-msg').textContent = '표식을 찾지 못했어요. 네 점을 검은 네모 위로 옮겨 주세요.';
  }
  show('check');
}

// ---------- 모서리 확인 화면 ----------
let view = { s: 1, ox: 0, oy: 0 };

function drawCheck() {
  if (!photo) return;
  const stage = $('#check-stage');
  const cv = $('#check-canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = stage.clientWidth, H = stage.clientHeight;
  cv.width = W * dpr;
  cv.height = H * dpr;
  const pad = 24;
  const s = Math.min((W - pad * 2) / photo.width, (H - pad * 2) / photo.height);
  view = { s, ox: (W - photo.width * s) / 2, oy: (H - photo.height * s) / 2 };
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(photo, view.ox, view.oy, photo.width * s, photo.height * s);
  ctx.strokeStyle = '#b23a2e';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  corners.forEach((p, i) => {
    const x = view.ox + p.x * s, y = view.oy + p.y * s;
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
  ctx.closePath();
  ctx.stroke();
  placeHandles();
}

function placeHandles() {
  const box = $('#handles');
  if (box.children.length !== 4) {
    box.innerHTML = '';
    for (let i = 0; i < 4; i++) {
      const h = document.createElement('div');
      h.className = 'handle';
      h.dataset.i = i;
      bindHandle(h, i);
      box.appendChild(h);
    }
  }
  [...box.children].forEach((h, i) => {
    h.style.left = view.ox + corners[i].x * view.s + 'px';
    h.style.top = view.oy + corners[i].y * view.s + 'px';
  });
}

function bindHandle(h, i) {
  let start = null;
  h.addEventListener('pointerdown', (e) => {
    h.setPointerCapture(e.pointerId);
    start = { x: e.clientX, y: e.clientY, cx: corners[i].x, cy: corners[i].y };
  });
  h.addEventListener('pointermove', (e) => {
    if (!start) return;
    corners[i] = {
      x: Math.max(0, Math.min(photo.width, start.cx + (e.clientX - start.x) / view.s)),
      y: Math.max(0, Math.min(photo.height, start.cy + (e.clientY - start.y) / view.s)),
    };
    drawCheck();
  });
  const end = () => (start = null);
  h.addEventListener('pointerup', end);
  h.addEventListener('pointercancel', end);
}

window.addEventListener('resize', () => {
  if ($('#check').classList.contains('active')) drawCheck();
});

// ---------- 스노우볼 만들기 ----------
$('#btn-build').addEventListener('click', async () => {
  askMotion();
  busy(true, '스노우볼을 만들고 있어요');
  await nextFrame();
  try {
    // 점을 손으로 옮겼을 수 있으니 도안 종류를 다시 읽는다
    template = identifyTemplate(photo, corners);
    const drawing = extractDrawing(photo, corners, template);
    openGlobe(drawing);
    if (drawing.ornaments.length === 0) toast('동그라미 칸에서 그림을 찾지 못했어요. 조금 더 진하게 그려 보세요.', 3600);
  } catch (err) {
    console.error(err);
    toast('스노우볼을 만들지 못했어요. 사진을 다시 찍어 볼까요?');
  } finally {
    busy(false);
  }
});

function openGlobe(drawing) {
  show('globe');
  globe = new SnowGlobe($('#stage'), template);
  globe.setDrawing(drawing);
}

// iOS는 기기 흔들기를 쓰려면 허락이 필요하다(버튼을 누를 때 물어본다)
function askMotion() {
  const D = window.DeviceMotionEvent;
  if (D && typeof D.requestPermission === 'function') D.requestPermission().catch(() => {});
}

$('#btn-shake').addEventListener('click', () => {
  askMotion();
  globe && globe.kick(1.2);
});

// ---------- 예시 ----------
document.querySelectorAll('[data-sample]').forEach((btn) => btn.addEventListener('click', async () => {
  busy(true, '예시 도안을 준비하고 있어요');
  await nextFrame();
  try {
    const { makeSamplePhoto } = await import('./sample.js');
    photo = await makeSamplePhoto(TEMPLATES[btn.dataset.sample]);
    await startCheck();
  } catch (err) {
    console.error(err);
    toast('예시를 만들지 못했어요.');
  } finally {
    busy(false);
  }
}));

// ---------- 저장 ----------
async function saveBlob(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

$('#btn-photo').addEventListener('click', async () => {
  if (!globe) return;
  const blob = await globe.snapshot();
  if (blob) saveBlob(blob, `스노우볼-${stamp()}.png`);
});

function pickVideoType() {
  if (!window.MediaRecorder) return null;
  const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  return types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
}

let recording = false;
$('#btn-video').addEventListener('click', () => {
  if (!globe || recording) return;
  const type = pickVideoType();
  const canvas = globe.canvas;
  if (type === null || !canvas.captureStream) {
    toast('이 기기에서는 영상 저장을 할 수 없어요. 사진 저장을 써 주세요.');
    return;
  }
  const SECONDS = 6;
  const stream = canvas.captureStream(30);
  const rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 6_000_000 } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    recording = false;
    $('#rec').hidden = true;
    setToolbar(true);
    stream.getTracks().forEach((t) => t.stop());
    const mime = rec.mimeType || type || 'video/webm';
    const blob = new Blob(chunks, { type: mime });
    const ext = mime.includes('mp4') ? 'mp4' : 'webm';
    saveBlob(blob, `스노우볼-${stamp()}.${ext}`);
  };
  recording = true;
  setToolbar(false);
  $('#rec').hidden = false;
  rec.start(250);
  globe.kick(1.3);
  let left = SECONDS;
  $('#rec-text').textContent = `녹화 중 ${left}초 · 마음껏 흔들어요`;
  const timer = setInterval(() => {
    left--;
    if (left <= 0) {
      clearInterval(timer);
      rec.stop();
      return;
    }
    $('#rec-text').textContent = `녹화 중 ${left}초 · 마음껏 흔들어요`;
  }, 1000);
});

function setToolbar(on) {
  $('#btn-photo').disabled = !on;
  $('#btn-video').disabled = !on;
}
