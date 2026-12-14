import { compose, renderBgm, encodeWavStereo, moods } from './bgmgen.js';
import { desktop } from './layout.js';
import * as db from './db.js';
import { makeZip, readZip } from './zip.js';
import { defaultBgm, scheduleBgm, autoSounds, clearAutomatic } from './sound.js';
import { SYNTH, renderSynth } from './sfx.js';

// ───────────────────────── 기본값 ─────────────────────────
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fmt = t => { t = Math.max(0, t || 0); const m = Math.floor(t / 60); return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`; };

const FONTS = ['Noto Sans KR', 'Black Han Sans', 'Do Hyeon', 'Jua', 'Gowun Dodum', 'Gowun Batang', 'Nanum Gothic', 'Nanum Myeongjo', 'Nanum Pen Script', 'Gaegu', 'Sunflower', 'Dongle', 'Gothic A1', 'Hi Melody', 'Yeon Sung', 'Single Day', 'IBM Plex Sans KR', 'Song Myung', 'Stylish', 'Cute Font'];
const ASPECTS = { '9:16': [1080, 1920], '4:5': [1080, 1350], '1:1': [1080, 1080], '16:9': [1920, 1080] };
const MOTIONS = { none: '없음', zoomIn: '천천히 확대', zoomOut: '천천히 축소', panLeft: '왼쪽으로 이동', panRight: '오른쪽으로 이동', panUp: '위로 이동', panDown: '아래로 이동' };
const SUB_ANIMS = { none: '없음', pop: '톡 튀어나오기', rise: '아래에서 올라오기', word: '단어씩 나오기', type: '타자 치기', karaoke: '말하는 단어 강조', marker: '형광펜 칠하기' };
const SAMPLE = `아이랑 집에서 10분 만에 만드는 간식, 알려드릴게요.
준비물은 식빵 두 장과 달걀 하나면 끝이에요!
달걀을 풀어서 식빵을 푹 적셔 주세요.
에어프라이어에 180도로 8분만 돌리면 완성.
겉은 바삭하고 속은 촉촉해서 아이가 정말 좋아해요.
저장해 두고 주말에 꼭 해 보세요!`;

const defaultProject = () => ({
  bgm: defaultBgm(), v: 1, name: '내 숏츠', aspect: '9:16', script: SAMPLE,
  voice: { name: '', rate: 0, pitch: 0, gap: 0.12, tts: false }, // tts=false: 텍스트는 글자만, 음성은 오디오 탭에서 켤 때만
  sub: { font: 'Noto Sans KR', weight: '800', size: 68, letter: 0, line: 1.3, y: 0.72, maxW: 0.86, color: '#ffffff', glowOn: true, glow: '#000000', glowBlur: 18, strokeW: 0, stroke: '#000000', box: false, boxColor: '#000000', boxAlpha: 0.55, chunk: '0', anim: 'none', animColor: '#ffe14d' },
  scenes: [], selected: null,
});
const newScene = (text = '') => ({ id: uid(), text, media: null, mediaType: null, mediaName: '', color: '#1f2937', fit: 'cover', motion: 'none', motionAmt: 0.15, dim: 0, videoVol: 1, speed: 1, trim: null, hold: 0, silent: false, silentDur: 2, hideSub: false, voiceFile: null, voiceFileName: '', sfx: [], overlays: [] });
const TEXT_STYLE_KEYS = ['font', 'size', 'weight', 'align', 'color', 'stroke', 'strokeW', 'letter', 'line', 'bg', 'shadow'];
const defaultTextOverlay = () => ({ id: uid(), type: 'text', text: '타이틀', spans: [], x: 0.5, y: 0.2, w: 0.85, rot: 0, font: 'Black Han Sans', size: 110, weight: '400', align: 'center', color: '#ffffff', stroke: '#000000', strokeW: 0, letter: 0, line: 1.15, bg: { on: false, color: '#000000', alpha: 0.6, pad: 22, radius: 18 }, shadow: { on: true, color: '#000000', blur: 14, y: 4 } });

// ───────────────────────── 상태 ─────────────────────────
let P = defaultProject();
const S = {
  t: 0, playing: false, playEnd: 0, playStartT: 0, playStartCtx: 0, dirty: true,
  ctx: null, master: null, recDest: null, sources: [],
  buffers: new Map(), loading: new Map(), sfxBuf: new Map(), sfxLoading: new Map(),
  media: new Map(), activeVideo: null,
  layout: [], total: 0, selOv: null, bounds: new Map(), drag: null,
  exporting: null, sfxLib: [], fontLib: [], styles: [], voices: [],
};
const cv = $('#preview'); const g = cv.getContext('2d');

// ───────────────────────── 오디오 ─────────────────────────
function actx() {
  if (!S.ctx) {
    S.ctx = new AudioContext({ sampleRate: 48000 });
    S.master = S.ctx.createGain(); S.master.connect(S.ctx.destination);
    S.recDest = S.ctx.createMediaStreamDestination(); S.master.connect(S.recDest);
  }
  return S.ctx;
}
function voiceKey(sc) {
  if (sc.silent) return null;
  if (sc.voiceFile) { const r = +P.voice.fileRate || 1; return 'file:' + sc.voiceFile + (r !== 1 ? '@' + r : ''); } // 목소리 파일 배속(음높이 유지)
  if (!P.voice.tts) return null; // 글자만 모드: 음성 안 만듦
  const t = sc.text.trim(); if (!t) return null;
  return 'tts:' + JSON.stringify([t, P.voice.name, +P.voice.rate, +P.voice.pitch]);
}
function loadVoice(key, quiet = false) {
  if (S.buffers.has(key)) return Promise.resolve();
  if (S.loading.has(key)) return S.loading.get(key);
  const p = (async () => {
    try {
      let ab;
      if (key.startsWith('file:')) {
        const [mid, rate] = key.slice(5).split('@'); const rec = await db.get('media', mid); if (!rec) throw new Error('파일 없음');
        if (rate && +rate !== 1) { const r = await fetch(`/api/atempo?rate=${+rate}`, { method: 'POST', body: rec.blob }); if (!r.ok) throw new Error('배속 실패'); ab = await r.arrayBuffer(); }
        else ab = await rec.blob.arrayBuffer();
      }
      else {
        const [text, voice, rate, pitch] = JSON.parse(key.slice(4));
        const r = await fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, voice, rate, pitch }) });
        if (!r.ok) throw new Error(await r.text());
        ab = await r.arrayBuffer();
      }
      S.buffers.set(key, await actx().decodeAudioData(ab));
    } catch (e) {
      console.error(e);
      S.buffers.set(key, null);
      const offline = e.message.includes('내 목소리 프로그램이 꺼져');
      const message = offline ? '내 목소리 프로그램을 먼저 켜 주세요' : '음성 만들기 실패: ' + e.message;
      if (!quiet) toast(message);
      return { offline };
    }
    finally { S.loading.delete(key); relayout(); }
  })();
  S.loading.set(key, p); updateBusy();
  return p;
}
let voiceTimer = 0;
function ensureVoicesSoon() { clearTimeout(voiceTimer); voiceTimer = setTimeout(ensureVoices, 500); }
function ensureVoices(onProgress) {
  const keys = P.scenes.map(voiceKey).filter(k => k && (!onProgress || k.startsWith('tts:')));
  let done = 0;
  onProgress?.(done, keys.length);
  const jobs = keys.map(key => {
    if (!onProgress) return loadVoice(key);
    // 실패한 캐시만 수동 생성 시 재시도한다. 같은 키는 진행 중인 요청을 공유한다.
    if (S.buffers.get(key) === null) S.buffers.delete(key);
    return loadVoice(key, true).then(error => {
      onProgress(++done, keys.length);
      return error;
    });
  });
  relayout();
  return Promise.all(jobs);
}

const makeVoices = $('#makeVoices'), clearVoices = $('#clearVoices');
makeVoices.onclick = async () => {
  const project = P, label = makeVoices.textContent;
  stop();
  makeVoices.disabled = clearVoices.disabled = true;
  try {
    P.voice.tts = true;
    changed(true);
    const results = await ensureVoices((done, total) => {
      makeVoices.textContent = `${done}/${total} 만드는 중…`;
    });
    if (P !== project || !P.voice.tts) return;
    changed(true);
    const failed = results.filter(Boolean);
    const hint = failed.some(e => e.offline) ? ' 내 목소리 프로그램을 먼저 켜 주세요' : '';
    toast(`목소리 ${results.length - failed.length}개 만들었어요 (실패 ${failed.length}개)${hint}`);
  } finally {
    makeVoices.textContent = label;
    makeVoices.disabled = false;
    clearVoices.disabled = !P.voice.tts;
  }
};
clearVoices.onclick = () => {
  stop();
  P.voice.tts = false;
  clearVoices.disabled = true;
  changed(true);
};
function updateBusy() { const n = S.loading.size; $('#busyLbl').textContent = n ? `음성 만드는 중… (${n})` : ''; }

// 효과음·나레이션 배속: rate≠1이면 서버(ffmpeg atempo)로 음높이 그대로 빠르기만 바꾼 소리를 씀
const RATES = [0.8, 0.9, 1, 1.1, 1.15, 1.2, 1.25, 1.3, 1.4, 1.5];
const sfxKey = f => (+f.rate && +f.rate !== 1) ? `${f.src}@${+f.rate}` : f.src;
function loadSfx(src, rate = 1) {
  rate = +rate || 1; const key = rate !== 1 ? `${src}@${rate}` : src;
  if (S.sfxBuf.has(key)) return Promise.resolve(S.sfxBuf.get(key));
  if (S.sfxLoading.has(key)) return S.sfxLoading.get(key);
  const p = (async () => {
    let buf = null;
    try {
      if (rate !== 1) {
        const base = await loadSfx(src, 1);
        if (base) { const r = await fetch(`/api/atempo?rate=${rate}`, { method: 'POST', body: encodeWavStereo(base) }); if (r.ok) buf = await actx().decodeAudioData(await r.arrayBuffer()); }
      }
      else if (src.startsWith('synth:')) buf = await renderSynth(src.slice(6));
      else if (src.startsWith('lib:')) { const rec = await db.get('sfxlib', src.slice(4)); if (rec) buf = await actx().decodeAudioData(await rec.blob.arrayBuffer()); }
      else if (src.startsWith('media:')) { const rec = await db.get('media', src.slice(6)); if (rec) buf = await actx().decodeAudioData(await rec.blob.arrayBuffer()); } // 프로젝트 안 소리(나레이션 등)
    } catch (e) { console.error(e); }
    S.sfxBuf.set(key, buf); S.sfxLoading.delete(key); return buf;
  })();
  S.sfxLoading.set(key, p); return p;
}
const ensureSfx = () => Promise.all([...P.scenes.flatMap(sc => sc.sfx.map(f => loadSfx(f.src, f.rate))), P.bgm.src && loadSfx(P.bgm.src)]);

function playBuffer(buf, vol = 1) {
  const ctx = actx(); ctx.resume();
  const s = ctx.createBufferSource(); s.buffer = buf; const gn = ctx.createGain(); gn.gain.value = vol;
  s.connect(gn).connect(S.master); s.start(); S.sources.push(s); return s;
}

// ───────────────────────── 미디어 ─────────────────────────
function getMedia(id) {
  let m = S.media.get(id); if (m) return m;
  m = { ready: false }; S.media.set(id, m);
  db.get('media', id).then(rec => {
    if (!rec) { m.missing = true; return; }
    m.name = rec.name; m.type = rec.blob.type.startsWith('video') ? 'video' : rec.blob.type.startsWith('audio') ? 'audio' : 'image';
    m.url = URL.createObjectURL(rec.blob);
    $$(`[data-thumb="${id}"]`).forEach(el => { el.src = m.url; });
    if (m.type === 'image') { const im = new Image(); im.onload = () => { m.el = im; m.ready = true; S.dirty = true; }; im.src = m.url; }
    else if (m.type === 'video') {
      const v = document.createElement('video'); v.preload = 'auto'; v.playsInline = true; v.src = m.url;
      v.addEventListener('loadeddata', () => { m.el = v; m.ready = true; S.dirty = true; if (P.scenes.some(sc => sc.media === id && !voiceKey(sc))) relayout(); }, { once: true });
      v.addEventListener('seeked', () => { S.dirty = true; });
    }
  });
  return m;
}
async function storeMedia(file) {
  const id = uid(); await db.put('media', id, { blob: file, name: file.name || 'clipboard.png' }); return id;
}
async function setSceneMedia(sc, file) {
  if (!file) return;
  const type = file.type.startsWith('video') ? 'video' : file.type.startsWith('image') ? 'image' : null;
  if (!type) { if (file.type.startsWith('audio')) return setSceneVoice(sc, file); return toast('이미지나 영상 파일만 넣을 수 있어요'); }
  sc.media = await storeMedia(file); sc.mediaType = type; sc.mediaName = file.name || '붙여넣은 이미지'; sc.trim = null;
  getMedia(sc.media); changed(true);
}
// 미디어 보관(타임라인에 바로 넣지 않음)
async function addToBin(files) {
  P.bin ||= [];
  for (const f of files) {
    const type = f.type.startsWith('audio') || /\.(mp3|wav|m4a)$/i.test(f.name) ? 'audio' : f.type.startsWith('video') ? 'video' : f.type.startsWith('image') ? 'image' : null; if (!type) continue;
    const id = await storeMedia(f); P.bin.push({ id, type, name: f.name || '붙여넣은 이미지' }); getMedia(id);
  }
  changed(true);
}
function addMediaScene(id, type, name) {
  const sc = newScene(''); Object.assign(sc, { media: id, mediaType: type, mediaName: name });
  P.scenes.push(sc); P.selected = sc.id; S.selOv = null; getMedia(id); changed(true); return sc;
}
async function setSceneVoice(sc, file) {
  sc.voiceFile = await storeMedia(file); sc.voiceFileName = file.name; sc.silent = false;
  changed(true); ensureVoices();
}
async function gcMedia() {
  const used = new Set((P.bin || []).map(b => b.id));
  if (P.bgm.src.startsWith('media:')) used.add(P.bgm.src.slice(6));
  for (const sc of P.scenes) { if (sc.media) used.add(sc.media); if (sc.voiceFile) used.add(sc.voiceFile); for (const o of sc.overlays) if (o.media) used.add(o.media); for (const f of sc.sfx) if (f.src.startsWith('media:')) used.add(f.src.slice(6)); }
  for (const k of await db.keys('media')) if (!used.has(k)) await db.del('media', k);
}

// 영상 자르기 구간
function segmentsOf(trim, dur) {
  dur = dur || 1e9;
  if (!trim) return [[0, dur]];
  let segs = [[clamp(+trim.in || 0, 0, dur), clamp(trim.out ? +trim.out : dur, 0, dur)]];
  for (const [a0, b0] of trim.cuts || []) {
    const a = Math.min(a0, b0), b = Math.max(a0, b0); const next = [];
    for (const [s, e] of segs) { if (b <= s || a >= e) next.push([s, e]); else { if (a > s) next.push([s, a]); if (b < e) next.push([b, e]); } }
    segs = next;
  }
  return segs.filter(([s, e]) => e - s > 0.05);
}
const VIDEO_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
function videoSpeed(sc) {
  return VIDEO_SPEEDS.includes(+sc.speed) ? +sc.speed : 1;
}

// 미리보기와 HQ 모두 잘라낸 구간을 건너뛰고 마지막 구간 끝에서 멈춘다.
function mapTrim(sc, local, dur) {
  const segs = segmentsOf(sc.trim, dur);
  let remaining = Math.max(0, local) * videoSpeed(sc);
  for (const [start, end] of segs) {
    if (remaining < end - start) return { time: start + remaining, start, ended: false };
    remaining -= end - start;
  }
  const [start, end] = segs.at(-1) || [0, 0];
  return { time: Math.max(start, end - 0.001), start, ended: true };
}

// ───────────────────────── 레이아웃(타이밍) ─────────────────────────
function relayout() {
  let t = 0;
  S.layout = P.scenes.map((sc, i) => {
    const key = voiceKey(sc); const buf = key ? S.buffers.get(key) : null;
    const vd = sc.silent ? 0 : buf ? buf.duration : key ? Math.max(1, sc.text.trim().length * 0.17) : 0;
    let dur = sc.silent ? Math.max(0.2, +sc.silentDur || 2) : Math.max(0.4, vd + (+P.voice.gap || 0) + (+sc.hold || 0));
    if (!sc.silent && !key && sc.media) dur = Math.max(sc.mediaType === 'video' ? 0 : 0.4, mediaLen(sc) + (+sc.hold || 0)); // 대사 없는 장면 = 배속 적용 길이(사진 3초)
    else if (!sc.silent && !key && sc.text.trim()) dur = Math.max(1.5, sc.text.trim().length * 0.17) + (+sc.hold || 0); // 글자만 장면 = 읽을 시간
    const L = { i, start: t, dur, end: t + dur, voiceDur: vd, key, ready: !key || S.buffers.has(key) };
    t += dur; return L;
  });
  let origin = -1;
  S.layout.forEach((L, i) => { const sc = P.scenes[i]; if (sc.media || sc.mediaType === 'color') origin = i; L.origin = origin; });
  for (let i = S.layout.length - 1; i >= 0; i--) { const L = S.layout[i], n = S.layout[i + 1]; L.runEnd = n && n.origin === L.origin ? n.runEnd : L.end; }
  S.total = t; S.dirty = true;
  renderTimeline(); updateCardMeta(); updateBusy();
}
function mediaLen(sc) {
  if (sc.mediaType !== 'video') return 3;
  const m = getMedia(sc.media); const d = m.el && m.el.duration;
  if (!d || !isFinite(d)) return 3;
  return (segmentsOf(sc.trim, d).reduce((a, [s, e]) => a + e - s, 0) || d) / videoSpeed(sc);
}
function layoutAt(t) { let L = S.layout[0]; for (const x of S.layout) { if (x.start <= t + 1e-6) L = x; else break; } return L; }

// ───────────────────────── 그리기 ─────────────────────────
const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
function fontStr(weight, size, font) { return `${weight} ${size}px "${font}", "Noto Sans KR", sans-serif`; }
function layoutLines(text, maxW) {
  const out = []; let off = 0;
  for (const para of text.split('\n')) {
    let ls = 0, lastSp = -1;
    for (let i = 0; i < para.length; i++) {
      if (para[i] === ' ') lastSp = i;
      if (i > ls && g.measureText(para.slice(ls, i + 1)).width > maxW) {
        const br = lastSp > ls ? lastSp : i;
        out.push({ s: off + ls, text: para.slice(ls, br) });
        ls = para[br] === ' ' ? br + 1 : br; lastSp = -1;
      }
    }
    out.push({ s: off + ls, text: para.slice(ls) });
    off += para.length + 1;
  }
  for (const l of out) l.w = g.measureText(l.text).width;
  return out;
}
function runsOf(ln, spans, def) {
  const runs = []; let cur = null;
  for (let k = 0; k < ln.text.length; k++) {
    const idx = ln.s + k; let col = def;
    for (const sp of spans || []) if (idx >= sp.s && idx < sp.e) col = sp.color;
    if (cur && cur.color === col) cur.text += ln.text[k]; else { cur = { text: ln.text[k], color: col }; runs.push(cur); }
  }
  return runs;
}
function roundRect(x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, Math.min(r, h / 2, w / 2)); g.fill(); }
// 공용 글자 그리기. 중심(cx,cy) 기준, 회전 가능. 반환: 실제 영역 크기
function drawRich(o) {
  g.save();
  g.font = fontStr(o.weight, o.size, o.font); g.letterSpacing = (o.letter || 0) + 'px'; g.textBaseline = 'middle';
  const lines = layoutLines(o.text || '', o.maxW);
  const lh = o.size * o.line; const blockW = Math.max(1, ...lines.map(l => l.w)); const blockH = lh * lines.length;
  const areaW = o.fixedW || blockW;
  g.translate(o.cx, o.cy); if (o.rot) g.rotate(o.rot * Math.PI / 180);
  const lineX = ln => o.align === 'left' ? -areaW / 2 : o.align === 'right' ? areaW / 2 - ln.w : -ln.w / 2;
  // 자막 효과 (o.anim: {type, e: 자막 시작 후 경과초, dur, color, k})
  const A = o.anim, ease = x => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
  let charStyle = null;
  if (A) {
    const e = A.e, text = o.text || '', N = Math.max(1, text.length);
    if (A.type === 'pop') {
      // 0.3배에서 1.18배까지 커졌다가(0.3초) 제자리 1배로(0.2초)
      const x = clamp(e / 0.5, 0, 1), q = v => 1 - (1 - v) * (1 - v);
      const sc = x < 0.6 ? 0.3 + 0.88 * q(x / 0.6) : 1.18 - 0.18 * (0.5 - Math.cos(Math.PI * (x - 0.6) / 0.4) / 2);
      g.scale(sc, sc); g.globalAlpha *= clamp(e / 0.12, 0, 1);
    } else if (A.type === 'rise') {
      g.translate(0, (1 - ease(e / 0.5)) * 120 * A.k); g.globalAlpha *= ease(e / 0.35);
    } else if (A.type === 'type' || A.type === 'word' || A.type === 'karaoke') {
      const wi = []; let w = -1, inW = false;
      for (let j = 0; j < text.length; j++) { const ch = text[j]; if (/\s/.test(ch)) { inW = false; wi.push(-1); } else { if (!inW) { w++; inW = true; } wi.push(w); } }
      const nW = Math.max(1, w + 1);
      if (A.type === 'type') { const tr = Math.min(A.dur * 0.7, N * 0.06); charStyle = i => ({ a: i < e / tr * N ? 1 : 0, dy: 0 }); }
      else if (A.type === 'word') {
        const iv = Math.min(0.18, A.dur * 0.6 / nW);
        charStyle = i => { const a = wi[i] < 0 ? 1 : ease((e - wi[i] * iv) / 0.15); return { a, dy: (1 - a) * 24 * A.k }; };
      } else {
        let p = Math.min(N - 1, Math.floor(e / (A.dur * 0.95) * N)); while (p < N - 1 && wi[p] < 0) p++;
        const cw = wi[p]; charStyle = i => ({ a: 1, dy: 0, col: wi[i] >= 0 && wi[i] === cw ? A.color : null });
      }
    }
  }
  if (o.bg && o.bg.on) {
    g.fillStyle = hexA(o.bg.color, o.bg.alpha); const p = o.bg.pad;
    if (o.bgPerLine) lines.forEach((ln, li) => { if (ln.text.trim()) roundRect(lineX(ln) - p, -blockH / 2 + lh * li + (lh - o.size * 1.1) / 2 - p / 2, ln.w + 2 * p, o.size * 1.1 + p, o.bg.radius); });
    else roundRect(-areaW / 2 - p, -blockH / 2 - p, areaW + 2 * p, blockH + 2 * p, o.bg.radius);
  }
  const drawMarker = () => {
    g.save(); g.fillStyle = hexA(A.color, 0.75);
    lines.forEach((ln, li) => {
      const lp = ease((A.e - 0.1 - li * 0.35) / 0.45); if (lp <= 0 || !ln.text.trim()) return;
      const y = -blockH / 2 + lh * (li + 0.5), pad = 8 * A.k;
      roundRect(lineX(ln) - pad, y - o.size * 0.02, (ln.w + 2 * pad) * lp, o.size * 0.48, 6 * A.k);
    });
    g.restore();
  };
  let markerDone = !(A && A.type === 'marker');
  const passes = [];
  if (o.shadow && o.shadow.on) passes.push('shadow');
  if (o.strokeW > 0) passes.push('stroke');
  passes.push('fill');
  for (const pass of passes) {
    if (!markerDone && pass !== 'shadow') { drawMarker(); markerDone = true; }
    g.save();
    if (pass === 'shadow') { g.shadowColor = o.shadow.color; g.shadowBlur = o.shadow.blur; g.shadowOffsetY = o.shadow.y || 0; }
    if (pass === 'stroke') { g.lineJoin = 'round'; g.lineWidth = o.strokeW * 2; g.strokeStyle = o.stroke; }
    const reps = pass === 'shadow' && o.glowStrong ? 2 : 1;
    for (let r = 0; r < reps; r++) lines.forEach((ln, li) => {
      const y = -blockH / 2 + lh * (li + 0.5); let x = lineX(ln);
      if (charStyle) {
        const base = g.globalAlpha; let i = ln.s;
        for (const run of runsOf(ln, o.spans, o.color)) for (const ch of run.text) {
          const st = charStyle(i); i += ch.length;
          if (st.a > 0) {
            g.globalAlpha = base * st.a;
            if (pass === 'stroke') g.strokeText(ch, x, y + st.dy); else { g.fillStyle = st.col || run.color; g.fillText(ch, x, y + st.dy); }
          }
          x += g.measureText(ch).width;
        }
        g.globalAlpha = base; return;
      }
      for (const run of runsOf(ln, o.spans, o.color)) {
        if (pass === 'stroke') g.strokeText(run.text, x, y); else { g.fillStyle = run.color; g.fillText(run.text, x, y); }
        x += g.measureText(run.text).width;
      }
    });
    g.restore();
  }
  g.restore();
  return { w: areaW, h: blockH };
}

function subChunks(text, n) {
  text = text.trim();
  // 장면 문장 칸에서 Enter로 줄을 나누면 그 줄 그대로 자막 한 장씩 (자동으로 자르지 않음)
  if (text.includes('\n')) return text.split(/\n+/).map(s => s.trim()).filter(Boolean);
  n = +n; if (!n) return [text];
  const out = []; let cur = '';
  for (const w of text.split(/\s+/)) {
    if (!cur) cur = w; else if ((cur + ' ' + w).length <= n) cur += ' ' + w; else { out.push(cur); cur = w; }
    while (cur.length > n * 1.6) { out.push(cur.slice(0, n)); cur = cur.slice(n); }
  }
  if (cur) out.push(cur);
  return out;
}

function draw() {
  S.dirty = false;
  const W = cv.width, H = cv.height, k = Math.min(W, H) / 1080;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  if (!P.scenes.length || !S.layout.length) {
    g.fillStyle = '#666'; g.font = fontStr(700, 44 * k, 'Noto Sans KR'); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('텍스트 탭에 대본을 넣고', W / 2, H / 2 - 30 * k); g.fillText('“문장으로 나누기”를 눌러 주세요', W / 2, H / 2 + 34 * k); g.textAlign = 'start';
    return;
  }
  const t = clamp(S.t, 0, S.total - 0.001); const L = layoutAt(t); const sc = P.scenes[L.i];
  let usedVideo = null;
  if (L.origin >= 0) {
    const os = P.scenes[L.origin], OL = S.layout[L.origin];
    if (os.mediaType === 'color') { g.fillStyle = os.color; g.fillRect(0, 0, W, H); }
    else if (os.media) {
      const m = getMedia(os.media);
      if (m.ready) {
        const el = m.el; const iw = m.type === 'video' ? el.videoWidth : el.naturalWidth, ih = m.type === 'video' ? el.videoHeight : el.naturalHeight;
        if (iw && ih) {
          const p = clamp((t - OL.start) / Math.max(0.01, OL.runEnd - OL.start), 0, 1);
          const sBase = os.fit === 'contain' ? Math.min(W / iw, H / ih) : Math.max(W / iw, H / ih);
          const a = +os.motionAmt || 0.15; let z = 1, dx = 0, dy = 0;
          switch (os.motion) {
            case 'zoomIn': z = 1 + a * p; break; case 'zoomOut': z = 1 + a * (1 - p); break;
            case 'panLeft': z = 1 + a; dx = 0.5 - p; break; case 'panRight': z = 1 + a; dx = p - 0.5; break;
            case 'panUp': z = 1 + a; dy = 0.5 - p; break; case 'panDown': z = 1 + a; dy = p - 0.5; break;
          }
          const dw = iw * sBase * z, dh = ih * sBase * z;
          const x = (W - dw) / 2 + dx * 2 * Math.max(0, (dw - W) / 2), y = (H - dh) / 2 + dy * 2 * Math.max(0, (dh - H) / 2);
          g.drawImage(el, x, y, dw, dh);
        }
        if (m.type === 'video') { usedVideo = el; syncVideo(m, os, t - OL.start); }
      } else { g.fillStyle = '#222'; g.fillRect(0, 0, W, H); }
    }
    if (+os.dim > 0) { g.fillStyle = `rgba(0,0,0,${+os.dim})`; g.fillRect(0, 0, W, H); }
  }
  if (S.activeVideo && S.activeVideo !== usedVideo) { S.activeVideo.pause(); S.activeVideo = null; }

  // 타이틀·이미지
  S.bounds.clear();
  for (const ov of sc.overlays) {
    const fx = ov.type === 'text' ? ovFx(L.i, ov) : '';
    const st = fx && fx !== 'none' ? ovStart(L.i, ov, fx) : L.start;
    drawOverlay(ov, W, H, k, Math.max(0, t - st), L.end - st, fx);
  }

  // 자막
  if (!sc.silent && !sc.hideSub && sc.text.trim()) {
    const s = P.sub; const chunks = subChunks(sc.text, s.chunk);
    let idx = 0;
    const vd = L.voiceDur || L.dur; let cStart = 0, cDur = vd;
    if (chunks.length > 1) {
      const frac = clamp((t - L.start) / vd, 0, 0.9999);
      const total = chunks.reduce((a, c) => a + c.length, 0); let acc = 0;
      for (idx = 0; idx < chunks.length; idx++) { const f = chunks[idx].length / total; if (frac < acc + f) break; acc += f; }
      idx = Math.min(idx, chunks.length - 1);
      cStart = chunks.slice(0, idx).reduce((a, c) => a + c.length, 0) / total * vd; cDur = chunks[idx].length / total * vd;
    }
    const animType = sc.subAnim || s.anim || 'none';
    drawRich({
      anim: animType === 'none' ? null : { type: animType, e: Math.max(0, t - L.start - cStart), dur: Math.max(0.3, cDur), color: s.animColor || '#ffe14d', k },
      text: chunks[idx], font: s.font, weight: s.weight, size: s.size * k, letter: s.letter * k, line: s.line, align: 'center',
      color: s.color, strokeW: s.strokeW * k, stroke: s.stroke, maxW: W * s.maxW, cx: W / 2, cy: H * s.y,
      shadow: { on: s.glowOn, color: s.glow, blur: s.glowBlur * k, y: 0 }, glowStrong: true,
      bg: { on: s.box, color: s.boxColor, alpha: s.boxAlpha, pad: 18 * k, radius: 14 * k }, bgPerLine: true,
    });
  }

  // 선택 표시
  if (!S.exporting && S.selOv && S.bounds.has(S.selOv)) {
    const b = S.bounds.get(S.selOv);
    g.save(); g.translate(b.cx, b.cy); g.rotate(b.rot * Math.PI / 180);
    g.strokeStyle = '#3b82f6'; g.lineWidth = 3 * k; g.setLineDash([12 * k, 8 * k]); g.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h);
    g.setLineDash([]); g.fillStyle = '#3b82f6'; const hs = 26 * k; g.fillRect(b.w / 2 - hs / 2, b.h / 2 - hs / 2, hs, hs);
    g.restore();
  }
}

// 앞 장면에 같은 글자가 같은 자리에 있으면(캡컷에서 가져온 프로젝트처럼 장면마다 복사된 글자) 하나로 이어진 글자로 봄
function ovTwin(i, ov) {
  const p = P.scenes[i - 1];
  return p && p.overlays.find(o => o.type === 'text' && o.text === ov.text && Math.abs(o.x - ov.x) < 0.01 && Math.abs(o.y - ov.y) < 0.01);
}
// 글자 효과: 글자 자체 → 장면 효과 → (둘 다 없으면) 이어지는 앞 장면 글자의 효과
function ovFx(i, ov) {
  const own = ov.fx || P.scenes[i].subAnim; if (own) return own;
  const tw = ovTwin(i, ov); return tw ? ovFx(i - 1, tw) : '';
}
// 같은 효과로 이어지는 글자는 처음 나온 장면부터 시간을 셈 (형광펜이 다시 그려지지 않게)
function ovStart(i, ov, fx) {
  let j = i, cur = ov;
  for (;;) { const tw = ovTwin(j, cur); if (!tw || ovFx(j - 1, tw) !== fx) break; j--; cur = tw; }
  return S.layout[j].start;
}
function drawOverlay(ov, W, H, k, el = 9, sdur = 3, sceneFx = '') {
  const cx = ov.x * W, cy = ov.y * H;
  if (ov.type === 'text') {
    const pad = ov.bg.on ? ov.bg.pad * k : 0;
    // 글자 자체 효과가 없으면 장면 카드의 "이 장면 자막 효과"를 따름
    const fx = ov.fx || sceneFx;
    const anim = fx && fx !== 'none' ? { type: fx, e: el, dur: Math.max(0.3, sdur), color: ov.fxColor || P.sub.animColor || '#ffe14d', k } : null;
    const r = drawRich({ ...ov, anim, size: ov.size * k, letter: ov.letter * k, strokeW: ov.strokeW * k, maxW: ov.w * W, fixedW: ov.w * W, cx, cy,
      shadow: { ...ov.shadow, blur: ov.shadow.blur * k, y: ov.shadow.y * k }, bg: { ...ov.bg, pad, radius: ov.bg.radius * k } });
    S.bounds.set(ov.id, { cx, cy, w: r.w + pad * 2, h: r.h + pad * 2, rot: ov.rot || 0 });
  } else {
    const m = getMedia(ov.media); if (!m.ready) return;
    const w = ov.w * W, h = w * m.el.naturalHeight / m.el.naturalWidth;
    g.save(); g.translate(cx, cy); g.rotate((ov.rot || 0) * Math.PI / 180); g.globalAlpha = ov.opacity ?? 1;
    if (ov.shadow && ov.shadow.on) { g.shadowColor = ov.shadow.color; g.shadowBlur = ov.shadow.blur * k; g.shadowOffsetY = ov.shadow.y * k; }
    g.drawImage(m.el, -w / 2, -h / 2, w, h); g.restore();
    S.bounds.set(ov.id, { cx, cy, w, h, rot: ov.rot || 0 });
  }
}

function syncVideo(m, os, local) {
  const v = m.el; const speed = videoSpeed(os);
  const { time: vt, start, ended } = mapTrim(os, local, v.duration);
  if (v.playbackRate !== speed) v.playbackRate = speed;
  v.preservesPitch = true;
  if (S.activeVideo && S.activeVideo !== v) S.activeVideo.pause();
  S.activeVideo = v;
  if (!m.gain && S.ctx) { const src = S.ctx.createMediaElementSource(v); m.gain = S.ctx.createGain(); src.connect(m.gain).connect(S.master); v.muted = false; }
  if (m.gain) m.gain.gain.value = speed === 1 && !ended ? +os.videoVol : 0;
  else v.muted = true;
  const playing = S.playing && !ended;
  if (!playing && !v.paused) v.pause();
  if (!v.seeking && (v.currentTime < start || Math.abs(v.currentTime - vt) > (playing ? 0.08 * speed : 1e-4))) {
    v.currentTime = vt;
  }
  if (playing && v.paused) v.play().catch(() => {});
}

function loop() {
  if (S.playing) {
    S.t = S.playStartT + (S.ctx.currentTime - S.playStartCtx);
    if (S.t >= S.playEnd) { const ex = S.exporting; S.t = Math.min(S.playEnd, S.total); stop(false); if (ex) finishExport(); }
    S.dirty = true;
  }
  if (S.dirty) { draw(); updatePlayhead(); }
  if (S.exporting && !S.exporting.hq) { $('#expBar').style.width = (100 * S.t / S.total).toFixed(1) + '%'; $('#expLbl').textContent = `${fmt(S.t)} / ${fmt(S.total)}`; }
  requestAnimationFrame(loop);
}

// ───────────────────────── 재생 ─────────────────────────
async function play(from = S.t, to = Infinity) {
  if (!P.scenes.length) return;
  const token = S.playToken = (S.playToken || 0) + 1;
  const ctx = actx(); stop(false);
  if (S.loading.size) $('#busyLbl').textContent = '음성 준비 중…';
  await Promise.all([ctx.resume(), ensureVoices(), ensureSfx(), loadFontsInUse()]);
  if (token !== S.playToken) return;
  if (from >= S.total - 0.02) from = 0;
  to = Math.min(to, S.total);
  S.playStartT = from; S.playEnd = to; S.playStartCtx = ctx.currentTime + 0.1; S.t = from;
  const base = S.playStartCtx - from;
  const sched = (buf, ts, vol) => {
    if (!buf) return; const te = ts + buf.duration; if (te <= from || ts >= to) return;
    const off = Math.max(0, from - ts); const s = ctx.createBufferSource(); s.buffer = buf;
    const gn = ctx.createGain(); gn.gain.value = vol; s.connect(gn).connect(S.master);
    s.start(base + ts + off, off, Math.max(0.01, Math.min(te, to) - ts - off)); S.sources.push(s);
  };
  S.layout.forEach((L, i) => {
    if (L.end <= from || L.start >= to) return;
    const sc = P.scenes[i];
    if (L.key) sched(S.buffers.get(L.key), L.start, 1);
    for (const f of sc.sfx) sched(S.sfxBuf.get(sfxKey(f)), L.start + (+f.at || 0), +f.vol);
  });
  const music = scheduleBgm(ctx,S.master,S,P.bgm,S.playStartCtx,from,to);
  if (music) S.sources.push(music);
  S.playing = true; $('#btnPlay').textContent = '⏸';
}
function stop(cancelPending = true) {
  stopPreview();
  if (cancelPending) S.playToken = (S.playToken || 0) + 1;
  for (const s of S.sources) { try { s.stop(); } catch { } }
  S.sources = []; S.playing = false; if (S.activeVideo) S.activeVideo.pause();
  $('#btnPlay').textContent = '▶'; S.dirty = true;
}
function seek(t, select = true) { if (S.playing) stop(); S.t = clamp(t, 0, S.total); S.dirty = true; const L = layoutAt(S.t); if (select && L && P.selected !== P.scenes[L.i].id) selectScene(P.scenes[L.i].id, false); }
function togglePlay() { if (S.playing) stop(); else play(); }

// ───────────────────────── 저장 ─────────────────────────
let saveTimer = 0;
function saveSoon() { editor.record(); $('#saveState').textContent = '저장 중…'; clearTimeout(saveTimer); saveTimer = setTimeout(async () => { await db.put('kv', 'project', P); $('#saveState').textContent = '저장됨'; }, 400); }
// 타임라인에 쓰인 사진·영상은 미디어 목록에도 남겨 둠(클립을 지워도 목록에서 안 사라지게)
function syncBin() {
  P.bin ||= []; const have = new Set(P.bin.map(b => b.id));
  if (P.bgm.src.startsWith('media:')) {
    const id = P.bgm.src.slice(6);
    if (!have.has(id)) { P.bin.push({id,type:'audio',name:getMedia(id).name || 'BGM'}); have.add(id); }
  }
  const add = (id, type, name) => { if (id && !have.has(id)) { have.add(id); P.bin.push({ id, type, name: name || '이미지' }); } };
  for (const sc of P.scenes) {
    if (sc.media && (sc.mediaType === 'video' || sc.mediaType === 'image')) add(sc.media, sc.mediaType, sc.mediaName);
    for (const o of sc.overlays) if (o.media) add(o.media, 'image', getMedia(o.media).name);
  }
}
function changed(rerender = false) { syncBin(); saveSoon(); relayout(); if (rerender) renderScenes(); }

// ───────────────────────── 왼쪽 패널 바인딩 ─────────────────────────
const getPath = (o, p) => p.split('.').reduce((a, k) => a?.[k], o);
const setPath = (o, p, v) => { const ks = p.split('.'); const last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };
function readInput(el) { return el.type === 'checkbox' ? el.checked : (el.type === 'range' || el.type === 'number') ? Number(el.value) : el.value; }
function writeInput(el, v) { if (el.type === 'checkbox') el.checked = !!v; else el.value = v ?? ''; }
$('#bgmRight').innerHTML = $('#bgmLeft').innerHTML;
function refreshBgm() {
  if (lastSong && !P.bin?.some(item => 'media:'+item.id === lastSong.src)) {
    stopPreview();
    lastSong = null;
    if (!generating) updateGenerator('');
  }
  const options = [['','BGM 없음']];
  for (const b of P.bin || []) if (b.type === 'audio') options.push(['media:'+b.id,b.name]);
  for (const b of S.sfxLib) options.push(['lib:'+b.id,b.name]);
  if (!options.some(([src])=>src===P.bgm.src)) options.push([P.bgm.src,'연결된 BGM']);
  for (const el of $$('[data-bind="bgm.src"]')) {
    el.replaceChildren(...options.map(([src,name])=>new Option(name,src)));
    el.value = P.bgm.src;
  }
}
function setBgm(src) {
  stop();
  P.bgm.src = src;
  changed(true);
  if (src) loadSfx(src).then(buf => {
    if (!buf && P.bgm.src === src) toast('BGM 파일을 재생할 수 없어요');
  });
}
for (const b of $$('[data-add-bgm]')) b.onclick = () => $('#bgmFile').click();
for (const b of $$('[data-clear-bgm]')) b.onclick = () => setBgm('');
$('#bgmFile').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (file) await registerBgm(file);
};
async function registerBgm(file) {
  const project = P;
  const id = await storeMedia(file);
  if (project !== P) return;
  (P.bin ||= []).push({id,type:'audio',name:file.name});
  setBgm('media:'+id);
  return id;
}

// 두 BGM 패널에서 설정과 미리듣기 상태를 공유한다.
const generators = $$('[data-generator]');
let preview, lastSong, generating = false;
function stopPreview() {
  if (!preview) return;
  preview.stop();
  preview = null;
  for (const panel of generators) $('[data-listen]',panel).textContent = '▶ 미리듣기';
}
function updateGenerator(message) {
  for (const panel of generators) {
    for (const el of $$('select, button',panel)) el.disabled = generating;
    $('[data-variation]',panel).disabled = generating || !lastSong;
    $('[data-listen]',panel).disabled = generating || !lastSong;
    $('small',panel).textContent = message;
  }
}
async function generateMusic(panel) {
  if (generating || S.exporting) return;
  stop();
  const project = P;
  const settings = {mood:$('[data-mood]',panel).selectedIndex,
    beat:$('[data-beat]',panel).selectedIndex, bpm:+$('[data-tempo]',panel).value};
  generating = true;
  updateGenerator('음악 만드는 중…');
  let message = '생성을 취소했어요';
  try {
    let song;
    do {
      song = compose({...settings,seed:crypto.getRandomValues(new Uint32Array(1))[0]});
    } while (lastSong && (String(song.progression) === String(lastSong.progression) ||
                          String(song.motif) === String(lastSong.motif)));
    const wav = await renderBgm(song);
    if (project !== P || S.exporting) return;
    updateGenerator('보관함에 저장 중…');
    const id = await registerBgm(new File([wav],song.name,{type:wav.type}));
    if (!id) return;
    lastSong = {settings, progression:song.progression, motif:song.motif, src:'media:'+id};
    message = Math.round(song.seconds)+'초 · BGM에 추가했어요';
  } catch (err) {
    console.error(err);
    message = '음악을 만들거나 저장하지 못했어요';
  } finally {
    generating = false;
    updateGenerator(message);
  }
}
for (const panel of generators) {
  $('[data-mood]',panel).replaceChildren(...moods.map(name=>new Option(name,name)));
  $('[data-mood]',panel).selectedIndex = 1;
  for (const selector of ['[data-mood]','[data-beat]','[data-tempo]']) {
    $(selector,panel).onchange = e => {
      for (const other of generators) $(selector,other).selectedIndex = e.target.selectedIndex;
    };
  }
  $('[data-compose]',panel).onclick = () => generateMusic(panel);
  $('[data-variation]',panel).onclick = () => {
    const {mood,beat,bpm} = lastSong.settings;
    for (const other of generators) {
      $('[data-mood]',other).selectedIndex = mood;
      $('[data-beat]',other).selectedIndex = beat;
      $('[data-tempo]',other).value = bpm;
    }
    generateMusic(panel);
  };
  $('[data-listen]',panel).onclick = async () => {
    if (preview) return stopPreview();
    if (!lastSong || S.exporting) return;
    stop();
    const token = S.playToken, ctx = actx();
    await ctx.resume();
    const buf = await loadSfx(lastSong.src);
    if (token !== S.playToken) return;
    if (!buf) return toast('미리듣기를 시작할 수 없어요');
    const source = preview = ctx.createBufferSource();
    source.buffer = buf;
    source.connect(ctx.destination);
    source.onended = () => { if (preview === source) stopPreview(); };
    source.start();
    for (const other of generators) $('[data-listen]',other).textContent = '■ 정지';
  };
}
$('#clearAuto').onclick = () => { stop(); clearAutomatic(P); changed(true); };
$('#autoFx').onclick = async () => {
  if (!P.scenes.length) return toast('먼저 장면을 추가하세요');
  stop();
  const project = P;
  await ensureVoices();
  if (project !== P || !P.scenes.length) return;
  relayout();
  const n = autoSounds(P,S,+$('#density').value,$('#mood').value,subChunks,
    (i,o)=>ovStart(i,o,ovFx(i,o)) === S.layout[i].start);
  changed(true);
  ensureSfx().then(renderTimeline);
  toast('효과음 '+n+'개를 자동으로 넣었어요');
};
function syncBindings() {
  clearVoices.disabled = makeVoices.disabled || !P.voice.tts;
  $$('[data-bind]').forEach(el => writeInput(el, getPath(P, el.dataset.bind)));
  $$('[data-val]').forEach(el => el.textContent = getPath(P, el.dataset.val));
}
document.addEventListener('input', e => {
  const el = e.target; const path = el.dataset?.bind; if (!path) return;
  if (path === 'bgm.src') return setBgm(el.value);
  if (path.startsWith('bgm.')) {
    if (S.playing) stop();
    if (el.type === 'number' && +el.value < 0) el.value = 0;
    for (const peer of $$('[data-bind="'+path+'"]')) if (peer !== el) writeInput(peer,readInput(el));
  }
  setPath(P, path, readInput(el));
  $$(`[data-val="${path}"]`).forEach(x => x.textContent = getPath(P, path));
  if (path === 'aspect') setCanvasSize();
  if (path.startsWith('voice.') && path !== 'voice.gap') ensureVoicesSoon();
  if (path === 'sub.font' || path === 'sub.weight') loadFont(P.sub.font, P.sub.weight);
  if (path !== 'script') changed(); else saveSoon();
});
$('#aspect').addEventListener('change', () => { P.aspect = $('#aspect').value; setCanvasSize(); changed(); });

$('#leftTabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-tab]'); if (!b) return;
  $$('#leftTabs button').forEach(x => x.classList.toggle('on', x === b));
  $$('.left .tab').forEach(s => s.classList.toggle('hidden', s.dataset.tab !== b.dataset.tab));
});

function splitScript(s) {
  const out = [];
  for (const line of s.split(/\n+/)) {
    const t = line.trim(); if (!t) continue;
    const parts = t.match(/[^.!?…。]+(?:[.!?…。]+["'”’)\]]*|$)/g) || [t];
    for (const p of parts) { const x = p.trim(); if (x) out.push(x); }
  }
  return out;
}
$('#btnSplit').onclick = () => {
  const sents = splitScript(P.script); if (!sents.length) return toast('대본을 먼저 넣어 주세요');
  // 기존 장면의 화면·움직임·효과음·타이틀은 순서대로 그대로 이어받음 ('화면만' 장면도 포함 — 예전엔 버려져서 영상이 사라졌음)
  const old = P.scenes; const silentKeep = 0;
  P.scenes = sents.map((txt, i) => {
    const o = old[i]; if (!o) return newScene(txt);
    const sc = { ...o, text: txt, silent: false };
    if (o.text !== txt || o.silent) { sc.voiceFile = null; sc.voiceFileName = ''; }
    return sc;
  });
  if (old.length > sents.length) toast(`문장이 ${sents.length}개라 뒤쪽 장면 ${old.length - sents.length}개(화면 포함)는 빠졌어요`);
  P.selected = P.scenes[0].id; S.selOv = null; S.t = 0;
  changed(true); ensureVoices();
  toast(`${sents.length}개 장면으로 나눴어요` + (silentKeep ? ' (화면만 보여주는 장면은 빠졌어요)' : ''));
};

// 목소리 파일 여러 개
$('#btnVoiceFiles').onclick = () => $('#voiceFilesInput').click();
$('#voiceFilesInput').onchange = async e => {
  const files = [...e.target.files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })); e.target.value = '';
  if (!files.length || !P.scenes.length) return;
  let i = Math.max(0, P.scenes.findIndex(s => s.id === P.selected)); let n = 0;
  for (const f of files) {
    while (i < P.scenes.length && P.scenes[i].silent) i++;
    if (i >= P.scenes.length) break;
    const sc = P.scenes[i++]; sc.voiceFile = await storeMedia(f); sc.voiceFileName = f.name; n++;
  }
  changed(true); ensureVoices(); toast(`목소리 파일 ${n}개를 넣었어요` + (n < files.length ? ` (장면이 모자라 ${files.length - n}개는 남았어요)` : ''));
};
$('#btnNarrRate').onclick = async () => {
  const r = +$('#narrRate').value; let n = 0;
  for (const sc of P.scenes) for (const f of sc.sfx) if (f.src.startsWith('media:')) { f.rate = r; n++; }
  const nv = P.scenes.filter(sc => sc.voiceFile && !sc.silent).length;
  if (nv) P.voice.fileRate = r; // 장면 목소리 파일도 같은 배속 → 장면 길이가 자동으로 맞춰짐
  if (!n && !nv) return toast('배속을 바꿀 목소리가 없어요');
  $('#busyLbl').textContent = '배속 바꾸는 중…'; await Promise.all([ensureSfx(), ensureVoices()]); $('#busyLbl').textContent = '';
  changed(true); toast(`목소리 ${nv + n}개를 ${r}배속으로 바꿨어요`);
};
$('#btnAllTts').onclick =() => { P.scenes.forEach(s => { s.voiceFile = null; s.voiceFileName = ''; }); changed(true); ensureVoices(); };

// ───────────────────────── 보관함(효과음·글꼴·스타일) ─────────────────────────
async function loadLibs() {
  S.sfxLib = (await db.all('sfxlib')).map(r => ({ id: r.key, name: r.value.name }));
  S.fontLib = (await db.all('fonts')).map(r => ({ id: r.key, name: r.value.name, family: r.value.family, blob: r.value.blob }));
  for (const f of S.fontLib) { try { const ff = new FontFace(f.family, await f.blob.arrayBuffer()); await ff.load(); document.fonts.add(ff); } catch (e) { console.warn('font', f.name, e); } }
  S.styles = (await db.get('kv', 'styles')) || [];
  renderLibs(); fillFontSelects();
}
function renderLibs() {
  refreshBgm();
  $('#sfxLibList').innerHTML = S.sfxLib.map(s => `<li><span>🔊 ${esc(s.name)}</span><button class="mini" data-lib-play="${s.id}">▶</button><button class="mini" data-lib-del="${s.id}">✕</button></li>`).join('') || '<li class="muted">비어 있어요</li>';
  $('#fontLibList').innerHTML = S.fontLib.map(f => `<li><span style="font-family:'${esc(f.family)}'">${esc(f.name)}</span><button class="mini" data-font-del="${f.id}">✕</button></li>`).join('') || '<li class="muted">비어 있어요</li>';
}
async function addSfxFiles(files) {
  for (const f of files) { const id = uid(); await db.put('sfxlib', id, { name: f.name, blob: f }); S.sfxLib.push({ id, name: f.name }); }
  renderLibs(); renderScenes(); toast(`효과음 ${files.length}개를 보관함에 넣었어요`);
}
$('#btnSfxAdd').onclick = () => $('#sfxInput').click();
$('#sfxInput').onchange = e => { addSfxFiles([...e.target.files]); e.target.value = ''; };
$('#sfxLibQuickInput').onchange = e => { addSfxFiles([...e.target.files]); e.target.value = ''; };
$('#sfxLibList').onclick = async e => {
  const p = e.target.dataset.libPlay, d = e.target.dataset.libDel;
  if (p) { const b = await loadSfx('lib:' + p); if (b) playBuffer(b); }
  if (d && P.bgm.src === 'lib:'+d) return toast('BGM에서 먼저 빼 주세요');
  if (d) { await db.del('sfxlib', d); S.sfxLib = S.sfxLib.filter(x => x.id !== d); S.sfxBuf.delete('lib:' + d); renderLibs(); renderScenes(); }
};
$('#btnFontAdd').onclick = () => $('#fontInput').click();
$('#fontInput').onchange = async e => {
  for (const f of e.target.files) {
    const family = f.name.replace(/\.[^.]+$/, '');
    try { const ff = new FontFace(family, await f.arrayBuffer()); await ff.load(); document.fonts.add(ff); }
    catch { toast(`${f.name}: 글꼴을 읽지 못했어요`); continue; }
    const id = uid(); await db.put('fonts', id, { name: f.name, family, blob: f }); S.fontLib.push({ id, name: f.name, family, blob: f });
  }
  e.target.value = ''; renderLibs(); fillFontSelects(); renderScenes();
};
$('#fontLibList').onclick = async e => { const d = e.target.dataset.fontDel; if (!d) return; await db.del('fonts', d); S.fontLib = S.fontLib.filter(x => x.id !== d); renderLibs(); fillFontSelects(); };

function fontOptions(sel) {
  const all = [...FONTS.map(f => [f, f]), ...S.fontLib.map(f => [f.family, '📁 ' + f.family])];
  if (sel && !all.some(([v]) => v === sel)) all.push([sel, sel]);
  return all.map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''} style="font-family:'${esc(v)}'">${esc(l)}</option>`).join('');
}
function fillFontSelects() { $$('select.font-select').forEach(s => { s.innerHTML = fontOptions(getPath(P, s.dataset.bind)); }); }
const loadFont = (f, w = 400) => document.fonts.load(fontStr(w, 40, f), '가A').then(() => { S.dirty = true; }).catch(() => {});
async function loadFontsInUse() {
  const ps = [loadFont(P.sub.font, P.sub.weight)];
  for (const sc of P.scenes) for (const o of sc.overlays) if (o.type === 'text') ps.push(loadFont(o.font, o.weight));
  await Promise.all(ps);
}
document.fonts.addEventListener('loadingdone', () => { S.dirty = true; });

