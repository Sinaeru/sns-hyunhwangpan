// 숏츠 편집기 로컬 서버: 정적 파일 + Windows TTS(wav) API. 의존성 없음.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, exec } = require('child_process');

const PORT = Number(process.env.PORT) || 5178;
const ROOT = path.join(__dirname, 'public');
const CACHE = path.join(__dirname, 'tts-cache');
fs.mkdirSync(CACHE, { recursive: true });

// ---------- TTS worker (persistent PowerShell) ----------
let worker = null, buf = '', queue = [], busy = null;
function startWorker() {
  worker = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'tts-worker.ps1')], { stdio: ['pipe', 'pipe', 'pipe'] });
  worker.stdout.setEncoding('utf8');
  worker.stdout.on('data', d => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
      if (!busy) continue;
      const job = busy; busy = null;
      if (line.startsWith('OK ')) job.resolve(line.slice(3)); else job.reject(new Error(line.slice(4) || line));
      pump();
    }
  });
  worker.stderr.on('data', d => process.stderr.write('[tts] ' + d));
  worker.on('error', e => { worker = null; if (busy) { busy.reject(new Error('기본 TTS는 윈도우에서만 돼요: ' + e.message)); busy = null; } queue.splice(0).forEach(j => j.reject(new Error('기본 TTS 없음'))); });
  worker.on('exit', () => { worker = null; if (busy) { busy.reject(new Error('TTS worker exited')); busy = null; } setTimeout(pump, 200); });
}
function pump() {
  if (busy || !queue.length) return;
  if (!worker) startWorker();
  busy = queue.shift();
  worker.stdin.write(JSON.stringify(busy.payload) + '\n', 'utf8');
}
function ttsJob(payload) { return new Promise((resolve, reject) => { queue.push({ payload, resolve, reject }); pump(); }); }

let voicesCache = null;
async function getVoices() {
  if (voicesCache) return voicesCache;
  const s = await ttsJob({ cmd: 'voices' });
  voicesCache = s.split(';').filter(Boolean).map(v => { const [name, lang] = v.split('|'); return { name, lang }; });
  return voicesCache;
}

