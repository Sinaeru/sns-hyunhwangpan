// [영상으로 묶음 만들기]: 현황판에서 고른 영상을 받아 저장하고 make.js로 콘텐츠 묶음을 만든다 (미러링)
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { DATA, ROOT } = require('./config');
const DIR = path.join(DATA, '원본', '업로드');
const PLATFORMS = ['instagram', 'naverclip', 'tiktok', 'youtube'];

// 영상 파일 받기: 본문을 그대로 파일로 저장 (최대 4GB)
function receive(req, name) {
  return new Promise((ok, fail) => {
    const ext = (path.extname(String(name || '')).toLowerCase().match(/^\.(mp4|mov|m4v|webm)$/) || ['.mp4'])[0];
    const base = path.basename(String(name || 'video'), path.extname(String(name || ''))).replace(/[\\/:*?"<>|#%\s]+/g, '_').slice(0, 40) || 'video';
    fs.mkdirSync(DIR, { recursive: true });
    const file = path.join(DIR, new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '_' + base + ext);
    const out = fs.createWriteStream(file);
    let size = 0;
    req.on('data', c => { size += c.length; if (size > 4 * 1024 ** 3) { req.destroy(); out.destroy(); fs.rmSync(file, { force: true }); fail(Error('영상이 너무 커요 (4GB 이하).')); } });
    req.pipe(out);
    out.on('finish', () => size ? ok(path.basename(file)) : fail(Error('영상 파일이 비어 있어요.')));
    out.on('error', fail);
    req.on('error', fail);
  });
}

// 묶음 만들기: { account, file, title, caption, platforms }
function make(input) {
  const file = path.join(DIR, path.basename(String(input.file || '')));
  if (!input.file || !fs.existsSync(file)) throw Error('영상을 먼저 올려 주세요.');
  const platforms = (Array.isArray(input.platforms) ? input.platforms : []).filter(p => PLATFORMS.includes(p));
  if (!platforms.length) throw Error('자동으로 올릴 곳을 하나 이상 골라 주세요.');
  const caption = String(input.caption || '').trim();
  if (!caption) throw Error('캡션을 적어 주세요.');
  const capFile = file.replace(/\.[^.]+$/, '_캡션.txt');
  fs.writeFileSync(capFile, caption);
  const title = String(input.title || '').trim().slice(0, 90);
  const args = ['make.js', '--account', String(input.account || ''), '--video', file, '--caption', capFile,
    '--only', platforms.join(','), '--slug', (title || path.basename(file, path.extname(file))).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40)];
  if (title) args.push('--title', title);
  return new Promise((ok, fail) => execFile(process.execPath, args, { cwd: ROOT, timeout: 600000, windowsHide: true, maxBuffer: 1 << 20 },
    (e, so, se) => {
      const text = String(so || '') + String(se || '');
      if (e) return fail(Error((se || e.message || '').toString().trim().split('\n').slice(-3).join(' ')));
      const dir = (text.match(/배포 묶음 완성: (.+)/) || [])[1];
      if (dir) { // 당근 등 직접 올릴 곳은 계획 창에서 체크하므로 묶음의 수동 체크 칸은 비운다
        const mf = path.join(dir.trim(), 'manifest.json');
        try { const m = JSON.parse(fs.readFileSync(mf, 'utf8')); m.manualKeys = []; fs.writeFileSync(mf, JSON.stringify(m, null, 2)); } catch {}
      }
      ok(dir ? path.basename(dir.trim()) : text.trim().slice(-200));
    }));
}

module.exports = { receive, make };
