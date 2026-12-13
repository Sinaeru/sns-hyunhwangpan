// 현황판에서 실행: [기획] 화면의 '카테고리와 주제 기준'
// 1) 매주 어떤 작업을 할지 버튼으로 고른다 (블로그 포스팅 / 카드뉴스 / 숏폼, 여러 개 가능 = 한 묶음으로 같이 만듦)
// 2) 카테고리마다 그중 무엇을 만들지, 어떤 콘텐츠를 원하는지 줄글로 적는다
module.exports = function topicPanel(api, data) {
  const WORKS = [['블로그', '📝 블로그 포스팅'], ['카드뉴스', '🖼️ 카드뉴스 (피드)'], ['숏폼', '🎬 숏폼 제작']];
  const rows = document.getElementById('topicRows'), msg = document.getElementById('topicMsg');
  const body = document.getElementById('topicBody'), pick = document.getElementById('topicWorks');
  let chosen = (data.works || []).filter(w => WORKS.some(([k]) => k === w));
  const toggle = (b, on) => { b.setAttribute('aria-pressed', on); b.classList.toggle('pri', on); };
  // 맨 위 질문 버튼
  WORKS.forEach(([k, t]) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = t; b.dataset.w = k;
    toggle(b, chosen.includes(k));
    b.onclick = () => {
      chosen = chosen.includes(k) ? chosen.filter(x => x !== k) : WORKS.map(([x]) => x).filter(x => x === k || chosen.includes(x));
      toggle(b, chosen.includes(k));
      rows.querySelectorAll('.tw button').forEach(x => { x.hidden = !chosen.includes(x.dataset.w); if (x.dataset.w === k) toggle(x, chosen.includes(k)); });
      Array.from(rows.children).forEach(r => r.blogShow());
      show();
    };
    pick.append(b);
  });
  // 작업을 하나만 고르면 카테고리마다 '만들 것' 버튼은 필요 없음
  const show = () => { body.hidden = !chosen.length; rows.querySelectorAll('.tw').forEach(t => { t.style.display = chosen.length > 1 ? 'flex' : 'none'; }); };
  const add = (c = {}) => {
    const row = document.createElement('div');
    row.style.cssText = 'border-top:1px solid #eee;padding:10px 0';
    row.innerHTML = '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
      '<input class="tn" style="width:180px;padding:8px" maxlength="20" placeholder="카테고리 이름 (예: 부동산 시세)">' +
      '<label>하루 <input class="tc" type="number" min="0" max="5" style="width:56px;padding:6px"> 개</label>' +
      '<span class="tw" style="display:flex;gap:4px;align-items:center"><span class="quiet">만들 것</span></span>' +
      '<label class="tbw">올릴 블로그 <select class="tb" style="padding:6px"></select></label>' +
      '<button type="button" class="btn tdel">삭제</button></div>' +
      '<textarea class="tr" rows="3" style="width:100%;padding:8px;margin-top:6px" placeholder="어떤 콘텐츠를 원하는지 줄글로 적어 주세요.&#10;예) 서울·경기 아파트 실거래가와 전세가 변화를 다뤄요. 이번 주 뉴스에 나온 정책이나 금리 이슈 위주로, 30~40대 실수요자가 궁금해할 내용이면 좋아요. 투자 권유 글은 빼 주세요."></textarea>';
    row.querySelector('.tn').value = c.name || '';
    row.querySelector('.tc').value = Number.isInteger(c.count) ? c.count : 1;
    row.querySelector('.tr').value = c.rule || '';
    const sel = row.querySelector('.tb');
    sel.add(new Option('아무 블로그나', ''));
    data.blogIds.forEach(id => sel.add(new Option(data.labels?.[id] ? data.labels[id] + ' (' + id + ')' : id, id)));
    if (c.blog && !data.blogIds.includes(c.blog)) sel.add(new Option(c.blog + ' (내 채널에서 삭제됨)', c.blog));
    sel.value = c.blog || '';
    // 만들 것: 맨 위에서 고른 작업 중 이 카테고리에서 만들 것 (처음엔 전부 켜짐)
    const tw = row.querySelector('.tw'), on = c.works?.length ? c.works : chosen;
    WORKS.forEach(([k, t]) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.dataset.w = k;
      b.textContent = t.split(' ')[1]; b.style.padding = '4px 10px'; b.hidden = !chosen.includes(k);
      toggle(b, on.includes(k) && chosen.includes(k));
      b.onclick = () => { toggle(b, b.getAttribute('aria-pressed') !== 'true'); row.blogShow(); };
      tw.append(b);
    });
    row.works = () => Array.from(tw.querySelectorAll('button[aria-pressed="true"]'), b => b.dataset.w).filter(w => chosen.includes(w));
    row.blogShow = () => { row.querySelector('.tbw').style.display = row.works().includes('블로그') ? '' : 'none'; };
    row.blogShow();
    row.querySelector('.tdel').onclick = () => row.remove();
    rows.append(row);
    return row.querySelector('.tn');
  };
  data.categories.forEach(name => add({ name, count: data.perDay[name] ?? 1, rule: data.rules[name] || '', blog: data.blogs[name] || '', works: data.catWorks?.[name] }));
  show();
  document.getElementById('topicAdd').onclick = () => { const n = add(); show(); n.focus(); };
  document.getElementById('topicSave').onclick = async () => {
    if (!chosen.length) { msg.textContent = '매주 할 작업을 먼저 골라 주세요.'; return; }
    const list = Array.from(rows.children, r => ({ name: r.querySelector('.tn').value.trim(),
      count: Number(r.querySelector('.tc').value), rule: r.querySelector('.tr').value.trim(), blog: r.querySelector('.tb').value,
      works: r.works() })).filter(c => c.name);
    const none = list.find(c => !c.works.length);
    if (none) { msg.textContent = none.name + ': 만들 것을 하나 이상 골라 주세요.'; return; }
    msg.textContent = '저장 중…';
    try {
      const r = await fetch(api + '/topics', { method: 'POST', body: JSON.stringify({ works: chosen, list }) });
      if (!r.ok) { msg.textContent = await r.text(); return; }
      msg.textContent = '저장했어요. 현황판을 다시 불러와요…';
      setTimeout(() => location.reload(), 4000); // 서버가 새 카테고리로 다시 켜질 시간
    } catch { msg.textContent = '저장하지 못했어요. 현황판 서버를 확인하세요.'; }
  };
};
