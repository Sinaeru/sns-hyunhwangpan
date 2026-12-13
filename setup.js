const fs = require('fs');
const path = require('path');
const config = path.join(__dirname, 'config.json');
const { spawnSync } = require('child_process');

// ---- 맥: 작업 스케줄러 대신 launchd (~/Library/LaunchAgents) ----
const os = require('os');
const AGENTS = path.join(os.homedir(), 'Library', 'LaunchAgents');
const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function macAgent(label, args, extra, on) {
  const file = path.join(AGENTS, label + '.plist');
  const domain = 'gui/' + process.getuid();
  spawnSync('launchctl', ['bootout', domain, file]); // 있으면 내림, 없으면 무시
  if (!on) { fs.rmSync(file, { force: true }); return; }
  const PATH = [path.dirname(process.execPath), path.join(os.homedir(), '.local', 'bin'),
    '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':');
  fs.mkdirSync(AGENTS, { recursive: true });
  fs.writeFileSync(file, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array>${args.map(a => `<string>${xml(a)}</string>`).join('')}</array>
<key>WorkingDirectory</key><string>${xml(__dirname)}</string>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(PATH)}</string></dict>
${extra}
</dict></plist>
`);
  const r = spawnSync('launchctl', ['bootstrap', domain, file]);
  if (r.error) throw r.error;
  if (r.status !== 0) throw Error('launchctl 등록 실패: ' + String(r.stderr || '').trim());
}
// 맥에서 로그인할 때 현황판 서버 자동 시작 (윈도우는 board_hidden.vbs + 작업 스케줄러)
function macServer() {
  macAgent('com.sns-hyunhwangpan.server', [process.execPath, path.join(__dirname, 'board_server.js')],
    '<key>RunAtLoad</key><true/><key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>', true);
}

// 윈도우: 로그인할 때 현황판 서버 자동 시작 — 시작프로그램 폴더 방식(관리자 권한 필요 없음)
const WIN_STARTUP = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'SNS 현황판 서버' + (require('./lib/config').instance ? ' (' + require('./lib/config').instance + ')' : '') + '.vbs');
function winServer() {
  const target = path.join(__dirname, 'board_hidden.vbs');
  // VBS는 한글 경로 때문에 UTF-16(BOM)으로 저장해야 한다
  const body = 'CreateObject("WScript.Shell").Run "wscript.exe ""' + target + '""", 0, False\r\n';
  fs.writeFileSync(WIN_STARTUP, '﻿' + body, 'utf16le');
  spawnSync('wscript.exe', [target], { windowsHide: true }); // 지금 바로 켜기 (이미 켜져 있으면 그대로)
  winShortcut();
}
// 윈도우: 바탕화면 'SNS 현황판' 아이콘 (누르면 서버 켜기 + 현황판 열기). 바탕화면이 OneDrive여도 실제 바탕화면에 만든다.
function winShortcut() {
  const vbs = path.join(__dirname, 'open_board.vbs');
  const ps = `$d=[Environment]::GetFolderPath('Desktop'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d $env:SNS_LNK));` +
    `$s.TargetPath=Join-Path $env:WINDIR 'System32\\wscript.exe'; $s.Arguments='"' + $env:SNS_VBS + '"'; $s.WorkingDirectory=$env:SNS_DIR;` +
    `$s.IconLocation=$env:SNS_ICON; $s.Description='SNS 현황판 열기'; $s.Save(); $d`;
  const { CHROME } = require('./lib/browser');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true, encoding: 'utf8',
    env: { ...process.env, SNS_LNK: 'SNS 현황판' + (require('./lib/config').instance ? ' (' + require('./lib/config').instance + ')' : '') + '.lnk', SNS_VBS: vbs, SNS_DIR: __dirname, SNS_ICON: CHROME && fs.existsSync(CHROME) ? CHROME + ',0' : 'shell32.dll,13' } });
  if (r.status !== 0) console.error('바탕화면 아이콘을 만들지 못했어요:', String(r.stderr || '').trim());
}

function schedule({ on, time }) {
  if (process.platform === 'darwin') {
    const [h, m] = time.split(':').map(Number);
    return macAgent('com.sns-hyunhwangpan.nextday', [process.execPath, path.join(__dirname, '예약작업', 'next_day.js')],
      `<key>StartCalendarInterval</key><dict><key>Hour</key><integer>${h}</integer><key>Minute</key><integer>${m}</integer></dict>`, on);
  }
  const inst = require('./lib/config').instance;
  const name = '콘텐츠 전날 제작' + (inst ? ' (' + inst + ')' : ''); // 테스트 설치가 진짜 예약 작업을 덮어쓰지 않게
  const run = (...args) => spawnSync('schtasks.exe', args, { windowsHide: true });
  const command = '"' + process.execPath + '" "' + path.join(__dirname, '예약작업', 'next_day.js') + '"';
  if (!on) {
    const check = run('/Query', '/TN', name);
    if (check.error) throw check.error;
    if (check.status !== 0) return;
  }
  const result = on
    ? run('/Create', '/TN', name, '/SC', 'DAILY', '/ST', time, '/TR', command, '/F')
    : run('/Delete', '/TN', name, '/F');
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error('Windows 작업 스케줄러 권한과 실행 경로를 확인하세요.');
}

function saveMake(input) {
  const make = require('./lib/config').validateMake(input);
  const original = fs.readFileSync(config, 'utf8');
  const current = JSON.parse(original.replace(/^\uFEFF/, ''));
  const write = content => {
    fs.writeFileSync(config + '.tmp', content);
    fs.renameSync(config + '.tmp', config);
  };
  write(JSON.stringify({ ...current, make }, null, 2) + '\n');
  try { schedule(make); }
  catch (e) { write(original); throw e; }
}
function ensureRecipes(categories) {
const recipes = path.join(__dirname, '제작법');
fs.mkdirSync(recipes, { recursive: true });
  for (const cat of categories) {
  if (!cat || /[\\/:*?"<>|]/.test(cat)) throw Error('제작법 파일명 확인: ' + cat);
  const file = path.join(recipes, cat + '.md');
  if (!fs.existsSync(file)) fs.writeFileSync(file, `## 만들 것 (예: 블로그 글 + 인스타 캐러셀 6장)

## 글 쓰는 방식

## 이미지 방식
카드형 캐러셀: 1080x1350, 배경색·글꼴·레이아웃을 여기에 적어 두면 매번 같은 디자인으로 만듦

## 모음집 페이지 (클로드 앱 링크, 없으면 비워 두기)
`, { flag: 'wx' });
}
}
module.exports = { schedule, saveMake, WIN_STARTUP, ensureRecipes, winShortcut };
if (require.main !== module) return;
if (!fs.existsSync(config)) {
  fs.copyFileSync(path.join(__dirname, 'config.example.json'), config, fs.constants.COPYFILE_EXCL);
}
const { DATA, categories, getMake } = require('./lib/config');
ensureRecipes(categories);
for (const name of ['배포', '원본', '음원', '클립 해시태그', '주고받기']) {
  fs.mkdirSync(path.join(DATA, name), { recursive: true });
}
const initial = {
  콘텐츠계획: [],
  작업물목록: {},
  작업물완료: { ids: [] },
  주간계획표: { weeks: {} },
  주간계획설정: {},
  협업메일후보: { ignored: [], mails: [] },
  '클립 카테고리': {},
};
for (const [name, value] of Object.entries(initial)) {
  const file = path.join(DATA, name + '.json');
  if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(value, null, 2), { flag: 'wx' });
}
require('./lib/board').writeBoard();
schedule(getMake());
if (process.platform === 'darwin') macServer();
if (process.platform === 'win32') winServer();
console.log(path.join(DATA, '배포현황.html'));