// ───────────────────────── 장면 목록 ─────────────────────────
const curScene = () => P.scenes.find(s => s.id === P.selected);
function selectScene(id, doSeek = true, overlay = null) {
  if (P.selected !== id || overlay) S.selOv = overlay;
  P.selected = id; renderScenes();
  const i = P.scenes.findIndex(s => s.id === id);
  if (doSeek && S.layout[i] && !S.playing) { S.t = S.layout[i].start + 0.01; S.dirty = true; }
  renderTimeline();

}
function thumbHtml(sc, i) {
  if (sc.mediaType === 'color') return `<div class="thumb" data-act="media" style="background:${sc.color}"></div>`;
  if (sc.media) {
    const m = getMedia(sc.media); const src = m.url ? `src="${m.url}"` : '';
    return `<div class="thumb" data-act="media">${sc.mediaType === 'video' ? `<video data-thumb="${sc.media}" ${src} muted preload="metadata"></video>` : `<img data-thumb="${sc.media}" ${src}>`}</div>`;
  }
  const L = S.layout[i];
  return `<div class="thumb" data-act="media">${L && L.origin >= 0 ? '↑ 앞 장면<br>화면 이어서' : '+ 화면<br>넣기'}</div>`;
}
const sel = (opts, v) => Object.entries(opts).map(([k, l]) => `<option value="${k}" ${String(k) === String(v) ? 'selected' : ''}>${l}</option>`).join('');
const rng = (label, f, v, min, max, step, attr = 'sf') => `<label>${label} <span class="val">${v}</span><input type="range" data-${attr}="${f}" min="${min}" max="${max}" step="${step}" value="${v}"></label>`;

