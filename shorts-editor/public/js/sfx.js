// 파일 없이 합성하는 기본 효과음 18종
export const SYNTH = [
  ['click', '클릭'], ['pop', '뿅'], ['ding', '딩~ (맑은 종)'], ['coin', '띠링 (코인)'], ['whoosh', '휙 (전환)'],
  ['keyboard', '키보드 타건'], ['tap', '탭핑'], ['drop', '물방울'], ['fire', '모닥불'],
  ['pop2','톡 (낮은 팝)'], ['pop3','뽁 (높은 팝)'], ['tick','짧은 틱'], ['whoosh2','슉 (짧은 전환)'],
  ['sparkle','반짝 (상승 3음)'], ['riser','상승음'], ['down','실패 하강음'], ['arp','성공 아르페지오'], ['ding2','딩 (부드러운 마무리)'],
];
const SR = 44100;

function whiteBuf(c, dur) { const b = c.createBuffer(1, Math.max(1, Math.ceil(dur * SR)), SR); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; }
function brownBuf(c, dur) { const b = c.createBuffer(1, Math.ceil(dur * SR), SR); const d = b.getChannelData(0); let last = 0; for (let i = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; } return b; }
function env(g, t0, a, peak, dec) { g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + dec); }
function tone(c, dest, type, f0, f1, t0, a, peak, dec, sweep) {
  const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t0);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t0 + (sweep || a + dec));
  const g = c.createGain(); env(g, t0, a, peak, dec); o.connect(g).connect(dest); o.start(t0); o.stop(t0 + a + dec + 0.05);
}
function noise(c, dest, t0, ftype, freq, Q, a, peak, dec, freqEnd) {
  const s = c.createBufferSource(); s.buffer = whiteBuf(c, a + dec + 0.05);
  const f = c.createBiquadFilter(); f.type = ftype; f.frequency.setValueAtTime(freq, t0);
  if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t0 + a + dec); f.Q.value = Q;
  const g = c.createGain(); env(g, t0, a, peak, dec); s.connect(f).connect(g).connect(dest); s.start(t0);
}
function notes(freqs, step, decay) {
  return { dur: step * (freqs.length - 1) + decay + .03, f(c,d) {
    freqs.forEach((hz,i) => tone(c,d,'sine',hz,0,i*step,.004,.6,decay));
  }};
}
const DEFS = {
  pop2: { dur:.2, f:(c,d)=>tone(c,d,'sine',180,820,0,.005,.7,.16,.09) },
  pop3: { dur:.18, f:(c,d)=>tone(c,d,'triangle',520,1900,0,.004,.6,.13,.08) },
  tick: { dur:.06, f:(c,d)=>tone(c,d,'sine',2350,1250,0,.004,.6,.034) },
  whoosh2: { dur:.36, f:(c,d)=>noise(c,d,0,'bandpass',450,1.3,.11,.8,.21,4200) },
  sparkle: notes([1046,1568,2093],.075,.38),
  riser: { dur:.8, f:(c,d)=>tone(c,d,'triangle',170,1650,0,.69,.45,.11,.79) },
  down: { dur:.65, f:(c,d)=>tone(c,d,'triangle',660,110,0,.018,.6,.61,.43) },
  arp: notes([523,659,784,1046,1318],.085,.42),
  ding2: notes([880,1320],.014,1.1),
  click: { dur: 0.12, f: (c, d) => { noise(c, d, 0, 'highpass', 3000, 0.7, 0.0008, 0.5, 0.02); tone(c, d, 'sine', 2200, 1200, 0, 0.0008, 0.3, 0.025); } },
  pop: { dur: 0.3, f: (c, d) => { tone(c, d, 'sine', 260, 1500, 0, 0.004, 0.8, 0.15, 0.11); } },
  ding: { dur: 2.4, f: (c, d) => {
    tone(c, d, 'sine', 1567.98, 0, 0, 0.002, 0.45, 2.2); tone(c, d, 'sine', 3135.96, 0, 0, 0.002, 0.12, 1.3);
    tone(c, d, 'sine', 4703.9, 0, 0, 0.002, 0.05, 0.6); tone(c, d, 'sine', 2349.3, 0, 0, 0.002, 0.07, 1.0);
  } },
  coin: { dur: 0.8, f: (c, d) => {
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5000; lp.connect(d);
    tone(c, lp, 'square', 987.77, 0, 0, 0.002, 0.13, 0.07); tone(c, lp, 'square', 1318.51, 0, 0.075, 0.002, 0.13, 0.6);
    tone(c, lp, 'sine', 2637, 0, 0.075, 0.002, 0.06, 0.4);
  } },
  whoosh: { dur: 0.75, f: (c, d) => { noise(c, d, 0, 'bandpass', 250, 1.1, 0.28, 0.9, 0.4, 3200); } },
  keyboard: { dur: 1.3, f: (c, d) => {
    let t = 0.01;
    for (let i = 0; i < 10; i++) {
      noise(c, d, t, 'bandpass', 2200 + Math.random() * 1800, 1.4, 0.0008, 0.6, 0.03);
      tone(c, d, 'sine', 150 + Math.random() * 50, 0, t, 0.0008, 0.22, 0.035);
      t += 0.065 + Math.random() * 0.08;
    }
  } },
  tap: { dur: 0.9, f: (c, d) => {
    for (let i = 0; i < 4; i++) { const t = 0.01 + i * 0.19; tone(c, d, 'sine', 230, 110, t, 0.002, 0.7, 0.07, 0.07); noise(c, d, t, 'lowpass', 1800, 0.7, 0.0008, 0.22, 0.025); }
  } },
  drop: { dur: 0.45, f: (c, d) => { tone(c, d, 'sine', 480, 1800, 0, 0.003, 0.7, 0.11, 0.07); tone(c, d, 'sine', 950, 1500, 0.09, 0.002, 0.18, 0.07, 0.05); } },
  fire: { dur: 4, f: (c, d) => {
    const s = c.createBufferSource(); s.buffer = brownBuf(c, 4);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600;
    const g = c.createGain(); g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.55, 0.4); g.gain.setValueAtTime(0.55, 3.4); g.gain.linearRampToValueAtTime(0, 4);
    s.connect(f).connect(g).connect(d); s.start(0);
    for (let i = 0; i < 45; i++) { const t = 0.2 + Math.random() * 3.5; noise(c, d, t, 'highpass', 1500 + Math.random() * 3000, 0.8, 0.0005, 0.15 + Math.random() * 0.5, 0.006 + Math.random() * 0.02); }
  } },
};

