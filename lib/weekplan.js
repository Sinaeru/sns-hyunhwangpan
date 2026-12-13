const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { ask } = require('./ai');
const { weekplan, categories, accountNames } = require('./config');
const { DATA } = require('./browser');
const { PLAN_FILE, savePlan } = require('./plan');
const { manualStates } = require('./manual');

const FILE = path.join(DATA, '주간계획표.json');
const SETTINGS = path.join(DATA, '주간계획설정.json');
function read(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}
function settings() {
  const legacy = read(SETTINGS, {});
  const { draftDay, draftHour, perDay } = weekplan;
  const names = accountNames();
  const rows = categories.flatMap(cat => {
    const count = Object.hasOwn(perDay, cat) ? perDay[cat] : 1;
    if (!Number.isInteger(count) || count < 0) throw new Error('perDay 값을 확인하세요: ' + cat);
    const pf = require('./config').topicPlatforms()[cat];
    const platforms = Array.isArray(pf) && pf.length ? pf : ['블로그'];
    const blogId = platforms.includes('블로그') ? require('./config').topicBlogs()[cat] || '' : '';
    return Array.from({ length: count }, () => ({ cat, account: names[0] || '', platforms, blogId }));
  });
  return { draftDay, draftTime: String(draftHour).padStart(2, '0') + ':00', perDay: rows, ...legacy };
}
const load = () => read(FILE, { weeks: {} });
const save = data => fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
const iso = () => new Date().toISOString();
const local = d => new Date(+d + 9 * 3600000).toISOString();
const day = (date, n) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
function nextMonday(today = new Date()) {
  const date = local(new Date(today)).slice(0, 10);
  return day(date, 7 - (new Date(date).getUTCDay() + 6) % 7);
}
function check(week) {
  if (!/^\d{4}-\d\d-\d\d$/.test(week) || new Date(week).getUTCDay() !== 1 || day(week, 0) !== week)
    throw new Error('월요일 날짜를 확인해 주세요.');
}
function blank() { return { status: '초안', createdAt: iso(), approvedAt: null, items: [] }; }
function editable(w) {
  if (w?.making) throw new Error('초안을 만드는 중이에요.');
  if (w?.status === '승인됨') throw new Error('승인된 주예요.');
}
function saveItems(week, items) {
  check(week);
  const data = load(), w = data.weeks[week] ||= blank();
  editable(w);
  const old = new Map(w.items.map(x => [x.id, x])), seen = new Set();
  w.items = items.map(x => {
    if (!/^\d{4}-\d\d-\d\d$/.test(x.date) || day(x.date, 0) !== x.date || x.date < week || x.date > day(week, 6))
      throw new Error('주간 날짜를 확인해 주세요.');
    const prev = old.get(x.id);
    if (prev && seen.has(x.id)) throw new Error('중복 항목');
    seen.add(x.id);
    if (prev?.planId) return prev;
    return { id: prev?.id || randomUUID(), date: x.date, account: String(x.account || accountNames()[0] || ''),
      cat: prev?.workId ? prev.cat : String(x.cat || ''), title: String(x.title || ''), memo: String(x.memo || ''),
      platforms: x.platforms.map(v => String(v).trim()).filter(Boolean), time: String(x.time || ''),
      blogId: String(x.blogId ?? prev?.blogId ?? ''), source: prev?.source || '직접', ...(prev?.workId ? { workId: prev.workId } : {}) };
  });
  save(data);
}
function stock(week, weeks) {
  const works = read(path.join(DATA, '작업물목록.json'), {});
  delete works._설명;
  const used = new Set(read(path.join(DATA, '작업물완료.json'), {}).ids || []);
  // 완료·묶음 연결 여부와 관계없이 연결된 작업물은 모두 제외
  for (const p of read(PLAN_FILE, [])) if (p.work) used.add(p.work.id);
  for (const [key, w] of Object.entries(weeks)) if (key !== week)
    for (const x of w.items) if (x.workId) used.add(x.workId);
  const root = path.join(DATA, '배포'), titles = new Set(), slugs = new Set();
  for (const name of fs.existsSync(root) ? fs.readdirSync(root) : []) {
    const dir = path.join(root, name);
    let m;
    try { m = read(path.join(dir, 'manifest.json')); } catch { continue; }
    if (m?.platforms?.every(p => m.status?.[p] === 'posted') && manualStates(dir, m).every(s => s.on)) {
      titles.add(m.title);
      slugs.add(name.split('_').slice(2).join('_'));
    }
  }
  function take(cat) {
    const row = works[cat]?.find(([, title, id]) => id && !used.has(id) && !titles.has(title)
      && !slugs.has(title.replace(/[\\/:*?"<>|\s]+/g, '_')));
    if (row) used.add(row[2]);
    return row;
  }
  return { take, titles: Object.values(works).filter(Array.isArray).flat().map(x => x[1]) };
}
async function topics(week, items, titles) {
  const missing = items.filter(x => x.source === '클로드');
  if (!missing.length) return;
  const counts = Object.create(null);
  for (const x of missing) counts[x.cat] = (counts[x.cat] || 0) + 1;
  const prompt = [
    week + '부터 한 주 동안 카테고리별로 다음 개수만큼 콘텐츠 주제를 제안하세요. ' + JSON.stringify(counts),
    '웹 검색으로 확인하고 카테고리 이름을 키로, title과 memo(근거와 출처 URL)를 담은 객체 배열을 값으로 하는 JSON만 출력하세요.',
    '서로 중복되거나 다음 작업물과 겹치는 제목은 제외하세요. ' + JSON.stringify(titles),
  ];
  // 수강생이 [기획] 화면에 줄글로 적은 카테고리별 주제 기준
  const rules = require('./config').topicRules();
  const own = Object.keys(counts).filter(cat => rules[cat]);
  const pfs = require('./config').topicPlatforms();
  const where = Object.keys(counts).filter(cat => pfs[cat]?.length);
  if (where.length) prompt.push('카테고리별로 올릴 곳입니다. 그 채널(블로그 글, 인스타 피드·릴스, 틱톡·유튜브·클립 영상 등)에 맞는 주제로 고르세요.\n' +
    where.map(cat => '- ' + cat + ': ' + pfs[cat].join(', ')).join('\n'));
  if (own.length) prompt.push('카테고리별로 원하는 콘텐츠의 기준입니다. 반드시 이 기준에 맞는 주제만 고르세요.\n' +
    own.map(cat => '- ' + cat + ': ' + rules[cat]).join('\n'));
  const promptText = prompt.join('\n');
  const result = await ask(promptText, { task: '주간 주제 제안', json: true });
  const used = new Set(titles);
  const put = (x, v) => {
    const t = typeof v === 'string' ? v : v?.title;
    if (typeof t !== 'string' || !t.trim() || used.has(t.trim())) return false;
    x.title = t.trim(); used.add(x.title);
    if (v?.memo) x.memo = String(v.memo).slice(0, 500);
    return true;
  };
  for (const x of missing) {
    const list = result[x.cat];
    if (!Array.isArray(list)) continue;
    while (list.length) if (put(x, list.shift())) break;
  }
  if (missing.some(x => x.title === '(주제 미정)')) throw new Error('클로드 제목이 부족하거나 중복돼요.');
}
function makeDraft(week, { force = false, onChange = () => {} } = {}) {
  check(week);
  const data = load(), old = data.weeks[week];
  editable(old);
  if (old && !force) return Promise.resolve(old);
  const config = settings();
  const w = data.weeks[week] = { ...blank(), making: true };
  save(data);
  return new Promise(resolve => setImmediate(resolve)).then(async () => {
    try {
      onChange();
      const { take, titles } = stock(week, data.weeks);
      for (let i = 0; i < 7; i++) for (const { account, cat, platforms, blogId = '' } of config.perDay) {
        const row = take(cat);
        w.items.push({ id: randomUUID(), date: day(week, i), account, cat, platforms, blogId, time: '', memo: '',
          ...(row ? { source: '작업물', workId: row[2], title: row[1] } : { source: '클로드', title: '(주제 미정)' }) });
      }
      const latest = load();
      latest.weeks[week] = w;
      save(latest);
      await topics(week, w.items, titles);
    } catch (e) { w.error = e.message.slice(0, 300); }
    finally {
      for (const item of w.items) if (item.title === '(주제 미정)' && item.source === '클로드') item.source = '직접';
      w.making = false;
      const latest = load();
      latest.weeks[week] = w;
      save(latest);
      onChange();
    }
    return w;
  });
}
function approve(week) {
  check(week);
  const data = load(), w = data.weeks[week];
  if (!w || w.making) throw new Error('초안을 먼저 저장해 주세요.');
  if (w.status === '승인됨') return;
  const works = read(path.join(DATA, '작업물목록.json'), {});
  for (const x of w.items) {
    if (x.planId) continue;
    const { date, title, account, platforms, time, memo, cat, workId } = x;
    const work = workId ? { cat, id: workId, title: works[cat]?.find(r => r[2] === workId)?.[1] || title } : null;
    const id = randomUUID();
    savePlan({ action: 'save', item: { id, date, title, account, platforms, blogId: x.blogId || '', time, memo, work, kind: '기획물', status: '기획' } }, week);
    x.planId = id;
    save(data);
  }
  w.status = '승인됨';
  w.approvedAt = iso();
  save(data);
}
function unapprove(week) {
  check(week);
  const data = load(), w = data.weeks[week];
  if (w?.status !== '승인됨') throw new Error('승인된 주가 아니에요.');
  w.status = '초안';
  w.approvedAt = null;
  save(data);
}
async function tick(now = new Date(), onChange) {
  const config = settings(), stamp = local(now), today = stamp.slice(0, 10);
  const weekday = (new Date(today).getUTCDay() + 6) % 7, target = (config.draftDay + 6) % 7;
  if (weekday < target || (weekday === target && stamp.slice(11, 16) < config.draftTime)) return;
  const week = nextMonday(now), data = load();
  if (data.weeks[week] || data.lastTry === today) return;
  data.lastTry = today;
  save(data);
  return makeDraft(week, { onChange });
}
// 포트를 얻은 서버만 호출. 이전 서버가 초안 생성 도중 종료된 경우 수동 재시도를 허용한다.
function startup() {
  settings();
  const data = load();
  const interrupted = Object.values(data.weeks).filter(w => w.making);
  for (const w of interrupted) {
    w.making = false;
    w.error = '초안 만들기가 중단됐어요. 다시 만들어 주세요.';
  }
  if (interrupted.length) save(data);
}
module.exports = { nextMonday, load, save, saveItems, makeDraft, approve, unapprove, tick, startup };
