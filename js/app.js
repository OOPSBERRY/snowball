import { TEMPLATES, MARKERS, ORIGIN, glassBounds } from './layout.js';
import { loadPhoto, detectCorners, extractDrawing, identifyTemplate, homography, applyH } from './recognize.js';
import { SnowGlobe } from './scene.js';
import { addSnowfall } from './snowfall.js';
import { hasBadWord } from './badwords.js';
import { chime, revealChime, soundOn, setSound, wake, startCarols, stopCarols, startRecordingAudio, stopRecordingAudio } from './chime.js';

const $ = (s) => document.querySelector(s);

addSnowfall($('#home'), { count: 28, color: '', crystalColor: '#c4bed8' });
addSnowfall($('#intro'), { count: 18, color: '#ffffff', crystalColor: '#ffffff' });
addSnowfall($('#globe'), { count: 16, color: '#ffffff', crystalColor: '#ffffff' });
let template = TEMPLATES.sphere; // 사진에서 알아낸 도안

let photo = null; // 인식에 쓰는 사진 캔버스
let corners = null; // 사진 좌표의 네 점
let photoIsSample = false; // 예시 도안이면 받침에 '우리 반'을 새긴다
let globe = null;

// ---------- 화면 전환 ----------
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  if (id !== 'globe' && globe) {
    stopCarols();
    globe.dispose();
    globe = null;
  }
  if (id !== 'intro' && introGlobe) {
    introGlobe.dispose();
    introGlobe = null;
  }
  if (id === 'check') requestAnimationFrame(drawCheck);
}
// ---------- 첫 화면 ----------
let introGlobe = null;
(async () => {
  try {
    const { makeIntroGlobe } = await import('./intro.js');
    if (!$('#intro').classList.contains('active')) return;
    const g = await makeIntroGlobe($('#intro-stage'));
    if (!$('#intro').classList.contains('active')) return g.dispose();
    introGlobe = g;
  } catch (err) {
    console.error(err);
  }
})();
$('#btn-start').addEventListener('click', () => show('home'));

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

// 확인을 눌러야 닫히는 안내. cancel 글자를 주면 버튼이 두 개가 되고, 확인이면 true를 돌려준다.
// low: 아래쪽에 띄워 위쪽 사진(노란 표시)이 보이게
function notice(msg, { ok = '확인', cancel = null, low = false } = {}) {
  $('#notice').classList.toggle('low', low);
  $('#notice-text').textContent = msg;
  $('#notice-ok').textContent = ok;
  $('#notice-cancel').hidden = !cancel;
  if (cancel) $('#notice-cancel').textContent = cancel;
  $('#notice').hidden = false;
  $('#notice-ok').focus();
  return new Promise((resolve) => {
    const done = (v) => {
      $('#notice').hidden = true;
      $('#notice-ok').onclick = $('#notice-cancel').onclick = null;
      resolve(v);
    };
    $('#notice-ok').onclick = () => done(true);
    $('#notice-cancel').onclick = () => done(false);
  });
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
    photoIsSample = false;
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
  weak = [];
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
  // 사진에 그림자를 깔아 화면 위에 놓인 종이처럼
  ctx.save();
  ctx.shadowColor = 'rgba(34, 29, 51, 0.28)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.drawImage(photo, view.ox, view.oy, photo.width * s, photo.height * s);
  ctx.restore();
  drawWeak(ctx);
  ctx.strokeStyle = '#4b3c7a';
  ctx.lineWidth = 2;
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
  let drawing;
  try {
    // 점을 손으로 옮겼을 수 있으니 도안 종류를 다시 읽는다
    template = identifyTemplate(photo, corners);
    drawing = extractDrawing(photo, corners, template);
  } catch (err) {
    console.error(err);
    busy(false);
    toast('스노우볼을 만들지 못했어요. 사진을 다시 찍어 볼까요?');
    return;
  }
  busy(false);

  // 연하게 칠한 곳을 사진 위에 노란색으로 표시하고 알린다
  weak = weakParts(drawing);
  drawCheck();
  if (weak.length === 2) {
    // 배경과 받침이 둘 다 거의 하얗다면 만들지 않는다
    await notice('색이 너무 연해서 거의 하얗게 보여요. 노란색으로 표시한 배경과 받침을 더 진하게 칠해 주세요.', { low: true });
    return;
  }
  if (weak.length === 1) {
    const part = weak[0] === 'base' ? '받침' : '유리 속 배경';
    const go = await notice(`${part}이 너무 연해서 하얗게 나올 거예요. 노란색으로 표시한 곳을 더 진하게 칠하면 더 예뻐요.`, {
      ok: '그대로 만들기',
      cancel: '다시 칠할게요',
      low: true,
    });
    if (!go) return;
  }
  weak = [];
  openGlobe(drawing);
  if (drawing.ornaments.length === 0) toast('동그라미 칸에서 그림을 찾지 못했어요. 조금 더 진하게 그려 보세요.', 3600);
});

