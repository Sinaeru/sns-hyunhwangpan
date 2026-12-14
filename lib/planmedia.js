// [✏️ 콘텐츠 만들기] 📷 사진·영상 넣기: 계획 하나에 찍은 사진(캐러셀) 또는 영상을 받아 콘텐츠 묶음을 만들고 연결한다
// 파일은 데이터\원본\<계획 id>\ 에 carousel-01.jpg… 또는 video.mp4 로 저장 (초안.html·caption.txt는 그대로)
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { DATA, ROOT } = require('./config');
const { PLAN_FILE, savePlan } = require('./plan');
const MAP = { '인스타 피드': 'instagram', '인스타 릴스': 'instagram', '클립 영상': 'naverclip', '틱톡': 'tiktok', '유튜브': 'youtube' };
const plan = id => JSON.parse(fs.readFileSync(PLAN_FILE, 'utf8')).find(x => x.id === id);
const dirOf = id => path.join(DATA, '원본', path.basename(id));
const MEDIA = /^(carousel-\d+\.(png|jpe?g)|video\.(mp4|mov|m4v|webm))$/i;

// 파일 하나 받기. i = 1부터. 1번이 오면 예전 사진·영상을 지우고 새로 받는다
function receive(req, id, name, i) {
  return new Promise((ok, fail) => {
    if (!/^[\w-]{4,40}$/.test(id || '') || !plan(id)) return fail(Error('계획을 찾지 못했어요.'));
    const ext = (path.extname(String(name || '')).toLowerCase().match(/^\.(png|jpe?g|mp4|mov|m4v|webm)$/) || [])[0];
    if (!ext) return fail(Error('사진(jpg·png) 또는 영상(mp4·mov)만 넣을 수 있어요.'));
    const n = Math.max(1, Math.min(20, parseInt(i, 10) || 1));
    const dir = dirOf(id);
    fs.mkdirSync(dir, { recursive: true });
    if (n === 1) for (const f of fs.readdirSync(dir)) if (MEDIA.test(f)) fs.rmSync(path.join(dir, f), { force: true });
    const video = /mp4|mov|m4v|webm/.test(ext);
    const file = path.join(dir, video ? 'video' + ext : 'carousel-' + String(n).padStart(2, '0') + (ext === '.jpeg' ? '.jpg' : ext));
    const out = fs.createWriteStream(file);
    let size = 0;
    req.on('data', c => { size += c.length; if (size > 4 * 1024 ** 3) { req.destroy(); out.destroy(); fs.rmSync(file, { force: true }); fail(Error('파일이 너무 커요.')); } });
    req.pipe(out);
    out.on('finish', () => size ? ok(path.basename(file)) : fail(Error('파일이 비어 있어요.')));
    out.on('error', fail);
    req.on('error', fail);
  });
}

// 묶음 만들기: { id, caption }
function make(input) {
  const id = String(input?.id || '');
  const p = plan(id);
  if (!p) throw Error('계획을 찾지 못했어요.');
  if (p.bundle) throw Error('이미 콘텐츠 묶음이 연결돼 있어요.');
  const dir = dirOf(id);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => MEDIA.test(f)).sort() : [];
  const video = files.find(f => f.startsWith('video.'));
  if (!files.length) throw Error('사진이나 영상을 먼저 넣어 주세요.');
  const only = [...new Set((p.platforms || []).filter(n => MAP[n] && (video ? n !== '인스타 피드' : !['인스타 릴스', '클립 영상', '틱톡', '유튜브'].includes(n))).map(n => MAP[n]))];
  if (!only.length) throw Error(video ? '영상을 올릴 곳(인스타 릴스·클립 영상·틱톡·유튜브)을 계획에서 골라 주세요.' : '사진을 올릴 곳(인스타 피드)을 계획에서 골라 주세요.');
  const caption = String(input.caption || '').trim();
  if (!caption) throw Error('캡션을 적어 주세요.');
  fs.writeFileSync(path.join(dir, 'caption.txt'), caption);
  const args = ['make.js', '--account', p.account, '--slug', id, '--caption', path.join(dir, 'caption.txt'), '--only', only.join(',')];
  if (video) args.push('--video', path.join(dir, video)); else args.push('--from', dir);
  if (p.title) args.push('--title', p.title.slice(0, 90));
  return new Promise((ok, fail) => execFile(process.execPath, args, { cwd: ROOT, timeout: 600000, windowsHide: true, maxBuffer: 1 << 20 },
    (e, so, se) => {
      const text = String(so || '') + String(se || '');
      if (e) return fail(Error(String(se || e.message || '').trim().split('\n').slice(-3).join(' ')));
      const made = (text.match(/배포 묶음 완성: (.+)/) || [])[1];
      if (!made) return fail(Error(text.trim().slice(-200)));
      const bundle = path.basename(made.trim());
      try {
        const mf = path.join(made.trim(), 'manifest.json'); // 블로그 등 직접 올릴 곳은 계획 창에서 체크
        const m = JSON.parse(fs.readFileSync(mf, 'utf8')); m.manualKeys = []; fs.writeFileSync(mf, JSON.stringify(m, null, 2));
        savePlan({ action: 'link', id, item: { bundle } });
      } catch (err) { return fail(err); }
      ok(bundle);
    }));
}

module.exports = { receive, make };
