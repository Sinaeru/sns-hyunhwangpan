// 제작물 → 배포 묶음(outbox) 만들기
// 사용법: node make.js --account 예시계정 --from <캐러셀폴더> --caption <캡션.txt> [--video <영상.mp4>] [--title "유튜브/클립 제목"] [--only instagram,tiktok]
const fs = require('fs');
const path = require('path');
const { DATA, loadAccount } = require('./lib/browser');

const args = {};
process.argv.slice(2).forEach((a, i, arr) => { if (a.startsWith('--')) args[a.slice(2)] = arr[i + 1]; });

if ('reserve' in args) {
  const i = process.argv.indexOf('--reserve');
  if (/^\d{4}-\d{2}-\d{2}$/.test(args.reserve)) args.reserve += ' ' + process.argv[i + 2];
  const d = new Date(String(args.reserve).replace(' ', 'T') + ':00Z');
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(args.reserve) || isNaN(d) ||
      d.toISOString().slice(0, 16) !== args.reserve.replace(' ', 'T')) throw Error('--reserve YYYY-MM-DD HH:mm');
}

const account = loadAccount(args.account);
const caption = fs.readFileSync(args.caption, 'utf8').trim();

const tags = caption.match(/#[^\s#]+/g) || [];
if (tags.length > account.maxHashtags) {
  console.error(`해시태그가 ${tags.length}개예요. 최대 ${account.maxHashtags}개로 줄여 주세요.`); process.exit(1);
}

const slug = args.slug ? args.slug : args.from ?path.basename(args.from)
  : path.basename(args.video, path.extname(args.video)).replace(/[\s()]+/g, '_').replace(/_+$/, '');
const date = args.reserve?.slice(0, 10) || new Date().toISOString().slice(0, 10);
// 같은 이름 묶음이 이미 있으면 덮어쓰지 않고 _2, _3… (12-11: 기존 아기띠 묶음을 덮어쓴 사고)
let dir = path.join(DATA, '배포', `${date}_${account.name}_${slug}`);
for (let n = 2; fs.existsSync(dir); n++) dir = path.join(DATA, '배포', `${date}_${account.name}_${slug}_${n}`);
fs.mkdirSync(dir, { recursive: true });

const images = [];
if (args.from) {
  fs.readdirSync(args.from).filter((f) => /^carousel-\d+\.(png|jpe?g)$/i.test(f)).sort()
    .forEach((f) => { fs.copyFileSync(path.join(args.from, f), path.join(dir, f)); images.push(f); });
}
let video = null, bgm = null;
if (args.video) {
  video = 'video' + path.extname(args.video);
  if (args.bgm) { // --bgm 밝음|잔잔|에너지|기타|파일이름 일부  [--bgmvol 0.18]
    const { pickTrack, mixBgm } = require('./lib/bgm');
    bgm = pickTrack(args.bgm);
    mixBgm(args.video, path.join(dir, video), bgm, args.bgmvol ? parseFloat(args.bgmvol) : undefined);
    console.log(`BGM: ${bgm}`);
  } else fs.copyFileSync(args.video, path.join(dir, video));
}

const firstLine = caption.split('\n').find((l) => l.trim()) || slug;
let platforms = args.only ? args.only.split(',') : account.platforms;
// 영상이 없으면 영상 플랫폼은 건너뜀, 이미지가 없으면 인스타 건너뜀
platforms = platforms.filter((p) => (p === 'instagram' ? images.length || video : video));

(async () => {
// --cliptag로 추천 해시태그를 직접 지정할 수 있다.
let clipCaption = null;
const { ask } = require('./lib/ai');
if (platforms.includes('naverclip')) {
  const tagFile = path.join(DATA, '클립 해시태그', '이번주_추천해시태그.txt');
  const weekly = fs.existsSync(tagFile) ? (fs.readFileSync(tagFile, 'utf8').match(/#[^\s#]+/g) || []) : [];
  const has = tags.filter((t) => weekly.includes(t));
  if (!has.length && !args.cliptag && weekly.length && account.maxHashtags !== 0) {
    try {
      const r = await ask('다음 캡션에 맞는 해시태그를 목록에서 하나 골라 {"tag":"#태그"}로 답하세요.\n' + caption + '\n' + weekly.join(' '),
        { json: true, task: '클립 해시태그 선택', validate: r => weekly.includes(r.tag) });
      args.cliptag = r.tag;
    } catch (e) { console.error(e.message); }
  }
  if (!has.length && args.cliptag) {
    if (weekly.length && !weekly.includes(args.cliptag)) { console.error(`${args.cliptag} 는 이번 주 추천 목록에 없어요.`); process.exit(1); }
    clipCaption = tags.length >= account.maxHashtags
      ? caption.replace(/#[^\s#]+(?![\s\S]*#)/, () => args.cliptag)
      : `${caption} ${args.cliptag}`;
  }
}

if (platforms.includes('naverclip') && !args.cat1) {
  try {
    const cats = JSON.parse(fs.readFileSync(path.join(DATA, '클립 카테고리.json'), 'utf8')); delete cats._note;
    const r = await ask(`네이버 클립 영상의 카테고리를 골라. 캡션:\n${(args.title || '') + '\n' + caption}\n\n1차 → 2차 목록(JSON): ${JSON.stringify(cats)}\nJSON 한 줄만: {"cat1":"...","cat2":"..."}`, { json: true, task: '클립 카테고리 선택', validate: r => cats[r.cat1]?.includes(r.cat2) });
    if (cats[r.cat1]?.includes(r.cat2)) { args.cat1 = r.cat1; args.cat2 = r.cat2; console.log(`클립 카테고리 (클로드 선택): ${r.cat1} > ${r.cat2}`); }
  } catch (e) { console.error('클로드 카테고리 선택 실패:', e.message); }
}

const manifest = {
  clipCaption,
  clip: { category1: args.cat1 || '', category2: args.cat2 || '', ...(args.reserve && { reserve: args.reserve }) },
  account: account.name, created: new Date().toISOString(),
  title: (args.title || firstLine).slice(0, 90),
  caption, images, video, platforms,
  bgm: bgm ? { file: bgm, source: 'Pixabay (Content ID 방패 없는 곡)' } : null,
  status: Object.fromEntries(platforms.map((p) => [p, 'ready'])),
};
fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`배포 묶음 완성: ${dir}`);
console.log(`플랫폼: ${platforms.join(', ') || '(없음)'} / 이미지 ${images.length}장 / 영상 ${video ? '있음' : '없음'}`);
fs.writeFileSync(path.join(dir, '직접올린링크.txt'),
  '# 블로그·클립 피드를 직접 올린 뒤, 그 주소를 아래에 한 줄씩 붙여 넣고 저장하세요.\n# 현황 페이지에 "게시됨"으로 바뀌어요.\n\n');
require('./lib/board').writeBoard();
})();
