const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const file = path.join(ROOT, 'config.json');
const defaults = require('../config.example.json');
const config = fs.existsSync(file) ? read(file) : {};
const categories = config.categories ?? defaults.categories;
const weekplan = { ...defaults.weekplan, ...config.weekplan };

function desktop() {
  const home = process.env.USERPROFILE || require('os').homedir();
  for (const name of ['바탕 화면', 'Desktop']) {
    const dir = path.join(home, 'OneDrive', name);
    if (fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return dir;
  }
  return path.join(home, 'Desktop');
}
const DATA = config.dataDir?.trim()
  ? path.resolve(ROOT, config.dataDir.trim())
  : path.join(desktop(), '자동화 시스템');

const dir = path.join(ROOT, 'accounts');
function accountNames() {
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => f.slice(0, -5));
}
function loadAccount(name = accountNames()[0]) {
  if (!name || !accountNames().includes(name)) throw new Error('accounts 폴더의 계정 JSON을 확인하세요.');
  const account = read(path.join(dir, name + '.json'));
  if (account.name !== name) throw new Error(name + '.json의 name을 파일명과 맞춰 주세요.');
  return account;
}
const hosts = { naverblog: 'blog.naver.com', naverclip: 'clip.naver.com', instagram: 'instagram.com' };
function profileIds(account, key) {
  let values;
  try { values = loadAccount(account).profiles?.[key]; } catch { return []; }
  return profileIdsOf(values, key);
}
function profileIdsOf(values, key) {
  const ids = new Set();
  for (const value of [values].flat()) {
    if (typeof value !== 'string') continue;
    let id = value.trim();
    if (/^(?:https?:)?\/\//i.test(id) || id.includes('/')) {
      try {
        const url = new URL(/^https?:/i.test(id) ? id : 'https://' + id.replace(/^\/\//, ''));
        if (url.hostname.replace(/^(www|m)\./, '') !== hosts[key]) continue;
        // 폰에서 복사한 주소: blog.naver.com/PostList.naver?blogId=아이디 (12-14 수강생 본블·부블이 같은 값으로 합쳐짐)
        id = url.searchParams.get('blogId') || decodeURIComponent(url.pathname.split('/')[1]);
        if (/\.naver$/i.test(id)) continue;
      } catch { continue; }
    }
    id = id.replace(/^@/, '');
    if (/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(id)) ids.add(id);
  }
  return [...ids];
}

// 블로그 별명 (⚙️ 내 채널에서 주소 옆에 적은 것): { 블로그아이디: '별명' }
function blogLabels(account) {
  let p; try { p = loadAccount(account).profiles || {}; } catch { return {}; }
  const out = {};
  for (const [addr, nick] of Object.entries(p.blogNames || {})) {
    const [id] = profileIdsOf([addr], 'naverblog');
    if (id && String(nick).trim()) out[id] = String(nick).trim().slice(0, 20);
  }
  return out;
}

function normalizeCollab(input = {}) {
  const sites = defaults.collab.sites.map(({ name }) => ({ name, on: false }));
  const seen = new Set();
  for (const entry of input.sites || []) {
    const name = String(entry.name || '').trim();
    if (!name || name.length > 30 || seen.has(name) || name === '네이버 메일')
      throw Error('사이트 이름은 중복 없이 30자 이내로 입력하세요. 네이버 메일은 별도로 설정합니다.');
    seen.add(name);
    const on = entry.on === true;
    const builtin = sites.find(site => site.name === name);
    if (builtin) { builtin.on = on; continue; }
    let url;
    try { url = new URL(entry.url); } catch {}
    if (!url || !['http:', 'https:'].includes(url.protocol)) throw Error(name + '의 캠페인 주소를 http:// 또는 https://로 입력하세요.');
    sites.push({ name, url: url.href, on });
  }
  const words = input.mail?.keywords ?? defaults.collab.mail.keywords;
  const keywords = [...new Set(words.map(word => word.trim()).filter(Boolean))];
  const on = input.mail?.on === true;
  if (on && !keywords.length) throw Error('메일 제목 검색어를 입력하세요.');
  return { sites, mail: { on, keywords } };
}
function getCollab() {
  return normalizeCollab(fs.existsSync(file) ? read(file).collab : undefined);
}
function saveCollab(input) {
  const current = fs.existsSync(file) ? read(file) : { ...defaults };
  current.collab = normalizeCollab(input);
  fs.writeFileSync(file + '.tmp', JSON.stringify(current, null, 2) + '\n');
  fs.renameSync(file + '.tmp', file);
}

// [내 채널] 계정 이름 확인: 파일 이름으로 쓸 수 있어야 한다
function checkAccountName(name) {
  const n = String(name || '').trim();
  if (!n) throw Error('계정 이름을 적어 주세요.');
  if (n.length > 20) throw Error('계정 이름은 20자까지예요.');
  if (/[\\/:*?"<>|.]/.test(n)) throw Error('계정 이름에 \\ / : * ? " < > | . 는 쓸 수 없어요.');
  if (accountNames().includes(n)) throw Error('이미 있는 계정 이름이에요: ' + n);
  return n;
}
function writeJson(target, data) {
  fs.writeFileSync(target + '.tmp', JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(target + '.tmp', target);
}
// [내 채널] 계정 이름 바꾸기: 계정 파일 + 크롬 프로필 폴더 + 계획·주간표·묶음에 적힌 이름까지 같이 바꾼다
function renameAccount(from, to) {
  if (!accountNames().includes(from)) throw Error('계정을 찾지 못했어요: ' + from);
  const name = checkAccountName(to);
  const acc = read(path.join(dir, from + '.json'));
  acc.name = name;
  writeJson(path.join(dir, name + '.json'), acc);
  fs.unlinkSync(path.join(dir, from + '.json'));
  const prof = path.join(ROOT, 'profiles', from);
  try { if (fs.existsSync(prof)) fs.renameSync(prof, path.join(ROOT, 'profiles', name)); } catch {} // 크롬이 켜져 있으면 못 바꿈 → 다음에 새로 로그인
  const fix = v => {
    if (Array.isArray(v)) { v.forEach(fix); return; }
    if (!v || typeof v !== 'object') return;
    for (const [k, x] of Object.entries(v)) { if (k === 'account' && x === from) v[k] = name; else fix(x); }
  };
  const files = ['콘텐츠계획.json', '주간계획표.json'].map(f => path.join(DATA, f));
  const root = path.join(DATA, '배포');
  if (fs.existsSync(root)) for (const b of fs.readdirSync(root)) files.push(path.join(root, b, 'manifest.json'));
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    try { const data = read(f); const before = JSON.stringify(data); fix(data); if (JSON.stringify(data) !== before) writeJson(f, data); } catch {}
  }
  return name;
}
// [내 채널] 계정 추가: 빈 채널 주소로 새 계정 파일을 만든다 (크롬 포트는 겹치지 않게)
function addAccount(to) {
  const name = checkAccountName(to);
  const ports = accountNames().map(n => { try { return read(path.join(dir, n + '.json')).port; } catch { return 0; } });
  const port = Math.max(9300, ...ports.filter(Number.isFinite)) + 1;
  writeJson(path.join(dir, name + '.json'), { name, port, platforms: ['instagram', 'naverclip', 'tiktok', 'youtube'], maxHashtags: 5,
    profiles: { naverblog: '', naverclip: '', instagram: '', tiktok: '', youtube: '' } });
  return name;
}

// [내 채널] 화면에서 저장: 계정 JSON의 profiles만 바꾸고 나머지는 그대로
function saveProfiles(name, profiles) {
  if (!accountNames().includes(name)) throw Error('계정을 찾지 못했어요: ' + name);
  const keys = ['naverblog', 'naverclip', 'instagram', 'tiktok', 'youtube'];
  const target = path.join(dir, name + '.json');
  const current = read(target);
  current.profiles = { ...(current.profiles || {}) };
  for (const k of keys) {
    const v = [profiles?.[k]].flat().filter(x => typeof x === 'string').map(s => s.trim()).filter(Boolean).slice(0, 20);
    current.profiles[k] = v.length > 1 ? v : (v[0] || '');
  }
  // 다른 채널 (당근, 오늘의집 등): [{ name, url }]
  current.profiles.extra = (Array.isArray(profiles?.extra) ? profiles.extra : [])
    .map(c => ({ name: String(c?.name || '').trim().slice(0, 30), url: String(c?.url || '').trim().slice(0, 300) }))
    .filter(c => c.name || c.url).slice(0, 20);
  // 블로그 별명: { 주소: 별명 } (지금 있는 블로그 주소 것만)
  const addrs = [current.profiles.naverblog].flat();
  current.profiles.blogNames = Object.fromEntries(Object.entries(profiles?.blogNames || {})
    .map(([a, n]) => [String(a).trim(), String(n || '').trim().slice(0, 20)]).filter(([a, n]) => n && addrs.includes(a)));
  fs.writeFileSync(target + '.tmp', JSON.stringify(current, null, 2) + '\n');
  fs.renameSync(target + '.tmp', target);
}

// [기획] 카테고리와 주제 기준 저장: [{ name, count, rule }] → categories, weekplan.perDay, weekplan.rules
function saveTopics(input) {
  const list = Array.isArray(input) ? input : input?.list;
  const WORKS = ['블로그', '카드뉴스', '숏폼'];
  const works = (Array.isArray(input?.works) ? input.works : WORKS).filter(w => WORKS.includes(w));
  if (!works.length) throw Error('매주 할 작업을 하나 이상 골라 주세요.');
  if (!Array.isArray(list) || !list.length) throw Error('카테고리를 하나 이상 넣어 주세요.');
  if (list.length > 10) throw Error('카테고리는 10개까지예요.');
  const names = [], perDay = {}, rules = {}, blogs = {}, catWorks = {};
  for (const c of list) {
    const name = String(c?.name || '').trim();
    if (!name || name.length > 20 || /[\\/:*?"<>|]/.test(name)) throw Error('카테고리 이름을 확인하세요: ' + name + ' (20자 이내, \\ / : * ? " < > | 빼고)');
    if (names.includes(name)) throw Error('같은 카테고리가 두 번 있어요: ' + name);
    const count = Number(c.count);
    if (!Number.isInteger(count) || count < 0 || count > 5) throw Error(name + ': 하루 개수는 0~5로 넣어 주세요.');
    names.push(name); perDay[name] = count;
    const rule = String(c.rule || '').trim().slice(0, 1500);
    if (rule) rules[name] = rule;
    const w = Array.isArray(c.works) ? works.filter(x => c.works.includes(x)) : works;
    if (!w.length) throw Error(name + ': 만들 것을 하나 이상 골라 주세요.');
    catWorks[name] = w;
    const blog = w.includes('블로그') ? String(c.blog || '').trim().slice(0, 150) : '';
    if (blog) blogs[name] = blog;
  }
  const current = fs.existsSync(file) ? read(file) : { ...defaults };
  current.categories = names;
  current.weekplan = { ...defaults.weekplan, ...current.weekplan, perDay, rules, blogs, works, catWorks };
  delete current.weekplan.platforms;
  fs.writeFileSync(file + '.tmp', JSON.stringify(current, null, 2) + '\n');
  fs.renameSync(file + '.tmp', file);
  return names;
}
// 주제 기준은 매번 파일에서 새로 읽는다 (서버 재시작 없이도 반영)
function topicBlogs() {
  try { return (fs.existsSync(file) ? read(file) : {}).weekplan?.blogs || {}; } catch { return {}; }
}
// 카테고리별 만들 것: { 카테고리: ['블로그','카드뉴스','숏폼'] } (예전 설정엔 없음 → 블로그)
function topicWorks() {
  try { return (fs.existsSync(file) ? read(file) : {}).weekplan?.catWorks || {}; } catch { return {}; }
}
// 만들 것 → 올릴 곳: '내 채널'에 주소를 넣은 채널로 (아무것도 없으면 인스타)
function topicPlatforms(cat, account) {
  const w = topicWorks()[cat] || ['블로그'];
  let p = {}; try { p = loadAccount(account).profiles || {}; } catch {}
  const has = k => [p[k]].flat().some(v => typeof v === 'string' && v.trim());
  const out = [];
  if (w.includes('블로그')) out.push('블로그');
  if (w.includes('카드뉴스')) { const c = [has('instagram') && '인스타 피드', has('naverclip') && '클립 피드'].filter(Boolean); out.push(...(c.length ? c : ['인스타 피드'])); }
  if (w.includes('숏폼')) { const c = [has('instagram') && '인스타 릴스', has('naverclip') && '클립 영상', has('tiktok') && '틱톡', has('youtube') && '유튜브'].filter(Boolean); out.push(...(c.length ? c : ['인스타 릴스'])); }
  return out;
}
function topicRules() {
  try { return (fs.existsSync(file) ? read(file) : {}).weekplan?.rules || {}; } catch { return {}; }
}

function validateMake(value) {
  if (typeof value?.on !== 'boolean' || typeof value.time !== 'string' ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.time)) throw Error('시간을 00:00~23:59로 입력하세요.');
  return { on: value.on, time: value.time };
}
function getMake() {
  return validateMake((fs.existsSync(file) && read(file).make) || defaults.make);
}
// 같은 PC에 두 번째로 설치할 때(강사 테스트용): config.json 에 "instance": "테스트", "port": 5191
const port = Number(config.port) || 5181;
const instance = String(config.instance || '').trim();
module.exports = { port, instance, getMake, validateMake, getCollab, saveCollab, saveProfiles, renameAccount, addAccount, saveTopics, topicRules, topicBlogs, topicWorks, topicPlatforms, profileIds, blogLabels, ROOT, DATA, categories, weekplan, accountNames, loadAccount };
