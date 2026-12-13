// 현황판에서 실행
module.exports = function sitePanel(api, settings) {
  const el = id => document.getElementById(id);
  const panel = el('sitePanel'), rows = el('siteRows'), msg = el('siteMsg');
  el('siteToggle').onclick = () => { panel.hidden = !panel.hidden; };
  function addRow(site) {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0';
    row.innerHTML = '<label><input type="checkbox"> </label>';
    row.querySelector('input').checked = site.on;
    if (site.url == null) {
      row.dataset.builtin = site.name;
      row.firstChild.append(site.name + ' · 자동 읽기 지원');
    } else {
      row.firstChild.append('사용');
      row.insertAdjacentHTML('beforeend', '<input maxlength="30" placeholder="사이트 이름"><input style="flex:1" placeholder="내 캠페인 페이지 주소 (https://…)"><button type="button" class="btn">삭제</button>');
      row.children[1].value = site.name;
      row.children[2].value = site.url;
      row.lastChild.onclick = () => { row.remove(); msg.textContent = '저장하면 삭제됩니다.'; };
    }
    rows.append(row);
    return row;
  }
  settings.sites.forEach(addRow);
  el('siteNew').onclick = () => addRow({ name: '', url: '', on: true }).children[1].focus();
  el('mailOn').checked = settings.mail.on;
  el('mailWords').value = settings.mail.keywords.join(', ');
  panel.onsubmit = async event => {
    event.preventDefault();
    const sites = Array.from(rows.children, row => {
      const on = row.querySelector('input').checked;
      return row.dataset.builtin ? { name: row.dataset.builtin, on } :
        { name: row.children[1].value, url: row.children[2].value, on };
    });
    const mail = { on: el('mailOn').checked, keywords: el('mailWords').value.split(',') };
    msg.textContent = '저장 중…';
    try {
      const response = await fetch(api + '/sites', { method: 'POST', body: JSON.stringify({ sites, mail }) });
      if (!response.ok) { msg.textContent = await response.text(); return; }
      sessionStorage.setItem('importMessage', '사이트 설정을 저장했어요.');
      location.reload();
    } catch { msg.textContent = '저장하지 못했어요. 현황판 서버를 확인하세요.'; }
  };
  const result = sessionStorage.getItem('importMessage');
  if (result) {
    el('imsg').textContent = result;
    sessionStorage.removeItem('importMessage');
  }
};
