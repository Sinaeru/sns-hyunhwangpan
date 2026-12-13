// 예약 자동배포: 콘텐츠계획.json 에서 상태가 '예약'이고 시간이 된 기획을 배포한다.
// run.js --post (autopost.json 이 true 인 플랫폼은 게시까지) → check.js → 다 올라갔으면 상태 '완료'.
// 컴퓨터가 꺼져 있다가 3시간 넘게 지난 예약은 올리지 않고 '놓침'으로 표시한다 (뒤늦게 올라가지 않게).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { DATA, ROOT } = require('./browser');

const PLAN_FILE = path.join(DATA, '콘텐츠계획.json');
const LATE_MS = 3 * 3600 * 1000;
const read = () => { try { return JSON.parse(fs.readFileSync(PLAN_FILE, 'utf8')); } catch { return []; } };
// 다른 저장과 겹치지 않게: 매번 새로 읽고 그 항목의 run 만 바꿔서 쓴다
function setRun(id, run, extra = {}) {
  const plans = read();
  const p = plans.find((x) => x.id === id);
  if (!p) return;
  p.run = run; Object.assign(p, extra);
  fs.writeFileSync(PLAN_FILE, JSON.stringify(plans, null, 2));
}
const node = (args) => new Promise((res) => {
  const c = spawn(process.execPath, args, { cwd: ROOT, windowsHide: true });
  let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
  c.on('close', (code) => res({ code, out }));
});

let running = false;
async function tick(onChange) {
  if (running) return;
  const now = Date.now();
  const due = read().filter((p) => p.status === '예약' && p.time && !p.run && new Date(`${p.date}T${p.time}:00+09:00`).getTime() <= now);
  if (!due.length) return;
  running = true;
  try {
    for (const p of due) {
      const at = new Date().toISOString();
      if (now - new Date(`${p.date}T${p.time}:00+09:00`).getTime() > LATE_MS) { setRun(p.id, { state: 'missed', at }); onChange(); continue; }
      const dir = p.bundle && path.join(DATA, '배포', p.bundle);
      if (!dir || !fs.existsSync(path.join(dir, 'manifest.json'))) { setRun(p.id, { state: 'no-bundle', at }); onChange(); continue; }
      setRun(p.id, { state: 'running', at }); onChange();
      const r = await node(['run.js', dir, '--post']);
      fs.writeFileSync(path.join(dir, 'autorun.log'), r.out);
      await node(['check.js', dir]);
      const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
      const all = m.platforms.every((x) => m.status[x] === 'posted');
      setRun(p.id, { state: all ? 'done' : 'partial', at, finished: new Date().toISOString(), result: m.status }, all ? { status: '완료' } : {});
      onChange();
    }
  } finally { running = false; }
}

// 같은 서버에서 시작하는 run.js가 겹치지 않게 기존 예약과 잠금을 공유한다.
async function tryRun(job) {
  if (running) return false;
  running = true;
  try { await job(); return true; } finally { running = false; }
}
module.exports = { tick, tryRun };