// 칠한 진하기(0 흰 종이 ~ 1 아주 진함). 진하게 칠한 도안은 0.4 이상, 아주 연한 색연필은 0.2 아래로 나온다.
const LIGHT_LIMIT = 0.25;
let weak = []; // 연하게 칠한 곳: 'background' | 'base'
function weakParts(drawing) {
  const out = [];
  if (drawing.background.strength < LIGHT_LIMIT) out.push('background');
  if (drawing.base.strength < LIGHT_LIMIT) out.push('base');
  return out;
}

// 도안 좌표(mm)의 영역을 사진 위에 그린다
function drawWeak(ctx) {
  if (!weak.length || !corners) return;
  const t = template;
  const H = homography(MARKERS, corners);
  const to = (mx, my) => {
    const p = applyH(H, mx, my);
    return [view.ox + p.x * view.s, view.oy + p.y * view.s];
  };
  const trace = (path, pts) => {
    pts.forEach(([mx, my], i) => {
      const [x, y] = to(mx, my);
      if (i) path.lineTo(x, y);
      else path.moveTo(x, y);
    });
    path.closePath();
  };
  const label = (mx, my, text) => {
    const [x, y] = to(mx, my);
    ctx.font = "300 15px KkakdugiDrafting, 'Apple SD Gothic Neo', sans-serif";
    const w = ctx.measureText(text).width + 20;
    ctx.fillStyle = '#221d33';
    ctx.fillRect(x - w / 2, y - 15, w, 30);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 1);
  };
  const paint = (path) => {
    ctx.save();
    ctx.fillStyle = 'rgba(232, 185, 49, 0.4)';
    ctx.fill(path);
    ctx.strokeStyle = '#e8b931';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 5]);
    ctx.stroke(path);
    ctx.restore();
  };
  const b = t.base;
  if (weak.includes('background')) {
    const g = t.glass;
    const path = new Path2D();
    if (g.type === 'lathe') {
      for (const c of g.circles) trace(path, Array.from({ length: 72 }, (_, i) => [g.cx + Math.cos((i / 72) * Math.PI * 2) * c.r, c.cy + Math.sin((i / 72) * Math.PI * 2) * c.r]));
    } else trace(path, g.points);
    // 받침 윗선 아래는 받침이니 잘라 낸다
    ctx.save();
    const clip = new Path2D();
    trace(clip, [[0, 0], [297, 0], [297, b.top], [0, b.top]]);
    ctx.clip(clip);
    paint(path);
    ctx.restore();
    const bb = glassBounds(t.glass);
    label(ORIGIN.x, (bb.y0 + Math.min(bb.y1, b.top)) / 2, '배경 더 진하게');
  }
  if (weak.includes('base')) {
    const pts = [[ORIGIN.x - b.topHalf, b.top], [ORIGIN.x + b.topHalf, b.top], [ORIGIN.x + b.bottomHalf, b.bottom - 4]];
    for (let i = 1; i < 16; i++) {
      const u = i / 16, k = 2 * u - 1;
      pts.push([ORIGIN.x + b.bottomHalf * (1 - 2 * u), b.bottom - 4 + 4 * (1 - k * k)]);
    }
    pts.push([ORIGIN.x - b.bottomHalf, b.bottom - 4]);
    const path = new Path2D();
    trace(path, pts);
    paint(path);
    label(ORIGIN.x, (b.top + b.bottom) / 2, '받침 더 진하게');
  }
}

