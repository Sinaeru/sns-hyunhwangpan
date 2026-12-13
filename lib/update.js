// 현황판 [업데이트] 버튼: 깃허브의 VERSION과 비교하고, 새 버전을 받아 서버를 다시 켠다.
// 채널 주소(accounts)·설정(config.json)·크롬 로그인(profiles)·제작법·autopost.json·데이터 폴더는 건드리지 않는다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { spawn, spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const REPO = 'Sinaeru/sns-hyunhwangpan';
const KEEP = new Set(['accounts', 'config.json', 'profiles', '제작법', 'autopost.json', 'node_modules', '.git']);
const win = process.platform === 'win32';

const localVersion = () => { try { return fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim(); } catch { return ''; } };

function get(url, file) {
  return new Promise((ok, fail) => {
    https.get(url, { headers: { 'User-Agent': 'sns-hyunhwangpan' }, timeout: 30000 }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); return get(res.headers.location, file).then(ok, fail); }
      if (res.statusCode !== 200) { res.resume(); return fail(Error('깃허브 응답 ' + res.statusCode)); }
      if (file) { const out = fs.createWriteStream(file); res.pipe(out); out.on('finish', () => out.close(() => ok())); out.on('error', fail); }
      else { let s = ''; res.setEncoding('utf8'); res.on('data', d => { s += d; }); res.on('end', () => ok(s)); }
    }).on('error', fail).on('timeout', function () { this.destroy(Error('시간 초과')); });
  });
}

let cache = { at: 0, latest: '' };
async function latestVersion() {
  if (Date.now() - cache.at < 5 * 60000) return cache.latest; // 5분에 한 번만 확인 (12-14: 30분이면 새 버전 띠가 늦게 떠서 줄임)
  try { cache = { at: Date.now(), latest: (await get(`https://raw.githubusercontent.com/${REPO}/main/VERSION?t=${Date.now()}`)).trim() }; }
  catch { cache = { at: Date.now() - 4 * 60000, latest: cache.latest }; } // 실패하면 1분 뒤 다시
  return cache.latest;
}
async function status() {
  const local = localVersion(), latest = await latestVersion();
  return { local, latest, update: !!latest && latest !== local };
}

function copyOver(src, dst, top = true) {
  for (const name of fs.readdirSync(src)) {
    if (top && KEEP.has(name) && fs.existsSync(path.join(dst, name))) continue;
    const s = path.join(src, name), d = path.join(dst, name);
    if (fs.statSync(s).isDirectory()) { fs.mkdirSync(d, { recursive: true }); copyOver(s, d, false); }
    else fs.copyFileSync(s, d);
  }
}

async function runUpdate() {
  const pkg = () => { try { return fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'); } catch { return ''; } };
  const before = pkg();
  const git = fs.existsSync(path.join(ROOT, '.git')) && spawnSync('git', ['--version'], { windowsHide: true }).status === 0;
  if (git) {
    const g = (...a) => spawnSync('git', a, { cwd: ROOT, windowsHide: true, encoding: 'utf8' });
    let r = g('pull', '--ff-only');
    if (r.status !== 0) {
      // 수강생(또는 수강생의 클로드)이 고친 프로그램 파일과 부딪힘: 백업 폴더에 보관하고 원래대로 돌린 뒤 다시 받는다
      const changed = (g('-c', 'core.quotepath=false', 'status', '--porcelain', '--untracked-files=no').stdout || '').split('\n')
        .map(l => l.slice(3).trim().replace(/^"|"$/g, '')).filter(Boolean)
        .filter(f => !KEEP.has(f.split('/')[0]));
      if (changed.length) {
        const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
        const backup = path.join(ROOT, '백업', '업데이트전_' + stamp);
        for (const f of changed) {
          const src = path.join(ROOT, f);
          if (!fs.existsSync(src)) continue;
          fs.mkdirSync(path.dirname(path.join(backup, f)), { recursive: true });
          fs.copyFileSync(src, path.join(backup, f));
        }
        g('checkout', '--', ...changed);
        r = g('pull', '--ff-only');
      }
    }
    if (r.status !== 0) throw Error('업데이트 실패: ' + (r.stderr || r.stdout || '').trim().slice(-300) + ' — 클로드에게 "최신 버전으로 업데이트해 줘"라고 하세요.');
  } else {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sns-update-'));
    const zip = path.join(tmp, 'main.zip');
    await get(`https://codeload.github.com/${REPO}/zip/refs/heads/main`, zip);
    const out = path.join(tmp, 'x');
    const r = win
      ? spawnSync('powershell.exe', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${out.replace(/'/g, "''")}' -Force`], { windowsHide: true, encoding: 'utf8' })
      : spawnSync('ditto', ['-x', '-k', zip, out], { encoding: 'utf8' });
    if (r.status !== 0) throw Error('압축 풀기 실패: ' + (r.stderr || '').trim());
    const top = fs.readdirSync(out).find(n => fs.statSync(path.join(out, n)).isDirectory());
    if (!top || !fs.existsSync(path.join(out, top, 'board_server.js'))) throw Error('받은 파일이 이상해요. 다시 눌러 주세요.');
    copyOver(path.join(out, top), ROOT);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  if (pkg() !== before) {
    const r = spawnSync(win ? 'npm.cmd' : 'npm', ['install'], { cwd: ROOT, shell: win, windowsHide: true, encoding: 'utf8' });
    if (r.status !== 0) throw Error('npm install 실패: ' + (r.stderr || '').trim().slice(-300));
  }
  cache = { at: 0, latest: '' };
  return localVersion();
}

// 이 서버를 끄고 1.5초 뒤 새 코드로 다시 켠다 (윈도우·맥 공통)
function restartServer() {
  const code = `setTimeout(()=>{require('child_process').spawn(process.execPath,['board_server.js'],{cwd:${JSON.stringify(ROOT)},detached:true,stdio:'ignore',windowsHide:true}).unref()},1500)`;
  spawn(process.execPath, ['-e', code], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  setTimeout(() => process.exit(0), 300);
}

module.exports = { status, runUpdate, restartServer, localVersion };
