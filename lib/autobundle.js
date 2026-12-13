// [테스트 12-11] 작업물을 고른 기획을 '예약'으로 바꾸면 콘텐츠 묶음을 자동으로 만들어 연결한다.
// 원본 = 자동화 시스템\원본\<작업물 id>\  (carousel-01.png… 또는 video.mp4 + caption.txt)
// 원본이 없으면 plan.autoBundle = {state:'no-source'} → 캘린더에 "원본 없음" 표시 (Claude에게 넣어 달라고 하면 됨)
// 되돌리기: 백업\2026-12-11_콘텐츠묶음자동_전 참고
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { DATA } = require('./browser');

const PLAN_FILE = path.join(DATA, '콘텐츠계획.json');
const SRC = path.join(DATA, '원본');
const ROOT = path.join(__dirname, '..');
const MAP = { '인스타 피드': 'instagram', '인스타 릴스': 'instagram', '클립 영상': 'naverclip', '틱톡': 'tiktok', '유튜브': 'youtube' };
let running = false;

const read = () => { try { return JSON.parse(fs.readFileSync(PLAN_FILE, 'utf8')); } catch { return []; } };
function update(id, fn) {
  const plans = read(); const p = plans.find((x) => x.id === id); if (!p) return;
  fn(p); fs.writeFileSync(PLAN_FILE, JSON.stringify(plans, null, 2));
}

async function check(onChange) {
  if (running) return; running = true;
  try {
    for (const p of read()) {
      if (p.status !== '예약' || !p.work || p.bundle) continue;
      if (p.autoBundle?.state === 'making' || p.autoBundle?.state === 'error') continue;
      const src = path.join(SRC, p.work.id);
      const files = fs.existsSync(src) ? fs.readdirSync(src) : [];
      const imgs = files.filter((f) => /^carousel-\d+\.(png|jpe?g)$/i.test(f));
      const video = files.find((f) => /^video\.(mp4|mov)$/i.test(f));
      const cap = path.join(src, 'caption.txt');
      if ((!imgs.length && !video) || !fs.existsSync(cap)) {
        if (p.autoBundle?.state !== 'no-source') { update(p.id, (x) => { x.autoBundle = { state: 'no-source', at: new Date().toISOString() }; }); onChange?.(); }
        continue;
      }
      const only = [...new Set(p.platforms.map((n) => MAP[n]).filter(Boolean))];
      if (!only.length) {
        update(p.id, (x) => { x.autoBundle = { state: 'no-platform', at: new Date().toISOString() }; }); onChange?.(); continue;
      }
      update(p.id, (x) => { x.autoBundle = { state: 'making', at: new Date().toISOString() }; }); onChange?.();
      const args = ['make.js', '--account', p.account || require('./config').accountNames()[0] || '', '--caption', cap, '--only', only.join(','), '--slug', p.work.title.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30)];
      if (imgs.length) args.push('--from', src);
      if (video) args.push('--video', path.join(src, video));
      const out = await new Promise((ok) => execFile(process.execPath, args, { cwd: ROOT, timeout: 600000 }, (e, so, se) => ok({ e, so: String(so), se: String(se) })));
      const m = out.so.match(/배포 묶음 완성: (.+)/);
      const name = m && path.basename(m[1].trim());
      update(p.id, (x) => {
        if (name && fs.existsSync(path.join(DATA, '배포', name))) { x.bundle = name; x.autoBundle = { state: 'done', bundle: name, at: new Date().toISOString() }; }
        else x.autoBundle = { state: 'error', msg: (out.se || out.e?.message || '').slice(0, 300), at: new Date().toISOString() };
      });
      onChange?.();
    }
  } finally { running = false; }
}
module.exports = { check, SRC };