function sfxOptions(v) {
  const media = v && v.startsWith('media:') ? `<optgroup label="이 프로젝트 소리"><option value="${esc(v)}" selected>🎙 ${esc((S.media.get(v.slice(6)) || {}).name || '나레이션')}</option></optgroup>` : '';
  const variant = v?.startsWith('synth:') && v.includes('@') ? '<option selected value="'+esc(v)+'">'+esc(SYNTH.find(([id])=>id===v.slice(6).split('@')[0])?.[1] || '효과음')+' (자동)</option>' : '';
  return variant + media +`<optgroup label="기본 효과음">${SYNTH.map(([id, n]) => `<option value="synth:${id}" ${v === 'synth:' + id ? 'selected' : ''}>${n}</option>`).join('')}</optgroup>` +
    (S.sfxLib.length ? `<optgroup label="효과음 보관함">${S.sfxLib.map(s => `<option value="lib:${s.id}" ${v === 'lib:' + s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</optgroup>` : '');
}

function detailHtml(sc, i) {
  const L = S.layout[i]; const inherited = !sc.media && sc.mediaType !== 'color';
  let h = `<div class="detail">`;
  h += `<h5>화면</h5><div class="row">
    <button class="mini" data-act="media">이미지·영상 넣기</button>
    <label class="check"><input type="color" data-sf="color" value="${sc.color}"> <button class="mini" data-act="color">단색</button></label>
    ${sc.media || sc.mediaType === 'color' ? `<button class="mini" data-act="clearMedia">화면 지우기</button>` : ''}</div>`;
  if (sc.mediaName && sc.media) h += `<div class="hint">📎 ${esc(sc.mediaName)}</div>`;
  if (inherited) h += `<div class="hint">${L && L.origin >= 0 ? `화면이 없어서 ${L.origin + 1}번 장면 화면을 이어서 써요. 맞춤·움직임은 ${L.origin + 1}번 장면 설정을 따라요.` : '화면이 없어요 (검은 화면).'}</div>`;
  if (!inherited) {
    h += `<div class="grid2"><label>맞춤 <select data-sf="fit">${sel({ cover: '화면 가득 채우기', contain: '전체가 보이게' }, sc.fit)}</select></label>
      <label>움직임 <select data-sf="motion">${sel(MOTIONS, sc.motion)}</select></label></div>`;
    h += `<div class="grid2">${rng('움직임 세기', 'motionAmt', sc.motionAmt, 0.02, 0.5, 0.01)}${rng('어둡게', 'dim', sc.dim, 0, 0.85, 0.05)}</div>`;
    if (sc.mediaType === 'video') h += `<label>영상 배속 (1x 외 원본 소리 음소거)<select data-sf="speed">${VIDEO_SPEEDS.map(rate => sel({ [rate]: rate + 'x' }, videoSpeed(sc))).join('')}</select></label>`;
    if (sc.mediaType === 'video') h += `<div class="grid2">${rng('영상 소리', 'videoVol', sc.videoVol, 0, 2, 0.05)}<div><button class="mini" data-act="trim" style="margin-top:22px">✂ 영상 자르기${sc.trim ? ' (적용됨)' : ''}</button></div></div>`;
  }
  h += `<h5>길이·자막</h5><div class="grid2">
    <label>끝에 더 보여주기(초) <input type="number" data-sf="hold" value="${sc.hold}" min="0" step="0.1"></label>
    <label>화면만 보여줄 길이(초) <input type="number" data-sf="silentDur" value="${sc.silentDur}" min="0.2" step="0.1" ${sc.silent ? '' : 'disabled'}></label></div>
    <div class="row"><label class="check"><input type="checkbox" data-sf="silent" ${sc.silent ? 'checked' : ''}> 나레이션 없이 화면만</label>
    <label class="check"><input type="checkbox" data-sf="hideSub" ${sc.hideSub ? 'checked' : ''}> 읽되 자막 숨기기</label></div>
    <label>이 장면 자막·글자 효과 <select data-sf="subAnim">${sel({ '': '자막 기본 설정 따르기', ...SUB_ANIMS }, sc.subAnim || '')}</select></label>`;
  h += `<section data-group="audio"><h5>목소리</h5><div class="row">${sc.voiceFile ? `<span class="badge">🎙 ${esc(sc.voiceFileName)}</span><button class="mini" data-act="toTts">TTS로 되돌리기</button>` : `<span class="muted">${P.voice.tts ? 'TTS (' + esc(P.voice.name || '기본') + ')' : '글자만'}</span><button class="mini" data-act="voiceFile">목소리 파일 넣기</button>`}</div>`;
  h += `<h5>효과음·나레이션</h5>`;
  sc.sfx.forEach((f, fi) => {
    h += `<div class="fx-row" data-fx="${fi}"><select data-fxf="src">${sfxOptions(f.src)}</select>
      <input type="range" data-fxf="vol" min="0" max="1.5" step="0.05" value="${f.vol}" title="음량">
      <input type="number" data-fxf="at" min="0" step="0.05" value="${f.at}" title="장면 시작 몇 초 뒤">
      <select data-fxf="rate" title="배속 (목소리 높낮이는 그대로)">${RATES.map(r => `<option value="${r}" ${(+f.rate || 1) === r ? 'selected' : ''}>${r}x</option>`).join('')}</select>
      <button class="mini" data-act="fxPlay">▶</button><button class="mini" data-act="fxDel">✕</button></div>`;
  });
  h += `<div class="row"><button class="mini" data-act="fxAdd">+ 효과음</button><button class="mini" data-act="fxLib">보관함에 파일 넣기</button><span class="hint">음량 · 시작(초) · 배속</span></div>`;
  h += `</section><section data-group="title"><h5>타이틀·이미지 얹기</h5><div class="row"><button class="mini" data-act="ovText">+ 글자</button><button class="mini" data-act="ovImage">+ 이미지</button></div>`;
  h += `<div class="ov-list">${sc.overlays.map(o => `<span class="ov-chip ${o.id === S.selOv ? 'sel' : ''}" data-ov-sel="${o.id}">${o.type === 'text' ? 'T ' + esc(o.text.split('\n')[0] || '글자') : '🖼 이미지'}</span>`).join('')}</div>`;
  const ov = sc.overlays.find(o => o.id === S.selOv);
  if (ov) h += overlayInspector(ov);
  return h + `</section></div>`;
}

function overlayInspector(o) {
  let h = `<div class="sub-box">`;
  if (o.type === 'text') {
    h += `<textarea data-ov="text" rows="2">${esc(o.text)}</textarea>
      <div class="row"><span class="hint" style="margin:0">글자 일부를 드래그로 고른 뒤</span><input type="color" id="spanColor" value="#ffd400"><button class="mini" data-act="spanPaint">그 부분만 칠하기</button><button class="mini" data-act="spanClear">색 지우기</button></div>
      <div class="grid2"><label>글꼴 <select data-ov="font">${fontOptions(o.font)}</select></label>
      <label>굵기 <select data-ov="weight">${sel({ 400: '보통', 700: '굵게', 900: '가장 굵게' }, o.weight)}</select></label></div>
      <div class="grid2">${rng('크기', 'size', o.size, 20, 300, 1, 'ov')}${rng('회전', 'rot', o.rot, -180, 180, 1, 'ov')}</div>
      <div class="grid2">${rng('자간', 'letter', o.letter, -10, 40, 0.5, 'ov')}${rng('줄 간격', 'line', o.line, 0.8, 2.2, 0.05, 'ov')}</div>
      <div class="row">정렬 <select data-ov="align">${sel({ left: '왼쪽', center: '가운데', right: '오른쪽' }, o.align)}</select>
        글자색 <input type="color" data-ov="color" value="${o.color}"> 외곽선 <input type="color" data-ov="stroke" value="${o.stroke}"></div>
      ${rng('외곽선 두께', 'strokeW', o.strokeW, 0, 20, 0.5, 'ov')}
      <div class="row">글자 효과 <select data-ov="fx">${sel({ '': '장면 효과 따르기', ...SUB_ANIMS }, o.fx || '')}</select>
        강조색 <input type="color" data-ov="fxColor" value="${o.fxColor || P.sub.animColor || '#ffe14d'}"></div>
      <div class="row"><label class="check"><input type="checkbox" data-ov="bg.on" ${o.bg.on ? 'checked' : ''}> 배경 상자</label><input type="color" data-ov="bg.color" value="${o.bg.color}"></div>
      <div class="grid2">${rng('상자 투명도', 'bg.alpha', o.bg.alpha, 0, 1, 0.05, 'ov')}${rng('상자 여백', 'bg.pad', o.bg.pad, 0, 80, 1, 'ov')}</div>
      ${rng('모서리 둥글기', 'bg.radius', o.bg.radius, 0, 80, 1, 'ov')}`;
  } else {
    h += `<div class="grid2">${rng('크기(폭)', 'w', o.w, 0.05, 1.5, 0.01, 'ov')}${rng('회전', 'rot', o.rot, -180, 180, 1, 'ov')}</div>${rng('불투명도', 'opacity', o.opacity ?? 1, 0, 1, 0.05, 'ov')}`;
  }
  h += `<div class="row"><label class="check"><input type="checkbox" data-ov="shadow.on" ${o.shadow?.on ? 'checked' : ''}> 그림자</label><input type="color" data-ov="shadow.color" value="${o.shadow?.color || '#000000'}"></div>
    <div class="grid2">${rng('그림자 퍼짐', 'shadow.blur', o.shadow?.blur ?? 12, 0, 60, 1, 'ov')}${rng('그림자 아래로', 'shadow.y', o.shadow?.y ?? 4, -30, 30, 1, 'ov')}</div>`;
  if (o.type === 'text') {
    h += `<h5>스타일</h5><div class="row"><select id="styleSel"><option value="">저장한 스타일…</option>${S.styles.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
      <button class="mini" data-act="styleLoad">불러오기</button><button class="mini" data-act="styleDel">지우기</button></div>
      <div class="row"><input id="styleName" placeholder="스타일 이름" style="flex:1"><button class="mini" data-act="styleSave">지금 스타일 저장</button></div>`;
  }
  h += `<div class="row end"><button class="mini" data-act="ovDup">복제</button><button class="mini" data-act="ovDel">삭제</button></div><div class="hint">미리보기에서 끌어서 옮기고, 오른쪽 아래 파란 점을 끌어 크기를 바꿔요.</div></div>`;
  return h;
}

function renderScenes() {
  refreshBgm();
  $('#sceneCount').textContent = P.scenes.length ? `${P.scenes.length}개` : '';
  const list = $('#sceneList'); const scroll = list.querySelector('.sel')?.dataset.id === P.selected ? list.scrollTop : 0;
  list.innerHTML = P.scenes.map((sc, i) => {
    if (sc.id !== P.selected) return "";
    const L = S.layout[i]; const isSel = sc.id === P.selected;
    const badges = [sc.silent && '화면만', sc.hideSub && '자막 숨김', sc.voiceFile && '🎙 파일', sc.sfx.length && `🔔 ${sc.sfx.length}`, sc.overlays.length && `T ${sc.overlays.length}`, sc.motion !== 'none' && (sc.media || sc.mediaType) && MOTIONS[sc.motion], sc.trim && '✂'].filter(Boolean);
    return `<div class="card ${isSel ? 'sel' : ''}" data-id="${sc.id}">
      <div class="card-head"><span class="num">${i + 1}</span><span class="dur" data-dur>${L ? L.dur.toFixed(1) + '초' : ''}</span><span class="status" data-status></span>
        <div class="btns"><button class="mini" data-act="hear" title="이 장면만 미리 듣기">▶</button><button class="mini" data-act="up" title="위로">↑</button><button class="mini" data-act="down" title="아래로">↓</button><button class="mini" data-act="dup" title="복제">⧉</button><button class="mini" data-act="del" title="삭제">✕</button></div></div>
      <div class="card-body">${thumbHtml(sc, i)}<textarea data-sf="text" placeholder="${sc.silent ? '(나레이션 없음)' : '문장'}">${esc(sc.text)}</textarea></div>
      ${badges.length ? `<div class="badges">${badges.map(b => `<span class="badge">${b}</span>`).join('')}</div>` : ''}
      ${isSel ? detailHtml(sc, i) : ''}</div>`;
  }).join('') || '<p class="hint" style="padding:10px">대본을 넣고 “문장으로 나누기”를 누르면 장면이 생겨요.</p>';
  editor.inspect();
  list.scrollTop = scroll;
  updateCardMeta();
}
function updateCardMeta() {
  P.scenes.forEach((sc, i) => {
    const card = $(`.card[data-id="${sc.id}"]`); if (!card) return; const L = S.layout[i]; if (!L) return;
    card.querySelector('[data-dur]').textContent = L.dur.toFixed(1) + '초';
    const st = L.key && S.loading.has(L.key) ? '음성 만드는 중…' : L.key && S.buffers.get(L.key) === null ? '음성 실패' : '';
    card.querySelector('[data-status]').textContent = st;
  });
}

const sceneOf = el => { const c = el.closest('.card'); return c && P.scenes.find(s => s.id === c.dataset.id); };
let pendingMediaScene = null, pendingVoiceScene = null, pendingOvScene = null;

$('#sceneList').addEventListener('click', async e => {
  const card = e.target.closest('.card'); if (!card) return;
  const sc = sceneOf(card); const i = P.scenes.indexOf(sc);
  const chip = e.target.closest('[data-ov-sel]');
  if (chip) { S.selOv = chip.dataset.ovSel; S.dirty = true; renderScenes(); return; }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) {
    if (P.selected !== sc.id) {
      const ta = e.target.matches('textarea[data-sf="text"]') ? e.target.selectionStart : -1;
      selectScene(sc.id);
      if (ta >= 0) { const n = $(`.card[data-id="${sc.id}"] textarea[data-sf="text"]`); n.focus(); n.setSelectionRange(ta, ta); }
    }
    return;
  }
  if (P.selected !== sc.id && !['hear', 'up', 'down', 'dup', 'del'].includes(act)) selectScene(sc.id);
  const ov = sc.overlays.find(o => o.id === S.selOv);
  switch (act) {
    case 'hear': { await ensureVoices(); const L = S.layout[i]; selectScene(sc.id); play(L.start, L.end); break; }
    case 'up': if (i > 0) { [P.scenes[i - 1], P.scenes[i]] = [P.scenes[i], P.scenes[i - 1]]; changed(true); } break;
    case 'down': if (i < P.scenes.length - 1) { [P.scenes[i + 1], P.scenes[i]] = [P.scenes[i], P.scenes[i + 1]]; changed(true); } break;
    case 'dup': { const c = structuredClone(sc); c.id = uid(); c.overlays.forEach(o => o.id = uid()); P.scenes.splice(i + 1, 0, c); changed(true); break; }
    case 'del': P.scenes.splice(i, 1); if (P.selected === sc.id) P.selected = P.scenes[Math.min(i, P.scenes.length - 1)]?.id || null; changed(true); break;
    case 'media': pendingMediaScene = sc; $('#mediaInput').click(); break;
    case 'color': sc.mediaType = 'color'; sc.media = null; sc.mediaName = ''; changed(true); break;
    case 'clearMedia': sc.media = null; sc.mediaType = null; sc.mediaName = ''; sc.trim = null; changed(true); break;
    case 'trim': openTrim(sc); break;
    case 'voiceFile': pendingVoiceScene = sc; $('#sceneVoiceInput').click(); break;
    case 'toTts': sc.voiceFile = null; sc.voiceFileName = ''; changed(true); ensureVoices(); break;
    case 'fxAdd': sc.sfx.push({ src: 'synth:click', vol: 0.8, at: 0 }); loadSfx('synth:click'); changed(true); break;
    case 'fxLib': $('#sfxLibQuickInput').click(); break;
    case 'fxPlay': { const f = sc.sfx[+e.target.closest('[data-fx]').dataset.fx]; const b = await loadSfx(f.src, f.rate); if (b) playBuffer(b, +f.vol); break; }
    case 'fxDel': sc.sfx.splice(+e.target.closest('[data-fx]').dataset.fx, 1); changed(true); break;
    case 'ovText': { const o = defaultTextOverlay(); sc.overlays.push(o); S.selOv = o.id; loadFont(o.font, o.weight); changed(true); break; }
    case 'ovImage': pendingOvScene = sc; $('#ovImageInput').click(); break;
    case 'ovDel': sc.overlays = sc.overlays.filter(o => o.id !== S.selOv); S.selOv = null; changed(true); break;
    case 'ovDup': if (ov) { const c = structuredClone(ov); c.id = uid(); c.x = clamp(c.x + 0.03, 0, 1); c.y = clamp(c.y + 0.03, 0, 1); sc.overlays.push(c); S.selOv = c.id; changed(true); } break;
    case 'spanPaint': case 'spanClear': {
      if (!ov) break; const ta = card.querySelector('[data-ov="text"]'); let a = ta.selectionStart, b = ta.selectionEnd;
      if (act === 'spanClear') { if (a === b) ov.spans = []; else ov.spans = ov.spans.filter(s => s.e <= a || s.s >= b); }
      else { if (a === b) { toast('색칠할 글자를 먼저 드래그해서 골라 주세요'); break; } ov.spans.push({ s: a, e: b, color: $('#spanColor').value }); }
      changed(); break;
    }
    case 'styleSave': {
      if (!ov) break; const name = $('#styleName').value.trim() || `스타일 ${S.styles.length + 1}`;
      const style = {}; TEXT_STYLE_KEYS.forEach(k => style[k] = structuredClone(ov[k]));
      S.styles.push({ id: uid(), name, style }); await db.put('kv', 'styles', S.styles); renderScenes(); toast(`“${name}” 스타일을 저장했어요`); break;
    }
    case 'styleLoad': { const st = S.styles.find(s => s.id === $('#styleSel').value); if (st && ov) { Object.assign(ov, structuredClone(st.style)); loadFont(ov.font, ov.weight); changed(true); } break; }
    case 'styleDel': { const id = $('#styleSel').value; if (!id) break; S.styles = S.styles.filter(s => s.id !== id); await db.put('kv', 'styles', S.styles); renderScenes(); break; }
  }
});

$('#sceneList').addEventListener('input', e => {
  const el = e.target; const sc = sceneOf(el); if (!sc) return;
  if (el.dataset.sf) {
    const f = el.dataset.sf;
    if (f === 'speed') stop();
    sc[f] = f === 'speed' ? Number(el.value) : readInput(el);
    if (el.type === 'range') el.previousElementSibling.textContent = el.value;
    if (f === 'text') { ensureVoicesSoon(); }
    if (f === 'color') { sc.mediaType = 'color'; sc.media = null; }
    changed(f === 'silent');
    if (f === 'silent' || f === 'hideSub') { ensureVoices(); renderScenes(); }
  } else if (el.dataset.fxf) {
    const f = sc.sfx[+el.closest('[data-fx]').dataset.fx]; const k = el.dataset.fxf; f[k] = readInput(el);
    if (k === 'src' || k === 'rate') loadSfx(f.src, f.rate).then(b => b && playBuffer(b, +f.vol));
    changed();
  } else if (el.dataset.ov) {
    const ov = sc.overlays.find(o => o.id === S.selOv); if (!ov) return;
    const k = el.dataset.ov; setPath(ov, k, readInput(el));
    if (el.type === 'range') el.previousElementSibling.textContent = el.value;
    if (k === 'text') { ov.spans = ov.spans.filter(s => s.s < ov.text.length).map(s => ({ ...s, e: Math.min(s.e, ov.text.length) })); const chip = $(`[data-ov-sel="${ov.id}"]`); if (chip) chip.textContent = 'T ' + (ov.text.split('\n')[0] || '글자'); }
    if (k === 'font' || k === 'weight') loadFont(ov.font, ov.weight);
    changed();
  }
});
$('#sceneList').addEventListener('change', e => { if (['motion', 'fit', 'color'].includes(e.target.dataset.sf)) renderScenes(); });

$('#mediaInput').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f && pendingMediaScene) setSceneMedia(pendingMediaScene, f); };
$('#sceneVoiceInput').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f && pendingVoiceScene) setSceneVoice(pendingVoiceScene, f); };
$('#ovImageInput').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f || !pendingOvScene) return;
  const o = { id: uid(), type: 'image', media: await storeMedia(f), x: 0.5, y: 0.35, w: 0.5, rot: 0, opacity: 1, shadow: { on: false, color: '#000000', blur: 20, y: 6 } };
  pendingOvScene.overlays.push(o); S.selOv = o.id; getMedia(o.media); changed(true);
};
$('#btnAddScene').onclick = () => {
  const i = P.scenes.findIndex(s => s.id === P.selected); const sc = newScene('');
  S.selOv = null;
  P.scenes.splice(i < 0 ? P.scenes.length : i + 1, 0, sc); P.selected = sc.id; changed(true); seek(S.layout[P.scenes.indexOf(sc)].start);
  setTimeout(() => $(`.card[data-id="${sc.id}"] textarea`)?.focus(), 30);
};

// 끌어다 놓기 · 붙여넣기
document.addEventListener('dragover', e => { e.preventDefault(); const c = e.target.closest?.('.card, .stage'); $$('.dragover').forEach(x => x !== c && x.classList.remove('dragover')); c && c.classList.add('dragover'); });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) $$('.dragover').forEach(x => x.classList.remove('dragover')); });
document.addEventListener('drop', async e => {
  e.preventDefault(); $$('.dragover').forEach(x => x.classList.remove('dragover'));
  const files = [...(e.dataTransfer?.files || [])]; if (!files.length) return;
  const visAll = files.filter(f => /^(image|video)\//.test(f.type)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (visAll.length > 1) { await addToBin(visAll); return toast(`파일 ${visAll.length}개를 미디어에 넣었어요. 타임라인으로 끌어다 놓으세요`); }
  const card = e.target.closest('.card'); let sc = card ? sceneOf(card) : e.target.closest('.stage') ? curScene() : null;
  if (!sc) { if (visAll.length) { await addToBin(visAll); return toast('미디어에 넣었어요. 타임라인으로 끌어다 놓으세요'); } return toast('영상 클립이나 미리보기 위에 놓아 주세요'); }
  const vis = files.find(f => /^(image|video)\//.test(f.type)); const aud = files.find(f => f.type.startsWith('audio'));
  if (vis) await setSceneMedia(sc, vis); if (aud) await setSceneVoice(sc, aud);
  selectScene(sc.id);
});
document.addEventListener('paste', async e => {
  const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith('image')); if (!f) return;
  const sc = curScene(); if (!sc) return toast('붙여 넣을 장면을 먼저 골라 주세요');
  e.preventDefault(); await setSceneMedia(sc, f); toast(`${P.scenes.indexOf(sc) + 1}번 장면에 이미지를 붙여 넣었어요`);
});

// ───────────────────────── 타임라인 ─────────────────────────
const editor = desktop({
  $, $$, esc, S, project: () => P, curScene, selectScene, changed, stop, seek, togglePlay,
  setBgm, getMedia, setSceneMedia, addToBin, addMediaScene, thumbHtml, toast, sfxKey, videoSpeed, relayout,
  restore(snapshot) {
    stop(); P = snapshot; S.selOv = null;
    syncBindings(); setCanvasSize(); changed(true); ensureVoices(); loadFontsInUse();
  }
});
function renderTimeline() { editor.render(); }
function updatePlayhead() { editor.head(); }
$('#btnPlay').onclick = togglePlay;
$('#btnStop').onclick = () => { stop(); S.t = 0; S.dirty = true; };

// ───────────────────────── 미리보기에서 끌기 ─────────────────────────
function canvasPt(e) { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height }; }
function localPt(p, b) { const a = -b.rot * Math.PI / 180, dx = p.x - b.cx, dy = p.y - b.cy; return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) }; }
cv.addEventListener('pointerdown', e => {
  const sc = curScene(); if (!sc || S.exporting) return;
  const p = canvasPt(e); const k = Math.min(cv.width, cv.height) / 1080;
  let hit = null, mode = null;
  for (const o of [...sc.overlays].reverse()) {
    const b = S.bounds.get(o.id); if (!b) continue; const l = localPt(p, b);
    if (o.id === S.selOv && Math.abs(l.x - b.w / 2) < 30 * k && Math.abs(l.y - b.h / 2) < 30 * k) { hit = o; mode = 'resize'; break; }
    if (Math.abs(l.x) <= b.w / 2 + 6 && Math.abs(l.y) <= b.h / 2 + 6) { hit = o; mode = 'move'; break; }
  }
  if (!hit) { if (S.selOv) { S.selOv = null; renderScenes(); S.dirty = true; } return; }
  if (S.playing) stop();
  const b = S.bounds.get(hit.id);
  S.drag = { o: hit, mode, p0: p, x0: hit.x, y0: hit.y, w0: hit.w, size0: hit.size, d0: Math.hypot(p.x - b.cx, p.y - b.cy) || 1, cx: b.cx, cy: b.cy };
  if (S.selOv !== hit.id) { S.selOv = hit.id; renderScenes(); }
  cv.setPointerCapture(e.pointerId); S.dirty = true;
});
cv.addEventListener('pointermove', e => {
  const d = S.drag; if (!d) { const sc = curScene(); if (!sc) return; const p = canvasPt(e); const b = S.selOv && S.bounds.get(S.selOv); const k = Math.min(cv.width, cv.height) / 1080; let cur = 'default'; if (b) { const l = localPt(p, b); if (Math.abs(l.x - b.w / 2) < 30 * k && Math.abs(l.y - b.h / 2) < 30 * k) cur = 'nwse-resize'; } if (cur === 'default') for (const o of sc.overlays) { const bb = S.bounds.get(o.id); if (!bb) continue; const l = localPt(p, bb); if (Math.abs(l.x) <= bb.w / 2 && Math.abs(l.y) <= bb.h / 2) { cur = 'move'; break; } } cv.style.cursor = cur; return; }
  const p = canvasPt(e);
  if (d.mode === 'move') { d.o.x = clamp(d.x0 + (p.x - d.p0.x) / cv.width, -0.2, 1.2); d.o.y = clamp(d.y0 + (p.y - d.p0.y) / cv.height, -0.2, 1.2); }
  else { const f = clamp(Math.hypot(p.x - d.cx, p.y - d.cy) / d.d0, 0.1, 10); d.o.w = clamp(d.w0 * f, 0.03, 2); if (d.o.type === 'text') d.o.size = Math.round(clamp(d.size0 * f, 8, 600)); }
  S.dirty = true;
});
cv.addEventListener('pointerup', () => { if (S.drag) { S.drag = null; saveSoon(); renderScenes(); } });

// ───────────────────────── 화면 크기 ─────────────────────────
function setCanvasSize() { const [w, h] = ASPECTS[P.aspect] || ASPECTS['9:16']; cv.width = w; cv.height = h; fitPreview(); S.dirty = true; }
function fitPreview() {
  const st = $('#stage'); const W = st.clientWidth - 24, H = st.clientHeight - 30; const s = Math.min(W / cv.width, H / cv.height);
  cv.style.width = Math.floor(cv.width * s) + 'px'; cv.style.height = Math.floor(cv.height * s) + 'px';
}
new ResizeObserver(fitPreview).observe($('#stage'));

// ───────────────────────── 영상 자르기 ─────────────────────────
let trimScene = null, trimDraft = null;
function openTrim(sc) {
  trimScene = sc; trimDraft = structuredClone(sc.trim || { in: 0, out: 0, cuts: [] });
  const m = getMedia(sc.media); const v = $('#trimVideo'); v.src = m.url;
  v.onloadedmetadata = () => { if (!trimDraft.out) trimDraft.out = +v.duration.toFixed(2); drawTrim(); };
  v.ontimeupdate = drawTrim;
  $('#trimModal').classList.remove('hidden'); drawTrim();
}
function drawTrim() {
  const v = $('#trimVideo'); const D = v.duration || 1;
  $('#trimIn').value = trimDraft.in; $('#trimOut').value = trimDraft.out;
  const segs = segmentsOf(trimDraft, D);
  $('#trimBar').innerHTML = segs.map(([s, e]) => `<div class="keep" style="left:${s / D * 100}%;width:${(e - s) / D * 100}%"></div>`).join('') + `<div class="pos" style="left:${v.currentTime / D * 100}%"></div>`;
  const kept = segs.reduce((a, [s, e]) => a + e - s, 0);
  $('#cutList').innerHTML = trimDraft.cuts.map(([a, b], i) => `<li><span>✂ ${a.toFixed(1)}초 ~ ${b.toFixed(1)}초 잘라냄</span><button class="mini" data-cut-del="${i}">✕</button></li>`).join('') + `<li class="muted"><span>남는 길이 ${kept.toFixed(1)}초 / 원본 ${D.toFixed(1)}초</span></li>`;
}
$('#trimBar').onclick = e => { const r = e.currentTarget.getBoundingClientRect(); const v = $('#trimVideo'); v.currentTime = (e.clientX - r.left) / r.width * (v.duration || 0); };
const cur = () => +$('#trimVideo').currentTime.toFixed(2);
$('#setIn').onclick = () => { trimDraft.in = cur(); drawTrim(); };
$('#setOut').onclick = () => { trimDraft.out = cur(); drawTrim(); };
$('#trimIn').oninput = e => { trimDraft.in = +e.target.value; drawTrim(); };
$('#trimOut').oninput = e => { trimDraft.out = +e.target.value; drawTrim(); };
$('#cutMarkA').onclick = () => { $('#cutA').value = cur(); };
$('#cutMarkB').onclick = () => { $('#cutB').value = cur(); };
$('#addCut').onclick = () => { const a = +$('#cutA').value, b = +$('#cutB').value; if (!(b > a)) return toast('잘라낼 구간의 끝이 시작보다 뒤여야 해요'); trimDraft.cuts.push([a, b]); drawTrim(); };
$('#cutList').onclick = e => { const i = e.target.dataset.cutDel; if (i != null) { trimDraft.cuts.splice(+i, 1); drawTrim(); } };
const closeTrim = () => { $('#trimVideo').pause(); $('#trimModal').classList.add('hidden'); };
$('#trimCancel').onclick = closeTrim;
$('#trimReset').onclick = () => { trimScene.trim = null; closeTrim(); changed(true); };
$('#trimOk').onclick = () => { trimScene.trim = trimDraft; closeTrim(); changed(true); };

// ───────────────────────── MP4 내보내기 ─────────────────────────
// 고화질 내보내기: 프레임을 한 장씩 정확히 그려 서버(ffmpeg libx264 crf17)로 보냄. 소리는 OfflineAudioContext로 따로 합성.
// (실시간 녹화 방식은 브라우저 인코더가 6Mbps 안팎으로 뭉개고 프레임이 빠져서 대체함 — 2026-12-06 측정)
const EXPORT_FPS = 30;
// JPEG 변환은 워커에서: 메인 스레드 canvas.toBlob은 '한가할 때' 처리돼서 창이 가려지면 장당 1초 넘게 걸림(측정)
const encWorker = new Worker(URL.createObjectURL(new Blob([`
let oc, g;
onmessage = async e => {
  const { bmp, id } = e.data;
  if (!oc || oc.width !== bmp.width || oc.height !== bmp.height) { oc = new OffscreenCanvas(bmp.width, bmp.height); g = oc.getContext('2d'); }
  g.drawImage(bmp, 0, 0); bmp.close();
  const blob = await oc.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
  postMessage({ id, blob });
};`], { type: 'text/javascript' })));
let encSeq = 0; const encWaiting = new Map();
encWorker.onmessage = e => { const r = encWaiting.get(e.data.id); if (r) { encWaiting.delete(e.data.id); r(e.data.blob); } };
async function encodeFrame() {
  const bmp = await createImageBitmap(cv); const id = ++encSeq;
  return new Promise(res => { encWaiting.set(id, res); encWorker.postMessage({ bmp, id }, [bmp]); });
}

async function renderAudioOffline() {
  const sr = 48000; const oc = new OfflineAudioContext(2, Math.ceil((S.total + 0.5) * sr), sr);
  const put = (buf, when, offset = 0, dur, vol = 1) => {
    if (!buf || when >= S.total) return; const s = oc.createBufferSource(); s.buffer = buf; const g = oc.createGain(); g.gain.value = vol;
    s.connect(g).connect(oc.destination); if (dur === undefined) s.start(Math.max(0, when), offset); else s.start(Math.max(0, when), offset, Math.max(0.001, dur));
  };
  S.layout.forEach((L, i) => { const sc = P.scenes[i]; if (L.key) put(S.buffers.get(L.key), L.start); for (const f of sc.sfx) put(S.sfxBuf.get(sfxKey(f)), L.start + (+f.at || 0), 0, undefined, +f.vol); });
  scheduleBgm(oc,oc.destination,S,P.bgm,0,0,S.total);
  const vaCache = new Map();
  for (const L of S.layout) {
    if (L.origin < 0) continue; const os = P.scenes[L.origin]; if (os.mediaType !== 'video' || videoSpeed(os) !== 1 || !(+os.videoVol > 0)) continue;
    let ab = vaCache.get(os.media);
    if (ab === undefined) { try { const rec = await db.get('media', os.media); ab = await oc.decodeAudioData(await rec.blob.arrayBuffer()); } catch { ab = null; } vaCache.set(os.media, ab); }
    if (!ab) continue;
    const OL = S.layout[L.origin]; const m = getMedia(os.media); const D = (m.el && m.el.duration) || ab.duration;
    let cursor = OL.start;
    for (const [start, end] of segmentsOf(os.trim, D)) {
      const next = cursor + (end - start);
      const when = Math.max(cursor, L.start), until = Math.min(next, L.end);
      if (until > when) put(ab, when, start + (when - cursor), until - when, +os.videoVol);
      cursor = next;
      if (cursor >= L.end) break;
    }
  }
  return encodeWavStereo(await oc.startRendering());
}
async function seekForFrame(t) {
  const L = layoutAt(t); if (!L || L.origin < 0) return; const os = P.scenes[L.origin]; if (os.mediaType !== 'video') return;
  const m = getMedia(os.media); for (let i = 0; i < 100 && !m.ready; i++) await sleep(50); if (!m.ready) return;
  const v = m.el; v.pause(); const vt = mapTrim(os, t - S.layout[L.origin].start, v.duration).time;
  if (Math.abs(v.currentTime - vt) < 1e-4 && !v.seeking) return;
  await new Promise(res => { let done = false; const fin = () => { if (done) return; done = true; v.removeEventListener('seeked', fin); res(); }; v.addEventListener('seeked', fin); v.currentTime = vt; setTimeout(fin, 4000); });
}
$('#btnExport').onclick = async () => {
  if (S.exporting || !P.scenes.length) return;
  stop(); $('#busyLbl').textContent = '내보내기 준비 중…';
  await ensureVoices(); await ensureSfx(); await loadFontsInUse();
  const missing = S.layout.filter(L => L.key && !S.buffers.get(L.key)).length;
  if (missing) { $('#busyLbl').textContent = ''; return toast(`음성이 없는 장면이 ${missing}개 있어요. 음성 서버를 확인해 주세요.`); }
  for (const sc of P.scenes) { if (sc.media) getMedia(sc.media); for (const o of sc.overlays) if (o.media) getMedia(o.media); }
  for (let i = 0; i < 100 && [...S.media.values()].some(m => !m.ready && !m.missing && m.type !== 'audio'); i++) await sleep(100);
  const ex = { hq: true, cancelled: false, job: null }; S.exporting = ex; const prevSel = S.selOv; S.selOv = null;
  $('#exportModal').classList.remove('hidden'); $('#busyLbl').textContent = '';
  $('#exportModal h3').textContent = '고화질 MP4 만드는 중…'; $('#expLbl').textContent = '소리 합치는 중…';
  try {
    const st = await (await fetch('/api/render/start', { method: 'POST', body: JSON.stringify({ name: P.name || 'shorts', fps: EXPORT_FPS }) })).json();
    if (!st.job) throw new Error(st.error || '서버 응답 없음'); ex.job = st.job;
    const wav = await renderAudioOffline();
    await fetch(`/api/render/audio?job=${ex.job}`, { method: 'POST', body: wav });
    const N = Math.ceil(S.total * EXPORT_FPS); const t0 = performance.now();
    let pending = null;
    for (let i = 0; i < N; i++) {
      if (ex.cancelled) throw new Error('취소됨');
      S.t = Math.min(i / EXPORT_FPS, S.total - 0.001); await seekForFrame(S.t); draw();
      const blob = await encodeFrame();
      if (pending) { const r = await pending; if (!r.ok) throw new Error('프레임 전송 실패'); }
      pending = fetch(`/api/render/frame?job=${ex.job}`, { method: 'POST', body: blob });
      if (i % 5 === 0) {
        const el = (performance.now() - t0) / 1000, left = el / (i + 1) * (N - i - 1);
        $('#expBar').style.width = (100 * (i + 1) / N).toFixed(1) + '%'; $('#expLbl').textContent = `프레임 ${i + 1} / ${N} · 남은 시간 약 ${Math.ceil(left)}초`;
      }
    }
    if (pending) await pending;
    $('#expLbl').textContent = '마무리 압축 중…';
    const fin = await (await fetch(`/api/render/finish?job=${ex.job}`, { method: 'POST' })).json();
    if (!fin.file) throw new Error(fin.error || '마무리 실패');
    toast(`고화질 MP4를 저장했어요: ${fin.file}`);
  } catch (e) {
    if (ex.job) fetch(`/api/render/cancel?job=${ex.job}`, { method: 'POST' });
    if (!ex.cancelled) { console.error(e); toast('내보내기 실패: ' + e.message); }
  } finally {
    S.exporting = null; S.selOv = prevSel || null; $('#exportModal').classList.add('hidden'); $('#exportModal h3').textContent = 'MP4 내보내는 중…'; S.t = 0; S.dirty = true;
  }
};
$('#expCancel').onclick = () => { const ex = S.exporting; if (!ex) return; ex.cancelled = true; if (!ex.hq) { stop(); finishExport(); } };

// (예전 방식) 실시간 녹화 내보내기 — 지금은 버튼에 연결하지 않음
async function exportRealtime() {
  if (S.exporting || !P.scenes.length) return;
  stop(); $('#busyLbl').textContent = '내보내기 준비 중…';
  await ensureVoices(); await ensureSfx(); await loadFontsInUse();
  const missing = S.layout.filter(L => L.key && !S.buffers.get(L.key)).length;
  if (missing) return toast(`음성이 없는 장면이 ${missing}개 있어요. 음성 서버를 확인해 주세요.`);
  // 미디어 미리 불러오기
  for (const sc of P.scenes) { if (sc.media) getMedia(sc.media); for (const o of sc.overlays) if (o.media) getMedia(o.media); }
  for (let i = 0; i < 100 && [...S.media.values()].some(m => !m.ready && !m.missing && m.type !== 'audio'); i++) await sleep(100);
  const mime = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
  actx(); await S.ctx.resume();
  const vs = cv.captureStream(30);
  const stream = new MediaStream([...vs.getVideoTracks(), ...S.recDest.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 12_000_000, audioBitsPerSecond: 192_000 });
  const ex = { rec, chunks: [], mime, cancelled: false };
  rec.ondataavailable = e => e.data.size && ex.chunks.push(e.data);
  S.exporting = ex; const prevSel = S.selOv; S.selOv = null;
  $('#exportModal').classList.remove('hidden'); $('#busyLbl').textContent = '';
  S.t = 0; draw(); rec.start(1000); await sleep(200);
  await play(0, S.total);
  ex.prevSel = prevSel;
}
function finishExport() {
  const ex = S.exporting; if (!ex) return;
  ex.rec.onstop = () => {
    if (!ex.cancelled) {
      const blob = new Blob(ex.chunks, { type: ex.mime.split(';')[0] });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = `${(P.name || 'shorts').replace(/[\\/:*?"<>|]/g, '_')}.${ex.mime.includes('mp4') ? 'mp4' : 'webm'}`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      toast(ex.mime.includes('mp4') ? 'MP4를 다운로드 폴더에 저장했어요' : '이 브라우저는 MP4 녹화를 지원하지 않아 WebM으로 저장했어요');
    }
    S.exporting = null; S.selOv = ex.prevSel || null; $('#exportModal').classList.add('hidden'); S.dirty = true;
  };
  setTimeout(() => ex.rec.state !== 'inactive' && ex.rec.stop(), 400);
}

// ───────────────────────── 프로젝트 저장·불러오기 ─────────────────────────
$('#btnSaveZip').onclick = async () => {
  stop(); toast('프로젝트를 묶는 중…');
  const files = [{ name: 'project.json', data: JSON.stringify(P, null, 1) }];
  const ids = new Set((P.bin || []).map(b => b.id)); for (const sc of P.scenes) { sc.media && ids.add(sc.media); sc.voiceFile && ids.add(sc.voiceFile); sc.overlays.forEach(o => o.media && ids.add(o.media)); sc.sfx.forEach(f => f.src.startsWith('media:') && ids.add(f.src.slice(6))); }
  if (P.bgm.src.startsWith('media:')) ids.add(P.bgm.src.slice(6));
  const meta = { media: {}, sfxlib: {}, fonts: {} };
  for (const id of ids) { const r = await db.get('media', id); if (r) { files.push({ name: `media/${id}`, data: r.blob }); meta.media[id] = { name: r.name, type: r.blob.type }; } }
  const libIds = new Set(P.scenes.flatMap(sc => sc.sfx.filter(f => f.src.startsWith('lib:')).map(f => f.src.slice(4))));
  if (P.bgm.src.startsWith('lib:')) libIds.add(P.bgm.src.slice(4));
  for (const id of libIds) { const r = await db.get('sfxlib', id); if (r) { files.push({ name: `sfxlib/${id}`, data: r.blob }); meta.sfxlib[id] = { name: r.name, type: r.blob.type }; } }
  const usedFonts = new Set([P.sub.font, ...P.scenes.flatMap(sc => sc.overlays.map(o => o.font))]);
  for (const f of S.fontLib) if (usedFonts.has(f.family)) { files.push({ name: `fonts/${f.id}`, data: f.blob }); meta.fonts[f.id] = { name: f.name, family: f.family }; }
  files.push({ name: 'meta.json', data: JSON.stringify(meta) });
  const blob = await makeZip(files);
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${(P.name || 'shorts').replace(/[\\/:*?"<>|]/g, '_')}.zip`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast(`프로젝트를 zip으로 저장했어요 (${(blob.size / 1048576).toFixed(1)}MB)`);
};
$('#btnLoadZip').onclick = () => $('#zipInput').click();
$('#zipInput').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  await importZip(f);
};
async function importZip(f) {
  try {
    const z = await readZip(f); const pj = z.get('project.json'); if (!pj) throw new Error('project.json이 없어요');
    const proj = JSON.parse(await pj.text()); const meta = z.has('meta.json') ? JSON.parse(await z.get('meta.json').text()) : { media: {}, sfxlib: {}, fonts: {} };
    stop(); await db.clear('media');
    for (const [id, m] of Object.entries(meta.media || {})) { const b = z.get('media/' + id); if (b) await db.put('media', id, { blob: new Blob([b], { type: m.type }), name: m.name }); }
    for (const [id, m] of Object.entries(meta.sfxlib || {})) { const b = z.get('sfxlib/' + id); if (b && !(await db.get('sfxlib', id))) await db.put('sfxlib', id, { blob: new Blob([b], { type: m.type }), name: m.name }); }
    for (const [id, m] of Object.entries(meta.fonts || {})) { const b = z.get('fonts/' + id); if (b && !(await db.get('fonts', id))) await db.put('fonts', id, { blob: b, name: m.name, family: m.family }); }
    await openProject(proj); await loadLibs(); toast('프로젝트를 불러왔어요');
    return true;
  } catch (err) { console.error(err); toast('불러오기 실패: ' + err.message); return false; }
}
$('#btnNew').onclick = async () => {
  if (P.scenes.length && !confirm('지금 작업을 지우고 새 프로젝트를 시작할까요?\n(필요하면 먼저 “프로젝트 저장”으로 zip을 받아 두세요)')) return;
  stop(); await db.clear('media'); const np = defaultProject(); np.voice = { ...P.voice }; np.sub = { ...P.sub }; np.script = '';
  await openProject(np);
};
async function openProject(proj) {
  for (const m of S.media.values()) if (m.url) URL.revokeObjectURL(m.url);
  S.media.clear(); S.sfxBuf.clear(); S.selOv = null; S.t = 0;
  P = Object.assign(defaultProject(), proj); P.bgm = {...defaultBgm(), ...proj.bgm}; P.voice = { ...defaultProject().voice, ...proj.voice }; P.sub = { ...defaultProject().sub, ...proj.sub };
  P.scenes = (P.scenes || []).map(s => ({ ...newScene(), ...s }));
  if (!P.voice.name && S.voices.length) P.voice.name = (S.voices.find(v => v.lang.startsWith('ko') && !v.name.startsWith('내 목소리')) || S.voices[0]).name;
  fillVoiceSelect(); fillFontSelects(); syncBindings(); setCanvasSize();
  editor.reset(); changed(true); ensureVoices(); loadFontsInUse();
}

// ───────────────────────── 기타 ─────────────────────────
let toastTimer = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 3200); }
function fillVoiceSelect() {
  $('#voiceSel').innerHTML = S.voices.map(v => `<option value="${esc(v.name)}">${esc(v.name.replace('Microsoft ', '').replace(' Desktop', ''))} (${v.lang})</option>`).join('') || '<option value="">(음성 서버 연결 안 됨)</option>';
  $('#voiceSel').value = P.voice.name;
}

(async function init() {
  try { S.voices = await (await fetch('/api/voices')).json(); } catch { toast('음성 서버에 연결하지 못했어요. start.bat으로 실행해 주세요.'); }
  await loadLibs();
  const saved = await db.get('kv', 'project');
  await openProject(saved || defaultProject());
  if (P.scenes.length && !P.selected) P.selected = P.scenes[0].id;
  renderScenes(); // (시작할 때 '안 쓰는' 파일 자동 삭제는 하지 않음 — 실수로 장면을 바꿨을 때 되살릴 수 있게)
  requestAnimationFrame(loop);
  // ?import=파일.zip → projects 폴더의 자동 생성 프로젝트 불러오기 (지금 작업은 덮어써짐)
  const imp = new URLSearchParams(location.search).get('import');
  if (imp) {
    history.replaceState(null, '', location.pathname);
    if (!P.scenes.length || confirm(`“${imp}” 프로젝트를 열까요?\n지금 편집기에 있는 작업은 바뀌어요. (필요하면 취소하고 먼저 “프로젝트 저장”)`)) {
      toast('프로젝트를 여는 중…');
      const r = await fetch('/projects/' + encodeURIComponent(imp));
      if (r.ok) { if (await importZip(await r.blob())) { P.selected = P.scenes[0]?.id || null; renderScenes(); } } else toast('프로젝트 파일을 찾지 못했어요: ' + imp);
    }
  }
})();
