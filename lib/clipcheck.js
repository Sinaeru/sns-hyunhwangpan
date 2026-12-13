// 클립 피드 체크: 공개 프로필 clip.naver.com/@<id>?tab=all 에서 최근 글 텍스트를 읽어
// 기획(키워드 2/3)·배포 묶음(캡션 첫 줄 그대로)과 맞춰 본다. [배포 새로고침] 버튼에서만 실행.
const fs = require('fs');
const path = require('path');
const { DATA, loadAccount, openBrowser } = require('./browser');
const { keywords, matches, sinceDate, planHit, isPosted, markPosted } = require('./blogcheck');

const PLAN_FILE = path.join(DATA, '콘텐츠계획.json');
const TIME = /^(\d+분 전|\d+시간 전|어제|\d+일 전|\d+주 전|\d+개월 전|\d{4}\.\s?\d{1,2}\.\s?\d{1,2}\.?|\d{1,2}\.\s?\d{1,2}\.?)$/;
const norm = (s) => String(s || '').replace(/[\s​]+/g, '').toLowerCase();

function daysAgo(t) {
  if (/분 전|시간 전/.test(t)) return 0;
  if (t === '어제') return 1;
  let m = t.match(/^(\d+)일 전/); if (m) return +m[1];
  m = t.match(/^(\d+)주 전/); if (m) return +m[1] * 7;
  m = t.match(/^(\d+)개월 전/); if (m) return +m[1] * 30;
  m = t.match(/^(?:(\d{4})\.\s?)?(\d{1,2})\.\s?(\d{1,2})/);
  if (m) { const d = new Date(+(m[1] || new Date().getFullYear()), m[2] - 1, +m[3]); return Math.floor((Date.now() - d) / 86400000); }
  return 999;
}

// filter: '전체' | '동영상' | '게시물' (프로필의 필터 버튼을 눌러 영상·피드를 나눠 읽음)
async function readPosts(clipId, filter = '전체', acc) {
  const { ctx } = await openBrowser(loadAccount(acc));
  const page = await ctx.newPage();
  const url = `https://clip.naver.com/@${clipId}?tab=all&filter=all`;
  try {
    await page.goto(url); await page.waitForTimeout(5000);
    // 필터가 없으면 전체 목록을 읽는다.
    if (filter !== '전체') { await page.getByRole('button', { name: filter, exact: true }).first().click({ timeout: 5000 }).catch(() => page.getByText(filter, { exact: true }).first().click({ timeout: 5000 })).catch(() => {}); await page.waitForTimeout(3000); }
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 3000); await page.waitForTimeout(1200); }
    let lines = (await page.locator('body').innerText()).split('\n').map((l) => l.trim()).filter(Boolean);
    const head60 = lines.slice(0, 60), tab = Math.max(head60.lastIndexOf('게시물'), head60.lastIndexOf('공유')); // 프로필 소개·탭 메뉴는 잘라냄
    if (tab >= 0) lines = lines.slice(tab + 1);
    const posts = []; let buf = [];
    for (const l of lines) {
      if (TIME.test(l)) { if (buf.length) posts.push({ text: buf.join(' '), days: daysAgo(l) }); buf = []; }
      else if (/^(조회수|\d{2}:\d{2}|[\d.,]+만?)$/.test(l)) continue;
      else buf.push(l);
    }
    return { url, posts }; // 첫 묶음엔 프로필 소개가 섞이지만 매칭엔 영향 없음
  } finally { await page.close().catch(() => {}); }
}

const CLIP_KEYS = ['클립 피드', '클립 영상'];
const { profileIds } = require('./config');

