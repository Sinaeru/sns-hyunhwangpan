// 자막 구간에 맞춰 내 목소리 나레이션 만들기
// 사용: node tools/narrate_fit.js <groups.json> <출력폴더>
// groups: { profile?, maxSpeed?, groups:[{ a, b, say, show? }] }  a~b(초) 안에 들어가도록 속도를 필요한 만큼만 올림
const fs = require('fs'), path = require('path');
const [gp, outDir] = process.argv.slice(2);
const G = JSON.parse(fs.readFileSync(gp, 'utf8').replace(/^﻿/, ''));
fs.mkdirSync(outDir, { recursive: true });
const MV = 'http://127.0.0.1:5179';
const maxSpeed = G.maxSpeed || 1.3, lead = 0.05, tail = 0.12;
function wavDur(buf) { let p = 12, bps = 0; while (p + 8 <= buf.length) { const t = buf.toString('ascii', p, p + 4), n = buf.readUInt32LE(p + 4); if (t === 'fmt ') bps = buf.readUInt32LE(p + 16); if (t === 'data') return Math.min(n, buf.length - p - 8) / bps; p += 8 + n + (n & 1); } return 0; }
async function tts(text, speed, fresh) {
  const r = await fetch(MV + '/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, speed, profile: G.profile, seed: fresh ? 'new' : undefined }) });
  if (!r.ok) throw new Error(await r.text()); const buf = Buffer.from(await r.arrayBuffer()); return { buf, dur: wavDur(buf) };
}
(async () => {
  const report = [];
  for (const [k, g] of G.groups.entries()) {
    const win = g.b - g.a - lead - tail;
    let speed = 1, best = await tts(g.say, 1);
    for (let tries = 0; tries < 3 && best.dur > win; tries++) {
      speed = Math.min(maxSpeed, +(speed * best.dur / win * 1.03).toFixed(3));
      const r = await tts(g.say, speed, true);
      if (r.dur < best.dur) best = r;
      if (speed >= maxSpeed) break;
    }
    const file = path.join(outDir, `narr_${String(k + 1).padStart(2, '0')}.wav`); fs.writeFileSync(file, best.buf);
    const fit = best.dur <= win + 0.05;
    report.push({ n: k + 1, at: +(g.a + lead).toFixed(3), win: +win.toFixed(2), dur: +best.dur.toFixed(2), speed, fit, say: g.say, file });
    console.log(`${String(k + 1).padStart(2)} ${g.a.toFixed(2)}~${g.b.toFixed(2)} 자리 ${win.toFixed(2)}s · 목소리 ${best.dur.toFixed(2)}s · 속도 ${speed}${fit ? '' : ' ⚠ 넘침'} · ${g.say}`);
  }
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1));
})().catch(e => { console.error(e.message); process.exit(1); });
