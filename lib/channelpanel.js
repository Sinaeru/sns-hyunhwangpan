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
    form.innerHTML = '<b></b><p class="quiet">본 블로그·부 블로그처럼 주소가 여러 개면 [+ 주소 추가]를 눌러 칸을 늘리세요. 로그인은 필요 없어요.</p>';
    form.querySelector('b').textContent = '계정: ' + acc.name;
    const groups = {};
    KEYS.forEach(([k, label, ph]) => {
      const g = document.createElement('fieldset');
      g.style.cssText = 'border:0;padding:0;margin:14px 0';
      g.innerHTML = '<legend style="font-weight:600;margin-bottom:6px"></legend><div></div>' +
        '<button type="button" class="btn">+ 주소 추가</button>';
      g.querySelector('legend').textContent = label;
      const rows = g.querySelector('div');
      const add = value => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:8px;margin:6px 0';
        row.innerHTML = '<input style="flex:1;padding:8px"><button type="button" class="btn">삭제</button>';
        const input = row.firstChild;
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
    form.insertAdjacentHTML('beforeend', '<button class="btn pri">저장</button> <span role="status"></span>');
    const msg = form.querySelector('[role=status]');
    form.onsubmit = async e => {
      e.preventDefault();
      const profiles = {};
      KEYS.forEach(([k]) => { profiles[k] = Array.from(groups[k].querySelectorAll('input'), i => i.value.trim()).filter(Boolean); });
      msg.textContent = '저장 중…';
      try {
        const r = await fetch(api + '/channels', { method: 'POST', body: JSON.stringify({ name: acc.name, profiles }) });
        msg.textContent = r.ok ? '저장했어요. [배포 새로고침]을 누르면 이 주소들로 확인해요.' : await r.text();
      } catch { msg.textContent = '저장하지 못했어요. 현황판 서버를 확인하세요.'; }
    };
    box.append(form);
  });
  if (!accounts.length) box.textContent = '계정 파일이 없어요. 클로드에게 "계정 하나 만들어 줘"라고 하세요.';
};
