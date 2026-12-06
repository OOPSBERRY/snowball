import { PAGE, MARKERS, MARKER_SIZE, ORIENT_MARK, ID_BITS, ID_SIZE, ORIGIN, glassOutlineRuns } from './layout.js';

const sq = (c, size) => `<rect x="${c.x - size / 2}" y="${c.y - size / 2}" width="${size}" height="${size}" fill="#000"/>`;

// 도안 SVG 문자열(단위 mm, A4 가로). 인쇄용과 예시 이미지 생성에 함께 쓴다.
export function templateSVG(t, { forPrint = true } = {}) {
  const b = t.base;
  const cx = ORIGIN.x;
  const bl = cx - b.bottomHalf;
  const br = cx + b.bottomHalf;
  const base = `M ${cx - b.topHalf} ${b.top} L ${cx + b.topHalf} ${b.top} L ${br} ${b.bottom - 4}
    Q ${cx} ${b.bottom + 4} ${bl} ${b.bottom - 4} Z`;

  // 유리 윤곽은 받침 윗선 위쪽만 그린다
  const glass = glassOutlineRuns(t.glass)
    .map((run) => `<polyline points="${run.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ')}" fill="none" stroke="#666" stroke-width="0.5" stroke-linejoin="round"/>`)
    .join('');

  const markers =
    MARKERS.map((m) => sq(m, MARKER_SIZE)).join('') +
    sq(ORIENT_MARK, ORIENT_MARK.size) +
    ID_BITS.map((p, i) => ((t.code >> i) & 1 ? sq(p, ID_SIZE) : '')).join('');

  const font = `font-family="KkakdugiDrafting, 'Apple SD Gothic Neo', sans-serif"`;
  const circle = (c) =>
    `<circle cx="${c.cx}" cy="${c.cy}" r="${c.r}" fill="none" stroke="#9a9a9a" stroke-width="0.4" stroke-dasharray="1.6 1.2"/>`;
  const label = (c, text) =>
    `<text x="${c.cx}" y="${c.cy - c.r - 2.2}" text-anchor="middle" ${font} font-size="3" font-weight="300" fill="#666">${text}</text>`;
  const orns = t.ornaments
    .map((p, i) => {
      // 한 쌍임을 알 수 있게 두 칸 사이를 가는 선으로 잇는다
      const link = `<line x1="${p.front.cx + p.front.r + 0.8}" y1="${p.front.cy}" x2="${p.back.cx - p.back.r - 0.8}" y2="${p.back.cy}" stroke="#bbb" stroke-width="0.3"/>`;
      return circle(p.front) + circle(p.back) + link + label(p.front, `${i + 1} 앞모습`) + label(p.back, `${i + 1} 뒷모습`);
    })
    .join('');

  const size = forPrint ? 'width="297mm" height="210mm"' : `width="${PAGE.w}" height="${PAGE.h}"`;
  const clipId = `above-${t.id}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE.w} ${PAGE.h}" ${size}>
  <defs><clipPath id="${clipId}"><rect x="0" y="0" width="${PAGE.w}" height="${b.top}"/></clipPath></defs>
  <rect width="${PAGE.w}" height="${PAGE.h}" fill="#fff"/>
  ${markers}
  <text x="36" y="21" ${font} font-size="6" font-weight="300" fill="#222">스노우볼 도안</text>
  <text x="36" y="27" ${font} font-size="3.2" font-weight="300" fill="#555">${t.name}</text>
  <text x="196" y="21" ${font} font-size="3.6" font-weight="300" fill="#333">이름</text>
  <line x1="205" y1="22" x2="249" y2="22" stroke="#777" stroke-width="0.3"/>
  <path d="${base}" fill="none" stroke="#666" stroke-width="0.5"/>
  ${t.neck ? `<rect x="${cx - t.neck.half}" y="${t.neck.top}" width="${t.neck.half * 2}" height="${t.neck.bottom - t.neck.top}" fill="none" stroke="#666" stroke-width="0.5"/>` : ''}
  <g clip-path="url(#${clipId})">${glass}</g>
  ${orns}
  <g ${font} font-weight="300" fill="#333">
    <text x="30" y="175" font-size="3.4" font-weight="300" fill="#222">만드는 순서</text>
    <g font-size="3.1">
      <text x="30" y="181">1. 유리 속 배경과 받침을 색칠해요.</text>
      <text x="30" y="186.5">2. 동그라미에 넣고 싶은 것의 앞모습과 뒷모습을 그려요.</text>
      <text x="34" y="191.5" fill="#666">뒷모습 칸을 비워 두면 앞모습이 비쳐 보여요.</text>
      <text x="30" y="197">3. 네 모서리의 검은 네모가 다 보이게 위에서 찍어요.</text>
    </g>
    <text x="150" y="175" font-size="3.4" font-weight="300" fill="#b23a2e">잘 나오게 하는 법</text>
    <g font-size="3.1">
      <text x="150" y="181">· 진하게 칠해요. 흰색과 아주 연한 색은 투명해져요.</text>
      <text x="150" y="186.5">· 하얗게 둘 곳은 진한 펜으로 테두리를 끊김 없이 그려요.</text>
      <text x="150" y="192">· 그림은 점선 안쪽에 크게, 하나로 이어지게 그려요.</text>
      <text x="150" y="197.5">· 검은 네모 위나 둘레에는 아무것도 그리지 않아요.</text>
    </g>
  </g>
</svg>`;
}
