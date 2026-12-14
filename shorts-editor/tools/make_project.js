// 숏츠 편집기 프로젝트(zip) 자동 생성
// 사용: node tools/make_project.js <cfg.json>
// cfg: { name, aspect, out, voiceProfile?, voiceName?, sub?{...}, scenes:[{ text, clip, start, extra?, hold?, motion?, motionAmt?, dim?, videoVol?, hideSub?, sfx?[], overlays?[] }] }
// - 문장마다 "내 목소리"(my-voice :5179)로 나레이션 wav를 만들어 장면 목소리 파일로 넣음
// - 영상은 필요한 구간만 잘라 H.264(1080x1920)로 변환 (폰 HEVC는 브라우저에서 안 열릴 수 있음)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const cfgPath = process.argv[2];
if (!cfgPath) { console.error('사용: node tools/make_project.js <cfg.json>'); process.exit(1); }
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8').replace(/^﻿/, ''));
const MV = 'http://127.0.0.1:5179';
const work = path.join(path.dirname(path.resolve(cfgPath)), (cfg.name || 'project').replace(/[\\/:*?"<>|]/g, '_') + '_build');
fs.mkdirSync(work, { recursive: true });
const id = () => crypto.randomBytes(5).toString('hex');

function ffmpeg(args) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('ffmpeg 실패: ' + r.stderr);
}
function wavDur(buf) {
  let p = 12, bps = 0;
  while (p + 8 <= buf.length) { const t = buf.toString('ascii', p, p + 4), n = buf.readUInt32LE(p + 4); if (t === 'fmt ') bps = buf.readUInt32LE(p + 16); if (t === 'data') return Math.min(n, buf.length - p - 8) / bps; p += 8 + n + (n & 1); }
  return 0;
}
// 무압축 zip (편집기 zip.js와 같은 형식)
const T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function writeZip(file, entries) {
  const fd = fs.openSync(file, 'w'); let off = 0; const cd = [];
  for (const e of entries) {
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8'); const name = Buffer.from(e.name, 'utf8'); const crc = crc32(data);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0x21, 12);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(name.length, 26);
    fs.writeSync(fd, h); fs.writeSync(fd, name); fs.writeSync(fd, data);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(0x21, 14);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    cd.push(c, name); off += 30 + name.length + data.length;
  }
  const cdBuf = Buffer.concat(cd); fs.writeSync(fd, cdBuf);
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10); e.writeUInt32LE(cdBuf.length, 12); e.writeUInt32LE(off, 16);
  fs.writeSync(fd, e); fs.closeSync(fd);
}

(async () => {
  const st = await (await fetch(MV + '/api/state')).json();
  const profile = cfg.voiceProfile || st.active;
  const pname = st.profiles[profile].name;
  const gap = cfg.gap ?? 0.12;
  const media = {}; const files = []; const scenes = [];
  for (const [k, s] of cfg.scenes.entries()) {
    const n = String(k + 1).padStart(2, '0');
    // 1) 나레이션
    let voiceId = null, vdur = 0;
    if (s.text && !s.silent && s.voice) { // 이미 골라 둔 목소리 파일 사용
      const wav = fs.readFileSync(s.voice); vdur = wavDur(wav);
      voiceId = id(); media[voiceId] = { name: `${n}_voice.wav`, type: 'audio/wav' }; files.push({ name: 'media/' + voiceId, data: wav });
      console.log(`${n} 목소리 파일 사용 ${vdur.toFixed(2)}초 ← ${path.basename(s.voice)}`);
    } else if (s.text && !s.silent) {
      const t0 = Date.now();
      const r = await fetch(MV + '/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: s.say || s.text, profile, speed: s.voiceSpeed ?? cfg.voiceSpeed }) });
      if (!r.ok) throw new Error(`${n} 목소리 실패: ` + await r.text());
      const wav = Buffer.from(await r.arrayBuffer()); vdur = wavDur(wav);
      voiceId = id(); media[voiceId] = { name: `${n}_voice.wav`, type: 'audio/wav' }; files.push({ name: 'media/' + voiceId, data: wav });
      fs.writeFileSync(path.join(work, `${n}_voice.wav`), wav);
      console.log(`${n} 목소리 ${vdur.toFixed(2)}초 (${((Date.now() - t0) / 1000).toFixed(1)}초 걸림) “${s.text}”`);
    }
    // 2) 화면(영상 구간 잘라 H.264로)
    let mediaId = null, mediaType = null, mediaName = '';
    if (s.clips && s.clips.length) {
      // 한 장면에 컷 여러 개: 필요한 길이를 컷 수만큼 나눠 각각 자르고 이어 붙임 (+1초 여유: 나중에 목소리가 조금 길어져도 화면이 안 끊기게)
      // 목소리 배속(fileRate)을 적용한 실제 장면 길이로 나눔 → 마지막 컷이 잘려 짧아지지 않게
      const need = (s.silent ? (s.silentDur || 2) : vdur / (+cfg.fileRate || 1) + gap) + (s.hold || 0);
      const parts = s.clips.map((c, j) => {
        const sp = +c.speed || 1; const len = need / s.clips.length + (j === s.clips.length - 1 ? 1.2 : 0);
        const out = path.join(work, `${n}_part${j + 1}.mp4`);
        const vf = [sp !== 1 ? `setpts=PTS/${sp}` : null, 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920', cfg.vf || null, s.vf || null, 'fps=30'].filter(Boolean).join(',');
        ffmpeg(['-ss', String(c.start || 0), '-i', c.clip, '-t', (len * sp).toFixed(3), '-vf', vf, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-g', '15', '-bf', '0', '-pix_fmt', 'yuv420p', out]);
        return out;
      });
      const list = path.join(work, `${n}_parts.txt`); fs.writeFileSync(list, parts.map(p => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
      const out = path.join(work, `${n}_clip.mp4`);
      ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', out]);
      mediaId = id(); mediaType = 'video'; mediaName = s.clips.map(c => path.basename(c.clip) + '@' + c.start).join(' + ');
      media[mediaId] = { name: mediaName, type: 'video/mp4' }; files.push({ name: 'media/' + mediaId, data: fs.readFileSync(out) });
    } else if (s.clip) {
      // 화면에 필요한 길이(초). speed가 있으면 원본에서 그만큼 더 길게 잘라 빠르게 재생(setpts)
      const speed = +s.speed || 1;
      const need = (s.silent ? (s.silentDur || 2) : vdur + gap) + (s.hold || 0) + (s.silent ? 0.15 : 0.6);
      const out = path.join(work, `${n}_clip.mp4`); const isImg = /\.(jpe?g|png|webp)$/i.test(s.clip);
      const vf = [speed !== 1 ? `setpts=PTS/${speed}` : null, 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920', cfg.vf || null, s.vf || null, 'fps=30'].filter(Boolean).join(',');
      if (isImg) fs.copyFileSync(s.clip, out.replace('.mp4', path.extname(s.clip)));
      else ffmpeg(['-ss', String(s.start || 0), '-i', s.clip, '-t', (need * speed).toFixed(3), '-vf', vf,
        ...(s.videoVol ? ['-af', `atempo=${speed}`, '-c:a', 'aac', '-b:a', '128k'] : ['-an']),
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-g', '15', '-bf', '0', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]);
      const f = isImg ? out.replace('.mp4', path.extname(s.clip)) : out;
      mediaId = id(); mediaType = isImg ? 'image' : 'video'; mediaName = path.basename(s.clip) + (isImg ? '' : ` @${s.start || 0}s`);
      media[mediaId] = { name: mediaName, type: isImg ? 'image/jpeg' : 'video/mp4' }; files.push({ name: 'media/' + mediaId, data: fs.readFileSync(f) });
    }
    // 장면 길이와 상관없이 얹는 소리(나레이션 등): narr:[{file, at, vol}] → 프로젝트 소리 효과음으로
    const narr = (s.narr || []).map((a, j) => {
      const nid = id(); media[nid] = { name: path.basename(a.file), type: 'audio/wav' }; files.push({ name: 'media/' + nid, data: fs.readFileSync(a.file) });
      return { src: 'media:' + nid, vol: a.vol ?? 1, at: +(a.at || 0).toFixed(3) };
    });
    scenes.push({
      id: id(), text: s.text || '', media: mediaId, mediaType, mediaName, color: '#1f2937', fit: s.fit || 'cover', motion: s.motion || 'none', motionAmt: s.motionAmt ?? 0.12,
      dim: s.dim ?? 0, videoVol: s.videoVol ?? 0, trim: null, hold: s.hold || 0, silent: !!s.silent, silentDur: s.silentDur || 2, hideSub: !!s.hideSub,
      voiceFile: voiceId, voiceFileName: voiceId ? `${n}_voice.wav (내 목소리 · ${pname})` : '',
      sfx: [...(s.sfx || []).map(f => ({ src: 'synth:' + f.kind, vol: f.vol ?? 0.7, at: f.at ?? 0 })), ...narr],
      overlays: (s.overlays || []).map(o => ({ id: id(), type: 'text', spans: [], x: 0.5, y: 0.2, w: 0.86, rot: 0, font: 'Gaegu', size: 110, weight: '700', align: 'center', color: '#ffffff', stroke: '#000000', strokeW: 0, letter: 0, line: 1.15,
        bg: { on: false, color: '#000000', alpha: 0.5, pad: 22, radius: 18 }, shadow: { on: true, color: '#000000', blur: 16, y: 4 }, ...o })),
    });
  }
  const project = {
    v: 1, name: cfg.name, aspect: cfg.aspect || '9:16', script: cfg.scenes.map(s => (s.text || '').replace(/\s*\n\s*/g, ' ')).filter(Boolean).join('\n'),
    voice: { name: cfg.voiceName || ('내 목소리 · ' + pname), rate: 0, pitch: 0, gap, fileRate: cfg.fileRate || 1 },
    sub: { font: 'Gowun Dodum', weight: '700', size: 60, letter: 0, line: 1.3, y: 0.74, maxW: 0.86, color: '#ffffff', glowOn: true, glow: '#000000', glowBlur: 18, strokeW: 0, stroke: '#000000', box: false, boxColor: '#000000', boxAlpha: 0.55, chunk: '14', ...(cfg.sub || {}) },
    scenes, selected: scenes[0]?.id || null,
  };
  // 글꼴 파일 같이 넣기 (편집기 글꼴 보관함으로 들어감)
  const fontsMeta = {};
  for (const f of cfg.fonts || []) {
    const fid = 'f' + crypto.createHash('sha1').update(f.family).digest('hex').slice(0, 10);
    fontsMeta[fid] = { name: path.basename(f.file), family: f.family }; files.push({ name: 'fonts/' + fid, data: fs.readFileSync(f.file) });
  }
  files.unshift({ name: 'project.json', data: JSON.stringify(project, null, 1) });
  files.push({ name: 'meta.json', data: JSON.stringify({ media, sfxlib: {}, fonts: fontsMeta }) });
  const out = cfg.out || path.join(path.dirname(path.resolve(cfgPath)), (cfg.name || 'project').replace(/[\\/:*?"<>|]/g, '_') + '.zip');
  writeZip(out, files);
  const total = files.reduce((a, f) => a + (Buffer.isBuffer(f.data) ? f.data.length : Buffer.byteLength(f.data)), 0);
  console.log(`완료: ${out} (${(total / 1048576).toFixed(1)}MB, 장면 ${scenes.length}개)`);
})().catch(e => { console.error(e.message); process.exit(1); });
