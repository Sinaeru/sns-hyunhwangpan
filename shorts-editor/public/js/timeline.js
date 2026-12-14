export function timeline(api, choose, selection) {
  const { $, S, esc, project, seek, stop, changed, thumbHtml, videoSpeed, sfxKey } = api;
  const view = $('#timeline'), rows = $('#tlTrack'), zoom = $('#zoom');
  let scale = 1, previous = '';
  const time = t => Math.floor(t/60) + ':' + String(Math.floor(t%60)).padStart(2,'0');
  const code = t => time(t) + '.' + String(Math.floor(t*100)%100).padStart(2,'0');
  function head() {
    const x = S.t*scale;
    $('#playhead').style.left = x+'px';
    $('#timeLbl').textContent = code(S.t)+' / '+code(S.total);
    if (S.playing && (x < view.scrollLeft || x > view.scrollLeft+view.clientWidth-4)) view.scrollLeft = Math.max(0,x-40);
  }
  function render() {
    const P = project(), {kind,index} = selection();
    const width = Math.max(1,view.clientWidth-12);
    scale = width / (S.total || 10) * Math.pow(2,+zoom.value/15);
    rows.style.width = Math.max(width, S.total*scale)+'px';
    if (!S.playing && S.t > S.total) S.t = S.total;
    const lanes = Array(6).fill('');
    if (P.bgm.src && S.total) lanes[5] = '<div class="clip '+(kind==='bgm'?'active':'')+'" data-kind="bgm" style="width:'+S.total*scale+'px"><span>♫ BGM</span></div>';
    let ruler = '';
    const step = [.1,.2,.5,1,2,5,10,15,30,60,120,300,600,1800,3600].find(x=>x*scale>=68) || 7200;
    for (let t=0; t <= Math.max(S.total,width/scale)+.001; t+=step) {
      const value = Math.round(t*10)/10;
      ruler += `<small style="left:${value*scale}px">${time(value)}${step<1?'.'+Math.round(value*10)%10:''}</small>`;
    }
    for (const L of S.layout) {
      const {i,start,dur} = L, sc = P.scenes[i];
      if (!sc) continue;
      function block(row,type,label,n=-1,offset=0,length=dur,inside='',level=0,count=1) {
        const on = sc.id===P.selected && type===kind && (type==='title'?sc.overlays[n].id===S.selOv:type!=='fx'||index===n);
        lanes[row] += `<div class="clip ${on?'active':''}" data-i="${i}" data-kind="${type}" data-n="${n}" title="${esc(label)}"
          style="left:${(start+offset)*scale}px;width:${Math.max(2,length*scale)}px;top:calc(${level/count*100}% + 1px);height:calc(${100/count}% - 2px)">
          ${inside}<span>${esc(label)}</span>${type==='video'?'<i title="길이 조절"></i>':''}</div>`;
      }
      sc.overlays.forEach((o,n)=>block(0,'title',o.text || '이미지',n,0,dur,'',n,sc.overlays.length));
      if (!sc.silent && !sc.hideSub && sc.text.trim()) block(1,'caption',sc.text);
      const src = P.scenes[L.origin];
      const speed = src?.mediaType === 'video' ? videoSpeed(src) : 1;
      const badge = speed === 1 ? '' : `<b style="position:absolute;left:2px;top:2px;background:#142032e6;color:white;border-radius:3px;padding:1px 4px;font-size:10px;z-index:1;pointer-events:none">${speed}x</b>`;
      block(2,'video',(i+1)+'  '+(sc.mediaName || sc.text || '장면'),-1,0,dur,(src?thumbHtml(src,L.origin):'')+badge);
      if (L.key) block(3,'voice',sc.voiceFileName || sc.text,-1,0,L.voiceDur || dur);
      sc.sfx.forEach((f,n)=>block(4,'fx',S.sfxLib.find(x=>'lib:'+x.id===f.src)?.name || '효과음 '+(n+1),n,+f.at||0,S.sfxBuf.get(sfxKey(f))?.duration || .5,'',n,sc.sfx.length));
    }
    const html = '<div class="ruler">'+ruler+'</div>'+lanes.map(s=>'<div class="lane">'+s+'</div>').join('');
    if (previous!==html) { rows.innerHTML = html; previous = html; }
    $('#playhead').style.height = rows.offsetHeight+'px';
    head();
  }
  function zoomAt(v, x = view.clientWidth/2) {
    const t = (view.scrollLeft+x)/scale;
    zoom.value = v; render(); view.scrollLeft = t*scale-x;
  }
  zoom.oninput = () => zoomAt(zoom.value);
  $('#more').onclick = () => zoomAt(+zoom.value+8);
  $('#less').onclick = () => zoomAt(+zoom.value-8);
  $('#fitTracks').onclick = () => zoomAt(0);
  view.onwheel = e => {
    if (!e.ctrlKey) return;
    e.preventDefault(); zoomAt(+zoom.value-Math.sign(e.deltaY)*4,e.clientX-view.getBoundingClientRect().left);
  };
  new ResizeObserver(render).observe(view);
  function drag(e, move, end = ()=>{}) {
    e.preventDefault();
    const finish = ev => {
      window.removeEventListener('pointermove',move);
      window.removeEventListener('pointerup',finish);
      window.removeEventListener('pointercancel',finish);
      end(ev);
    };
    window.addEventListener('pointermove',move);
    window.addEventListener('pointerup',finish);
    window.addEventListener('pointercancel',finish);
  }
  $('#resizeTracks').onpointerdown = e => drag(e, ev => {
    document.body.style.setProperty('--tracks',Math.max(190,Math.min(innerHeight-340,innerHeight-ev.clientY))+'px');
  });
  const at = ev => (ev.clientX-view.getBoundingClientRect().left+view.scrollLeft)/scale;
  view.onpointerdown = e => {
    if (e.button || S.exporting || e.clientY >= view.getBoundingClientRect().top+view.clientHeight) return;
    document.activeElement?.blur();
    stop();
    const b = e.target.closest('.clip');
    if (!b) {
      choose(-1); seek(at(e),false); drag(e,ev=>seek(at(ev),false)); return;
    }
    if (b.dataset.kind === 'bgm') { choose(-1,'bgm',-1,false); seek(at(e),false); return; }
    const i = +b.dataset.i, type = b.dataset.kind, n = +b.dataset.n;
    const scenes = project().scenes, sc = scenes[i], L = S.layout[i];
    choose(i,type,n,false);
    seek(Math.min(L.end-.001,Math.max(L.start,at(e))));
    if (type === 'fx') {
      // 효과음 블록 좌우로 끌어서 위치 옮기기 (다른 장면으로 넘어가면 그 장면 소속으로 바뀜)
      const f = sc.sfx[n]; if (!f) return;
      const len = S.sfxBuf.get(sfxKey(f))?.duration || .5;
      const t0 = L.start + (+f.at || 0);
      let moved = false;
      drag(e, ev => {
        if (!moved && Math.abs(ev.clientX-e.clientX) < 4) return;
        moved = true;
        const t = Math.max(0, Math.min(Math.max(0, S.total-Math.min(len, S.total)), t0 + (ev.clientX-e.clientX)/scale));
        f.at = Math.round((t - L.start)*100)/100;
        previous = ''; render(); seek(t,false);
      }, ev => {
        if (!moved) return;
        if (ev.type === 'pointercancel') { f.at = Math.round((t0-L.start)*100)/100; previous = ''; render(); return; }
        const t = L.start + f.at, j = Math.max(0, S.layout.findIndex(x => t < x.end));
        const k = S.layout[j]?.i ?? i;
        if (k !== i) { sc.sfx.splice(sc.sfx.indexOf(f),1); scenes[k].sfx.push(f); f.at = Math.round((t - S.layout[j].start)*100)/100; choose(k,'fx',scenes[k].sfx.length-1,false); }
        changed(true);
      });
      return;
    }
    if (type !== 'video') return;
    const pixels = scale;
    if (e.target.matches('i')) {
      const base = sc.silent ? 0 : L.voiceDur + (+project().voice.gap||0);
      const key = sc.silent ? 'silentDur' : 'hold';
      drag(e,ev=>{
        sc[key] = Math.max(sc.silent ? .2 : 0, Math.round((L.dur+(ev.clientX-e.clientX)/pixels-base)*100)/100);
        api.relayout();
      },()=>changed(true));
      return;
    }
    let target = i;
    const mark = document.createElement('div');
    mark.className = 'insertion';
    drag(e,ev=>{
      if (Math.abs(ev.clientX-e.clientX)<5 && !mark.parentNode) return;
      const t = at(ev);
      const over = S.layout.findIndex(x=>t < x.end);
      target = over < 0 ? scenes.length : over + (over > i ? 1 : 0);
      mark.style.left = (S.layout[target]?.start ?? S.total)*scale+'px';
      view.append(mark);
    }, ev=>{
      mark.remove();
      if (target>i) target--;
      if (ev.type==='pointercancel'||target===i) return;
      scenes.splice(i,1); scenes.splice(target,0,sc);
      changed(true); seek(S.layout[target].start);
    });
  };
  return {render,head};
}