// 현황판에서 실행: [📦 콘텐츠 묶음] 화면의 '🎬 영상으로 묶음 만들기' (영상 하나 → 여러 채널 미러링)
module.exports = function videoPanel(api, data) {
  const el = id => document.getElementById(id);
  const form = el('vbForm'), msg = el('vbMsg');
  el('vbToggle').onclick = () => { form.hidden = !form.hidden; };
  data.accounts.forEach(n => form.elements.account.add(new Option(n, n)));
  const manual = el('vbManual');
  if (data.extra.length) manual.textContent = '직접 올릴 곳(' + data.extra.join(', ') + ')은 같은 영상을 직접 올린 뒤, 이 묶음을 연결한 계획 창에서 [올렸어요]로 체크해요.';
  const caption = form.elements.caption, count = el('vbTags');
  caption.oninput = () => { const n = (caption.value.match(/#[^\s#]+/g) || []).length; count.textContent = '해시태그 ' + n + '/5'; count.style.color = n > 5 ? '#d33' : ''; };
  form.onsubmit = async e => {
    e.preventDefault();
    const video = form.elements.video.files[0];
    const platforms = Array.from(form.querySelectorAll('input[name=vp]:checked'), i => i.value);
    if (!video) { msg.textContent = '영상을 골라 주세요.'; return; }
    if (!platforms.length) { msg.textContent = '자동으로 올릴 곳을 하나 이상 골라 주세요.'; return; }
    if ((caption.value.match(/#[^\s#]+/g) || []).length > 5) { msg.textContent = '해시태그는 5개까지예요.'; return; }
    const btn = form.querySelector('button.pri'); btn.disabled = true;
    try {
      msg.textContent = '영상 올리는 중… (' + Math.round(video.size / 1048576) + 'MB)';
      const up = await fetch(api + '/bundle-video?name=' + encodeURIComponent(video.name), { method: 'POST', body: video });
      if (!up.ok) throw Error(await up.text());
      const { file } = await up.json();
      msg.textContent = '묶음 만드는 중… (클립 카테고리 고르기 등 1~2분 걸릴 수 있어요)';
      const r = await fetch(api + '/bundle', { method: 'POST', body: JSON.stringify({ account: form.elements.account.value, file,
        title: form.elements.title.value, caption: caption.value, platforms }) });
      if (!r.ok) throw Error(await r.text());
      msg.textContent = '묶음을 만들었어요. 계획 창에서 이 묶음을 연결하고 \'예약\'하면 올라가요.';
      setTimeout(() => location.reload(), 2500);
    } catch (err) { msg.textContent = '만들지 못했어요: ' + (err.message || '현황판 서버를 확인하세요.'); btn.disabled = false; }
  };
};