// ---------- 내 목소리(my-voice 대시보드, GPT-SoVITS) ----------
const MYVOICE = 'http://127.0.0.1:5179';
const MYVOICE_NAME = '내 목소리 (GPT-SoVITS)';
async function myVoiceState() {
  try { const r = await fetch(MYVOICE + '/api/state', { signal: AbortSignal.timeout(800) }); return r.ok ? await r.json() : null; } catch { return null; }
}
// 목소리 버전마다 "내 목소리 · 버전이름" 항목. 예전 이름(MYVOICE_NAME)은 지금 고른 버전.
const MV_PREFIX = '내 목소리 · ';
function myVoiceProfiles(st) {
  if (!st || !st.profiles) return [];
  return Object.entries(st.profiles).filter(([, p]) => p.hasRef).map(([id, p]) => ({ id, name: MV_PREFIX + p.name, active: id === st.active }));
}
async function synthMyVoice({ text, rate = 0, pitch = 0, voice }) {
  const st = await myVoiceState();
  if (!st) throw new Error('내 목소리 프로그램이 꺼져 있어요 (my-voice\\start.bat 실행)');
  let profile = st.active;
  if (voice && voice.startsWith(MV_PREFIX)) { const m = myVoiceProfiles(st).find(p => p.name === voice); if (!m) throw new Error('그 목소리 버전을 찾지 못했어요. 음성 목록을 새로고침해 주세요.'); profile = m.id; }
  const pinfo = st.profiles ? st.profiles[profile] : null;
  // 편집기 속도(-10~10) → 배속, 높낮이(-30~30%) → 반음
  const speed = +(1 + (Number(rate) || 0) * 0.05).toFixed(2);
  const semis = +((Number(pitch) || 0) / 5).toFixed(1);
  const key = crypto.createHash('sha1').update(JSON.stringify(['mv', text, speed, semis, st.version, st.settings, profile, pinfo])).digest('hex');
  const out = path.join(CACHE, key + '.wav');
  if (fs.existsSync(out) && fs.statSync(out).size > 100) return out;
  const r = await fetch(MYVOICE + '/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, speed, pitch: semis, profile }) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || '내 목소리 생성 실패'); }
  fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
  return out;
}

const inflight = new Map();
async function synth({ text, voice = '', rate = 0, pitch = 0 }) {
  text = String(text || '').trim();
  if (!text) throw new Error('empty text');
  if (voice === MYVOICE_NAME || voice.startsWith(MV_PREFIX)) return synthMyVoice({ text, rate, pitch, voice });
  rate = Math.max(-10, Math.min(10, Math.round(Number(rate) || 0)));
  pitch = Math.max(-50, Math.min(50, Math.round(Number(pitch) || 0)));
  const key = crypto.createHash('sha1').update(JSON.stringify([text, voice, rate, pitch])).digest('hex');
  const out = path.join(CACHE, key + '.wav');
  if (fs.existsSync(out) && fs.statSync(out).size > 100) return out;
  if (inflight.has(key)) return inflight.get(key);
  const p = ttsJob({ text, voice, rate, pitch, out }).then(() => out).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

const os = require('os');
const RENDER = path.join(__dirname, 'render-tmp'); fs.mkdirSync(RENDER, { recursive: true });
const jobs = new Map();
const readBuf = req => new Promise((res, rej) => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => res(Buffer.concat(c))); req.on('error', rej); });
function uniquePath(dir, base, ext) { let p = path.join(dir, base + ext), n = 2; while (fs.existsSync(p)) p = path.join(dir, `${base} (${n++})${ext}`); return p; }
async function handleRender(req, res, url) {
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
  const op = url.pathname.slice('/api/render/'.length); const id = url.searchParams.get('job'); const job = jobs.get(id);
  try {
    if (op === 'start') {
      const b = JSON.parse((await readBuf(req)).toString('utf8'));
      const jid = crypto.randomBytes(6).toString('hex'); const dir = path.join(RENDER, jid); fs.mkdirSync(dir, { recursive: true });
      jobs.set(jid, { dir, name: String(b.name || 'shorts').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80), fps: +b.fps || 30, frames: 0, proc: null, err: '' });
      return send(200, { job: jid });
    }
    if (!job) return send(404, { error: '내보내기 작업이 없어요' });
    if (op === 'audio') { fs.writeFileSync(path.join(job.dir, 'audio.wav'), await readBuf(req)); return send(200, { ok: true }); }
    if (op === 'frame') {
      const buf = await readBuf(req);
      if (!job.proc) {
        job.out = path.join(job.dir, 'out.mp4');
        job.proc = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(job.fps), '-c:v', 'mjpeg', '-i', '-',
          '-i', path.join(job.dir, 'audio.wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-profile:v', 'high',
          '-pix_fmt', 'yuv420p', '-r', String(job.fps), '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', job.out]);
        job.proc.stderr.on('data', d => { job.err += d; });
        job.proc.stdin.on('error', e => { job.err += '\nstdin: ' + e.message; job.dead = true; }); // 취소·ffmpeg 종료 뒤 늦게 온 프레임 때문에 서버가 죽지 않게
        job.done = new Promise(r => job.proc.on('exit', c => { job.dead = true; r(c); }));
      }
      if (job.dead) return send(410, { error: '인코더가 멈췄어요: ' + job.err.slice(-300) });
      if (!job.proc.stdin.write(buf)) await new Promise(r => { job.proc.stdin.once('drain', r); job.proc.once('exit', r); });
      job.frames++; return send(200, { ok: true });
    }
    if (op === 'finish') {
      if (!job.proc) return send(400, { error: '프레임이 없어요' });
      job.proc.stdin.end(); const code = await job.done;
      if (code !== 0) { jobs.delete(id); return send(500, { error: 'ffmpeg 실패: ' + job.err.slice(-400) }); }
      const dl = path.join(os.homedir(), 'Downloads'); const dst = uniquePath(dl, job.name, '.mp4');
      fs.copyFileSync(job.out, dst); fs.rmSync(job.dir, { recursive: true, force: true }); jobs.delete(id);
      exec(`explorer /select,"${dst}"`);
      return send(200, { file: dst, frames: job.frames });
    }
    if (op === 'cancel') { job.dead = true; try { job.proc && job.proc.stdin.destroy(); job.proc && job.proc.kill(); } catch { } fs.rmSync(job.dir, { recursive: true, force: true }); jobs.delete(id); return send(200, { ok: true }); }
    send(404, { error: 'unknown' });
  } catch (e) { send(500, { error: e.message }); }
}

