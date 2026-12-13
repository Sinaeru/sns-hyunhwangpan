// [협업 가져오기]: 자동배포 크롬으로 레뷰·리뷰노트·브랜드커넥트의 선정/진행 중 캠페인을 읽어
// 콘텐츠계획.json에 협업으로 추가한다 (캠페인 링크가 같으면 건너뜀).
// 네이버 메일은 받은메일함 1~2쪽에서 협찬 관련 메일을 '메일 후보'로만 모은다 (현황에서 눌러 추가/무시).
const fs = require('fs');
const path = require('path');
const { DATA, loadAccount, openBrowser } = require('./browser');
const { keywords } = require('./blogcheck');

const PLAN_FILE = path.join(DATA, '콘텐츠계획.json');
const MAIL_FILE = path.join(DATA, '협업메일후보.json');
const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const brandOf = (t) => (String(t).match(/\[([^\]]+)\]/) || [])[1]?.trim() || '';
const won = (s) => { const m = String(s).match(/([\d,]{4,})\s*원/); return m ? +m[1].replace(/,/g, '') : 0; };
const lines = (s) => String(s).split('\n').map((l) => l.trim()).filter(Boolean);

async function revu(page) {
  await page.goto('https://www.revu.net/mypage/campaigns?status=accepted'); await page.waitForTimeout(4000);
  const cards = await page.$$eval('a[href*="/campaign/"]', (as) => as.map((a) => ({ href: a.href.split('?')[0], text: a.innerText })));
  const out = [];
  for (const c of cards) {
    if (!/\/campaign\/\d+$/.test(c.href)) continue;
    const L = lines(c.text), m = c.text.match(/마감일\s*(오늘|\d+일\s*전)/);
    if (!m) continue;
    const title = L.find((l) => !/^마감일|신청\/체험|배송 정보|콘텐츠 \d/.test(l)) || '';
    out.push({ site: '레뷰', url: c.href, title, brand: brandOf(title), due: addDays(m[1] === '오늘' ? 0 : parseInt(m[1])) });
  }
  return out;
}

