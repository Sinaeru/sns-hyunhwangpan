const SR = 44100;
export const moods = ['잔잔한 로파이','귀여운 플럭','밝은 어쿠스틱','감성 피아노','세련된 미니멀'];

export function randomStream(seed) {
  return () => {
    let x = seed = (seed + 0x6D2B79F5) | 0;
    x = Math.imul(x ^ x >>> 15, x | 1);
    x ^= x + Math.imul(x ^ x >>> 7, x | 61);
    return ((x ^ x >>> 14) >>> 0) / 4294967296;
  };
}

export function compose({mood=1, beat=1, bpm=95, seed}) {
  const rand = randomStream(seed);
  const pick = xs => xs[Math.floor(rand()*xs.length)];
  const key = pick([48,50,53,55]);
  const lofi = mood === 0;
  const progression = pick(lofi ? [[2,5,1,6],[1,6,2,5],[6,2,5,1]] :
    [[1,5,6,4],[6,4,1,5],[1,6,4,5],[4,5,3,6]]);
  const scale = [0,2,4,5,7,9,11];
  const pitch = i => key + scale[i%7] + 12*Math.floor(i/7);
  const motif = Array.from({length:6},()=>pick([0,1,2,3]));
  // 빠른 템포는 8마디 주제와 8마디 변주를 한 루프로 묶는다.
  const bars = bpm > 96 ? 16 : 8;
  const unit = 60/bpm, notes = [];
  for (let bar=0; bar<bars; bar++) {
    const degree = progression[bar%4]-1;
    const root = pitch(degree);
    const chord = [0,2,4,6].slice(0,lofi?4:3).map(i=>pitch(degree+i));
    const tone = i => chord[i%chord.length]+12*Math.floor(i/chord.length);
    const add = (kind, pos, midi, duration, gain, pan=0) => {
      const swing = lofi && beat===2 && pos%1===.5 ? .085 : 0;
      notes.push({kind, time:(bar*4+pos+swing)*unit, midi, duration:duration*unit, gain, pan});
    };
    const bass = root > 55 ? root-24 : root-12;
    add('bass',0,bass,2.1,.17);
    add('bass',2,bass,1.9,.13);
    if (lofi || mood===4) chord.forEach((n,i)=>add('pad',0,n,4.7,.045,(i-1)*.25));
    if (lofi) chord.forEach(n=>add('keys',.5,n,3,.065));
    if (mood===2) {
      for (const pos of [0,2,3.5]) {
        const gap = (.01+.01*rand())/unit;
        [root-12,root-5,...chord,root+12].forEach((n,i)=>
          add('guitar',pos+i*gap,n,1.85,pos===3.5?.075:.12,(i-2.5)*.13));
      }
    }
    if (mood===1 || mood===3) {
      [0,2,1,3,2,1].forEach((n,i)=>add(mood===1?'pluck':'keys',
        [0,.5,1,2,2.5,3][i],tone(n)+(mood===1?12:0),mood===1?.8:2,.085,i%2?.24:-.24));
    }
    if (mood===4) {
      if (bar%2===1) add('keys',2.5,tone(motif[(bar>>1)%6])+12,1.5,.045,.18);
    } else {
      [0,1.5,2.5].forEach((pos,i)=>{
        if (i===2 && bar%2) return;
        const index = i===2 && bar>=2 ? pick([0,1,2]) : motif[bar%2*3+i];
        add('keys',pos,tone(index)+12,1.8,.115,.09);
      });
    }
    if (beat) {
      const strong = beat===2;
      for (const p of strong?[0,1.5,2]:[0,2]) add('kick',p,0,.48,strong?.29:.13);
      if (strong) for (const p of [1,3]) add('snare',p,0,.32,.18);
      for (let p=.5;p<4;p+=strong?.5:1) add('hat',p,0,.12,strong?.052:.023,-.2);
    }
  }
  return {seed,key,progression,motif,notes,lofi,seconds:bars*4*unit,
    name:'BGM_'+moods[mood].replaceAll(' ','')+'_'+bpm+'bpm_시드'+seed+'.wav'};
}

// 한 주기 길이의 지연선에서 인접 샘플을 평균 내며 고역을 감쇠한다.
function stringSamples(data, hz, rand) {
  const delay = Math.round(SR/hz-.5);
  for (let i=0;i<delay;i++) data[i]=rand()*2-1;
  for (let i=delay;i<data.length;i++)
    data[i]=.498*(data[i-delay]+(data[i-delay-1]||0));
}

