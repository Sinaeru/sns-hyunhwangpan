// 설치 점검표: node 점검.js
// 설치가 끝나면 클로드가 돌려서, 안 된 것과 고치는 법을 수강생에게 알려 준다.
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const { spawnSync } = require('child_process');

const rows = [];
const ok = (name, note = '') => rows.push(['✅', name, note]);
const warn = (name, note) => rows.push(['⚠️', name, note]);
const bad = (name, note) => rows.push(['❌', name, note]);
const has = (cmd, args = ['--version']) => {
  const shell = /\.(cmd|bat)$/i.test(cmd); // npm으로 깐 claude.cmd 만 셸로 실행
  const r = spawnSync(shell ? '"' + cmd + '"' : cmd, args, { shell, windowsHide: true, encoding: 'utf8' });
  return r.status === 0 ? (r.stdout || r.stderr || '').trim().split('\n')[0] : null;
};
const mac = process.platform === 'darwin';

(async () => {
  // 1. Node.js
  const major = Number(process.versions.node.split('.')[0]);
  major >= 18 ? ok('Node.js', 'v' + process.versions.node) : bad('Node.js', 'v18 이상이 필요해요. 클로드에게 "Node.js 최신 LTS로 설치해 줘"');

  // 2. 프로그램 위치 (클라우드 동기화 폴더 밖?)
  const root = __dirname;
  /OneDrive|iCloud|Mobile Documents/i.test(root)
    ? bad('설치 위치', root + ' 는 클라우드에 올라가는 폴더예요. 크롬 로그인 정보가 올라가지 않게 다시 설치해야 해요.')
    : ok('설치 위치', root);

  // 3. npm install
  fs.existsSync(path.join(root, 'node_modules', 'playwright-core'))
    ? ok('필요한 부품(npm install)') : bad('필요한 부품(npm install)', '클로드에게 "npm install 해 줘"');

  // 4. 계정 파일
  let cfg;
  try {
    cfg = require('./lib/config');
    const names = cfg.accountNames();
    if (!names.length) throw Error('accounts 폴더에 계정 JSON이 없어요');
    for (const n of names) cfg.loadAccount(n);
    ok('계정 설정', names.join(', '));
    const empty = names.filter(n => !Object.values(cfg.loadAccount(n).profiles || {}).some(v => String(v).trim()));
    if (empty.length) warn('내 채널 주소', empty.join(', ') + ': 주소가 비어 있어요. 현황판 왼쪽 메뉴 ⚙️ 내 채널에서 넣으세요');
  } catch (e) { bad('계정 설정', e.message); }

  // 5. 데이터 폴더와 현황판 파일
  if (cfg) {
    const html = path.join(cfg.DATA, '배포현황.html');
    fs.existsSync(html) ? ok('현황판 파일', html) : bad('현황판 파일', '아직 없어요. 클로드에게 "node setup.js 다시 실행해 줘"');
    if (/OneDrive/i.test(cfg.DATA)) warn('데이터 폴더 위치', 'OneDrive 바탕화면에 있어요. 로그인 정보는 없어서 괜찮아요(용량만 차지).');
  }

  // 6. 현황판 서버
  const PORT = require('./lib/config').port;
  const alive = await new Promise(res => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/', timeout: 3000 }, r => { r.resume(); res(true); });
    req.on('error', () => res(false)); req.on('timeout', () => { req.destroy(); res(false); });
  });
  alive ? ok('현황판 서버', '127.0.0.1:' + PORT + ' 켜짐')
    : bad('현황판 서버', '꺼져 있어요. ' + (mac ? '"node setup.js 다시 실행해 줘"' : 'board_hidden.vbs 를 더블클릭하거나 "현황판 서버 켜 줘"'));

  // 7. PC 켤 때 자동 시작
  if (mac) {
    fs.existsSync(path.join(os.homedir(), 'Library', 'LaunchAgents', 'com.sns-hyunhwangpan.server.plist'))
      ? ok('자동 시작(로그인 시)') : bad('자동 시작(로그인 시)', '"node setup.js 다시 실행해 줘"');
  } else {
    const { WIN_STARTUP } = require('./setup');
    fs.existsSync(WIN_STARTUP) ? ok('자동 시작(로그인 시)', '시작프로그램에 등록됨')
      : bad('자동 시작(로그인 시)', '"node setup.js 다시 실행해 줘"');
  }

  // 8. 크롬
  const { CHROME } = require('./lib/browser');
  CHROME ? ok('크롬', CHROME) : bad('크롬', '크롬을 찾지 못했어요. google.com/chrome 에서 설치해 주세요.');

  // 9. 클로드코드 (주제 제안·전날 자동 제작)
  const { findClaude } = require('./lib/ai');
  const claude = findClaude();
  const cv = claude && (fs.existsSync(claude) || claude === 'claude') ? has(claude) : null;
  cv ? ok('클로드코드', cv) : bad('클로드코드', '찾지 못했어요. 주제 제안·전날 자동 제작이 안 돼요.');
  // 9-1. Claude Docs 연결: 자동 제작·지금 만들기로 만든 글이 클로드 앱에 문서로 보이려면 필요
  if (cv) {
    const shell = /\.(cmd|bat)$/i.test(claude);
    const r = spawnSync(shell ? '"' + claude + '"' : claude, ['mcp', 'list'], { shell, windowsHide: true, encoding: 'utf8', timeout: 90000 });
    const line = String((r.stdout || '') + (r.stderr || '')).split('\n').find(l => /Claude Docs/i.test(l)) || '';
    /Connected|✓|√/.test(line) ? ok('Claude Docs 연결 (클로드 앱에 글 보이기)')
      : bad('Claude Docs 연결 (클로드 앱에 글 보이기)', '클로드 앱 설정 → 커넥터에서 Claude Docs를 켜 주세요. 꺼져 있으면 만든 글이 클로드 앱에 안 보여요.');
  }

  // 10. 선택: Git, ffmpeg
  const git = has('git');
  git ? ok('Git (업데이트 받기)', git) : warn('Git (업데이트 받기)', '없어도 돌아가요. 나중에 업데이트 받을 때 필요해요.');
  const ff = has('ffmpeg', ['-version']);
  ff ? ok('ffmpeg (배경음악)', ff.split(' ').slice(0, 3).join(' ')) : warn('ffmpeg (배경음악)', '영상에 배경음악 넣을 때만 필요해요. "ffmpeg 설치해 줘"');

  // 11. 전날 자동 제작 예약
  try {
    const make = cfg.getMake();
    if (!make.on) warn('전날 자동 제작', '꺼져 있어요(기본값). 쓰려면 현황판 주간 계획표 [설정]에서 켜기');
    else if (mac) fs.existsSync(path.join(os.homedir(), 'Library', 'LaunchAgents', 'com.sns-hyunhwangpan.nextday.plist'))
      ? ok('전날 자동 제작', '매일 ' + make.time) : bad('전날 자동 제작', '켜져 있는데 예약이 없어요. "node setup.js 다시 실행해 줘"');
    else spawnSync('schtasks.exe', ['/Query', '/TN', '콘텐츠 전날 제작'], { windowsHide: true }).status === 0
      ? ok('전날 자동 제작', '매일 ' + make.time) : bad('전날 자동 제작', '켜져 있는데 예약이 없어요. "node setup.js 다시 실행해 줘"');
  } catch {}

  console.log('\n설치 점검표\n');
  for (const [mark, name, note] of rows) console.log(`${mark} ${name}${note ? ' — ' + note : ''}`);
  const fails = rows.filter(r => r[0] === '❌').length;
  console.log(fails ? `\n❌ ${fails}개를 고쳐야 해요. 이 화면을 클로드에게 그대로 보여 주세요.` : '\n모두 정상이에요. 현황판을 쓰셔도 됩니다. 🎉');
  process.exitCode = fails ? 1 : 0;
})();
