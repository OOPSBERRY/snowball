// 흔들 때 나는 작은 오르골 소리. 파일 없이 브라우저에서 바로 만든다.
// 교실에서 시끄럽지 않게 기본은 꺼 두고, 켜고 끈 것은 이 기기에만 기억한다.

const KEY = 'snowball-sound';
let ctx = null;
let master = null;
let speaker = null; // 스피커로 나가는 소리(소리를 꺼 두면 0)
let recDest = null; // 영상 녹화로 나가는 소리
let recording = false;
// 소리를 낼지: 소리를 켜 두었거나, 영상을 녹화하는 중이면
const active = () => soundOn() || recording;

// 오르골 음계(5음 음계: 어떤 순서로 울려도 어울린다)
const NOTES = [1318.5, 1480.0, 1661.2, 1975.5, 2217.5, 2637.0, 2960.0];

export function soundOn() {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function setSound(on) {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* 저장이 막혀 있으면 이번에만 */ }
  if (on) ready();
  if (speaker) speaker.gain.value = on ? 1 : 0;
  if (!on && !recording) stopCarols();
}

// 소리는 사용자가 화면을 누른 뒤에만 낼 수 있다
function ready() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.16;
    speaker = ctx.createGain();
    speaker.gain.value = soundOn() ? 1 : 0;
    master.connect(speaker);
    speaker.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

// 오르골 빗살 하나를 튕긴 소리: 맑은 기본음 + 금속 같은 높은 배음, 빠르게 울리고 천천히 사라진다
function pluck(freq, when, gain) {
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, when);
  out.gain.linearRampToValueAtTime(gain, when + 0.004);
  out.gain.exponentialRampToValueAtTime(0.0008, when + 1.8);
  out.connect(master);
  for (const [mult, amp, decay] of [[1, 1, 1.8], [2.756, 0.28, 0.5], [5.404, 0.1, 0.25]]) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq * mult;
    g.gain.setValueAtTime(amp, when);
    g.gain.exponentialRampToValueAtTime(0.0008, when + decay);
    o.connect(g);
    g.connect(out);
    o.start(when);
    o.stop(when + decay + 0.05);
  }
}

// strength(0~1): 세게 흔들수록 음이 많아진다
export function chime(strength = 0.6) {
  if (!active() || !ready() || ctx.state !== 'running') return;
  const n = 3 + Math.round(strength * 3);
  let i = (Math.random() * 3) | 0;
  const t0 = ctx.currentTime + 0.02;
  for (let k = 0; k < n; k++) {
    i = Math.max(0, Math.min(NOTES.length - 1, i + (Math.random() < 0.7 ? 1 : -1)));
    pluck(NOTES[i], t0 + k * (0.09 + Math.random() * 0.05), 0.5 + Math.random() * 0.3);
  }
}

// 그림이 드러날 때: 아래에서 위로 천천히 올라가는 소리
export function revealChime() {
  if (!soundOn() || !ready() || ctx.state !== 'running') return;
  const t0 = ctx.currentTime + 0.05;
  [0, 2, 4, 3, 5].forEach((idx, k) => pluck(NOTES[idx], t0 + k * 0.22, 0.55));
}