async function reviewnote(page) {
  await page.goto('https://www.reviewnote.co.kr/users/my_campaign?menuLayout=true'); await page.waitForTimeout(5000);
  const L = lines(await page.locator('body').innerText()), out = [];
  for (let i = 0; i < L.length; i++) {
    const id = (L[i].match(/^#(\d+)$/) || [])[1];
    if (!id) continue;
    const st = L[i + 1], name = L[i + 2], offer = L[i + 3] || '';
    if (/완료|취소|종료|미선정/.test(st)) continue; // 등록 완료 등은 끝난 것
    const pts = L.slice(i + 3, i + 7).find((l) => /^[\d,]+\s*P$/.test(l));
    out.push({ site: '리뷰노트', url: `https://www.reviewnote.co.kr/campaigns/${id}`, title: `${name} ${offer}`.trim().slice(0, 120), brand: name.split(/\s+/)[0],
      price: won(offer), fee: pts ? +pts.replace(/[^\d]/g, '') : 0, due: '' });
  }
  return out;
}

async function brandconnect(page, account) {
  if (!account.brandconnectId) return [];
  const BC = 'https://brandconnect.naver.com/' + encodeURIComponent(account.brandconnectId);
  await page.goto(`${BC}/campaign/list/content`); await page.waitForTimeout(4000);
  await page.getByText(/^진행 중 \d+/).first().click().catch(() => {});
  await page.waitForTimeout(3000);
  const cards = await page.$$eval('a[href*="/campaign/"]', (as) => as.map((a) => ({ href: a.href, text: a.innerText })));
  const out = [];
  for (const c of cards) {
    if (!/\/campaign\/\d+$/.test(c.href) || !/진행 중/.test(c.text)) continue;
    const L = lines(c.text);
    const d = c.text.match(/~\s*(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})/);
    const title = L.find((l) => !/^(모집형|제안형|진행 중|제출 D|목표|제출|\d+건|\d{4}\.)/.test(l)) || '';
    out.push({ site: '브랜드커넥트', url: c.href, title, brand: brandOf(title) || title.split(/\s+/)[0], due: d ? `${d[1]}-${d[2].padStart(2, '0')}-${d[3].padStart(2, '0')}` : '' });
  }
  return out;
}

const { getCollab } = require('./config');
const SKIP_FROM = /레뷰|리뷰노트|브랜드\s?커넥트|REVU|네이버/i;
const normSubj = (s) => s.replace(/^((RE|FW|FWD|회신|전달)\s*:\s*|재요청_?)+/gi, '').replace(/\((리마인드|변경사항 공지|추가안내|광고)\)\s*/g, '').trim();
async function naverMail(page, keywords) {
  const out = [];
  for (const pg of [1, 2]) {
    await page.goto(`https://mail.naver.com/v2/folders/0/all${pg > 1 ? '?page=' + pg : ''}`); await page.waitForTimeout(5000);
    const rows = await page.$$eval('a[href*="/popup/read/"]', (as) => as.map((a) => {
      const li = a.closest('li') || a.parentElement.parentElement.parentElement;
      return { href: a.href, subject: a.innerText.split('\n').map((l) => l.trim()).filter(Boolean).pop() || '', text: li ? li.innerText : '' };
    }));
    for (const r of rows) {
      const L = r.text.split('\n').map((l) => l.trim()).filter(Boolean);
      const from = L[L.indexOf('보낸 사람') + 1] || '';
      const when = L.find((l) => /^(오전|오후) \d|^\d{1,2}\.\d{1,2}|^\d{4}\.\d/.test(l)) || '';
      if (!keywords.some(word => r.subject.toLowerCase().includes(word.toLowerCase())) || SKIP_FROM.test(from)) continue;
      out.push({ url: r.href, subject: r.subject, from, when, key: normSubj(r.subject) });
    }
  }
  const seen = new Set(); // 같은 대화(RE:, 재요청 등)는 가장 최근 한 통만
  return out.filter((m) => !seen.has(m.key) && seen.add(m.key));
}

// 캠페인 상세 페이지의 미션 글에서 올릴 곳(과 고료·마감일)을 읽는다
function channels(t, title = '') {
  const out = new Set();
  const insta = /인스타|피드 등록|릴스/.test(t) || /인스타|릴스/.test(title);
  if (insta) {
    const reelsNo = /릴스\s*X|릴스\s*(불가|안\s*됨|금지)|릴스로 업로드하실 경우/.test(t);
    if (!reelsNo && (/릴스 등록|릴스\s*1건|릴스로 (제작|등록|업로드)/.test(t) || /릴스/.test(title))) out.add('인스타 릴스');
    if (/피드 등록|"피드"|피드\s*1건/.test(t) || !out.has('인스타 릴스')) out.add('인스타 피드');
  }
  if (/발행 채널[\s\S]{0,200}\n\d+\s+블로그|체험단 미션\s*\n?\s*블로그|블로그 포스팅/.test(t) || /\d{3,4}자 이상/.test(t)) out.add('블로그');
  if (/발행 채널[\s\S]{0,200}\n\d+\s+클립|클립 (등록|업로드|영상)/.test(t) || /\[클립\]/.test(title)) out.add('클립 영상');
  if (/유튜브 (등록|업로드|영상)|쇼츠 (등록|업로드)/.test(t)) out.add('유튜브');
  return [...out];
}
async function detail(page, c) {
  try {
    await page.goto(c.url); await page.waitForTimeout(3500);
    let t = await page.locator('body').innerText();
    const eq = t.match(/([\d,]{4,})\s*원\s*상당|상품 지급\s*([\d,]{4,})\s*원/); // 업체가 적은 제공 가치가 1순위
    if (eq && !c.price && c.site !== '브랜드커넥트') c.price = +(eq[1] || eq[2]).replace(/,/g, '');
    if (c.site === '레뷰') t = t.slice(t.indexOf('캠페인 미션'), t.indexOf('추가 안내사항') > 0 ? t.indexOf('추가 안내사항') : undefined); // 메뉴의 '클립' 등 제외
    if (c.site === '리뷰노트') {
      const d = t.match(/리뷰 마감[^\d]{0,20}(\d{1,2})\s*\/\s*(\d{1,2})/);
      if (d && !c.due) { const y = new Date().getFullYear(); let due = `${y}-${d[1].padStart(2, '0')}-${d[2].padStart(2, '0')}`; if (due < addDays(-60)) due = `${y + 1}${due.slice(4)}`; c.due = due; }
      const a = t.indexOf('체험단 미션'); if (a >= 0) t = t.slice(a, a + 1500);
    }
    if (c.site === '브랜드커넥트') {
      const a = t.indexOf('콘텐츠 제출 현황'); if (a >= 0) t = t.slice(a, a + 1500);
      const fees = [...t.matchAll(/^\d+\s+\S+\s+([\d,]+)원/gm)].reduce((a, m) => a + +m[1].replace(/,/g, ''), 0);
      if (fees && !c.fee) c.fee = fees;
    }
    c.platforms = channels(t, c.title);
    if (c.site === '브랜드커넥트') await bcInfo(page, c);
  } catch { c.platforms = c.platforms || []; }
  return c;
}

// 블로그 키워드: 캠페인 필수 키워드(블로그 제목에 들어갈 확률 높음)를 먼저, 나머지는 제목에서
const blogKw = (must = [], title) => [...new Set([...must, ...keywords(title)])].slice(0, 3);

// 브랜드커넥트 '캠페인 정보'(/info) 아래쪽 '상품 정보': 상품명·'총 ㅇㅇ원 상당'·브랜드명·필수 키워드
async function bcInfo(page, c) {
  await page.goto(c.url.replace(/\/(dashboard|info)$/, '') + '/info'); await page.waitForTimeout(3000);
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 3000); await page.waitForTimeout(500); }
  const t = await page.locator('body').innerText();
  const brand = (t.match(/브랜드명\s*\n\s*(.+)/) || [])[1]?.trim();
  if (brand) c.brand = brand;
  const s = t.search(/상품\s*정보/);
  if (s >= 0) {
    const L = lines(t.slice(s, s + 600));
    const prods = [];
    for (let i = 0; i < L.length; i++) if (/^상품\s*\d+$/.test(L[i]) && L[i + 1]) prods.push(L[i + 1]);
    const tot = (t.slice(s, s + 600).match(/총\s*([\d,]+)\s*원\s*상당/) || [])[1];
    // 브랜드커넥트 '상당' 금액은 부풀린 정가인 경우가 많아 가격으로 안 씀 (그녀 판단 12-11) → 메모에만, 가격은 클로드 조사
    if (tot) c.listed = +tot.replace(/,/g, '');
    if (prods.length) { c.campaignName = c.title; c.title = `${brand ? `[${brand}] ` : ''}${prods.join(' + ')}`.slice(0, 120); }
  }
  const kw = (t.match(/필수\s*키워드\s*[:：]\s*(.+)/) || [])[1]?.trim();
  c.mustKw = kw ? kw.split(/[,\s]+/).filter(Boolean) : [];
  c.memoAdd = [c.campaignName && `캠페인명: ${c.campaignName}`, c.listed && `업체 표기 금액: ${c.listed.toLocaleString('ko-KR')}원 상당 (참고용)`, kw && `필수 키워드: ${kw}`].filter(Boolean).join('\n');
  c.infoRead = true;
}

