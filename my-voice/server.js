// 내 목소리 TTS 대시보드 서버
// - 목소리 "버전"(녹음 묶음)마다 녹음·참조·학습 모델을 따로 보관
// - GPT-SoVITS(api_v2, CPU) 실행·중계, 버전별 학습(tools/train.py), 후처리(ffmpeg)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, exec } = require('child_process');

const PORT = 5179, ENGINE = 'http://127.0.0.1:9880';
const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const REC = path.join(ROOT, 'recordings');
const CACHE = path.join(ROOT, 'cache');
const OUT = path.join(ROOT, 'output');
const STATE_FILE = path.join(ROOT, 'state.json');
const PY = path.join(ROOT, '.venv', 'Scripts', 'python.exe');
const BASE_GPT = path.join(ROOT, 'GPT-SoVITS', 'GPT_SoVITS', 'pretrained_models', 's1v3.ckpt');
const BASE_SOVITS = path.join(ROOT, 'GPT-SoVITS', 'GPT_SoVITS', 'pretrained_models', 'v2Pro', 's2Gv2ProPlus.pth');
for (const d of [REC, CACHE, OUT]) fs.mkdirSync(d, { recursive: true });

const DEFAULT_SENTENCES = [
  '안녕하세요, 오늘은 아이랑 집에서 해 본 걸 알려 드릴게요.', '이거 하나면 아침 준비가 정말 편해져요.', '생각보다 너무 간단해서 깜짝 놀랐어요.',
  '준비물은 딱 세 가지면 충분해요.', '먼저 재료를 깨끗하게 씻어 주세요.', '에어프라이어에 넣고 십 분만 기다리면 끝이에요.',
  '아이가 한 입 먹더니 또 달라고 하더라고요.', '솔직히 처음엔 반신반의했는데요, 결과는 대만족이에요.', '가격은 생각보다 착해서 부담이 없었어요.',
  '주말에 가족끼리 가기 딱 좋은 곳이에요.', '주차도 편하고 아이 놀이 공간도 넓었어요.', '이건 진짜 육아 필수템이라고 말하고 싶어요.',
  '오늘 하루도 정말 정신없이 지나갔네요.', '여러분은 어떤 걸 더 좋아하세요?', '댓글로 여러분의 꿀팁도 알려 주세요!',
  '저장해 두면 나중에 꼭 쓸 일이 생길 거예요.', '사용해 보니 장점이 확실히 느껴졌어요.', '다만 아쉬운 점도 하나 있었는데요.',
  '크기가 작아서 어디든 들고 다니기 좋아요.', '세척도 쉬워서 매일 쓰기 편하더라고요.', '아이 피부에 닿는 거라 더 꼼꼼하게 골랐어요.',
  '날씨가 추워지니까 따뜻한 국물이 생각나요.', '오늘 저녁 메뉴는 이걸로 정했어요.', '엄마표 간식, 어렵지 않으니까 같이 해 봐요.',
  '우리 아이는 이 장난감을 제일 좋아해요.', '한 번 써 보면 다른 건 못 쓰겠더라고요.', '정말 신기하죠? 저도 처음 봤을 때 놀랐어요.',
  '이번 주말에는 어디로 나들이 갈까요?', '와, 이 정도면 완전 성공이에요!', '천천히, 하나씩 따라 하시면 돼요.',
  '잠깐만요, 이 부분이 제일 중요해요.', '마지막으로 한 가지만 더 말씀드릴게요.', '링크는 프로필에 남겨 둘게요.',
  '오늘 영상이 도움이 되셨으면 좋겠어요.', '다음에 더 좋은 정보로 찾아올게요.', '아이가 잠든 밤, 조용히 커피 한 잔 마셔요.',
  '사진보다 실물이 훨씬 예뻐요.', '이 조합은 정말 실패가 없어요.', '처음 해 보는 분들도 쉽게 따라 할 수 있어요.', '그럼 오늘도 행복한 하루 보내세요!',
];
// (선택) CosyVoice3 엔진: 이 폴더 옆 cosyvoice 폴더에 있을 때만 씀. 기본 엔진은 Voicebox(Qwen3-TTS)
const COSY_DIR = path.join(ROOT, '..', 'cosyvoice'), COSY = 'http://127.0.0.1:9881';
// .venv-xpu = 내장그래픽(Intel Arc)용 torch: 한 줄 15~20초(CPU 1~2분). 없으면 CPU용 .venv
const COSY_PY = [path.join(COSY_DIR, '.venv-xpu', 'Scripts', 'python.exe'), path.join(COSY_DIR, '.venv', 'Scripts', 'python.exe')].find(f => fs.existsSync(f)) || '';
const DEFAULT_SETTINGS = { engine: 'qwen', speed: 1, pitch: 0, temperature: 1, top_k: 15, top_p: 1, denoise: false, normalize: true, dict: [['GPT', '지피티'], ['TTS', '티티에스'], ['MP4', '엠피포']] };
const newProfile = name => ({ name, created: Date.now(), recs: {}, ref: { main: null, aux: [] }, model: null, useModel: true });

