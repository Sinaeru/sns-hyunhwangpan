// 블로그 자동 체크: 기획(콘텐츠계획.json)·배포 묶음의 키워드 3개로 블로그 RSS 새 글을 찾는다.
// 기획은 3개 중 2개 이상(기획 없는 묶음은 3개 모두)이 제목에 들어 있고, 기획 날짜 하루 전 이후에 올라온 글이면 '올렸어요'로 표시 + 링크 저장.
// board_server.js 가 10분마다 부른다. 단독 실행: node lib/blogcheck.js
const fs = require('fs');
const path = require('path');
const { DATA, profileIds } = require('./config');

const PLAN_FILE = path.join(DATA, '콘텐츠계획.json');
const STOP = new Set(['그리고', '진짜', '정말', '우리', '우리집', '하는', '있는', '없는', '이렇게', '그래서', '근데', '요즘', '오늘', '이번', '했어요', '해요', '있어요', '받자', '하세요', '확인하세요']);
const JOSA = /(으로|에서|까지|부터|이랑|에게|처럼|보다|이에요|예요|입니다|은|는|이|가|을|를|의|에|로|도|만|랑|와|과)$/;

function keywords(title, n = 3) {
  const toks = String(title || '').replace(/\[[^\]]*\]/g, ' ').split(/[^가-힣A-Za-z0-9]+/)
    .map((t) => (t.length > 2 ? t.replace(JOSA, '') : t)).filter((t) => t.length >= 2 && !STOP.has(t) && !/^\d+$/.test(t))
    .filter((t) => !/(요|다|니|죠|까|던|고|을|를|는데|지만|해서|어서|아서|았|었|였|했)$/.test(t)); // 서술어 빼고 명사 위주
  const uniq = [...new Set(toks)];
  return uniq.map((t, i) => [t, i]).sort((a, b) => b[0].length - a[0].length || a[1] - b[1]).slice(0, n).map((x) => x[0]);
}

const norm = (s) => String(s).replace(/\s+/g, '').toLowerCase();
// 어느 글에나 나올 흔한 말은 '같은 글' 판단에 안 셈 (12-13: 카시트 기획이 '신생아'+'인기'로 아기띠 클립에 잘못 붙었음)
const GENERIC = new Set(['인기', '추천', '비교', '정리', '총정리', '후기', '리뷰', '방법', '꿀팁', '최신', '순위', '준비', '정보']);
function matches(kw, title, strict) {
  const core = kw.filter((k) => !GENERIC.has(k));
  if (core.length) kw = core; // 흔한 말을 빼고 남은 핵심어로만 비교 (전부 흔한 말이면 그대로)
  if (!kw.length) return false;
  const t = norm(title);
  const hit = kw.filter((k) => t.includes(norm(k))).length;
  return strict ? hit === kw.length : hit >= Math.min(2, kw.length);
}

// 언제 이후에 올라온 글을 찾을지: 보통 기획은 날짜 하루 전부터,
// 협업은 날짜가 '게시 마감일'이라 미리 올리는 경우가 많으니 마감 45일 전부터 (12-11)
function sinceDate(p) {
  const d = new Date((p.date || '2000-01-01') + 'T00:00:00+09:00');
  return new Date(d.getTime() - (p.kind === '협업' ? 45 : 1) * 86400000);
}
// 기획과 글이 같은지: 키워드 3개 중 2개, 협업은 브랜드명이 글에 있어도 같은 글로 봄
function planHit(p, text) {
  const brand = p.collab?.brand || '';
  if (p.kind === '협업' && brand.length >= 2 && norm(text).includes(norm(brand))) return true;
  if (matches(p.kw?.length ? p.kw : keywords(p.title), text)) return true;
  // 협업은 캡션에 브랜드가 영어로(TRAVELAID 등) 적히기도 해서, 제목+캠페인명 단어 8개 중 2개가 맞으면 같은 글
  if (p.kind === '협업') {
    const camp = (String(p.memo || '').match(/캠페인명:\s*(.+)/) || [])[1] || '';
    const words = keywords(`${p.title} ${camp}`, 8).filter((w) => norm(w) !== norm(brand));
    return words.filter((w) => norm(text).includes(norm(w))).length >= 2;
  }
  return false;
}
// 올림 표시: plan.posted[올릴 곳] = { on, url, at, auto } (자동 확인·직접 체크 공용)
function isPosted(p, n) {
  if (p.posted?.[n]) return !!p.posted[n].on;
  return (n === '블로그' && !!p.blog) || ((n === '클립' || n === '클립 피드') && !!p.clipfeed);
}
function markPosted(p, n, url, extra = {}) {
  p.posted = p.posted || {};
  p.posted[n] = { on: true, url, at: new Date().toISOString(), auto: true, ...extra };
  if (p.warn) delete p.warn[n];
}