// ---------- 핸드벨 캐럴 ----------
// 작곡된 지 오래되어 저작권이 끝난(퍼블릭 도메인) 캐럴 6곡. 음은 직접 입력하고 소리도 여기서 만든다.
// 오르골 소리(마장조 5음 음계)와 어울리게 모두 마장조로 옮겼다.
// 한 줄: [음(미디 번호, 0은 쉼), 길이(박 단위)]
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
const shift = (k, notes) => notes.map(([m, d]) => [m ? m + k : 0, d]);
const CAROLS = [
  {
    name: 'Silent Night', // 그루버 작곡, 1818
    beat: 0.3,
    notes: shift(16, [
      [67, 3], [69, 1], [67, 2], [64, 6], [67, 3], [69, 1], [67, 2], [64, 6],
      [74, 4], [74, 2], [71, 6], [72, 4], [72, 2], [67, 6],
      [69, 4], [69, 2], [72, 3], [71, 1], [69, 2], [67, 3], [69, 1], [67, 2], [64, 6],
      [69, 4], [69, 2], [72, 3], [71, 1], [69, 2], [67, 3], [69, 1], [67, 2], [64, 6],
      [74, 4], [74, 2], [77, 3], [74, 1], [71, 2], [72, 6], [76, 6],
      [72, 3], [67, 1], [64, 2], [67, 3], [65, 1], [62, 2], [60, 12],
    ]),
  },
  {
    name: 'Jingle Bells', // 피어폰트 작곡, 1857
    beat: 0.19,
    notes: shift(9, [
      [71, 2], [71, 2], [71, 4], [71, 2], [71, 2], [71, 4], [71, 2], [74, 2], [67, 3], [69, 1], [71, 8],
      [72, 2], [72, 2], [72, 3], [72, 1], [72, 2], [71, 2], [71, 2], [71, 1], [71, 1],
      [71, 2], [69, 2], [69, 2], [71, 2], [69, 4], [74, 4],
      [71, 2], [71, 2], [71, 4], [71, 2], [71, 2], [71, 4], [71, 2], [74, 2], [67, 3], [69, 1], [71, 8],
      [72, 2], [72, 2], [72, 3], [72, 1], [72, 2], [71, 2], [71, 2], [71, 1], [71, 1],
      [74, 2], [74, 2], [72, 2], [69, 2], [67, 8],
    ]),
  },
  {
    name: 'We Wish You a Merry Christmas', // 영국 민요
    beat: 0.21,
    notes: shift(9, [
      [62, 2], [67, 2], [67, 1], [69, 1], [67, 1], [66, 1], [64, 2], [64, 2], [64, 2],
      [69, 2], [69, 1], [71, 1], [69, 1], [67, 1], [66, 2], [62, 2], [62, 2],
      [71, 2], [71, 1], [72, 1], [71, 1], [69, 1], [67, 2], [64, 2], [62, 1], [62, 1],
      [64, 2], [69, 2], [66, 2], [67, 6],
    ]),
  },
  {
    name: 'Deck the Halls', // 웨일스 민요
    beat: 0.2,
    notes: shift(9, [
      [74, 3], [72, 1], [71, 2], [69, 2], [67, 2], [69, 2], [71, 2], [67, 2],
      [69, 1], [71, 1], [72, 1], [69, 1], [71, 3], [69, 1], [67, 2], [66, 2], [67, 4],
      [74, 3], [72, 1], [71, 2], [69, 2], [67, 2], [69, 2], [71, 2], [67, 2],
      [69, 1], [71, 1], [72, 1], [69, 1], [71, 3], [69, 1], [67, 2], [66, 2], [67, 4],
    ]),
  },
  {
    name: 'Joy to the World (기쁘다 구주 오셨네)', // 1839년 메이슨 편곡
    beat: 0.12, // 16분음표 하나
    notes: shift(14, [
      [74, 4], [73, 3], [71, 1], [69, 6], [67, 2], [66, 4], [64, 4], [62, 6], [69, 2],
      [71, 6], [71, 2], [73, 6], [73, 2], [74, 6], [74, 2],
      [74, 2], [73, 2], [71, 2], [69, 2], [69, 3], [67, 1], [66, 2], [74, 2],
      [74, 2], [73, 2], [71, 2], [69, 2], [69, 3], [67, 1], [66, 2], [66, 2],
      [66, 2], [66, 2], [66, 2], [66, 1], [67, 1], [69, 6], [67, 1], [66, 1],
      [64, 2], [64, 2], [64, 2], [64, 1], [66, 1], [67, 6], [66, 1], [64, 1],
      [62, 2], [74, 4], [71, 2], [69, 3], [67, 1], [66, 2], [67, 2], [66, 4], [64, 4], [62, 8],
    ]),
  },
  {
    name: 'The First Noel (저 들 밖에 한밤중에)', // 영국 전래
    beat: 0.26, // 8분음표 하나
    notes: shift(14, [
      [66, 1], [64, 1],
      [62, 3], [64, 1], [66, 1], [67, 1], [69, 4], [71, 1], [73, 1], [74, 2], [73, 2], [71, 2], [69, 4], [71, 1], [73, 1],
      [74, 2], [73, 2], [71, 2], [69, 2], [71, 2], [73, 2], [74, 2], [69, 2], [67, 2], [66, 4], [66, 1], [64, 1],
      [62, 3], [64, 1], [66, 1], [67, 1], [69, 4], [71, 1], [73, 1], [74, 2], [73, 2], [71, 2], [69, 4], [71, 1], [73, 1],
      [74, 2], [73, 2], [71, 2], [69, 2], [71, 2], [73, 2], [74, 2], [69, 2], [67, 2], [66, 4], [66, 1], [64, 1],
      // 후렴(No-el, No-el)
      [62, 3], [64, 1], [66, 1], [67, 1], [69, 4], [74, 1], [73, 1], [71, 4], [71, 2], [69, 4], [71, 1], [73, 1],
      [74, 2], [73, 2], [71, 2], [69, 2], [71, 2], [73, 2], [74, 2], [69, 2], [67, 2], [66, 6],
    ]),
  },
];