function readBody(req) {
  return new Promise((res, rej) => { let s = ''; req.setEncoding('utf8'); req.on('data', d => { s += d; if (s.length > 1e6) req.destroy(); }); req.on('end', () => res(s)); req.on('error', rej); });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/voices') {
      const v = [...await getVoices()];
      const mv = await myVoiceState();
      if (mv) v.unshift(...myVoiceProfiles(mv).map(p => ({ name: p.name, lang: 'ko-KR', ready: mv.engine === 'ready' })));
      res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(v));
    }
    if (url.pathname === '/api/tts' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req) || '{}');
      const file = await synth(body);
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' });
      return fs.createReadStream(file).pipe(res);
    }
    // ---------- 소리 배속(음높이 유지): wav를 받아 ffmpeg atempo로 빠르기만 바꿔서 돌려줌 ----------
    if (url.pathname === '/api/atempo' && req.method === 'POST') {
      const rate = Math.max(0.5, Math.min(2, Number(url.searchParams.get('rate')) || 1));
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atempo-')); const inp = path.join(dir, 'in'), out = path.join(dir, 'out.wav');
      fs.writeFileSync(inp, await readBuf(req));
      await new Promise((ok, bad) => { const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', inp, '-af', `atempo=${rate}`, '-c:a', 'pcm_s16le', out]); let e = ''; p.stderr.on('data', d => e += d); p.on('exit', c => c === 0 ? ok() : bad(new Error(e))); });
      const buf = fs.readFileSync(out); fs.rmSync(dir, { recursive: true, force: true });
      res.writeHead(200, { 'Content-Type': 'audio/wav' }); return res.end(buf);
    }
    // ---------- 고화질 내보내기: 브라우저가 프레임(JPEG)을 한 장씩 보내면 ffmpeg(libx264)로 압축 ----------
    if (url.pathname.startsWith('/api/render/')) return handleRender(req, res, url);
    // 자동 생성한 프로젝트 zip 제공 (projects 폴더, .zip만)
    if (url.pathname.startsWith('/projects/')) {
      const name = path.basename(decodeURIComponent(url.pathname));
      const f = path.join(__dirname, 'projects', name);
      if (!name.endsWith('.zip') || !fs.existsSync(f)) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Cache-Control': 'no-store' }); return fs.createReadStream(f).pipe(res);
    }
    let p = decodeURIComponent(url.pathname);
    if (p === '/') p = '/index.html';
    const f = path.normalize(path.join(ROOT, p));
    if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    fs.stat(f, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      fs.createReadStream(f).pipe(res);
    });
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(String(e.message || e));
  }
});

// 이미 편집기가 켜져 있으면(포트 사용 중) 새로 켜지 말고 브라우저만 열기
server.on('error', e => {
  if (e.code !== 'EADDRINUSE') throw e;
  const u = `http://localhost:${PORT}/`;
  console.log('편집기가 이미 켜져 있어요. 브라우저만 엽니다: ' + u);
  if (!process.argv.includes('--no-open')) exec(`start "" "${u}"`);
  setTimeout(() => process.exit(0), 1500);
});
server.listen(PORT, '127.0.0.1', () => {
  const u = `http://localhost:${PORT}/`;
  console.log('숏츠 편집기 실행 중: ' + u);
  if (!process.argv.includes('--no-open')) exec(`start "" "${u}"`);
});
