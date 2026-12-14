// 현황판에서 실행: [내 채널] 화면 — 계정별 채널 주소 입력 (채널마다 주소 여러 개: 본·부 블로그 등)
module.exports = function channelPanel(api, accounts) {
  const KEYS = [['naverblog', '네이버 블로그', 'blog.naver.com/아이디'], ['naverclip', '네이버 클립', 'clip.naver.com/@아이디'],
    ['instagram', '인스타그램', 'instagram.com/아이디'], ['tiktok', '틱톡', 'tiktok.com/@아이디'], ['youtube', '유튜브', 'youtube.com/@핸들 또는 channel/채널번호']];
  const box = document.getElementById('channelForms');
  const list = v => [v].flat().filter(x => typeof x === 'string' && x.trim());
  accounts.forEach(acc => {
    const form = document.createElement('form');
    form.className = 'collab';
    form.style.display = 'block';
    form.innerHTML = '<b></b><p class="quiet">본 블로그·부 블로그처럼 주소가 여러 개면 [+ 주소 추가]를 눌러 칸을 늘리세요. 블로그는 앞 칸에 별명(예: 본블, 부블-요리)을 적으면 고르는 칸에 별명으로 나와요. 로그인은 필요 없어요.</p>';
    form.querySelector('b').textContent = '계정: ' + acc.name;
    // 계정 이름 바꾸기 ('내계정' 대신 육아·요리처럼 알아보기 쉬운 이름)
    const nameRow = document.createElement('div');
    nameRow.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0 4px';
    nameRow.innerHTML = '<label>계정 이름 <input style="width:160px;padding:8px" maxlength="20"></label><button type="button" class="btn">이름 바꾸기</button><span role="status" class="quiet"></span>';
    const nameIn = nameRow.querySelector('input'), nameMsg = nameRow.querySelector('[role=status]');
    nameIn.value = acc.name;
    nameRow.querySelector('button').onclick = () => {
      const to = nameIn.value.trim();
      if (!to || to === acc.name) { nameMsg.textContent = '새 이름을 적어 주세요.'; return; }
      accountPost({ action: 'rename', from: acc.name, name: to }, nameMsg, '이름을 바꿨어요. 계획·묶음의 계정 이름도 같이 바뀌었어요.');
    };
    form.querySelector('b').after(nameRow);
    const groups = {};
    KEYS.forEach(([k, label, ph]) => {
      const g = document.createElement('fieldset');
      g.style.cssText = 'border:0;padding:0;margin:14px 0';
      g.innerHTML = '<legend style="font-weight:600;margin-bottom:6px"></legend><div></div>' +
        '<button type="button" class="btn">+ 주소 추가</button>';
      g.querySelector('legend').textContent = label;
      const rows = g.querySelector('div');
      const nicks = acc.profiles.blogNames || {};
      const add = value => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:8px;margin:6px 0';
        row.innerHTML = (k === 'naverblog' ? '<input class="nick" style="width:130px;padding:8px" maxlength="20" placeholder="별명 (예: 본블)">' : '') +
          '<input class="addr" style="flex:1;padding:8px"><button type="button" class="btn">삭제</button>';
        const input = row.querySelector('.addr');
        if (k === 'naverblog') row.querySelector('.nick').value = nicks[value] || '';
        input.placeholder = ph;
        input.value = value || '';
        row.lastChild.onclick = () => { row.remove(); if (!rows.children.length) add(''); };
        rows.append(row);
        return input;
      };
      const values = list(acc.profiles[k]);
      (values.length ? values : ['']).forEach(add);
      g.lastElementChild.onclick = () => add('').focus(); // [+ 주소 추가]
      groups[k] = rows;
      form.append(g);
    });
    // 다른 채널 (당근, 오늘의집 등): 이름 + 주소. 저장만 하고 자동 확인은 하지 않는다.
    const ex = document.createElement('fieldset');
    ex.style.cssText = 'border:0;padding:0;margin:14px 0';
    ex.innerHTML = '<legend style="font-weight:600;margin-bottom:6px">다른 채널 (당근, 오늘의집 등)</legend>' +
      '<p class="quiet" style="margin:0 0 6px">목록에 없는 채널은 이름과 주소를 적어 두세요. 올린 글은 계획 창에서 [올렸어요]로 체크해요.</p><div></div>' +
      '<button type="button" class="btn">+ 채널 추가</button>';
    const exRows = ex.querySelector('div');
    const addEx = (c = {}) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:8px;margin:6px 0';
      row.innerHTML = '<input style="width:160px;padding:8px" placeholder="채널 이름" maxlength="30"><input style="flex:1;padding:8px" placeholder="주소 (https://…)"><a class="btn" target="_blank" rel="noopener noreferrer">열기 ↗</a><button type="button" class="btn">삭제</button>';
      const [nm, url] = row.querySelectorAll('input');
      nm.value = c.name || ''; url.value = c.url || '';
      const link = row.querySelector('a');
      const sync = () => { const u = url.value.trim(); link.hidden = !u; link.href = /^https?:\/\//i.test(u) ? u : 'https://' + u; };
      url.oninput = sync; sync();
      row.lastChild.onclick = () => row.remove();
      exRows.append(row);
      return nm;
    };
    (Array.isArray(acc.profiles.extra) ? acc.profiles.extra : []).forEach(addEx);
    ex.lastElementChild.onclick = () => addEx().focus();
    form.append(ex);
    form.insertAdjacentHTML('beforeend', '<button class="btn pri">저장</button> <span role="status"></span>');
    const msg = form.querySelector('[role=status]');
    form.onsubmit = async e => {
      e.preventDefault();
      const profiles = {};
      KEYS.forEach(([k]) => { profiles[k] = Array.from(groups[k].querySelectorAll('input.addr'), i => i.value.trim()).filter(Boolean); });
      profiles.blogNames = Object.fromEntries(Array.from(groups.naverblog.children, r => [r.querySelector('.addr').value.trim(), r.querySelector('.nick').value.trim()]).filter(([a, n]) => a && n));
      profiles.extra = Array.from(exRows.children, r => { const [n, u] = r.querySelectorAll('input'); return { name: n.value.trim(), url: u.value.trim() }; })
        .filter(c => c.name || c.url);
      msg.textContent = '저장 중…';
      try {
        const r = await fetch(api + '/channels', { method: 'POST', body: JSON.stringify({ name: acc.name, profiles }) });
        msg.textContent = r.ok ? '저장했어요. 새로고침(F5)하면 다른 채널이 계획 창 \'올릴 곳\'에도 나와요.' : await r.text();
      } catch { msg.textContent = '저장하지 못했어요. 현황판 서버를 확인하세요.'; }
    };
    box.append(form);
  });
  // [+ 계정 추가]: 채널 묶음(예: 육아 계정, 요리 계정)을 하나 더 만든다
  const addBox = document.createElement('form');
  addBox.className = 'collab';
  addBox.style.display = 'block';
  addBox.innerHTML = '<b>+ 계정 추가</b><p class="quiet">채널을 따로 운영하는 계정이 더 있으면 이름을 정해 추가하세요 (예: 요리). 추가하면 위에 그 계정 칸이 생겨요. 거기에 주소를 적으면 돼요.</p>' +
    '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><input style="width:160px;padding:8px" maxlength="20" placeholder="계정 이름"><button class="btn pri">추가</button><span role="status" class="quiet"></span></div>';
  addBox.onsubmit = e => {
    e.preventDefault();
    const msg = addBox.querySelector('[role=status]');
    const to = addBox.querySelector('input').value.trim();
    if (!to) { msg.textContent = '계정 이름을 적어 주세요.'; return; }
    accountPost({ action: 'add', name: to }, msg, '계정을 추가했어요.');
  };
  box.append(addBox);
  async function accountPost(data, msg, okText) {
    msg.textContent = '저장 중…';
    try {
      const r = await fetch(api + '/account', { method: 'POST', body: JSON.stringify(data) });
      if (!r.ok) { msg.textContent = await r.text(); return; }
      msg.textContent = okText + ' 잠시 후 화면이 새로 열려요.';
      setTimeout(() => location.reload(), 4000); // 서버가 다시 켜지고 현황판을 새로 만든 뒤
    } catch { msg.textContent = '저장하지 못했어요. 현황판 서버를 확인하세요.'; }
  }
  if (!accounts.length) box.prepend('계정 파일이 없어요. 아래 [+ 계정 추가]로 만드세요.');
};