// 방금 만든 스노우볼(이 기기의 메모리에만 둔다. 서버로 보내지 않고, 창을 닫으면 사라진다)
let lastBuild = null;
let saved = false; // 지금 스노우볼을 사진이나 영상으로 저장했는지

function openGlobe(drawing, name = '', label = photoIsSample ? '우리 반' : '') {
  show('globe');
  globe = new SnowGlobe($('#stage'), template);
  globe.setDrawing(drawing);
  // 안개 속에서 눈보라가 가라앉으며 그림이 드러난다
  globe.reveal();
  revealChime();
  startCarols(2.6); // 소리를 켜 두었으면 그림이 드러난 뒤 핸드벨 캐럴
  globe.onShake = (s) => chime(s);
  nameInput.value = name;
  goodName = name;
  defaultLabel = label;
  markNamed();
  applyLabel();
  saved = false;
  lastBuild = { drawing, template, name, label };
}

$('#btn-leave').addEventListener('click', async () => {
  if (recording) return;
  if (!saved) {
    const go = await notice('아직 사진이나 영상으로 저장하지 않았어요. 처음으로 갈까요?', { ok: '처음으로', cancel: '계속 보기' });
    if (!go) return;
  }
  if (lastBuild) lastBuild.name = snowName();
  showAgain();
  show('home');
});

function showAgain() {
  $('#again').hidden = !lastBuild;
  if (lastBuild) $('#again-name').textContent = lastBuild.name ? `"${lastBuild.name}"` : '스노우볼';
}
$('#btn-again').addEventListener('click', () => {
  if (!lastBuild) return;
  template = lastBuild.template;
  openGlobe(lastBuild.drawing, lastBuild.name, lastBuild.label);
});

// ---------- QR 코드 ----------
const qrBox = $('#qr');
function openQr() {
  qrBox.hidden = false;
  $('#qr-close').focus();
}
function closeQr() {
  qrBox.hidden = true;
  $('#btn-qr').focus();
}
$('#btn-qr').addEventListener('click', openQr);
$('#qr-close').addEventListener('click', closeQr);
// 바깥을 누르거나 Esc를 누르면 닫힌다
qrBox.addEventListener('click', (e) => { if (e.target === qrBox) closeQr(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !qrBox.hidden) closeQr(); });

// iOS는 기기 흔들기를 쓰려면 허락이 필요하다(버튼을 누를 때 물어본다)
function askMotion() {
  const D = window.DeviceMotionEvent;
  if (D && typeof D.requestPermission === 'function') D.requestPermission().catch(() => {});
}

// 오르골 소리(기본은 꺼짐, 이 기기에만 기억)
function showSound() {
  const on = soundOn();
  $('#btn-sound').textContent = on ? '소리 끄기' : '소리 켜기';
  $('#btn-sound').setAttribute('aria-pressed', String(on));
}
showSound();
$('#btn-sound').addEventListener('click', () => {
  setSound(!soundOn());
  showSound();
  if (soundOn() && globe) startCarols(0.3);
});
document.addEventListener('pointerdown', wake, { passive: true });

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
    photoIsSample = true;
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

// ---------- 스노우볼 이름 ----------
const nameInput = $('#globe-name');
const snowName = () => nameInput.value.trim();
const markNamed = () => nameInput.classList.toggle('named', snowName().length > 0);
// 받침에 새길 글자: 이름이 있으면 이름, 없으면 예시 도안의 '우리 반'
let defaultLabel = '';
const applyLabel = () => globe && globe.setBaseLabel(snowName() || defaultLabel);

