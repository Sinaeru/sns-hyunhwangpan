// 현황판에서 실행: [내 채널] 화면 — 계정별 채널 주소 입력
module.exports = function channelPanel(api, accounts) {
  const KEYS = [['naverblog', '네이버 블로그', 'blog.naver.com/아이디'], ['naverclip', '네이버 클립', 'clip.naver.com/@아이디'],
    ['instagram', '인스타그램', 'instagram.com/아이디'], ['tiktok', '틱톡', 'tiktok.com/@아이디'], ['youtube', '유튜브', 'youtube.com/@핸들 또는 channel/채널번호']];
  const box = document.getElementById('channelForms');
  const list = v => [v].flat().filter(x => typeof x === 'string' && x.trim());
  accounts.forEach(acc => {
    const form = document.createElement('form');
    form.className = 'collab';
    form.style.display = 'block';
    form.innerHTML = '<b></b><p class="quiet">주소를 한 줄에 하나씩 넣으세요. 본 블로그·부 블로그처럼 여러 개여도 됩니다. 로그인은 필요 없어요.</p>' +
      KEYS.map(([k, label, ph]) => '<label style="display:block;margin:10px 0">' + label +
        '<textarea name="' + k + '" rows="2" style="width:100%;padding:8px;margin-top:4px" placeholder="' + ph + '"></textarea></label>').join('') +
      '<button class="btn pri">저장</button> <span role="status"></span>';
    form.querySelector('b').textContent = '계정: ' + acc.name;
    KEYS.forEach(([k]) => { form.elements[k].value = list(acc.profiles[k]).join('\n'); });
    const msg = form.querySelector('[role=status]');
    form.onsubmit = async e => {
      e.preventDefault();
      const profiles = {};
      KEYS.forEach(([k]) => { profiles[k] = form.elements[k].value.split('\n').map(s => s.trim()).filter(Boolean); });
      msg.textContent = '저장 중…';
      try {
        const r = await fetch(api + '/channels', { method: 'POST', body: JSON.stringify({ name: acc.name, profiles }) });
        msg.textContent = r.ok ? '저장했어요. [배포 새로고침]을 누르면 이 주소로 확인해요.' : await r.text();
      } catch { msg.textContent = '저장하지 못했어요. 현황판 서버를 확인하세요.'; }
    };
    box.append(form);
  });
  if (!accounts.length) box.textContent = '계정 파일이 없어요. 클로드에게 "계정 하나 만들어 줘"라고 하세요.';
};
