// 현황 페이지의 [올렸어요]/[끄기] 버튼과 링크 칸을 저장하는 작은 서버 (127.0.0.1만)
// board_hidden.vbs 가 1분마다 실행: 이미 켜져 있으면 현황만 다시 만들고 끝난다.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { DATA } = require('./lib/browser');
const board = require('./lib/board');
const { PORT } = board;
const { writeBoard } = board;
const { checkBlogs } = require('./lib/blogcheck');
const { checkClipFeeds } = require('./lib/clipcheck');
const { checkInstagram } = require('./lib/igcheck');
const scheduler = require('./lib/scheduler');
const autobundle = require('./lib/autobundle'); // [테스트 12-11] 예약 → 콘텐츠 묶음 자동
const { importCollabs, ignoreMail } = require('./lib/collabimport');
let importing = null;

const KEYS = ['블로그', '클립 피드', '클립 영상'];

const { savePlan } = require('./lib/plan');
const weekplan = require('./lib/weekplan');
let busy = null;
async function refresh() {
  if (busy) return busy; // 두 번 눌러도 한 번만
  busy = (async () => { const blog = await checkBlogs();
    const clip = await checkClipFeeds().catch(() => -1); // 크롬을 못 띄우면 -1
    const ig = await checkInstagram().catch(() => -1);
    return { blog, clip, ig, at: new Date().toISOString() }; })();
  try { return await busy; } finally { busy = null; }
}
const server = http.createServer((req, res) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Allow-Headers': '*' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  if (req.method === 'GET' && req.url === '/') {
    // 주소창에 서버 주소를 직접 친 경우: 현황판 파일 위치를 안내 (사진이 보이려면 파일로 열어야 함)
    const file = path.join(DATA, '배포현황.html');
    const url = 'file:///' + file.replace(/\\/g, '/').replace(/^\/+/, '');
    const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(`<!DOCTYPE html><meta charset="utf-8"><title>현황판 서버</title><body style="font-family:sans-serif;padding:40px;line-height:1.7">
<h2>현황판 서버는 켜져 있어요 ✅</h2><p>현황판은 이 주소가 아니라 아래 <b>파일</b>로 열어요.</p>
<p><code style="background:#f2f2f2;padding:6px 10px;display:inline-block">${esc(file)}</code></p>
<p>위 경로를 복사해 브라우저 주소창에 붙여 넣거나, 폴더에서 배포현황.html을 더블클릭하세요.<br>(주소: ${esc(url)})</p></body>`);
  }
  if (req.method === 'POST' && req.url.startsWith('/bundle-video?')) { // 영상 파일 받기 (본문 = 파일)
    if (req.headers.origin && req.headers.origin !== 'null') { res.writeHead(400, cors); return res.end('현황판 파일에서 올려 주세요.'); }
    const name = new URL(req.url, 'http://x').searchParams.get('name');
    require('./lib/videobundle').receive(req, name)
      .then(file => { res.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ file })); })
      .catch(e => { res.writeHead(400, cors); res.end(String(e.message)); });
    return;
  }
  if (req.method === 'POST' && req.url.startsWith('/plan-media?')) { // [콘텐츠 만들기] 사진·영상 받기 (본문 = 파일)
    if (req.headers.origin && req.headers.origin !== 'null') { res.writeHead(400, cors); return res.end('현황판 파일에서 올려 주세요.'); }
    const q = new URL(req.url, 'http://x').searchParams;
    require('./lib/planmedia').receive(req, q.get('id'), q.get('name'), q.get('i'))
      .then(file => { res.writeHead(200, cors); res.end(file); })
      .catch(e => { res.writeHead(400, cors); res.end(String(e.message)); });
    return;
  }
  if (req.method !== 'POST' || !['/mark', '/plan', '/weekplan', '/refresh', '/import', '/sites', '/make', '/mailignore', '/channels', '/account', '/make-now', '/plan-bundle', '/version', '/update', '/topics', '/bundle', '/works'].includes(req.url)) { res.writeHead(404, cors); return res.end(); }
  let body = '';
  const limit = req.url === '/weekplan' ? 500000 : 20000;
  req.setEncoding('utf8');
  req.on('data', (c) => { body += c; if (body.length > limit) req.destroy(); });
  req.on('end', () => {
    if (req.url === '/weekplan') {
      const reply = (data) => {
        res.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(data));
      };
      try {
        const { action, week, force, items } = JSON.parse(body);
        if (action === 'draft') {
          const job = weekplan.makeDraft(week, { force: force === true, onChange: writeBoard });
          job.catch(e => console.error('주간 초안', e.message));
          return reply({ ok: true, started: true });
        }
        if (action === 'save') weekplan.saveItems(week, items);
        else if (action === 'approve') weekplan.approve(week);
        else if (action === 'unapprove') weekplan.unapprove(week);
        else throw new Error('action');
        writeBoard();
        reply({ ok: true });
      } catch (e) { res.writeHead(400, cors); res.end(e.message); }
      return;
    }
    if (req.url === '/bundle') {
      if (req.headers.origin && req.headers.origin !== 'null') { res.writeHead(400, cors); return res.end('현황판 파일에서 만들어 주세요.'); }
      let input; try { input = JSON.parse(body); } catch { res.writeHead(400, cors); return res.end('bad'); }
      Promise.resolve().then(() => require('./lib/videobundle').make(input))
        .then(name => { writeBoard(); res.writeHead(200, cors); res.end(name); })
        .catch(e => { res.writeHead(400, cors); res.end(String(e.message)); });
      return;
    }
    if (req.url === '/works') { // 클로드코드가 보낸 클로드 앱 작업물 → 작업물목록.json
      if (req.headers.origin && req.headers.origin !== 'null') { res.writeHead(400, cors); return res.end('bad origin'); }
      try {
        const r = require('./lib/workimport').addWorks(JSON.parse(body).items);
        writeBoard(); res.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(r));
      } catch (e) { res.writeHead(400, cors); res.end(String(e.message)); }
      return;
    }
    if (req.url === '/topics') {
      try {
        if (req.headers.origin && req.headers.origin !== 'null') throw Error('현황판 파일에서 설정하세요.');
        const names = require('./lib/config').saveTopics(JSON.parse(body));
        require('./setup').ensureRecipes(names);
        res.writeHead(200, cors); res.end('ok');
        server.close(); require('./lib/update').restartServer(); // 새 카테고리는 서버를 다시 켜야 반영
      } catch (e) { res.writeHead(400, cors); res.end(e.message); }
      return;
    }
    if (req.url === '/version') {
      require('./lib/update').status().then(v => { res.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(v)); });
      return;
    }
    if (req.url === '/update') {
      if (req.headers.origin && req.headers.origin !== 'null') { res.writeHead(400, cors); return res.end('현황판 파일에서 눌러 주세요.'); }
      const up = require('./lib/update');
      up.runUpdate().then(v => { res.writeHead(200, cors); res.end('ok ' + v); server.close(); up.restartServer(); })
        .catch(e => { res.writeHead(500, cors); res.end(String(e.message)); });
      return;
    }
    if (req.url === '/plan-bundle') { // [콘텐츠 만들기] 넣은 사진·영상 + 캡션 → 콘텐츠 묶음 → 계획에 연결
      if (req.headers.origin && req.headers.origin !== 'null') { res.writeHead(400, cors); return res.end('현황판 파일에서 만들어 주세요.'); }
      Promise.resolve().then(() => require('./lib/planmedia').make(JSON.parse(body)))
        .then(name => { writeBoard(); res.writeHead(200, cors); res.end(name); })
        .catch(e => { res.writeHead(400, cors); res.end(String(e.message)); });
      return;
    }
    if (req.url === '/make-now') {
      try {
        if (req.headers.origin && req.headers.origin !== 'null') throw Error('현황판 파일에서 눌러 주세요.');
        require('./lib/makenow').start(String(JSON.parse(body).id || ''), writeBoard);
        writeBoard();
        res.writeHead(200, cors); res.end('ok');
      } catch (e) { res.writeHead(400, cors); res.end(e.message); }
      return;
    }
    if (req.url === '/account') {
      try {
        if (req.headers.origin && req.headers.origin !== 'null') throw Error('현황판 파일에서 설정하세요.');
        const { action, from, name } = JSON.parse(body);
        const cfg = require('./lib/config');
        const done = action === 'rename' ? cfg.renameAccount(from, name) : action === 'add' ? cfg.addAccount(name) : null;
        if (!done) throw Error('알 수 없는 요청이에요.');
        writeBoard();
        res.writeHead(200, cors); res.end(done);
        server.close(); require('./lib/update').restartServer(); // 계정 목록은 서버를 다시 켜야 반영
      } catch (e) { res.writeHead(400, cors); res.end(e.message); }
      return;
    }
    if (req.url === '/channels') {
      try {
        if (req.headers.origin && req.headers.origin !== 'null') throw Error('현황판 파일에서 설정하세요.');
        const { name, profiles } = JSON.parse(body);
        require('./lib/config').saveProfiles(name, profiles);
        writeBoard();
        res.writeHead(200, cors); res.end('ok');
      } catch (e) { res.writeHead(400, cors); res.end(e.message); }
      return;
    }
    if (req.url === '/sites' || req.url === '/make') {
      try {
        if (req.headers.origin && req.headers.origin !== 'null') throw Error('현황판 파일에서 설정하세요.');
        if (req.url === '/make') require('./setup').saveMake(JSON.parse(body));
        else require('./lib/config').saveCollab(JSON.parse(body));
        writeBoard();
        res.writeHead(200, cors); res.end('ok');
      } catch (e) { res.writeHead(400, cors); res.end(e.message); }
      return;
    }
    if (req.url === '/import') {
      importing = importing || importCollabs().finally(() => { importing = null; });
      importing.then((r) => { writeBoard(); res.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(r)); })
        .catch((e) => { res.writeHead(500, cors); res.end(String(e.message)); });
      return;
    }
    if (req.url === '/mailignore') {
      try { ignoreMail(JSON.parse(body).key); writeBoard(); res.writeHead(200, cors); res.end('ok'); }
      catch { res.writeHead(400, cors); res.end('bad'); }
      return;
    }
    if (req.url === '/refresh') {
      refresh().then((r) => { writeBoard(); res.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(r)); })
        .catch((e) => { res.writeHead(500, cors); res.end(String(e.message)); });
      return;
    }
    if (req.url === '/plan') {
      try {
        const request = JSON.parse(body);
        savePlan(request);
        writeBoard();
        res.writeHead(200, cors); res.end('ok');
        if (request.action !== 'nextDay') autobundle.check(writeBoard).catch(() => {});
      }
      catch { res.writeHead(400, cors); res.end('bad'); }
      return;
    }
    try {
      const { bundle, key, on, url } = JSON.parse(body);
      const dir = path.join(DATA, '배포', path.basename(String(bundle)));
      if (!KEYS.includes(key) || !fs.existsSync(path.join(dir, 'manifest.json'))) throw new Error('bad');
      const file = path.join(dir, 'manifest.json');
      const m = JSON.parse(fs.readFileSync(file, 'utf8'));
      m.manual = m.manual || {};
      const st = m.manual[key] = m.manual[key] || {};
      if (typeof on === 'boolean') st.on = on;
      if (typeof url === 'string') { st.url = /^https?:\/\//.test(url) ? url : ''; st.on = !!st.url || (st.on ?? false); }
      st.at = new Date().toISOString();
      fs.writeFileSync(file, JSON.stringify(m, null, 2));
      writeBoard();
      res.writeHead(200, cors); res.end('ok');
    } catch { res.writeHead(400, cors); res.end('bad'); }
  });
});
server.on('error', () => { writeBoard(); process.exit(0); }); // 이미 켜져 있음
server.listen(PORT, '127.0.0.1', () => {
  try { weekplan.startup(); } catch (e) { console.error('주간 계획표', e.message); }
  // 업데이트로 받은 분도 바탕화면 'SNS 현황판' 아이콘이 생기게 (한 번만)
  const mark = path.join(__dirname, '.desktop-icon');
  if (process.platform === 'win32' && !fs.existsSync(mark)) { try { require('./setup').winShortcut(); fs.writeFileSync(mark, new Date().toISOString()); } catch (e) { console.error('아이콘', e.message); } }
  writeBoard();
});
setInterval(() => {
  weekplan.tick(new Date(), writeBoard).catch(e => console.error('주간 초안', e.message));
  writeBoard();
}, 60000);
// 클립 추천 해시태그 캡처가 새로 들어오면 클로드가 옮겨 적음 (1분마다 확인)
const { updateClipTags } = require('./lib/cliptags');
setInterval(() => updateClipTags().catch(e => { console.error(e.message); writeBoard(); }), 60000);
// 예약 자동배포: 30초마다 시간이 된 '예약' 기획을 찾아 배포
setInterval(() => scheduler.tick(writeBoard).catch(() => {}), 30000);
// [테스트] 원본이 나중에 들어와도 1분 안에 묶음을 만든다
setInterval(() => autobundle.check(writeBoard).catch(() => {}), 60000);
// 블로그·클립 피드 확인은 현황 페이지의 [배포 새로고침] 버튼을 누를 때만 (POST /refresh)