// 핸드벨 한 번 울리기: 맑은 기본음 + 종 특유의 12도·어긋난 배음, 길게 울리며 살짝 일렁인다
function bell(freq, when, gain, dur) {
  const out = ctx.createGain();
  const ring = Math.max(1.6, Math.min(3.2, dur * 3));
  out.gain.setValueAtTime(0, when);
  out.gain.linearRampToValueAtTime(gain, when + 0.003);
  out.gain.exponentialRampToValueAtTime(0.0006, when + ring);
  out.connect(carolBus);
  for (const [mult, amp, decay, wob] of [[1, 1, ring, 0.6], [1, 0.5, ring, -0.6], [3.0, 0.32, ring * 0.55, 0], [4.18, 0.16, 0.7, 0], [5.43, 0.1, 0.4, 0], [6.8, 0.05, 0.22, 0]]) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq * mult + wob;
    g.gain.setValueAtTime(amp, when);
    g.gain.exponentialRampToValueAtTime(0.0006, when + decay);
    o.connect(g);
    g.connect(out);
    o.start(when);
    o.stop(when + decay + 0.05);
  }
}

let carolBus = null;
let player = null; // { song, idx, next, timer }

// 캐럴을 한 곡씩 이어서 되풀이한다(곡 사이에 잠깐 쉰다)
export function startCarols(delay = 0, first = -1) {
  if (!active() || player || !ready()) return;
  if (!carolBus) {
    carolBus = ctx.createGain();
    carolBus.gain.value = 0.32;
    carolBus.connect(master);
  }
  carolBus.gain.cancelScheduledValues(ctx.currentTime);
  carolBus.gain.setValueAtTime(0.32, ctx.currentTime);
  const p = { song: first >= 0 ? first : (Math.random() * CAROLS.length) | 0, idx: 0, next: ctx.currentTime + 0.1 + delay };
  player = p;
  // 앞으로 0.6초 안에 울릴 음을 미리 예약해 둔다(창이 잠깐 바빠도 박자가 밀리지 않게)
  const pump = () => {
    if (player !== p) return;
    if (ctx.state !== 'running') return;
    if (p.next < ctx.currentTime) p.next = ctx.currentTime + 0.05;
    while (p.next < ctx.currentTime + 0.6) {
      const song = CAROLS[p.song];
      if (p.idx >= song.notes.length) {
        p.song = (p.song + 1) % CAROLS.length;
        p.idx = 0;
        p.next += 2.4;
        continue;
      }
      const [m, d] = song.notes[p.idx++];
      const len = d * song.beat;
      if (m) bell(midi(m), p.next, 0.5 + (p.idx === 1 ? 0.1 : 0), len);
      p.next += len;
    }
  };
  p.timer = setInterval(pump, 120);
  pump();
}

export function stopCarols() {
  if (!player) return;
  clearInterval(player.timer);
  player = null;
  // 울리던 종소리는 툭 끊지 않고 짧게 줄인다
  if (carolBus && ctx) {
    const now = ctx.currentTime;
    carolBus.gain.cancelScheduledValues(now);
    carolBus.gain.setValueAtTime(carolBus.gain.value, now);
    carolBus.gain.linearRampToValueAtTime(0, now + 0.4);
    const old = carolBus;
    carolBus = null;
    setTimeout(() => old.disconnect(), 600);
  }
}

// ---------- 영상 녹화 ----------
// 녹화하는 동안은 소리를 꺼 두었어도 캐럴과 오르골 소리를 영상에 담는다
// (꺼 두었으면 스피커로는 나오지 않고 영상에만 들어간다). 소리를 못 내는 기기면 null.
export function startRecordingAudio() {
  if (!ready()) return null;
  if (!recDest) {
    if (!ctx.createMediaStreamDestination) return null;
    recDest = ctx.createMediaStreamDestination();
    // 영상은 휴대폰 스피커로 다시 듣는 일이 많아 조금 크게 담는다
    const boost = ctx.createGain();
    boost.gain.value = 2.2;
    master.connect(boost);
    boost.connect(recDest);
  }
  recording = true;
  // 영상 6초 안에 귀에 익은 가락이 나오게, 캐럴이 안 나오고 있으면 징글벨부터
  startCarols(0, 1);
  return recDest.stream;
}

export function stopRecordingAudio() {
  recording = false;
  if (!soundOn()) stopCarols();
}

// 다른 탭으로 가면 소리를 멈췄다가 돌아오면 다시
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend().catch(() => {});
  else if (soundOn()) ctx.resume().catch(() => {});
});

// 첫 터치 때 소리를 깨운다(설정이 켜져 있을 때만)
export function wake() {
  if (soundOn()) ready();
}
