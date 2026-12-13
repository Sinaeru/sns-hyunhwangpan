// 인스타 올림 확인: 자동배포 크롬(로그인된 계정)으로 프로필 최근 게시물을 열어 캡션·날짜·종류(/reel/=릴스, /p/=피드)를 읽고
// 기획의 '인스타 피드' / '인스타 릴스'와 맞춘다. 릴스여야 하는데 피드로 올렸으면(반대도) 경고. [배포 새로고침]에서만 실행.
const fs = require('fs');
const path = require('path');
const { DATA, loadAccount, openBrowser } = require('./browser');
const { sinceDate, planHit, isPosted, markPosted } = require('./blogcheck');

const PLAN_FILE = path.join(DATA, '콘텐츠계획.json');
const KIND = { '인스타 피드': 'p', '인스타 릴스': 'reel' };
const { profileIds } = require('./config');

async function readIg(acc, id, max = 15) {
  const { ctx } = await openBrowser(loadAccount(acc));
  const page = await ctx.newPage();
  try {
    await page.goto(`https://www.instagram.com/${id}/`); await page.waitForTimeout(5000);
    const grab = async () => page.$$eval('a', (as) => as.map((a) => a.href.split('?')[0]).filter((h) => /\/(p|reel)\/[\w-]+\/?$/.test(h)));
    const grid = (await grab()).slice(0, max);
    // 피드에 안 뜨는 릴스(릴스 탭에만 올림)도 있어서 릴스 탭도 읽음
    await page.goto(`https://www.instagram.com/${id}/reels/`); await page.waitForTimeout(4000);
    const reels = (await grab()).filter((h) => /\/reel\//.test(h)).slice(0, 9);
    const norm = (h) => h.replace(/^https:\/\/www\.instagram\.com\/[^/]+\//, 'https://www.instagram.com/'); // 같은 글이 /id/reel/x 와 /reel/x 로 섞여 나옴
    const seen = new Set(), links = [];
    for (const h of [...grid, ...reels]) { const k = norm(h).replace(/\/(p|reel)\//, '/'); if (!seen.has(k)) { seen.add(k); links.push(h); } }
    const posts = [];
    for (const url of links) {
      await page.goto(url); await page.waitForTimeout(2500);
      const og = await page.$eval('meta[property="og:description"]', (m) => m.content).catch(() => '');
      const d = og.match(/-\s*([A-Z][a-z]+ \d{1,2}, \d{4}):/);
      posts.push({ url, kind: /\/reel\//.test(url) ? 'reel' : 'p', text: og.replace(/^[\s\S]*?:\s*"?/, ''), at: d ? new Date(d[1] + ' 12:00 +0900') : null });
    }
    return posts;
  } finally { await page.close().catch(() => {}); }
}

async function checkInstagram() {
  let plans = []; try { plans = JSON.parse(fs.readFileSync(PLAN_FILE, 'utf8')); } catch {}
  let changed = 0, dirty = false;
  for (const acc of [...new Set(plans.map((p) => p.account))]) {
    const want = plans.filter((p) => p.account === acc && Object.keys(KIND).some((n) => p.platforms?.includes(n) && !isPosted(p, n)));
    if (!want.length) continue; // 찾을 게 없으면 안 염
    const posts = [];
    for (const id of profileIds(acc, 'instagram')) {
      posts.push(...await readIg(acc, id).catch(e => { console.warn(id, e.message); return []; }));
    }
    for (const p of want) {
      const from = sinceDate(p);
      const mine = posts.filter((x) => x.at && x.at >= from && planHit(p, x.text));
      for (const n of Object.keys(KIND)) {
        if (!p.platforms.includes(n) || isPosted(p, n)) continue;
        const ok = mine.find((x) => x.kind === KIND[n]);
        if (ok) { markPosted(p, n, ok.url, { text: ok.text.slice(0, 80) }); changed++; dirty = true; continue; }
        const wrong = mine.find((x) => x.kind !== KIND[n]);
        const msg = wrong ? `${n}여야 하는데 ${wrong.kind === 'reel' ? '릴스' : '피드'}로 올라간 것 같아요` : null;
        if (msg && p.warn?.[n] !== msg) { p.warn = { ...(p.warn || {}), [n]: msg }; dirty = true; }
      }
    }
  }
  if (dirty && !process.env.IGDRY) fs.writeFileSync(PLAN_FILE, JSON.stringify(plans, null, 2));
  return changed;
}
module.exports = { checkInstagram, readIg };
if (require.main === module) checkInstagram().then((n) => { console.log(`인스타 체크: ${n}건 새로 확인`); process.exit(0); });
