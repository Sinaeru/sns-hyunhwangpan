// 현황판에서 실행: [기획] 화면의 '카테고리와 주제 기준' — 카테고리마다 어떤 글을 원하는지 줄글로 적는다
module.exports = function topicPanel(api, data) {
  const rows = document.getElementById('topicRows'), msg = document.getElementById('topicMsg');
  const add = (c = {}) => {
    const row = document.createElement('div');
    row.style.cssText = 'border-top:1px solid #eee;padding:10px 0';
    row.innerHTML = '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
      '<input class="tn" style="width:180px;padding:8px" maxlength="20" placeholder="카테고리 이름 (예: 부동산 시세)">' +
      '<label>하루 <input class="tc" type="number" min="0" max="5" style="width:56px;padding:6px"> 개</label>' +
      '<label class="tbw">올릴 블로그 <select class="tb" style="padding:6px"></select></label>' +
      '<button type="button" class="btn">삭제</button></div>' +
      '<div class="tp" style="display:flex;gap:4px 12px;flex-wrap:wrap;margin-top:6px"><b style="font-weight:600">올릴 곳</b></div>' +
      '<textarea class="tr" rows="3" style="width:100%;padding:8px;margin-top:6px" placeholder="어떤 콘텐츠를 원하는지 줄글로 적어 주세요.&#10;예) 서울·경기 아파트 실거래가와 전세가 변화를 다뤄요. 이번 주 뉴스에 나온 정책이나 금리 이슈 위주로, 30~40대 실수요자가 궁금해할 내용이면 좋아요. 투자 권유 글은 빼 주세요."></textarea>';
    row.querySelector('.tn').value = c.name || '';
    row.querySelector('.tc').value = Number.isInteger(c.count) ? c.count : 1;
    row.querySelector('.tr').value = c.rule || '';
    const sel = row.querySelector('.tb');
    sel.add(new Option('아무 블로그나', ''));
    data.blogIds.forEach(id => sel.add(new Option(data.labels?.[id] ? data.labels[id] + ' (' + id + ')' : id, id)));
    if (c.blog && !data.blogIds.includes(c.blog)) sel.add(new Option(c.blog + ' (내 채널에서 삭제됨)', c.blog));
    sel.value = c.blog || '';
    // 올릴 곳: 블로그 없이 인스타·틱톡만 운영해도 고를 수 있게 (안 고르면 블로그)
    const tp = row.querySelector('.tp'), on = c.platforms?.length ? c.platforms : ['블로그'];
    const chans = [...data.channels, ...on.filter(p => !data.channels.includes(p))];
    chans.forEach(p => { const l = document.createElement('label'), b = document.createElement('input');
      b.type = 'checkbox'; b.value = p; b.checked = on.includes(p); l.append(b, ' ' + p); tp.append(l); });
    const blogShow = () => { row.querySelector('.tbw').style.display = tp.querySelector('input[value="블로그"]')?.checked ? '' : 'none'; };
    tp.onchange = blogShow; blogShow();
    row.querySelector('button').onclick = () => row.remove();
    rows.append(row);
    return row.querySelector('.tn');
  };
  data.categories.forEach(name => add({ name, count: data.perDay[name] ?? 1, rule: data.rules[name] || '', blog: data.blogs[name] || '', platforms: data.platforms?.[name] }));
  document.getElementById('topicAdd').onclick = () => add().focus();
  document.getElementById('topicSave').onclick = async () => {
    const list = Array.from(rows.children, r => ({ name: r.querySelector('.tn').value.trim(),
      count: Number(r.querySelector('.tc').value), rule: r.querySelector('.tr').value.trim(), blog: r.querySelector('.tb').value,
      platforms: Array.from(r.querySelectorAll('.tp input:checked'), b => b.value) })).filter(c => c.name);
    const none = list.find(c => !c.platforms.length);
    if (none) { msg.textContent = none.name + ': 올릴 곳을 하나 이상 골라 주세요.'; return; }
    msg.textContent = '저장 중…';
    try {
      const r = await fetch(api + '/topics', { method: 'POST', body: JSON.stringify(list) });
      if (!r.ok) { msg.textContent = await r.text(); return; }
      msg.textContent = '저장했어요. 현황판을 다시 불러와요…';
      setTimeout(() => location.reload(), 4000); // 서버가 새 카테고리로 다시 켜질 시간
    } catch { msg.textContent = '저장하지 못했어요. 현황판 서버를 확인하세요.'; }
  };
};
