// BGM 자동 믹싱: 곡 고르기 → 영상 길이에 맞춰 반복/자르기 → 페이드 → 목소리 나올 때 자동으로 줄이기(덕킹)
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { DATA } = require('./browser');

const DIR = path.join(DATA, '음원');
// 파일 이름으로 분위기 분류 (이름만으로 모르는 곡은 '기타')
const MOODS = {
  밝음: /upbeat|happy|fun|vlog|jingle|tokyo-cafe|funk|dancing|stardust/i,
  잔잔: /acoustic|emotional|autumn|ballad|guitar/i,
  에너지: /epic|drums|rock|hip-hop|motivation|synthwave|adventurous|cinematic/i,
};

function listTracks() {
  return fs.readdirSync(DIR).filter((f) => /\.(mp3|wav|m4a)$/i.test(f));
}

function moodOf(f) {
  return Object.keys(MOODS).find((m) => MOODS[m].test(f)) || '기타';
}

// choice: 파일 이름(일부) 또는 분위기(밝음/잔잔/에너지/기타)
function pickTrack(choice) {
  const all = listTracks();
  const exact = all.filter((f) => f.toLowerCase().includes(String(choice).toLowerCase()));
  const pool = MOODS[choice] || choice === '기타' ? all.filter((f) => moodOf(f) === choice) : exact;
  if (!pool.length) throw new Error(`BGM '${choice}' 을(를) 못 찾았어요. 분위기: 밝음/잔잔/에너지/기타 또는 파일 이름`);
  return pool[Math.floor(Math.random() * pool.length)];
}

const probe = (f, q) => execFileSync('ffprobe', ['-v', 'error', ...q, '-of', 'csv=p=0', f]).toString().trim();

// 그녀의 기준(12-10): 목소리 있는 영상은 BGM을 처음부터 끝까지 낮게 깔기(덕킹 없이 고정)
const VOL_WITH_VOICE = 0.15; // 0.08 안 들림 → 0.22 → 12-11 곡 크기 보정 후 '조금 더 줄여' → 0.15
const VOL_NO_VOICE = 0.35;

function mixBgm(videoIn, videoOut, track, volume) {
  const dur = parseFloat(probe(videoIn, ['-show_entries', 'format=duration']));
  const hasAudio = probe(videoIn, ['-select_streams', 'a', '-show_entries', 'stream=index']) !== '';
  // 곡마다 원래 크기가 달라서(-7.7~-22.8dB) 기준 -8dB 곡에 맞춰 보정 (12-11: 조용한 기타곡이 "하나도 안 들려")
  let mean = -8;
  const r = require('child_process').spawnSync('ffmpeg', ['-v', 'info', '-t', '60', '-i', path.join(DIR, track), '-af', 'volumedetect', '-f', 'null', '-']);
  const mm = String(r.stderr).match(/mean_volume: (-?[\d.]+) dB/); if (mm) mean = parseFloat(mm[1]);
  const vol = (volume ?? (hasAudio ? VOL_WITH_VOICE : VOL_NO_VOICE)) * Math.pow(10, (-8 - mean) / 20);
  const bgm = `[1:a]volume=${vol},afade=t=in:d=0.8,afade=t=out:st=${Math.max(0, dur - 2).toFixed(2)}:d=2[b]`;
  const filter = hasAudio
    ? `${bgm};[0:a][b]amix=inputs=2:duration=first:normalize=0[a]`
    : `${bgm};[b]anull[a]`;
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', videoIn, '-stream_loop', '-1', '-i', path.join(DIR, track),
    '-filter_complex', filter, '-map', '0:v', '-map', '[a]', '-t', dur.toFixed(3),
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', videoOut]);
}

module.exports = { listTracks, moodOf, pickTrack, mixBgm };

// node lib/bgm.js  → 곡 목록과 분위기 보기
// node lib/bgm.js <영상in> <영상out> <분위기|파일이름 일부> [볼륨]  → 영상 만들 때 바로 BGM 굽기
if (require.main === module) {
  const [i, o, c, v] = process.argv.slice(2);
  if (!i) listTracks().forEach((f) => console.log(`${moodOf(f)}\t${f}`));
  else { const t = pickTrack(c || '잔잔'); mixBgm(i, o, t, v ? parseFloat(v) : undefined); console.log(`BGM: ${t}`); }
}
