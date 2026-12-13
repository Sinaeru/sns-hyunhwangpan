// 클립 추천 해시태그 캡처 → 클로드가 읽어 이번주_추천해시태그.txt 로 옮겨 적는다
// board_server가 1분마다 확인: 폴더에 txt보다 새 캡처가 있으면 실행. 직접: node lib/cliptags.js [--force]
const fs = require('fs');
const path = require('path');
const { DATA } = require('./browser');
const { ask } = require('./ai');

const DIR = path.join(DATA, '클립 해시태그');
const TXT = path.join(DIR, '이번주_추천해시태그.txt');
let busy = false;

function newShots() {
  if (!fs.existsSync(DIR)) return [];
  const t = fs.existsSync(TXT) ? fs.statSync(TXT).mtimeMs : 0;
  const imgs = fs.readdirSync(DIR).filter((n) => /\.(jpe?g|png|webp)$/i.test(n)).map((n) => path.join(DIR, n));
  const fresh = imgs.filter((f) => fs.statSync(f).mtimeMs > t);
  if (!fresh.length) return [];
  // 같은 날 찍은 캡처 여러 장이면 함께 읽음
  const day = (f) => new Date(fs.statSync(f).mtimeMs).toDateString();
  const last = day(fresh.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]);
  return fresh.filter((f) => day(f) === last);
}

async function updateClipTags(force = false) {
  if (busy) return null;
  let shots = newShots();
  if (!shots.length && force) shots = fs.readdirSync(DIR).filter((n) => /\.(jpe?g|png|webp)$/i.test(n)).map((n) => path.join(DIR, n)).slice(-1);
  if (!shots.length) return null;
  busy = true;
  try {
    const txt = await ask(`네이버 클립 앱의 '추천 해시태그' 화면 캡처야. 보이는 해시태그를 빠짐없이, 글자 하나도 바꾸지 말고 옮겨 적어.
섹션 제목(예: [12월 10일 트렌드], [이달의 해시태그])이 보이면 그대로 대괄호로 쓰고 그 아래에 태그를 공백으로 구분해 적어.
태그는 모두 #으로 시작. 비슷한 글자(바/비, 너/녀 등)는 한 번 더 확인해. 설명·인사말 없이 결과만.`, { files: shots, task: '클립 캡처 판독', validate: text => /#[^\s#]+/.test(text) });
    const head = `${new Date().toISOString().slice(0, 10)} 캡처 기준 (${shots.map((f) => path.basename(f, path.extname(f))).join(', ')}) · 클로드가 옮겨 적음`;
    fs.writeFileSync(TXT, `${head}\n\n${txt.trim()}\n`, 'utf8');
    return (txt.match(/#[^\s#]+/g) || []).length;
  } finally { busy = false; }
}
module.exports = { updateClipTags };
if (require.main === module) updateClipTags(process.argv.includes('--force')).then((n) => { console.log(n == null ? '새 캡처 없음' : `해시태그 ${n}개 저장`); process.exit(0); }).catch(e => console.error(e.message));