async function rss(id) {
  const xml = await (await fetch(`https://rss.blog.naver.com/${id}.xml`)).text();
  const cd = (s) => (s || '').replace(/^<!\[CDATA\[|\]\]>$/g, '').trim();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => ({
    title: cd(it.match(/<title>([\s\S]*?)<\/title>/)?.[1]),
    url: cd(it.match(/<link>([\s\S]*?)<\/link>/)?.[1]).replace(/\?fromRss.*$/, ''),
    at: new Date(it.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || 0),
  }));
}

async function checkBlogs() {
  const feeds = new Map();
  const feed = async (acc, target) => {
    const ids = profileIds(acc, 'naverblog').filter(id => !target || id === target);
    return (await Promise.all(ids.map(id => {
      if (!feeds.has(id)) feeds.set(id, rss(id).catch(() => []));
      return feeds.get(id);
    }))).flat();
  };
  const since = (date) => new Date(new Date(date + 'T00:00:00+09:00').getTime() - 86400000);
  const found = (items, kw, date, strict) => items.find((x) => x.at >= since(date) && matches(kw, x.title, strict));
  let changed = 0;

  // 1) 기획
  let plans = []; try { plans = JSON.parse(fs.readFileSync(PLAN_FILE, 'utf8')); } catch {}
  for (const p of plans) {
    if (!p.platforms?.includes('블로그') || p.blog || p.posted?.['블로그']) continue;
    const from = sinceDate(p);
    const hit = (await feed(p.account, p.blogId)).find((x) => x.at >= from && planHit(p, x.title));
    if (!hit) continue;
    p.blog = { url: hit.url, title: hit.title, at: new Date().toISOString() };
    markPosted(p, '블로그', hit.url, { title: hit.title });
    changed++;
    if (p.bundle) markBundle(p.bundle, hit.url);
  }
  if (changed) fs.writeFileSync(PLAN_FILE, JSON.stringify(plans, null, 2));

  // 2) 기획에 연결 안 된 배포 묶음 (블로그 칸이 있고 아직 안 켜진 것)
  const root = path.join(DATA, '배포');
  const linked = new Set(plans.map((p) => p.bundle).filter(Boolean));
  for (const name of fs.existsSync(root) ? fs.readdirSync(root) : []) {
    if (linked.has(name)) continue;
    let m; try { m = JSON.parse(fs.readFileSync(path.join(root, name, 'manifest.json'), 'utf8')); } catch { continue; }
    const keys = m.manualKeys || ['블로그', '클립 피드'];
    if (!keys.includes('블로그') || m.manual?.['블로그']?.on || m.manual?.['블로그']?.url) continue;
    const kw = m.blogKw?.length ? m.blogKw : keywords(m.title);
    // 기획 없이 만든 묶음은 키워드를 사람이 안 골랐으니 3개 모두 맞아야 체크 (엉뚱한 글 방지)
    const hit = found(await feed(m.account), kw, name.slice(0, 10), !m.blogKw?.length);
    if (hit) { markBundle(name, hit.url); changed++; }
  }
  return changed;
}

function markBundle(name, url) {
  const file = path.join(DATA, '배포', path.basename(name), 'manifest.json');
  try {
    const m = JSON.parse(fs.readFileSync(file, 'utf8'));
    m.manual = m.manual || {};
    m.manual['블로그'] = { on: true, url, at: new Date().toISOString(), auto: true };
    fs.writeFileSync(file, JSON.stringify(m, null, 2));
  } catch {}
}

module.exports = { checkBlogs, keywords, matches, sinceDate, planHit, isPosted, markPosted };
if (require.main === module) checkBlogs().then((n) => console.log(`블로그 자동 체크: ${n}건 새로 확인`));
