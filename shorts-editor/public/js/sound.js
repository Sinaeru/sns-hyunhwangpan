export const defaultBgm = () => ({ src:'', vol:.25, fadeIn:1.2, fadeOut:2.5, duck:true, duckDb:-8, offset:0 });

function voices(S) {
  return S.layout.filter(L => L.key && S.buffers.get(L.key))
    .map(L => [L.start, L.start + S.buffers.get(L.key).duration]);
}

export function scheduleBgm(ctx, dest, S, bgm, when, from, to) {
  const buf = S.sfxBuf.get(bgm.src);
  if (!buf?.duration || to <= from) return;
  const source = ctx.createBufferSource();
  source.buffer = buf;
  source.loop = true;
  let tail = source;
  // 탐색 위치에서 각 구간의 현재 음량을 보간하고 이후 변화만 예약한다.
  function envelope(points) {
    const node = ctx.createGain();
    tail.connect(node);
    tail = node;
    let [prev, value] = points[0];
    node.gain.setValueAtTime(value, when);
    for (const [time, level] of points.slice(1)) {
      if (time <= from) node.gain.setValueAtTime(level, when);
      else {
        if (prev < from) node.gain.setValueAtTime(value + (level-value)*(from-prev)/(time-prev), when);
        node.gain.linearRampToValueAtTime(level, when + (time-from));
      }
      prev = time; value = level;
    }
  }
  const vol = Math.max(0, +bgm.vol);
  envelope(bgm.fadeIn > 0 ? [[0,0],[+bgm.fadeIn,vol]] : [[0,vol]]);
  if (bgm.fadeOut > 0) envelope([[Math.max(0,S.total-bgm.fadeOut),1],[S.total,0]]);
  if (bgm.duck) {
    const ramp = .15, low = 10 ** (bgm.duckDb/20);
    const spans = [];
    for (const [a,b] of voices(S)) {
      const last = spans.at(-1);
      if (last && a < last[1]+ramp) last[1] = Math.max(last[1],b);
      else spans.push([a,b]);
    }
    const points = [[0,1]];
    spans.forEach(([a,b]) => {
      points.push([a,1],[Math.min(a+ramp,b),low],[b,low],[b+ramp,1]);
    });
    envelope(points);
  }
  tail.connect(dest);
  source.start(when, (from + Math.max(0,+bgm.offset || 0)) % buf.duration);
  source.stop(when + (to-from));
  return source;
}

export function clearAutomatic(P) {
  for (const sc of P.scenes) sc.sfx = sc.sfx.filter(f=>!f.auto);
}

export function autoSounds(P, S, density, mood, chunks, titleAppears) {
  clearAutomatic(P);
  if (!S.layout.length) return 0;
  const candidates = [], titles = new Set();
  const add = (time, role, priority) => candidates.push({time, role, priority});
  add(Math.max(0,S.total-1.6),'end',0); // 마무리 딩이 영상 안에서 끝나도록
  add(0,'intro',1);
  for (const L of S.layout) {
    const sc = P.scenes[L.i];
    if (L.i) add(L.start,'cut',2);
    if (sc.overlays.some(o => o.type === 'text' && titleAppears(L.i,o))) titles.add(L.start);
    if (sc.silent || sc.hideSub || !sc.text.trim()) continue;
    const parts = chunks(sc.text,P.sub.chunk);
    const size = parts.reduce((sum,p)=>sum+p.length,0);
    let pos = 0;
    for (const part of parts) {
      add(L.start + pos/size*(L.voiceDur || L.dur),'caption',4);
      pos += part.length;
    }
  }
  const limit = Math.max(1,Math.round(S.total*density/10));
  const selected = [];
  // 같은 우선순위에서는 이미 고른 소리에서 먼 시점을 먼저 선택한다.
  for (const item of candidates) item.distance = Infinity;
  while (selected.length < limit) {
    let best;
    for (const item of candidates) {
      if (item.distance < .6-1e-9) continue;
      if (!best || item.priority < best.priority ||
          (item.priority === best.priority && item.distance > best.distance)) best = item;
    }
    if (!best) break;
    selected.push(best);
    for (const item of candidates) item.distance = Math.min(item.distance,Math.abs(item.time-best.time));
  }
  const pools = {end:['ding2'], intro:['sparkle','pop'], cut:['whoosh2','whoosh'],
    caption:['tick','pop2','pop3']};
  const speech = voices(S);
  let previous, titleIndex = 0;
  for (const {time,role} of selected.sort((a,b)=>a.time-b.time)) {
    const L = S.layout.find(l=>time<l.end);
    const pool = pools[role];
    if (pool[0] === previous) pool.push(pool.shift());
    previous = pool.shift();
    pool.push(previous);
    const layer = titles.has(time) ? ['@pop2','@pop3','@pop'][titleIndex++ % 3] : '';
    const level = role === 'caption' ? .5 : 1;
    const vol = speech.some(([a,b])=>time>=a && time<b) ? level*.8 : level;
    P.scenes[L.i].sfx.push({src:'synth:'+previous+'@'+mood+layer,vol,at:time-L.start,auto:true});
  }
  return selected.length;
}