async function checkClipFeeds() {
  let plans = []; try { plans = JSON.parse(fs.readFileSync(PLAN_FILE, 'utf8')); } catch {}
  const root = path.join(DATA, '배포');
  const bundles = (fs.existsSync(root) ? fs.readdirSync(root) : [])
    .map((n) => { try { return [n, JSON.parse(fs.readFileSync(path.join(root, n, 'manifest.json'), 'utf8'))]; } catch { return null; } }).filter(Boolean);
  const isVid = (m) => (m.platforms || []).includes('naverclip');
  const keyOf = (m) => (m.manualKeys || ['블로그', '클립 피드']).find((k) => CLIP_KEYS.includes(k));
  const linked = new Set(plans.map((p) => p.bundle).filter(Boolean));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const ageOf = (date) => Math.round((today - new Date(date + 'T00:00:00')) / 86400000);
  let changed = 0, plansChanged = false;

  const mark = (name, key, at, url) => {
    if (process.env.CLIPDRY) return console.log('[미리보기]', name, key);
    const file = path.join(root, name, 'manifest.json');
    const m = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (isVid(m)) { // 클립 영상: 자동 업로드 오류가 있었어도 실제로 올라가 있으면 올림으로
      m.status = { ...(m.status || {}), naverclip: 'posted' };
      if (m.errors) delete m.errors.naverclip;
      m.links = { ...(m.links || {}), naverclip: url };
      m.clipChecked = { at, auto: true };
      return fs.writeFileSync(file, JSON.stringify(m, null, 2));
    }
    m.manual = m.manual || {};
    m.manual[key] = { ...(m.manual[key] || {}), on: true, url, at, auto: true };
    fs.writeFileSync(file, JSON.stringify(m, null, 2));
  };

  for (const acc of require('./config').accountNames()) {
    const ids = profileIds(acc, 'naverclip');
    // 기획: 클립 영상은 [동영상], 클립 피드는 [게시물]에서 찾음. 반대쪽에서만 찾으면 경고 (예: 영상이어야 하는데 피드로 올림)
    const KINDS = { '클립 영상': '동영상', '클립 피드': '게시물', 클립: '전체' };
    const wantPlans = plans.filter((p) => p.account === acc && Object.keys(KINDS).some((n) => p.platforms?.includes(n) && !isPosted(p, n)));
    // 영상 묶음(platforms에 naverclip)은 '클립 영상' 칸(status.naverclip)으로 체크
    const wantBundles = bundles.filter(([n, m]) => m.account === acc && !linked.has(n) &&
      (isVid(m) ? m.status?.naverclip !== 'posted' : keyOf(m) && !m.manual?.[keyOf(m)]?.on));
    if (!wantPlans.length && !wantBundles.length) continue; // 찾을 게 없으면 페이지도 안 염
    const cache = {};
    const read = async (filter) => {
      if (cache[filter]) return cache[filter];
      const posts = [];
      for (const id of ids) {
        try {
          const result = await readPosts(id, filter, acc);
          posts.push(...result.posts.map(post => ({ ...post, url: result.url })));
        } catch (e) { console.warn(id, e.message); }
      }
      return cache[filter] = posts;
    };

    for (const p of wantPlans) {
      const from = sinceDate(p), maxDays = Math.round((today - from) / 86400000) + 1;
      for (const n of Object.keys(KINDS)) {
        if (!p.platforms.includes(n) || isPosted(p, n)) continue;
        const ok = (await read(KINDS[n])).find((x) => x.days <= maxDays && planHit(p, x.text));
        if (ok) {
          const url = ok.url;
          markPosted(p, n, url, { text: ok.text.slice(0, 80) });
          if (n !== '클립 영상') p.clipfeed = p.clipfeed || { url, text: ok.text.slice(0, 80), at: new Date().toISOString() };
          if (p.bundle) { const b = bundles.find(([bn]) => bn === p.bundle); if (b && (isVid(b[1]) || keyOf(b[1]))) mark(p.bundle, keyOf(b[1]), new Date().toISOString(), url); }
          plansChanged = true; changed++;
        } else if (n !== '클립') {
          const other = n === '클립 영상' ? '게시물' : '동영상';
          const wrong = (await read(other)).find((x) => x.days <= maxDays && planHit(p, x.text));
          const msg = wrong ? `${n}이어야 하는데 ${other === '게시물' ? '피드' : '영상'}로 올라간 것 같아요` : null;
          if (msg && p.warn?.[n] !== msg) { p.warn = { ...(p.warn || {}), [n]: msg }; plansChanged = true; }
        }
      }
    }
    // 기획 없는 묶음: 캡션(없으면 제목) 첫 줄 앞 40자가 클립 글에 그대로 있거나, 제목 키워드 3개가 모두 있으면 같은 글
    const posts = await read('전체');
    for (const [name, m] of wantBundles) {
      const head = norm((m.caption || m.title || '').split('\n')[0]).slice(0, 40);
      const kw = keywords(m.title);
      const since = ageOf(name.slice(0, 10)) + 1;
      const hit = posts.find((x) => x.days <= since && ((head.length >= 8 && norm(x.text).includes(head)) || (kw.length >= 2 && matches(kw, x.text, true))));
      if (hit && process.env.CLIPDRY) console.log('   ↳', hit.text.slice(0, 70));
      if (hit) { mark(name, keyOf(m), new Date().toISOString(), hit.url); changed++; }
    }
  }
  if (plansChanged && !process.env.CLIPDRY) fs.writeFileSync(PLAN_FILE, JSON.stringify(plans, null, 2));
  return changed;
}
module.exports = { checkClipFeeds, readPosts };
if (require.main === module) checkClipFeeds().then((n) => { console.log(`클립 피드 체크: ${n}건 새로 확인`); process.exit(0); });