export async function renderSynth(id) {
  const [base, mood, layer] = id.split('@'); const def = DEFS[base]; if (!def) return null;
  const c = new OfflineAudioContext(1, Math.ceil(def.dur * SR), SR);
  const comp = c.createDynamicsCompressor(); comp.connect(c.destination);
  def.f(c, comp);
  if (['pop','pop2','pop3'].includes(layer)) {
    const title = c.createGain();
    title.gain.value = .7;
    title.connect(comp);
    DEFS[layer].f(c,title);
  }
  const raw = await c.startRendering();
  const input = raw.getChannelData(0);
  const pitch = ({calm:.78, cute:1.24, bright:1.08})[mood] || 1;
  const out = c.createBuffer(1, Math.ceil(input.length / pitch), SR);
  const data = out.getChannelData(0);
  const edge = SR * .004;
  let peak = 0;
  function sample(t) {
    const j = Math.floor(t);
    return (input[j] || 0) * (1 - (t-j)) + (input[j+1] || 0) * (t-j);
  }
  for (let i=0; i<data.length; i++) {
    const t = i*pitch;
    let v = sample(t);
    if (mood === 'calm') v = (v + sample(t-1) + sample(t-2))/3 * Math.exp(-4*i/SR);
    if (mood === 'cute') v += .18 * sample(t*1.5);
    if (mood === 'bright') v += .32 * sample(t*2) + .24 * sample((t-.025*SR)*1.5);
    data[i] = v * Math.min(1, i/edge, (data.length-1-i)/edge);
    peak = Math.max(peak, Math.abs(data[i]));
  }
  if (peak) for (let i=0; i<data.length; i++) data[i] *= 10 ** (-6/20) / peak;
  return out;
}