let state = { sentences: DEFAULT_SENTENCES, settings: DEFAULT_SETTINGS, version: 1, active: 'v1', profiles: { v1: newProfile('1차 녹음') } };
try { state = { ...state, ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) }; state.settings = { ...DEFAULT_SETTINGS, ...state.settings }; } catch { }
const saveState = () => fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));
const bumpVersion = () => { state.version = (state.version || 1) + 1; };
const prof = (id = state.active) => { const p = state.profiles[id]; if (!p) throw new Error('없는 목소리 버전이에요: ' + id); return p; };
const recDir = id => { const d = path.join(REC, id); fs.mkdirSync(d, { recursive: true }); return d; };

// ---------- 엔진(GPT-SoVITS) ----------
let engine = { status: 'starting', log: [], weights: { gpt: BASE_GPT, sovits: BASE_SOVITS } }, child = null;
function startEngine() {
  engine.status = 'starting'; engine.weights = { gpt: BASE_GPT, sovits: BASE_SOVITS };
  child = spawn(PY, [path.join(ROOT, 'run_api.py')], { cwd: ROOT, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
  const onData = d => { const s = d.toString(); engine.log.push(s); if (engine.log.length > 200) engine.log.shift(); if (/Uvicorn running/.test(s)) { engine.status = 'ready'; console.log('목소리 엔진 준비 완료'); } };
  child.stdout.on('data', onData); child.stderr.on('data', onData);
  child.on('exit', code => { engine.status = 'stopped'; console.log('목소리 엔진 종료', code); });
}
let cosy = { status: COSY_PY ? 'starting' : 'missing', log: [], device: '' }, cosyChild = null;
function startCosy() {
  if (cosy.status === 'missing') return;
  cosy.status = 'starting';
  cosyChild = spawn(COSY_PY, ['-u', path.join(COSY_DIR, 'cosy_api.py')], { cwd: COSY_DIR, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
  const onData = d => { const s = d.toString(); cosy.log.push(s); if (cosy.log.length > 200) cosy.log.shift(); const m = s.match(/COSY READY.*device=(\w+)/); if (m) { cosy.status = 'ready'; cosy.device = m[1]; console.log('CosyVoice 엔진 준비 완료'); } };
  cosyChild.stdout.on('data', onData); cosyChild.stderr.on('data', onData);
  cosyChild.on('exit', code => { cosy.status = 'stopped'; console.log('CosyVoice 엔진 종료', code); });
}
const VOICEBOX = 'http://127.0.0.1:17493';
const QWEN_SIZE = '0.6B'; // 1.7B보다 약 25% 빠르고 소리 차이 작음
// Voicebox 서버 위치: 환경변수 VOICEBOX_EXE > 윈도우 기본 설치 위치 > 맥 앱 안
const QWEN_EXE = [process.env.VOICEBOX_EXE, path.join(process.env.LOCALAPPDATA || '', 'Voicebox', 'voicebox-server.exe'), '/Applications/Voicebox.app/Contents/MacOS/voicebox-server', path.join(require('os').homedir(), 'Applications/Voicebox.app/Contents/MacOS/voicebox-server')].find(f => f && fs.existsSync(f)) || '';
const QWEN_DATA = path.join(ROOT, 'voicebox-data');
const qwen = { status: fs.existsSync(QWEN_EXE) ? 'starting' : 'missing' };
const qwenLog = [];
let qwenChild = null;
function logQwen(data) {
  qwenLog.push(String(data));
  if (qwenLog.length > 200) qwenLog.shift();
}
async function startQwen() {
  if (qwen.status === 'missing') return;
  if (!state.qwenMigrated) {
    if (state.settings.engine === 'cosy') state.settings.engine = 'qwen';
    state.qwenMigrated = true;
    saveState();
  }
  fs.mkdirSync(QWEN_DATA, { recursive: true });
  async function check(first = false) {
    try {
      const r = await fetch(VOICEBOX + '/profiles');
      await r.body?.cancel();
      qwen.status = r.status === 200 ? 'ready' : 'starting';
    } catch {
      if (first) {
        qwenChild = spawn(QWEN_EXE, ['--port', '17493', '--data-dir', QWEN_DATA], { windowsHide: true });
        qwenChild.stdout.on('data', logQwen);
        qwenChild.stderr.on('data', logQwen);
        qwenChild.on('error', logQwen);
        qwenChild.on('close', code => {
          logQwen('Voicebox exit: ' + code);
          qwenChild = null;
          qwen.status = 'stopped';
        });
      } else if (!qwenChild || qwen.status === 'ready') qwen.status = 'stopped';
    }
    setTimeout(check, qwen.status === 'ready' ? 5000 : 1000).unref();
  }
  await check(true);
}
function engineOf(e) { e ||= state.settings.engine;
  if (e === 'qwen' && qwen.status !== 'missing') return 'qwen';
  return (e === 'qwen' || e === 'cosy') && cosy.status !== 'missing' ? 'cosy' : 'sovits';
}
let qwenChain = Promise.resolve();
const qwenSerial = fn => { const p = qwenChain.then(fn); qwenChain = p.catch(() => {}); return p; };
let cosyChain = Promise.resolve();
const cosySerial = fn => { const p = cosyChain.then(fn, fn); cosyChain = p.catch(() => { }); return p; };
let chain = Promise.resolve();
const serial = fn => { const p = chain.then(fn, fn); chain = p.catch(() => { }); return p; };
async function useWeights(gpt, sovits) {
  if (engine.weights.gpt !== gpt) {
    const r = await fetch(`${ENGINE}/set_gpt_weights?weights_path=${encodeURIComponent(gpt)}`); if (!r.ok) throw new Error('GPT 모델 불러오기 실패: ' + await r.text());
    engine.weights.gpt = gpt;
  }
  if (engine.weights.sovits !== sovits) {
    const r = await fetch(`${ENGINE}/set_sovits_weights?weights_path=${encodeURIComponent(sovits)}`); if (!r.ok) throw new Error('SoVITS 모델 불러오기 실패: ' + await r.text());
    engine.weights.sovits = sovits;
  }
}

// ---------- 학습 ----------
let training = null; // {pid, proc, step, total, label, log[], started, error, done}
function startTraining(pid, s2 = 8, s1 = 15) {
  if (training && !training.done) throw new Error('이미 학습 중이에요');
  const p = prof(pid); const n = Object.keys(p.recs).length;
  if (n < 10) throw new Error(`녹음이 ${n}개예요. 10개 이상 녹음한 뒤 학습해 주세요.`);
  saveState();
  const proc = spawn(PY, ['-u', path.join(ROOT, 'tools', 'train.py'), pid, String(s2), String(s1)], { cwd: ROOT, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
  training = { pid, proc, step: 0, total: 6, label: '시작', log: [], started: Date.now(), error: null, done: false, epoch: '' };
  const logf = fs.createWriteStream(path.join(ROOT, `logs_train_${pid}.txt`));
  const onData = d => {
    const s = d.toString(); logf.write(s); training.log.push(s); if (training.log.length > 300) training.log.shift();
    for (const line of s.split(/\r?\n|\r/)) {
      let m;
      if ((m = line.match(/^@@STEP (\d+)\/(\d+) (.*)$/))) { training.step = +m[1]; training.total = +m[2]; training.label = m[3]; training.epoch = ''; }
      else if ((m = line.match(/^@@DONE (.*)$/))) {
        const r = JSON.parse(m[1]); const pp = prof(pid);
        pp.model = { gpt: r.gpt, sovits: r.sovits, at: Date.now(), recCount: r.recCount, s2Epochs: r.s2Epochs, s1Epochs: r.s1Epochs }; pp.useModel = true;
        bumpVersion(); saveState(); training.done = true; training.label = '완료';
      }
      else if ((m = line.match(/Epoch (\d+)\s*[:/]?/i)) || (m = line.match(/epoch[= ](\d+)/i))) training.epoch = m[1];
    }
  };
  proc.stdout.on('data', onData); proc.stderr.on('data', onData);
  proc.on('exit', code => { logf.end(); if (!training.done) { training.done = true; training.error = code === null ? '중지됨' : `학습 실패 (코드 ${code}). logs_train_${pid}.txt를 확인해 주세요.`; } });
}

// ---------- 오디오 도구 ----------
function wavInfo(buf) {
  let p = 12, rate = 0, bpsec = 0, bits = 16;
  while (p + 8 <= buf.length) {
    const id = buf.toString('ascii', p, p + 4), size = buf.readUInt32LE(p + 4);
    if (id === 'fmt ') { rate = buf.readUInt32LE(p + 12); bpsec = buf.readUInt32LE(p + 16); bits = buf.readUInt16LE(p + 22); }
    if (id === 'data') return { rate, bits, dataStart: p + 8, dataLen: Math.min(size, buf.length - p - 8), dur: bpsec ? Math.min(size, buf.length - p - 8) / bpsec : 0 };
    p += 8 + size + (size & 1);
  }
  return { rate, bits, dur: 0 };
}
const wavDuration = buf => wavInfo(buf).dur;
function peakDb(buf) {
  const w = wavInfo(buf); if (w.bits !== 16 || !w.dataLen) return NaN;
  let m = 0; for (let k = w.dataStart; k < w.dataStart + w.dataLen - 1; k += 2) { const v = Math.abs(buf.readInt16LE(k)); if (v > m) m = v; }
  return 20 * Math.log10((m || 1) / 32768);
}
function ffmpeg(args) {
  return new Promise((res, rej) => { const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]); let err = ''; p.stderr.on('data', d => err += d); p.on('exit', c => c === 0 ? res() : rej(new Error('ffmpeg: ' + err))); p.on('error', rej); });
}

// 참조 녹음: 음량 정상화 + ★와 ◆를 이어 붙여 긴 참조(최대 9.5초)
// 측정(화자 유사도): 원본 작은 녹음 0.63 → 음량 정상화 0.81 → 긴 참조 0.83 → +보조 3개 0.85 (실제 녹음 0.89)
const REFC = path.join(CACHE, 'ref'); fs.mkdirSync(REFC, { recursive: true });
async function normRef(pid, i) {
  const r = prof(pid).recs[i]; const dst = path.join(REFC, `norm_${pid}_${r.file}`);
  if (!fs.existsSync(dst)) await ffmpeg(['-i', path.join(recDir(pid), r.file), '-af', 'highpass=f=60,loudnorm=I=-18:TP=-1.5:LRA=11', '-ar', '32000', '-ac', '1', dst]);
  return dst;
}
async function buildRef(pid) {
  const P = prof(pid); const main = P.ref.main; const aux = (P.ref.aux || []).filter(i => i !== main && P.recs[i]);
  const ids = [main]; let dur = P.recs[main].dur;
  for (const i of aux) { const d = P.recs[i].dur + 0.35; if (dur + d <= 9.5) { ids.push(i); dur += d; } }
  const rest = aux.filter(i => !ids.includes(i)).slice(0, 3);
  const files = []; for (const i of ids) files.push(await normRef(pid, i));
  const auxFiles = []; for (const i of rest) auxFiles.push(await normRef(pid, i));
  let ref = files[0];
  if (files.length > 1) {
    ref = path.join(REFC, `join_${pid}_` + crypto.createHash('sha1').update(ids.map(i => P.recs[i].file).join('+')).digest('hex').slice(0, 12) + '.wav');
    if (!fs.existsSync(ref)) {
      const n = files.length; const flt = files.map((_, k) => `[${k}:a]apad=pad_dur=0.35[a${k}];`).join('') + files.map((_, k) => `[a${k}]`).join('') + `concat=n=${n}:v=0:a=1[o]`;
      await ffmpeg([...files.flatMap(f => ['-i', f]), '-filter_complex', flt, '-map', '[o]', '-ar', '32000', '-ac', '1', ref]);
    }
  }
  return { ref, prompt: ids.map(i => P.recs[i].text).join(' '), aux: auxFiles };
}
function applyDict(text) { let t = text; for (const [a, b] of state.settings.dict || []) if (a) t = t.split(a).join(b); return t; }

async function synth({ text, speed, pitch, temperature, top_k, seed, profile, engine: eng }) {
  const pid = profile || state.active; const P = prof(pid); const s = state.settings;
  if (P.ref.main == null || !P.recs[P.ref.main]) throw new Error(`“${P.name}” 버전에 참조 목소리(★)를 먼저 골라 주세요.`);
  if (engineOf(eng) === 'qwen') return synthQwen({ text, speed, pitch, seed, pid, P, s });
  if (engineOf(eng) === 'cosy') return synthCosy({ text, speed, pitch, seed, pid, P, s });
  const useModel = !!(P.model && P.useModel && fs.existsSync(P.model.gpt) && fs.existsSync(P.model.sovits));
  const gpt = useModel ? P.model.gpt : BASE_GPT, sovits = useModel ? P.model.sovits : BASE_SOVITS;
  const params = {
    text: applyDict(String(text).trim()), speed: +(speed ?? s.speed), pitch: +(pitch ?? s.pitch),
    temperature: +(temperature ?? s.temperature), top_k: +(top_k ?? s.top_k), top_p: +s.top_p, denoise: !!s.denoise, normalize: !!s.normalize,
  };
  const key = crypto.createHash('sha1').update(JSON.stringify([params, pid, P.ref, P.recs[P.ref.main].file, gpt, sovits, useModel && P.model.at, state.version])).digest('hex').slice(0, 16);
  const out = path.join(CACHE, key + '.wav');
  if (fs.existsSync(out) && seed !== 'new') return { id: key, file: out, cached: true };
  if (engine.status !== 'ready') throw new Error('목소리 엔진을 준비하는 중이에요. 잠시 후 다시 해 주세요.');
  const R = await buildRef(pid);
  const body = {
    text: params.text, text_lang: 'ko', ref_audio_path: R.ref, prompt_text: R.prompt, prompt_lang: 'ko',
    aux_ref_audio_paths: R.aux, text_split_method: 'cut5', batch_size: 1, media_type: 'wav', streaming_mode: false,
    speed_factor: params.speed, temperature: params.temperature, top_k: params.top_k, top_p: params.top_p, seed: -1,
    parallel_infer: true, repetition_penalty: 1.35,
  };
  const raw = await serial(async () => {
    await useWeights(gpt, sovits);
    const r = await fetch(ENGINE + '/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const buf = Buffer.from(await r.arrayBuffer());
    if (!r.ok) { let m = buf.toString('utf8'); try { const j = JSON.parse(m); m = j.Exception || j.message || m; } catch { } throw new Error(m.slice(0, 400)); }
    return buf;
  });
  const tmp = path.join(CACHE, key + '.raw.wav'); fs.writeFileSync(tmp, raw);
  await postProcess(tmp, out, params);
  return { id: key, file: out, cached: false };
}

async function synthCosy({ text, speed, pitch, seed, pid, P, s }) {
  const params = { text: applyDict(String(text).trim()), speed: +(speed ?? s.speed), pitch: +(pitch ?? s.pitch), denoise: !!s.denoise, normalize: !!s.normalize };
  const key = crypto.createHash('sha1').update(JSON.stringify(['cosy', params, pid, P.ref, P.recs[P.ref.main].file, state.version])).digest('hex').slice(0, 16);
  const out = path.join(CACHE, key + '.wav');
  if (fs.existsSync(out) && seed !== 'new') return { id: key, file: out, cached: true };
  if (cosy.status !== 'ready') throw new Error('CosyVoice 엔진을 준비하는 중이에요(1~2분). 잠시 후 다시 해 주세요.');
  const R = await buildRef(pid);
  const tmp = path.join(CACHE, key + '.raw.wav');
  await cosySerial(async () => {
    const r = await fetch(COSY + '/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: params.text, ref: R.ref, prompt: R.prompt, speed: params.speed, out: tmp }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error('CosyVoice: ' + (j.error || r.statusText)); }
  });
  await postProcess(tmp, out, params);
  return { id: key, file: out, cached: false };
}

async function voicebox(route, body) {
  const r = await fetch(VOICEBOX + route, body instanceof FormData ? { method: 'POST', body }
    : body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (!r.ok) throw new Error('Qwen: ' + (await r.text() || r.statusText));
  if (body instanceof FormData) return r.text();
  return route.startsWith('/audio/') ? Buffer.from(await r.arrayBuffer()) : r.json();
}

async function qwenProfile(pid, R) {
  const hash = crypto.createHash('sha1').update(R.ref + fs.statSync(R.ref).size + R.prompt).digest('hex');
  state.qwenProfiles ??= {};
  if (state.qwenProfiles[hash]) return state.qwenProfiles[hash];
  const { id } = await voicebox('/profiles', { name: 'mv_' + pid + '_' + hash.slice(0, 8), language: 'ko' });
  const form = new FormData();
  form.append('reference_text', R.prompt);
  form.append('file', new Blob([fs.readFileSync(R.ref)], { type: 'audio/wav' }), 'ref.wav');
  await voicebox('/profiles/' + id + '/samples', form);
  state.qwenProfiles[hash] = id;
  saveState();
  return id;
}

async function synthQwen({ text, speed, pitch, seed, pid, P, s }) {
  const params = { text: applyDict(String(text).trim()), speed: +(speed ?? s.speed), pitch: +(pitch ?? s.pitch), denoise: !!s.denoise, normalize: !!s.normalize };
  const key = crypto.createHash('sha1').update(JSON.stringify(['qwen', QWEN_SIZE, params, pid, P.ref, P.recs[P.ref.main].file, state.version])).digest('hex').slice(0, 16);
  const out = path.join(CACHE, key + '.wav');
  return qwenSerial(async () => {
    if (fs.existsSync(out) && seed !== 'new') return { id: key, file: out, cached: true };
    if (qwen.status !== 'ready') throw new Error('Qwen 엔진을 준비하는 중이에요. 잠시 후 다시 해 주세요.');
    const R = await buildRef(pid);
    const profile_id = await qwenProfile(pid, R);
    let g = await voicebox('/generate', {
      profile_id, text: params.text, language: 'ko', engine: 'qwen', model_size: QWEN_SIZE,
      seed: seed === 'new' ? crypto.randomInt(2147483647) : 1
    });
    const id = g.id;
    const deadline = Date.now() + 600000;
    while (!['completed', 'failed', 'error'].includes(g.status)) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      if (Date.now() >= deadline) throw new Error('Qwen: 생성 대기 시간 10분 초과');
      g = await voicebox('/history/' + id);
    }
    if (g.status !== 'completed') throw new Error('Qwen: ' + (g.error || g.error_message || g.detail || g.status));
    const tmp = path.join(CACHE, key + '.raw.wav');
    fs.writeFileSync(tmp, await voicebox('/audio/' + id));
    await postProcess(tmp, out, params, true);
    return { id: key, file: out, cached: false };
  });
}

async function postProcess(tmp, out, params, applySpeed = false) {
  const raw = fs.readFileSync(tmp);
  // 후처리: 잡음 제거·loudnorm은 유사도를 0.85→0.77로 떨어뜨려 기본은 끔. 음량은 단순 증폭(피크 -1dB)만.
  const filters = [];
  if (applySpeed && params.speed !== 1) filters.push('atempo=' + Math.min(2, Math.max(0.5, params.speed)));
  if (params.denoise) filters.push('highpass=f=70', 'afftdn=nf=-35');
  if (params.pitch) { const sr = wavInfo(raw).rate || 32000; const r = Math.pow(2, params.pitch / 12); filters.push(`asetrate=${Math.round(sr * r)}`, `aresample=${sr}`, `atempo=${(1 / r).toFixed(5)}`); }
  if (params.normalize) { const pk = peakDb(raw); if (isFinite(pk)) filters.push(`volume=${(-1 - pk).toFixed(2)}dB`); }
  filters.push('aresample=44100');
  await ffmpeg(['-i', tmp, '-af', filters.join(','), '-ac', '1', '-c:a', 'pcm_s16le', out]);
  fs.unlinkSync(tmp);
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.wav': 'audio/wav', '.json': 'application/json' };
const readBody = req => new Promise((res, rej) => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => res(Buffer.concat(c))); req.on('error', rej); });
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
const safeName = s => String(s).replace(/[\\/:*?"<>|\r\n]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
function publicState() {
  const P = prof();
  const profiles = Object.fromEntries(Object.entries(state.profiles).map(([id, p]) => [id, {
    name: p.name, created: p.created, recCount: Object.keys(p.recs).length, hasRef: p.ref.main != null, useModel: p.useModel,
    model: p.model ? { at: p.model.at, recCount: p.model.recCount, s2Epochs: p.model.s2Epochs, s1Epochs: p.model.s1Epochs } : null,
  }]));
  const tr = training ? { pid: training.pid, step: training.step, total: training.total, label: training.label, epoch: training.epoch, started: training.started, done: training.done, error: training.error } : null;
  return { sentences: state.sentences, settings: state.settings, version: state.version, active: state.active, profiles, recs: P.recs, ref: P.ref, engine: engineOf() === 'qwen' ? qwen.status : engineOf() === 'cosy' ? cosy.status : engine.status, engineName: engineOf(), engines: { qwen: qwen.status, sovits: engine.status, cosy: cosy.status, cosyDevice: cosy.device }, training: tr };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost'); const p = url.pathname;
  const body = async () => JSON.parse((await readBody(req)).toString('utf8') || '{}');
  try {
    if (p === '/api/state') return json(res, 200, publicState());
    if (p === '/api/engine-log') return json(res, 200, { status: engine.status, log: engine.log.join('').slice(-4000), cosy: cosy.status, qwen: qwen.status, qwenLog: qwenLog.join('').slice(-4000), cosyLog: cosy.log.join('').slice(-4000) });
    if (p === '/api/train-log') return json(res, 200, { log: training ? training.log.join('').slice(-6000) : '' });
    if (p === '/api/sentences' && req.method === 'POST') { state.sentences = (await body()).sentences; saveState(); return json(res, 200, { ok: true }); }
    if (p === '/api/settings' && req.method === 'POST') { state.settings = { ...state.settings, ...(await body()) }; saveState(); return json(res, 200, { ok: true }); }
    if (p === '/api/ref' && req.method === 'POST') { const b = await body(); prof().ref = { main: b.main ?? null, aux: b.aux || [] }; bumpVersion(); saveState(); return json(res, 200, { ok: true }); }
    // 버전 관리
    if (p === '/api/profile/new' && req.method === 'POST') {
      const b = await body(); let n = Object.keys(state.profiles).length + 1; while (state.profiles['v' + n]) n++;
      const id = 'v' + n; const d = new Date(Date.now() + 9 * 3600e3);
      state.profiles[id] = newProfile(b.name || `${n}차 녹음 (${d.getUTCMonth() + 1}/${d.getUTCDate()})`); state.active = id; recDir(id);
      saveState(); return json(res, 200, { id });
    }
    if (p === '/api/profile/activate' && req.method === 'POST') { const { id } = await body(); prof(id); state.active = id; saveState(); return json(res, 200, { ok: true }); }
    if (p === '/api/profile/rename' && req.method === 'POST') { const { id, name } = await body(); prof(id).name = String(name).slice(0, 40); saveState(); return json(res, 200, { ok: true }); }
    if (p === '/api/profile/use-model' && req.method === 'POST') { const { id, use } = await body(); prof(id).useModel = !!use; bumpVersion(); saveState(); return json(res, 200, { ok: true }); }
    // 학습
    if (p === '/api/train' && req.method === 'POST') { const b = await body(); startTraining(b.id || state.active, b.s2 || 8, b.s1 || 15); return json(res, 200, { ok: true }); }
    if (p === '/api/train/stop' && req.method === 'POST') { if (training && !training.done) exec(`taskkill /t /f /pid ${training.proc.pid}`); return json(res, 200, { ok: true }); }
    // 녹음
    if (p === '/api/record' && req.method === 'POST') {
      const P = prof(); const i = +url.searchParams.get('i'); const buf = await readBody(req);
      const old = P.recs[i]; if (old) { try { fs.unlinkSync(path.join(recDir(state.active), old.file)); } catch { } }
      const file = `rec_${String(i + 1).padStart(2, '0')}_${Date.now().toString(36)}.wav`;
      fs.writeFileSync(path.join(recDir(state.active), file), buf);
      P.recs[i] = { file, text: state.sentences[i], dur: +wavDuration(buf).toFixed(2) };
      if (P.ref.main === i) bumpVersion();
      saveState(); return json(res, 200, P.recs[i]);
    }
    if (p === '/api/record' && req.method === 'DELETE') {
      const P = prof(); const i = +url.searchParams.get('i'); const old = P.recs[i];
      if (old) { try { fs.unlinkSync(path.join(recDir(state.active), old.file)); } catch { } delete P.recs[i]; }
      if (P.ref.main === i) P.ref.main = null; P.ref.aux = (P.ref.aux || []).filter(x => x !== i); bumpVersion();
      saveState(); return json(res, 200, { ok: true });
    }
    if (p === '/api/tts' && req.method === 'POST') {
      const r = await synth(await body());
      if (url.searchParams.get('format') === 'json') return json(res, 200, { id: r.id, dur: +wavDuration(fs.readFileSync(r.file)).toFixed(2) });
      res.writeHead(200, { 'Content-Type': 'audio/wav' }); return fs.createReadStream(r.file).pipe(res);
    }
    if (p === '/api/export' && req.method === 'POST') {
      const { items } = await body();
      const stamp = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace(/[-T:]/g, '').replace(/^(\d{8})(\d{4})$/, '$1_$2');
      const dir = path.join(OUT, stamp); fs.mkdirSync(dir, { recursive: true });
      items.forEach((it, k) => { const src = path.join(CACHE, String(it.id).replace(/[^a-f0-9]/g, '') + '.wav'); if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dir, `${String(k + 1).padStart(2, '0')}_${safeName(it.text) || 'line'}.wav`)); });
      exec(`explorer "${dir}"`);
      return json(res, 200, { dir });
    }
    let f = '';
    if (p.startsWith('/rec/')) f = path.join(recDir(state.active), path.basename(decodeURIComponent(p)));
    else if (p.startsWith('/out/')) { const b = path.basename(decodeURIComponent(p)); if (/^[a-f0-9]+\.wav$/.test(b)) f = path.join(CACHE, b); }
    else f = path.join(PUB, p === '/' ? 'index.html' : path.normalize(decodeURIComponent(p)));
    if (!f || !f.startsWith(ROOT) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(f).pipe(res);
  } catch (e) { console.error(e.message); json(res, 500, { error: e.message }); }
});

process.on('exit', () => { try { qwenChild?.kill(); } catch { } try { child && child.kill(); } catch { } try { cosyChild && cosyChild.kill(); } catch { } try { training && !training.done && training.proc.kill(); } catch { } });
process.on('SIGINT', () => process.exit());
server.listen(PORT, '127.0.0.1', () => {
  console.log(`내 목소리 대시보드: http://localhost:${PORT}/  (엔진 준비에 30초~1분 걸려요)`);
  // 12-13: Qwen만 남김 — GPT-SoVITS·CosyVoice는 지웠으므로 켜지 않음
engine.status = 'missing'; cosy.status = 'missing';
  startQwen().catch(err => { qwen.status = 'stopped'; logQwen(err); });
  if (!process.argv.includes('--no-open')) exec(`start "" "http://localhost:${PORT}/"`);
});
