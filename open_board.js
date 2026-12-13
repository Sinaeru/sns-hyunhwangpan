// 바탕화면 'SNS 현황판' 아이콘이 실행: 서버가 꺼져 있으면 켜고 → 현황판 화면을 새로 만들고 → 크롬으로 연다
// (12-14 수강생: 아이콘·파일 더블클릭으로 안 열리고 매번 클로드에게 켜 달라고 했음)
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { DATA, CHROME } = require('./lib/browser');
const { PORT } = require('./lib/board');

const alive = () => new Promise((ok) => {
  const req = http.get({ host: '127.0.0.1', port: PORT, path: '/', timeout: 1500 }, (r) => { r.resume(); ok(true); });
  req.on('error', () => ok(false)); req.on('timeout', () => { req.destroy(); ok(false); });
});

(async () => {
  if (!(await alive())) {
    const child = spawn(process.execPath, [path.join(__dirname, 'board_server.js')],
      { cwd: __dirname, detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    for (let i = 0; i < 20 && !(await alive()); i++) await new Promise((r) => setTimeout(r, 500));
  }
  require('./lib/board').writeBoard();
  const file = path.join(DATA, '배포현황.html');
  if (!fs.existsSync(file)) throw Error('현황판 파일이 없어요: ' + file);
  const url = 'file:///' + file.replace(/\\/g, '/').replace(/^\/+/, '');
  if (CHROME && fs.existsSync(CHROME)) spawn(CHROME, [url], { detached: true, stdio: 'ignore' }).unref();
  else if (process.platform === 'win32') spawn('cmd.exe', ['/c', 'start', '""', file], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  else spawn('open', [file], { detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => process.exit(0), 500);
})().catch((e) => {
  fs.writeFileSync(path.join(__dirname, '현황판열기_오류.txt'), new Date().toLocaleString('ko-KR') + '\n' + e.stack);
  process.exit(1);
});