// 제품 가격: 캠페인의 'ㅇㅇ원 상당'이 없을 때만 클로드 웹검색 (그녀가 정한 기준, 12-11). 브랜드커넥트는 상당 금액을 안 믿고 항상 클로드
const { ask } = require('./ai');
async function findPrice(p) {
  const q = `협찬 캠페인으로 받은 제품의 가격을 웹 검색으로 확인해 알려줘. 확인할 수 없으면 price는 0으로 써줘.
제품: ${p.title} (브랜드: ${p.collab.brand || '모름'}, 캠페인 링크: ${p.collab.url})
기준 (순서대로):
1) 공식 판매처(공식몰·브랜드 스마트스토어)의 지금 판매가. 상품에 바로 적용된 할인은 포함, 쿠폰·카드할인·적립금은 제외. 정가가 부풀려져 상시 할인 중이면 할인된 판매가를 써.
2) 공식 판매처가 없으면 한국 쇼핑몰 여러 곳 판매가의 중간값 (최저가 X).
구성(용량·개수·세트)이 캠페인 제공 내역과 같은 상품으로 찾고, 한국 판매가만.
답은 JSON 한 줄만: {"price":숫자, "basis":"공식몰 판매가|스마트스토어 판매가|쇼핑몰 중간값", "list":정가숫자또는0, "where":"판매처 이름", "url":"가격 확인한 페이지", "sure":true|false}`;
  const r = await ask(q, { task: '협업 가격 조사', validate: r => Number.isFinite(+r.price) && +r.price >= 0, json: true });
  const price = Math.round(+r.price || 0);
  if (!price) return null;
  return { price, note: `💰 제품 가격 ${price.toLocaleString('ko-KR')}원 = ${r.basis || ''}${r.where ? ' (' + r.where + ')' : ''}${+r.list > price ? ` · 정가 ${(+r.list).toLocaleString('ko-KR')}원` : ''}${r.sure === false ? ' · ⚠ 클로드가 확실하지 않다고 함' : ''} · ${r.url || ''} [클로드 조사 ${ymd(new Date())}]` };
}