// 쓸 수 없는 말이면 입력을 받지 않고 바로 앞 글자로 되돌린다.
// 한글을 조합하는 동안(ㅅ→시→십)은 건너뛰고, 글자가 완성되면 검사한다.
let goodName = '';
let nameMsgTimer;
function checkName() {
  if (hasBadWord(nameInput.value)) {
    nameInput.value = goodName;
    const m = $('#name-msg');
    m.hidden = false;
    clearTimeout(nameMsgTimer);
    nameMsgTimer = setTimeout(() => (m.hidden = true), 2600);
  } else {
    goodName = nameInput.value;
  }
  markNamed();
  applyLabel();
}
nameInput.addEventListener('input', (e) => {
  if (e.isComposing) return;
  checkName();
});
nameInput.addEventListener('compositionend', () => setTimeout(checkName, 0));
nameInput.addEventListener('blur', checkName);
nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') nameInput.blur(); });
// 파일 이름에 쓸 수 없는 글자는 뺀다
const fileBase = () => (snowName().replace(/[\\/:*?"<>|]/g, '').trim() || '스노우볼') + '-' + stamp();

// 3D 화면 위에 이름을 얹은 그림(사진·영상 저장용). 화면에 보이는 자리와 맞춘다.
const comp = document.createElement('canvas');
function drawComposite() {
  const src = globe.canvas;
  if (comp.width !== src.width || comp.height !== src.height) {
    comp.width = src.width;
    comp.height = src.height;
  }
  const g = comp.getContext('2d');
  g.drawImage(src, 0, 0);
  const name = snowName();
  if (name) {
    const k = src.width / src.clientWidth;
    const r = nameInput.getBoundingClientRect();
    const s = src.getBoundingClientRect();
    g.font = `300 ${26 * k}px KkakdugiDrafting, 'Apple SD Gothic Neo', sans-serif`;
    g.fillStyle = '#f6efe0';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(name, (r.left + r.width / 2 - s.left) * k, (r.top + r.height / 2 - s.top) * k);
  }
  return comp;
}

$('#btn-photo').addEventListener('click', async () => {
  if (!globe) return;
  globe.renderNow();
  const blob = await new Promise((res) => drawComposite().toBlob(res, 'image/png'));
  if (blob) {
    saved = true;
    saveBlob(blob, `${fileBase()}.png`);
  }
});

function pickVideoType() {
  if (!window.MediaRecorder) return null;
  // 소리(캐럴)도 함께 담을 수 있는 형식을 먼저 고른다
  const types = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
}

let recording = false;
$('#btn-video').addEventListener('click', () => {
  if (!globe || recording) return;
  const type = pickVideoType();
  if (type === null || !comp.captureStream) {
    toast('이 기기에서는 영상 저장을 할 수 없어요. 사진 저장을 써 주세요.');
    return;
  }
  const SECONDS = 6;
  drawComposite();
  globe.onFrame = drawComposite; // 매 화면마다 이름을 얹어 녹화한다
  const stream = comp.captureStream(30);
  // 핸드벨 캐럴을 영상에 함께 녹음한다
  const audio = startRecordingAudio();
  if (audio) audio.getAudioTracks().forEach((t) => stream.addTrack(t));
  const rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 6_000_000 } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    recording = false;
    if (globe) globe.onFrame = null;
    stopRecordingAudio();
    $('#rec').hidden = true;
    setToolbar(true);
    // 화면 녹화 트랙만 끝낸다(소리 트랙은 다음 녹화에도 다시 쓴다)
    stream.getVideoTracks().forEach((t) => t.stop());
    const mime = rec.mimeType || type || 'video/webm';
    const blob = new Blob(chunks, { type: mime });
    const ext = mime.includes('mp4') ? 'mp4' : 'webm';
    saved = true;
    saveBlob(blob, `${fileBase()}.${ext}`);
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
