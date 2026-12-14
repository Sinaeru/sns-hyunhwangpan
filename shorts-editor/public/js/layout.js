import { timeline } from './timeline.js';

export function desktop(api) {
  const { $, $$, S, project, curScene, selectScene, changed, restore, esc, getMedia, toast } = api;
  const past = [], future = [];
  let last, field, stamp, kind = 'video', index = -1, group = 'basic', selected;
  const defaults = $('#defaults'), list = $('#sceneList');
  const names = { basic: '기본', anim: '애니메이션', audio: '오디오', title: '타이틀', style: '색상·배경' };
  const tracks = timeline(api, choose, () => ({ kind, index }));
  function buttons() {
    $('#undo').disabled = !past.length;
    $('#redo').disabled = !future.length;
  }
  function reset() {
    past.length = future.length = 0;
    last = JSON.stringify(project());
    selected = field = null;
    kind = 'video'; group = 'basic';
    buttons();
  }
  function record() {
    const next = JSON.stringify(project());
    if (!last || next === last) return;
    const active = document.activeElement;
    const now = performance.now();
    if (!active.matches('textarea,input:not([type=checkbox])') || active !== field || now - stamp > 650) {
      past.push(last);
      if (past.length > 50) past.shift();
    }
    stamp = now; field = active;
    future.length = 0; last = next; buttons();
  }
  function historyStep(from, to) {
    if (!from.length || S.exporting) return;
    to.push(JSON.stringify(project()));
    last = from.pop(); field = selected = null;
    restore(JSON.parse(last)); buttons();
  }
  $('#undo').onclick = () => historyStep(past, future);
  $('#redo').onclick = () => historyStep(future, past);

  function choose(i, type = 'video', n = -1, jump = true) {
    const sc = project().scenes[i];
    selected = sc?.id; kind = type; index = n;
    group = type === 'title' ? 'title' : ['voice','fx'].includes(type) ? 'audio' : 'basic';
    S.selOv = null;
    selectScene(selected ?? null, jump, type === 'title' ? sc.overlays[n]?.id : null);
    S.dirty = true;
    list.scrollTop = defaults.scrollTop = 0;
    if (type === 'fx') $(`[data-fx="${n}"]`)?.scrollIntoView({block:'nearest'});
  }

  $('#projectView').onclick = () => choose(-1);
  function show() {
    const sc = curScene(), global = !sc || kind === 'caption';
    const bgm = kind === 'bgm';
    $('#bgmRight').hidden = !bgm;
    defaults.hidden = bgm || !global;
    list.hidden = global;
    $('#projectView').hidden = !sc && !bgm;
    $('#subject').textContent = bgm ? 'BGM' : !sc ? '프로젝트' : (kind === 'caption' ? '자막' : '장면') + ' · ' + (project().scenes.indexOf(sc)+1);
    $('#propertyTabs').innerHTML = (bgm ? [] : global ? ['basic','style','anim'] : ['basic','anim','audio','title'])
      .map(k => `<button data-key="${k}" class="${group===k?'on':''}">${names[k]}</button>`).join('');
    for (const el of $$('[data-group]', $('.right'))) el.hidden = el.dataset.group !== group;
    $('#aspect').parentElement.hidden = !!sc || group !== 'basic';
    $('#removeClip').disabled = !sc;
    $('#removeClip').textContent = ({caption:'자막 숨기기',voice:'음성·자막 끄기',title:'타이틀 삭제',fx:'효과음 삭제'})[kind] || '장면 삭제';
    tracks.render();
  }
  $('#propertyTabs').onclick = e => {
    if (!e.target.dataset.key) return;
    group = e.target.dataset.key;
    if (curScene() && kind !== 'caption' && group !== 'title') {
      S.selOv = null; S.dirty = true;
      if (kind === 'title' || group !== 'audio') kind = 'video';
    }
    if (kind === 'video' && $('.ov-chip.sel')) selectScene(selected,false);
    show(); list.scrollTop = defaults.scrollTop = 0;
  };
  for (const child of $$('.tab > *', defaults)) {
    const path = $('[data-bind]', child)?.dataset.bind;
    child.dataset.group = !path || path.startsWith('sub.anim') ? 'anim'
      : /^sub\.(color|glow|stroke|box)/.test(path) ? 'style' : 'basic';
  }
  function inspect() {
    const sc = curScene();
    if (selected !== sc?.id) {
      selected = sc?.id; kind = 'video'; group = 'basic';
    }
    if (!sc || !sc.overlays.some(o => o.id === S.selOv)) S.selOv = null;
    if (S.selOv) {
      group = kind = 'title';
    } else if (kind === 'title' || (kind === 'fx' && !sc?.sfx[index])) kind = 'video';
    const detail = $('.detail', list);
    if (detail) {
      for (const key of ['motion','motionAmt','subAnim','videoVol']) {
        const label = $(`[data-sf="${key}"]`, detail)?.closest('label');
        if (!label) continue;
        label.dataset.group = key === 'videoVol' ? 'audio' : 'anim';
        detail.prepend(label);
      }
      for (const node of $$('.card-head,.card-body,.badges,.detail > :not([data-group])', list)) node.dataset.group = 'basic';
      if (kind === 'fx') $(`[data-fx="${index}"]`, list)?.classList.add('current');
    }
    assets(); show();
  }
  function assets() {
    const unique = new Map();
    for (const b of project().bin || []) unique.set(b.id, [b.type, b.name]);
    for (const sc of project().scenes) {
      if (sc.media) unique.set(sc.media, [sc.mediaType, sc.mediaName]);
      for (const o of sc.overlays) if (o.media) unique.set(o.media, ['image', getMedia(o.media).name || '이미지']);
    }
    $('#assets').innerHTML = [...unique].map(([id,[type,name]]) => {
      if (type === 'audio') return '<button data-music="'+esc(id)+'" title="BGM으로 사용">♫ <span>'+esc(name)+'</span></button>';
      const tag = type === 'video' ? 'video' : 'img';
      const url = getMedia(id).url;
      return `<button draggable="true" data-asset="${esc(id)}" data-type="${tag==='img'?'image':'video'}" title="${esc(name)}">
        <${tag} draggable="false" data-thumb="${esc(id)}" ${url?`src="${url}"`:''} ${tag==='video'?'muted preload="metadata"></video>':'>'}
        <span>${esc(name)}</span></button>`;
    }).join('') || '<div class="placeholder">프로젝트에 넣은 사진과 영상이 여기에 표시됩니다.<br><button id="startScript">텍스트에서 대본 작성 →</button></div>';
  }
  $('#newAsset').onchange = async e => {
    const files = [...e.target.files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })); e.target.value = '';
    if (!files.length) return;
    await api.addToBin(files);
    toast(`미디어에 ${files.length}개 넣었어요. 사진·영상은 끌어 놓고 오디오는 클릭해 BGM으로 써 보세요`);
  };
  $('#putMedia').onclick = () => $('#newAsset').click();
  $('#audioLink').onclick = () => {
    $('#leftTabs [data-tab="voice"]').click();
    $('#btnSfxAdd').scrollIntoView({block:'center'});
  };
  $('#leftTabs').addEventListener('click', () => $('.left').scrollTop = 0);
  function applyAsset(b, sc) {
    if (!sc) { api.addMediaScene(b.dataset.asset, b.dataset.type, b.title); return choose(project().scenes.length - 1); }
    Object.assign(sc, {media:b.dataset.asset, mediaType:b.dataset.type, mediaName:b.title, trim:null});
    changed(true); choose(project().scenes.indexOf(sc));
  }
  $('#assets').onclick = e => {
    const music = e.target.closest('[data-music]');
    if (music) return api.setBgm('media:'+music.dataset.music);
    if (e.target.id === 'startScript') return $('#leftTabs [data-tab="script"]').click();
    const b = e.target.closest('[data-asset]');
    if (b) applyAsset(b, curScene());
  };
  $('#assets').ondragstart = e => e.dataTransfer.setData('application/x-asset', e.target.dataset.asset);
  document.addEventListener('drop', async e => {
    const clip = e.target.closest('[data-kind="video"]');
    const id = e.dataTransfer.getData('application/x-asset');
    const onTimeline = e.target.closest('#timeline');
    const sc = clip ? project().scenes[+clip.dataset.i] : onTimeline ? null : curScene();
    if (id && e.target.closest('#stage,#sceneList,#timeline')) {
      e.preventDefault(); e.stopImmediatePropagation();
      const b = $$('[data-asset]').find(el => el.dataset.asset === id);
      if (b) applyAsset(b, sc); // 클립 위 = 바꾸기, 타임라인 빈 곳 = 맨 뒤에 새 클립
    } else if (clip && e.dataTransfer.files.length === 1) {
      e.preventDefault(); e.stopImmediatePropagation();
      choose(+clip.dataset.i);
      await api.setSceneMedia(sc, e.dataTransfer.files[0]);
    }
  }, true);

  $('#removeClip').onclick = () => {
    const sc = curScene(); if (!sc) return;
    api.stop();
    if (S.selOv) return $('[data-act="ovDel"]', list)?.click();
    if (kind === 'caption') sc.hideSub = true;
    else if (kind === 'voice') {
      sc.silentDur = S.layout[project().scenes.indexOf(sc)].dur;
      sc.silent = true;
    } else if (kind === 'fx') sc.sfx.splice(index,1);
    else return $('[data-act="del"]', list)?.click();
    kind = 'video'; group = 'basic'; changed(true);
  };
  document.addEventListener('keydown', e => {
    if (e.isComposing || e.target.closest('textarea,select,input:not([type=range]),[contenteditable=true]') || $('.modal:not(.hidden)')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && ['KeyZ','KeyY'].includes(e.code)) $(e.code==='KeyY'||e.shiftKey?'#redo':'#undo').click();
    else if (ctrl || e.altKey) return;
    else if (e.code === 'Space') api.togglePlay();
    else if (e.key === 'Delete' || (S.selOv && e.key === 'Backspace')) $('#removeClip').click();
    else if (['ArrowLeft','ArrowRight'].includes(e.key) && e.target.type !== 'range') api.seek(S.t + (e.key==='ArrowLeft'?-1:1)/30);
    else return;
    e.preventDefault();
  });
  return { ...tracks, inspect, reset, record };
}