async function importCollabs() {
  const { sites, mail } = getCollab();
  const enabled = new Set(sites.filter(s => s.on && !s.url).map(s => s.name));
  const manual = sites.filter(s => s.on && s.url);
  if (!enabled.size && !mail.on) return { added: [], mails: 0, errors: [], priced: 0, manual };
  const account = loadAccount();
  const { ctx } = await openBrowser(account);
  const page = await ctx.newPage();
  const found = [], errors = [];
  let mails = [], fill = [];
  try {
    for (const [name, fn] of [['레뷰', revu], ['리뷰노트', reviewnote], ['브랜드커넥트', brandconnect]]) {
      if (!enabled.has(name)) continue;
      try { found.push(...await fn(page, account)); } catch (e) { errors.push(name); }
    }
    if (mail.on) try { mails = await naverMail(page, mail.keywords); } catch { errors.push('네이버 메일'); }
    // 새 캠페인 + 올릴 곳이 비어 있는 가져온 협업은 상세 페이지를 읽어 올릴 곳·고료·마감일 채움
    let cur = []; try { cur = JSON.parse(fs.readFileSync(PLAN_FILE, 'utf8')); } catch {}
    const known = new Set(cur.map((p) => p.collab?.url).filter(Boolean));
    for (const c of found) if (!known.has(c.url)) await detail(page, c);
    fill = [];
    for (const p of cur) if (p.auto === 'import' && enabled.has(p.collab?.site) && !(p.platforms || []).length && p.collab?.url)
      fill.push([p.id, await detail(page, { site: p.collab.site, url: p.collab.url, title: p.title, due: p.collab.due, fee: p.collab.fee })]);
    // 예전에 가져온 브랜드커넥트 협업도 '상품 정보'를 한 번 읽어 둠
    for (const p of cur) if (p.auto === 'import' && enabled.has(p.collab?.site) && p.collab?.site === '브랜드커넥트' && !p.infoRead && !fill.some(([id]) => id === p.id)) {
      const c = { site: '브랜드커넥트', url: p.collab.url, title: p.title };
      try { await bcInfo(page, c); fill.push([p.id, c]); } catch {}
    }
  } finally { await page.close().catch(() => {}); }
  if (process.env.CIDRY) return { found, mails, errors, fill };

  let plans = []; try { plans = JSON.parse(fs.readFileSync(PLAN_FILE, 'utf8')); } catch {}
  for (const [id, c] of fill) {
    const p = plans.find((x) => x.id === id); if (!p) continue;
    if (c.infoRead) { // 브랜드커넥트 상품 정보: 업체가 적은 '상당' 금액이 클로드 조사보다 우선
      p.infoRead = true;
      if (c.brand) p.collab.brand = c.brand;
      if (c.campaignName && p.title === c.campaignName) p.title = c.title;
      if (p.platforms?.includes('블로그')) p.kw = blogKw(c.mustKw, p.title);
      if (c.memoAdd) p.memo = [p.memo, c.memoAdd].filter(Boolean).join('\n');
    }
    if ((p.platforms || []).length || !c.platforms) continue;
    p.platforms = c.platforms || [];
    p.kw = p.platforms.includes('블로그') ? (p.kw?.length ? p.kw : keywords(p.title)) : [];
    if (c.due && !p.collab.due) { p.collab.due = c.due; p.date = c.due; }
    if (c.fee && !p.collab.fee) p.collab.fee = c.fee;
    if (c.price && !p.collab.price) p.collab.price = c.price;
  }
  const have = new Set(plans.map((p) => p.collab?.url).filter(Boolean));
  const added = [];
  for (const c of found) {
    if (!c.title || have.has(c.url)) continue;
    have.add(c.url);
    const p = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), date: c.due || ymd(new Date()), time: '', account: account.name, status: '기획',
      title: c.title, platforms: c.platforms || [], bundle: '', memo: c.memoAdd || '', infoRead: !!c.infoRead, work: null, kind: '협업',
      collab: { brand: c.brand, site: c.site, url: c.url, due: c.due, fee: c.fee || 0, price: c.price || 0, payDate: '', paid: false, stage: '선정' },
      updated: new Date().toISOString(), auto: 'import' };
    p.kw = p.platforms.includes('블로그') ? blogKw(c.mustKw, p.title) : [];
    plans.push(p); added.push(`${c.site} · ${c.title}`);
  }
  // 가격이 비어 있는 가져온 협업 → 클로드가 동시에 찾음 (한 번 찾았거나 실패하면 priceTried로 표시해 다시 안 찾음)
  const todo = plans.filter((p) => p.auto === 'import' && enabled.has(p.collab?.site) && p.collab && !p.collab.price && !p.priceTried);
  const priced = await Promise.all(todo.map((p) => findPrice(p).catch(() => null)));
  todo.forEach((p, i) => {
    p.priceTried = true;
    if (priced[i]) { p.collab.price = priced[i].price; p.memo = (p.memo ? p.memo + '\n' : '') + priced[i].note; }
  });
  if (added.length || fill.length || todo.length) fs.writeFileSync(PLAN_FILE, JSON.stringify(plans, null, 2));

  // 메일 후보: 이미 협업으로 넣었거나 [무시]한 메일은 빼고 저장
  let old = { ignored: [] }; try { old = JSON.parse(fs.readFileSync(MAIL_FILE, 'utf8')); } catch {}
  const ign = new Set(old.ignored || []);
  const cand = mails.filter((m) => !have.has(m.url) && !ign.has(m.key));
  if (mail.on && !errors.includes('네이버 메일')) fs.writeFileSync(MAIL_FILE, JSON.stringify({ at: new Date().toISOString(), ignored: [...ign], mails: cand }, null, 2));
  return { manual, added, mails: cand.length, errors, priced: priced.filter(Boolean).length };
}

function ignoreMail(key) {
  let d = { ignored: [], mails: [] }; try { d = JSON.parse(fs.readFileSync(MAIL_FILE, 'utf8')); } catch {}
  d.ignored = [...new Set([...(d.ignored || []), String(key).slice(0, 200)])];
  d.mails = (d.mails || []).filter((m) => m.key !== key);
  fs.writeFileSync(MAIL_FILE, JSON.stringify(d, null, 2));
}

function readMailCands() {
  if (!getCollab().mail.on) return [];
  try {
    const d = JSON.parse(fs.readFileSync(MAIL_FILE, 'utf8'));
    let plans = []; try { plans = JSON.parse(fs.readFileSync(PLAN_FILE, 'utf8')); } catch {}
    const have = new Set(plans.map((p) => p.collab?.url).filter(Boolean));
    return (d.mails || []).filter((m) => !have.has(m.url));
  } catch { return []; }
}

module.exports = { importCollabs, ignoreMail, readMailCands };
if (require.main === module) importCollabs().then((r) => { console.log(JSON.stringify(r, null, 2)); process.exit(0); });
