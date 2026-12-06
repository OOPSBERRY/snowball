// 화면 위로 흩날리는 눈. 둥근 눈송이 사이에 결정 모양을 섞는다.
const CRYSTAL = (color) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="square" aria-hidden="true">` +
  '<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9 4.2l3 2.6 3-2.6M9 19.8l3-2.6 3 2.6' +
  'M3.9 10.6l3.4-.9-.9-3.4M20.1 13.4l-3.4.9.9 3.4M3.9 13.4l3.4.9-.9 3.4M20.1 10.6l-3.4-.9.9-3.4"/></svg>';

export function addSnowfall(parent, { count = 26, color = '#ffffff', crystalColor = '#ffffff' } = {}) {
  const layer = document.createElement('div');
  layer.className = 'snowfall';
  layer.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < count; i++) {
    const el = document.createElement('div');
    const crystal = i % 3 === 0;
    const size = crystal ? 11 + Math.random() * 9 : 3 + Math.random() * 4;
    el.className = crystal ? 'flake crystal' : 'flake';
    if (crystal) el.innerHTML = CRYSTAL(crystalColor);
    else if (color) el.style.background = color;
    el.style.left = (Math.random() * 100).toFixed(1) + '%';
    el.style.width = el.style.height = size.toFixed(1) + 'px';
    el.style.opacity = (0.55 + Math.random() * 0.45).toFixed(2);
    el.style.setProperty('--drift', ((Math.random() - 0.5) * 60).toFixed(0) + 'px');
    const dur = 11 + Math.random() * 10;
    el.style.animationDuration = dur.toFixed(1) + 's';
    el.style.animationDelay = (-Math.random() * dur).toFixed(1) + 's';
    layer.appendChild(el);
  }
  parent.prepend(layer);
  return layer;
}
