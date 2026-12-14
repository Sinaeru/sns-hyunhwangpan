// [🤖 지금 만들기]: 계획 하나를 바로 만든다 (오늘 날짜·급한 글·협업 초안)
// 예약작업\next_day.js --id <계획 id> 를 백그라운드로 돌리고, 끝나면 결과(묶음/초안 연결 여부)를 기록한다.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { PLAN_FILE } = require('./plan');
const ROOT = path.resolve(__dirname, '..');
const running = new Set();

const load = () => JSON.parse(fs.readFileSync(PLAN_FILE, 'utf8'));
function mark(id, makeNow) {
  const plans = load();
  const p = plans.find(x => x.id === id);
  if (!p) return;
  p.makeNow = makeNow;
  fs.writeFileSync(PLAN_FILE, JSON.stringify(plans, null, 2));
}

function start(id, done) {
  const p = load().find(x => x.id === id);
  if (!p) throw Error('계획을 먼저 저장해 주세요.');
  if (p.bundle) throw Error('이미 콘텐츠 묶음이 연결돼 있어요.');
  if (p.kind !== '협업' && !p.cat && !p.weekplan) throw Error('제작법(카테고리)을 골라 저장해 주세요.');
  if (running.has(id) || p.makeNow?.state === 'making' && Date.now() - Date.parse(p.makeNow.at) < 3 * 3600e3) throw Error('지금 만드는 중이에요.');
  running.add(id);
  mark(id, { state: 'making', at: new Date().toISOString() });
  const child = spawn(process.execPath, [path.join(ROOT, '예약작업', 'next_day.js'), '--id', id], { cwd: ROOT, windowsHide: true, stdio: 'ignore' });
  const finish = () => {
    running.delete(id);
    try {
      const q = load().find(x => x.id === id);
      if (q && q.makeNow?.state === 'making') mark(id, { state: q.bundle || q.draft || q.doc ? 'done' : 'error', at: new Date().toISOString() });
    } catch {}
    done?.();
  };
  child.on('exit', finish);
  child.on('error', finish);
}
module.exports = { start };
