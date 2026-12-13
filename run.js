// 배포: 각 플랫폼 업로드 화면을 '게시 직전'까지 채워 둔다.
// --post 를 붙이면 autopost.json 에서 true 인 플랫폼은 [게시]까지 누른다 (예약 자동배포가 이렇게 부름).
// 사용법: node run.js <outbox 폴더> [--post]
const fs = require('fs');
const path = require('path');
const { loadAccount, openBrowser, pause } = require('./lib/browser');

const POST = process.argv.includes('--post');
let AUTO = {}; try { AUTO = JSON.parse(fs.readFileSync(path.join(__dirname, 'autopost.json'), 'utf8')); } catch {}

(async () => {
  const dir = path.resolve(process.argv[2]);
  const mf = path.join(dir, 'manifest.json');
  const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
  const { ctx } = await openBrowser(loadAccount(m.account));

  for (const p of m.platforms) {
    // 이미 게시됐거나 준비된 곳은 다시 하지 않는다 (클립은 영상만 넣어도 임시저장이 생기므로)
    if (['posted', 'prepared'].includes(m.status[p])) { console.log(`- ${p}: ${m.status[p]}, 건너뜀`); continue; }
    const pub = require(`./publishers/${p}`);
    try {
      const page = await pub(ctx, dir, m);
      await page.bringToFront();
      await page.screenshot({ path: path.join(dir, `prepared_${p}.png`) }).catch(() => {});
      m.status[p] = 'prepared';
      console.log(`✔ ${p}: 게시 직전까지 준비했어요`);
      if (POST && AUTO[p] && pub.post) {
        fs.writeFileSync(mf, JSON.stringify(m, null, 2));
        await pause(1500, 3000);
        await pub.post(page);
        await page.screenshot({ path: path.join(dir, `posted_${p}.png`) }).catch(() => {});
        m.status[p] = 'posted';
        console.log(`✔ ${p}: 게시했어요`);
      } else if (POST) console.log(`- ${p}: 자동 게시 아직 꺼져 있음 (autopost.json) → [게시]는 직접`);
    } catch (e) {
      if (m.status[p] !== 'prepared') m.status[p] = 'error';
      m.errors = { ...(m.errors || {}), [p]: e.message.split('\n')[0] };
      console.log(`✘ ${p}: ${e.message.split('\n')[0]}`);
      const pages = ctx.pages();
      await pages[pages.length - 1].screenshot({ path: path.join(dir, `error_${p}.png`) }).catch(() => {});
    }
    fs.writeFileSync(mf, JSON.stringify(m, null, 2));
    await pause(2000, 4000);
  }
  if (!POST) {
    console.log('\n크롬 각 탭에서 내용을 확인하고 [공유/게시]를 눌러 주세요.');
    console.log(`다 올린 뒤: node check.js "${dir}"`);
  }
  require('./lib/board').writeBoard();
  process.exit(0);
})();
