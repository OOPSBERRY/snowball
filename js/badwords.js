// 스노우볼 이름에 쓸 수 없는 말 거르기.
// 게임 회사들이 흔히 막는 기준(욕설·비속어·비하 표현·성적인 표현)을 따른다.
// 띄어쓰기·숫자·기호를 끼워 넣거나, 초성만 쓰거나, 영어 자판으로 치는 경우도 잡는다.

// 한글 낱말(띄어쓰기·숫자·기호를 지운 뒤 찾는다)
const KO = [
  // 욕설·비속어
  '씨발', '시발', '씨바', '씨빠', '시빠', '씨팔', '시팔', '씨펄', '시펄', '씌발', '쓰발', '쓰벌', '씨벌', '시벌', '쉬발', '쉬벌', '쒸발',
  '씹', '씨부랄', '씨부럴', '썅', '쌍놈', '쌍년', '십팔', '십새', '씨바라',
  '개새끼', '개새기', '개색기', '개색끼', '개쌔끼', '개세끼', '개섀끼', '개새', '새끼', '색끼', '쌔끼', '섀끼', '쉐끼', '세끼야', '새꺄', '색꺄',
  '병신', '븅신', '빙신', '병쉰', '병싄', '벼엉신', '뷰웅신', '등신',
  '지랄', '지럴', '즤랄', '염병', '옘병', '육시랄',
  '좆', '좃', '존나', '존내', '졸라', '조낸', '좆나', '젠장',
  '미친', '미췬', '미칀', '또라이', '돌아이', '똘아이', '정신병자', '찐따', '애자', '장애새',
  '닥쳐', '닥치라', '꺼져', '꺼지라', '엿먹', '엿이나',
  '개같', '개갈', '개소리', '개년', '개놈', '개똥', '개뼉', '개씹',
  '니미', '니애미', '니엄마', '느금', '느개비', '느그애미', '니기미', '애미', '애비뒤', '엠창', '엄창', '앰창', '호로', '후레', '화냥',
  '걸레', '창녀', '창놈', '매춘', '갈보',
  '한남충', '한녀', '김치녀', '틀딱', '급식충', '맘충', '짱깨', '쪽바리', '깜둥',
  '뒤져', '뒈져', '뒤질', '디져', '죽어라', '자살',
  // 성적인 표현
  '섹스', '쎅스', '섹쓰', '쎅쓰', '쌕스', '섹수', '야동', '야사', '야설', '포르노', '음란', '변태', '몸캠',
  '보지', '자지', '잠지', '좆물', '젖꼭', '젖탱', '꼬추', '불알', '부랄', '음경', '음부', '음모',
  '성교', '성관계', '강간', '윤간', '자위', '딸딸이', '딸치', '딸쳐', '오르가즘', '애무', '페니스', '질싸', '질내', '콘돔', '사까시', '펠라',
  '꼴리', '꼴린', '박아줘', '따먹', '빨아줘', '빨통', '떡치', '떡쳐', '붕가', '엉덩이만져', '가슴만져',
];

// 초성 줄임말(초성 글자만 이어진 부분에서 찾는다)
const CHO = ['ㅅㅂ', 'ㅆㅂ', 'ㅄ', 'ㅂㅅ', 'ㅈㄹ', 'ㅈㄴ', 'ㅅㄲ', 'ㄱㅅㄲ', 'ㅁㅊ', 'ㄲㅈ', 'ㄷㅊ', 'ㅆㄹㄱ', 'ㄴㄱㅁ', 'ㅈ같', 'ㅗ', 'ㅗㅗ', 'ㅅㅅ', 'ㅂㅈ'];

// 영어(영어 욕설, 영어 자판으로 친 한글 욕설)
const EN = [
  'fuck', 'fuk', 'fck', 'fxck', 'phuck', 'shit', 'sh1t', 'bitch', 'biatch', 'bastard', 'asshole', 'dick', 'cock', 'pussy', 'cunt',
  'whore', 'slut', 'nigger', 'nigga', 'faggot', 'retard', 'motherf', 'wtf', 'stfu',
  'sex', 'sexx', 'porn', 'penis', 'vagina', 'boob', 'nude', 'naked', 'rape', 'dildo', 'horny', 'blowjob', 'cum',
  // 영어 자판으로 친 한글: 시발, 씨발, 병신, 지랄, 개새끼, 존나, 미친, 섹스, 좆
  'tlqkf', 'tlqk', 'Tlqkf', 'qudtls', 'wlfkf', 'rotorl', 'rotoRl', 'whssk', 'alcls', 'tprtm', 'whw', 'tq', 'qt',
];

// 막으면 안 되는 낱말(위 낱말이 들어 있지만 괜찮은 말)
const ALLOW = [
  '시바견', '시바이누', '시발점', '새끼고양이', '새끼강아지', '새끼곰', '새끼오리', '새끼양', '새끼사슴', '새끼토끼', '새끼여우', '새끼펭귄',
  '미친듯', '개똥벌레', '개똥지빠귀', '자지러', '보지마', '안보지', '못보지', '하지마', '호로록', '후레쉬', '후레시', 'grape', 'drape', 'scrape', 'fukuoka', 'cumulus', 'document', 'sussex', 'essex', 'scunthorpe', 'cocktail', 'peacock', 'dickens', 'shitake',
];

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };

function normalize(text) {
  let s = text.normalize('NFC').toLowerCase();
  // 비슷하게 생긴 글자 바꾸기(영어만)
  const latin = s.replace(/[0134578@$!]/g, (ch) => LEET[ch] || ch).replace(/[^a-z]/g, '');
  // 한글 완성형 글자만 남긴다(띄어쓰기·숫자·기호·영어를 끼워 넣어 피하는 것 막기)
  const hangul = s.replace(/[^가-힣]/g, '');
  // 초성(자음·모음 낱자)만 남긴다
  const jamo = s.replace(/[^ㄱ-ㅣ]/g, '');
  return { latin, hangul, jamo };
}

function stripAllowed(str) {
  let out = str;
  for (const w of ALLOW) out = out.split(w.toLowerCase()).join(' ');
  return out;
}

// 쓸 수 없는 말이 들어 있으면 true
export function hasBadWord(text) {
  if (!text) return false;
  const { latin, hangul, jamo } = normalize(text);
  const ko = stripAllowed(hangul);
  if (KO.some((w) => ko.includes(w))) return true;
  if (CHO.some((w) => jamo.includes(w))) return true;
  const en = stripAllowed(latin);
  // 짧은 영어 줄임말(tq, qt, cum, sex, whw)은 낱말 전체가 그것일 때만 막는다(다른 영어 낱말 속에 흔히 들어 있어서)
  const SHORT = new Set(['tq', 'qt', 'cum', 'whw', 'wtf', 'sex', 'dick', 'cock']);
  const words = text.toLowerCase().replace(/[0134578@$!]/g, (ch) => LEET[ch] || ch).split(/[^a-z]+/).filter(Boolean);
  for (const w of EN) {
    const lw = w.toLowerCase();
    if (SHORT.has(lw)) {
      if (words.includes(lw) || latin === lw) return true;
    } else if (en.includes(lw)) return true;
  }
  return false;
}
