// 현황판에서 실행: [✏️ 콘텐츠 만들기] 화면 — 아직 콘텐츠 묶음이 없는 계획을 날짜순으로 보여 주고
// [🤖 지금 만들기] · [📄 초안·촬영 리스트] · [📷 사진·영상 넣기 → 묶음] · [계획 열기] 를 한곳에서 한다.
module.exports = function makingPanel(api, plans, dataUrl, h, openPlan) {
  const box = document.getElementById('makingList');
  const AUTO = ['인스타 피드', '인스타 릴스', '클립 영상', '틱톡', '유튜브'];
  const ymd = d => d.toLocaleDateString('sv-SE');
  const today = ymd(new Date()), from = ymd(new Date(Date.now() - 7 * 864e5));
  const WD = '일월화수목금토';
  const list = plans.filter(p => p.status !== '완료' && !p.bundle && p.date >= from)
    .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  document.getElementById('makingCount').textContent = list.length || '';
  if (!list.length) { box.innerHTML = '<p class="blank">만들 차례인 계획이 없어요. [📝 기획]이나 [📅 콘텐츠 관리]에서 계획을 넣으세요.</p>'; return; }
  const post = async (url, body) => {
    const r = await fetch(api + url, { method: 'POST', body: typeof body === 'string' || body instanceof Blob ? body : JSON.stringify(body) });
    const t = await r.text();
    if (!r.ok) throw Error(t);
    return t;
  };
  list.forEach(p => {
    const row = document.createElement('div');
    row.className = 'mk';
    const d = new Date(p.date + 'T00:00');
    const mk = p.makeNow || {};
    const kind = p.kind === '협업' ? '🤝 협업' : p.kind === '수시글' ? '✍️ 자유 글' : '📝 기획물';
    const state = mk.state === 'making' ? '⏳ 클로드가 만드는 중 (몇 분 걸려요 · F5로 확인)'
      : p.draft || p.doc ? (p.kind === '협업' ? '📄 초안 있음 · 사진을 찍어 넣으세요' : '📄 글 있음 · 클로드 앱에서 확인하세요')
      : mk.state === 'error' ? '⚠ 못 만들었어요 · 다시 눌러 보세요'
      : p.autoMake || p.weekplan ? '🌙 전날 새벽에 자동으로 만들어요' : '아직 안 만들었어요';
    const canNow = p.kind === '협업' || p.cat || p.weekplan;
    const auto = (p.platforms || []).some(n => AUTO.includes(n));
    const draftUrl = p.draft ? dataUrl + '/' + encodeURIComponent('원본') + '/' + encodeURIComponent(p.id) + '/' + encodeURIComponent(p.draft) : '';
    row.innerHTML = '<div class="mkd' + (p.date < today ? ' late' : p.date === today ? ' now' : '') + '">' + (d.getMonth() + 1) + '/' + d.getDate() + ' (' + WD[d.getDay()] + ')' + (p.time ? '<small>' + h(p.time) + '</small>' : '') + '</div>' +
      '<div class="mkb"><div class="mkt"><span class="quiet">' + kind + (p.cat && p.kind !== '협업' ? ' · ' + h(p.cat) : '') + '</span> ' + h(p.title || (p.collab && p.collab.brand) || '(제목 없음)') + '</div>' +
      '<div class="quiet">' + h((p.platforms || []).join(' · ') || '올릴 곳 미정') + (p.status === '예약' ? ' · 🔵 예약됨' : '') + '</div>' +
      '<div class="mks">' + state + '</div>' +
      '<div class="mka">' +
      (mk.state === 'making' ? '' : canNow ? '<button type="button" class="btn" data-a="now">' + (p.draft || p.doc ? '🤖 다시 만들기' : '🤖 지금 만들기') + '</button>' : '<button type="button" class="btn" data-a="open" title="계획 창의 올릴 곳·자동배포에서 제작법(카테고리)을 고르세요">🤖 제작법 고르기</button>') +
      (p.doc ? '<a class="btn pri" target="_blank" rel="noopener" href="' + h(p.doc) + '">📱 클로드 앱에서 보기</a>' : '') +
      (draftUrl ? '<a class="btn" target="_blank" href="' + draftUrl + '">' + (p.doc ? '📄 파일로 보기' : '📄 초안·촬영 리스트') + '</a>' : '') +
      (auto ? '<button type="button" class="btn" data-a="media">📷 사진·영상 넣기</button>' : '') +
      '<button type="button" class="btn" data-a="open">계획 열기</button></div>' +
      '<form class="mkm" hidden><label>사진(여러 장) 또는 영상 1개<input type="file" multiple accept="image/jpeg,image/png,video/mp4,video/quicktime,.jpg,.jpeg,.png,.mp4,.mov"></label>' +
      '<label>캡션 (인스타·클립에 올릴 글 · 초안의 캡션을 복사해 붙여 넣으세요)<textarea rows="4"></textarea></label>' +
      '<button class="btn pri">콘텐츠 묶음 만들기</button> <span role="status" class="quiet"></span></form></div>';
    const msg = row.querySelector('.mks');
    row.querySelectorAll('[data-a=open]').forEach(b => b.onclick = () => openPlan(p));
    const now = row.querySelector('[data-a=now]');
    if (now) now.onclick = async () => {
      msg.textContent = '요청 중…'; now.disabled = true;
      try { await post('/make-now', { id: p.id }); msg.textContent = '⏳ 클로드가 만드는 중 (몇 분 걸려요 · F5로 확인)'; }
      catch (e) { msg.textContent = e.message || '현황판 서버가 꺼져 있어요'; now.disabled = false; }
    };
    const form = row.querySelector('.mkm');
    const media = row.querySelector('[data-a=media]');
    if (media) media.onclick = () => { form.hidden = !form.hidden; };
    form.onsubmit = async e => {
      e.preventDefault();
      const st = form.querySelector('[role=status]');
      const files = [...form.querySelector('input').files];
      const videos = files.filter(f => /^video\//.test(f.type) || /\.(mp4|mov)$/i.test(f.name));
      if (!files.length) { st.textContent = '사진이나 영상을 골라 주세요.'; return; }
      if (videos.length && files.length > 1) { st.textContent = '영상은 1개만, 사진과 섞지 말고 넣어 주세요.'; return; }
      if (files.length > 20) { st.textContent = '사진은 20장까지예요.'; return; }
      if (!form.querySelector('textarea').value.trim()) { st.textContent = '캡션을 적어 주세요.'; return; }
      const btn = form.querySelector('button'); btn.disabled = true;
      try {
        for (let i = 0; i < files.length; i++) {
          st.textContent = '올리는 중… ' + (i + 1) + '/' + files.length;
          await post('/plan-media?id=' + encodeURIComponent(p.id) + '&i=' + (i + 1) + '&name=' + encodeURIComponent(files[i].name), files[i]);
        }
        st.textContent = '묶음 만드는 중…';
        const name = await post('/plan-bundle', { id: p.id, caption: form.querySelector('textarea').value });
        st.textContent = '✅ 콘텐츠 묶음을 만들고 연결했어요: ' + name;
        setTimeout(() => location.reload(), 1500);
      } catch (err) { st.textContent = err.message || '현황판 서버가 꺼져 있어요'; btn.disabled = false; }
    };
    box.append(row);
  });
};