export async function renderBgm(song) {
  const frames = Math.round(song.seconds*SR);
  const ctx = new OfflineAudioContext(2,frames+5*SR,SR);
  const rand = randomStream(song.seed ^ 0x12345678);
  function noiseBuffer(seconds, channels, fill) {
    const buf = ctx.createBuffer(channels,Math.ceil(seconds*SR),SR);
    for(let c=0;c<channels;c++) fill(buf.getChannelData(c));
    return buf;
  }
  function filter(type,hz) {
    const f=ctx.createBiquadFilter();
    f.type=type; f.frequency.value=hz; f.Q.value=-3;
    if(type==='bandpass') f.Q.value=.8;
    return f;
  }
  const bus = song.lofi ? filter('lowpass',5000) : ctx.createGain();
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value=-16; compressor.ratio.value=2; compressor.knee.value=10;
  compressor.connect(ctx.destination);
  const verb=ctx.createConvolver();
  verb.buffer=noiseBuffer(1.7,2,data=>{
    for(let i=0;i<data.length;i++) data[i]=(2*rand()-1)*Math.exp(-8*i/data.length);
  });
  const wet=ctx.createGain(), dry=ctx.createGain();
  wet.gain.value=.2; dry.gain.value=.8;
  bus.connect(verb).connect(wet).connect(compressor);
  bus.connect(dry).connect(compressor);
  function sample(buf,t,dest) {
    const src=ctx.createBufferSource(); src.buffer=buf; src.connect(dest); src.start(t);
  }
  if(song.lofi) {
    sample(noiseBuffer(frames/SR,1,data=>{
      let brown=0;
      for(let i=0;i<data.length;i++){
        brown=.992*brown+(rand()-.5)*.00065;
        data[i]=(brown+(rand()<.00045?(rand()-.5)*.045:0))*Math.min(1,i/220,(frames-i)/220);
      }
    }),0,bus);
  }
  const timbres = {
    keys:[3200,['sine',1,1],['sine',2,.19],['sine',3,.06]],
    bass:[400,['sine',1,1],['triangle',1,.22]],
    pluck:[2400,['triangle',1,1],['square',1,.12]],
    pad:[1200,['sawtooth',.997,.6],['sawtooth',1.003,.6]],
    kick:[500,['sine',1,1]], guitar:[3900], hat:[7200], snare:[1850]
  };
  for(const {kind,time:t,midi,duration:d,gain,pan} of song.notes){
    const hz=440*2**((midi-69)/12);
    const [cut,...waves]=timbres[kind];
    const f=filter(kind==='hat'?'highpass':kind==='snare'?'bandpass':'lowpass',cut);
    const env=ctx.createGain(), p=ctx.createStereoPanner();
    p.pan.value=pan;
    f.connect(env).connect(p).connect(bus);
    const a=env.gain, end=t+d;
    a.setValueAtTime(0,t);
    a.linearRampToValueAtTime(gain,t+(kind==='pad'?.4:.005));
    if(kind==='pad'||kind==='bass') a.linearRampToValueAtTime(gain*.7,t+d*.8);
    a.exponentialRampToValueAtTime(gain*(kind==='bass'?.08:.003),end-.005);
    a.linearRampToValueAtTime(0,end);
    if(!waves.length) sample(noiseBuffer(d,1,data=>{
      if(kind==='guitar') stringSamples(data,hz,rand);
      else for(let i=0;i<data.length;i++) data[i]=rand()*2-1;
    }),t,f);
    for(const [type,mult,level] of waves){
      const osc=ctx.createOscillator(), amp=ctx.createGain();
      osc.type=type; amp.gain.value=level;
      if(kind==='kick'){
        osc.frequency.setValueAtTime(150,t);
        osc.frequency.exponentialRampToValueAtTime(50,t+.09);
      } else {
        osc.frequency.value=hz*mult;
        if(song.lofi) for(let at=t;at<=end+.1;at+=.1)
          osc.detune.linearRampToValueAtTime(5*Math.sin(at*4),at);
      }
      osc.connect(amp).connect(f); osc.start(t); osc.stop(end);
    }
  }
  const rendered=await ctx.startRendering();
  const out=ctx.createBuffer(2,frames,SR);
  let energy=0;
  for(let c=0;c<2;c++){
    const src=rendered.getChannelData(c), dst=out.getChannelData(c);
    dst.set(src.subarray(0,frames));
    for(let i=frames;i<src.length;i++) dst[i-frames]+=src[i];
    for(const v of dst) energy+=v*v;
  }
  const scale=10**(-15/20)/Math.sqrt(energy/(2*frames)), limit=10**(-1/20);
  for(let c=0;c<2;c++){
    const data=out.getChannelData(c);
    for(let i=0;i<frames;i++){
      const v=data[i]*scale, excess=Math.abs(v)-.75;
      data[i]=excess<=0?v:Math.sign(v)*(.75+(limit-.75)*Math.tanh(excess/(limit-.75)));
    }
  }
  return encodeWavStereo(out);
}

export function encodeWavStereo(buf) {
  const ch = Math.min(2, buf.numberOfChannels), n = buf.length, sr = buf.sampleRate;
  const b = new ArrayBuffer(44 + n * ch * 2), v = new DataView(b); const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * ch * 2, true);
  const data = [...Array(ch)].map((_, c) => buf.getChannelData(c)); let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { v.setInt16(o, Math.max(-1, Math.min(1, data[c][i])) * 0x7fff, true); o += 2; }
  return new Blob([b], { type: 'audio/wav' });
}
