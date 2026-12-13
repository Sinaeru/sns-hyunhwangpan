const fs = require('fs');
const path = require('path');
const { DATA } = require('./browser');
const { categories, accountNames } = require('./config');
const { keywords } = require('./blogcheck');

// 콘텐츠 캘린더 기획 저장: 자동화 시스템\콘텐츠계획.json
const PLAN_FILE = path.join(DATA, '콘텐츠계획.json');
const STATUS = ['기획', '제작중', '예약', '완료'];
function savePlan({ action, id, item }, weekplan) {
  let plans = []; try { plans = JSON.parse(fs.readFileSync(PLAN_FILE, 'utf8')); } catch (e) { if (weekplan && e.code !== 'ENOENT') throw e; }
  if (action === 'nextDay') {
    const p = plans.find(x => x.id === id);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const date = tomorrow.toLocaleDateString('sv-SE');
    const { weeks } = JSON.parse(fs.readFileSync(path.join(DATA, '주간계획표.json'), 'utf8'));
    if (!p || !id || p.date !== date || p.kind !== '기획물' || p.bundle || ['예약','완료'].includes(p.status) ||
        !Object.values(weeks).some(w => w.status === '승인됨' && w.items.some(x => x.planId === id)))
      throw Error('제작 대상이 변경됐어요.');
    const bundle = item.bundle;
    if (!bundle || /[\\/:]/.test(bundle) || ['.', '..'].includes(bundle)) throw Error('bundle');
    const manifest = JSON.parse(fs.readFileSync(path.join(DATA, '배포', bundle, 'manifest.json'), 'utf8'));
    if (manifest.account !== p.account) throw Error('account');
    Object.assign(p, { bundle, status: '제작중', updated: new Date().toISOString() });
  } else if (action === 'delete') plans = plans.filter((p) => p.id !== id);
  else if (action === 'save') {
    const s = (v, n) => String(v ?? '').slice(0, n);
    const names = accountNames();
    const account = item.account || names[0];
    if (!names.includes(account)) throw new Error('accounts 폴더에 등록한 계정을 선택하세요.');
    const p = {
      id: /^[\w-]{4,40}$/.test(item.id || '') ? item.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      date: /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? item.date : (() => { throw new Error('date'); })(),
      time: /^\d{2}:\d{2}$/.test(item.time || '') ? item.time : '',
      account,
      blogId: item.platforms?.includes('블로그') ? s(item.blogId, 150) : '',
      status: STATUS.includes(item.status) ? item.status : '기획',
      title: s(item.title, 200),
      platforms: [...new Set((Array.isArray(item.platforms) ? item.platforms : []).map((x) => String(x).trim().slice(0, 30)).filter(Boolean))],
      bundle: item.bundle && fs.existsSync(path.join(DATA, '배포', path.basename(String(item.bundle)))) ? path.basename(String(item.bundle)) : '',
      memo: s(item.memo, 3000),
      work: item.work && categories.includes(item.work.cat) && /^\w{10,40}$/.test(item.work.id || '')
        ? { cat: item.work.cat, id: item.work.id, title: s(item.work.title, 200) } : null,
      kind: ['기획물', '수시글', '협업'].includes(item.kind) ? item.kind : '기획물',
      collab: item.kind === '협업' && item.collab ? {
        brand: s(item.collab.brand, 60), site: s(item.collab.site, 30),
        url: /^https?:\/\//.test(item.collab.url || '') ? s(item.collab.url, 500) : '',
        due: /^\d{4}-\d{2}-\d{2}$/.test(item.collab.due || '') ? item.collab.due : '',
        fee: Math.max(0, Math.min(1e9, Math.round(+item.collab.fee || 0))),
        price: Math.max(0, Math.min(1e9, Math.round(+item.collab.price || 0))),
        payDate: /^\d{4}-\d{2}-\d{2}$/.test(item.collab.payDate || '') ? item.collab.payDate : '',
        paid: !!item.collab.paid,
        stage: ['선정', '제품 받음', '작성 중', '검수 요청', '게시 완료', '결과 제출 완료'].includes(item.collab.stage) ? item.collab.stage : '선정',
      } : null,
      updated: new Date().toISOString(),
    };
    const kw = String(item.kw ?? '').split(/[\s,]+/).filter(Boolean).slice(0, 3).map((k) => s(k, 30));
    // 블로그 키워드는 올릴 곳에 블로그가 있을 때만 (클립 피드 확인은 비어 있으면 제목에서 뽑아 씀)
    p.kw = !p.platforms.includes('블로그') ? [] : kw.length ? kw : keywords(p.title);
    const i = plans.findIndex((x) => x.id === p.id);
    const old = i >= 0 ? plans[i] : null;
    // 자동으로 찾은 블로그 글은 유지 (키워드를 바꾸거나 [다시 찾기]를 누르면 지움)
    if (weekplan || old?.weekplan) p.weekplan = weekplan || old.weekplan;
    const resetBlog = item.clearBlog || (old && (old.account !== account || (old.blogId || '') !== p.blogId || old.kw?.join(' ') !== p.kw.join(' ')));
    if (old?.blog && !resetBlog && old.kw?.join(' ') === p.kw.join(' ')) p.blog = old.blog;
    if (old?.clipfeed && !item.clearBlog && old.kw?.join(' ') === p.kw.join(' ')) p.clipfeed = old.clipfeed;
    // 자동배포 기록은 날짜·시간·상태를 안 바꾸면 유지 (바꾸면 새 예약으로 다시 돈다). 배포 중엔 항상 유지
    // 올림 표시(posted): 팝업의 [올렸어요] 체크·링크. 자동으로 찾은 기록(auto)은 그녀가 끄지 않는 한 유지
    const posted = {};
    for (const n of p.platforms) {
      const was = old?.posted?.[n], got = item.posted?.[n];
      const url = /^https?:\/\//.test(got?.url || '') ? s(got.url, 500) : '';
      if (n === '블로그' && resetBlog && (old?.blog || was?.auto) && !got?.changed) continue;
      if (got?.on) posted[n] = { ...(was || {}), on: true, url: url || was?.url || '', at: was?.at || new Date().toISOString(), auto: !!was?.auto && !got.changed };
      else if (got && !got.on && was) posted[n] = { on: false, at: new Date().toISOString() }; // 직접 끔: 자동 확인이 다시 켜지 않게
    }
    if (Object.keys(posted).length) p.posted = posted;
    if (old?.warn) { p.warn = {}; for (const n of p.platforms) if (old.warn[n] && !posted[n]?.on) p.warn[n] = old.warn[n]; }
    if (old?.auto) p.auto = old.auto; // 가져오기로 들어온 협업 표시·가격 조사 여부 유지
    if (old?.priceTried) p.priceTried = true;
    if (old?.infoRead) p.infoRead = true;
    // [테스트] 콘텐츠 묶음 자동 만들기 기록: 예약 유지 + 같은 작업물일 때만 유지
    if (old?.autoBundle && p.status === '예약' && old.work?.id === p.work?.id && !(old.autoBundle.state === 'done' && !p.bundle)) p.autoBundle = old.autoBundle;
    if (old?.run &&(old.run.state === 'running' || (old.date === p.date && old.time === p.time && p.status === old.status))) p.run = old.run;
    if (i >= 0) plans[i] = p; else plans.push(p);
  } else throw new Error('action');
  fs.writeFileSync(PLAN_FILE, JSON.stringify(plans, null, 2));
}
module.exports = { savePlan, PLAN_FILE };
