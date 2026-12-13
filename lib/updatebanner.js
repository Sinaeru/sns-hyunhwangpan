// 현황판에서 실행: 새 버전이 있으면 맨 위에 [업데이트] 띠를 띄운다
module.exports = function updateBanner(api) {
  const bar = document.getElementById('updateBar');
  const post = path => fetch(api + path, { method: 'POST' }).then(r => r.ok ? r.json() : Promise.reject(r));
  post('/version').then(v => {
    if (!v.update) return;
    bar.hidden = false;
    bar.innerHTML = '<b>🔔 새 버전이 있어요</b> <span class="quiet"></span> <button class="btn pri" type="button">업데이트</button> <span role="status"></span>';
    bar.querySelector('.quiet').textContent = '(지금 ' + (v.local || '알 수 없음') + ' → 새 버전 ' + v.latest + ') 채널 주소·로그인·데이터는 그대로 남아요.';
    const btn = bar.querySelector('button'), msg = bar.querySelector('[role=status]');
    btn.onclick = async () => {
      btn.disabled = true;
      msg.textContent = '업데이트 중… 1~2분 걸릴 수 있어요. 창을 닫지 마세요.';
      try {
        const r = await fetch(api + '/update', { method: 'POST' });
        if (!r.ok) { msg.textContent = await r.text(); btn.disabled = false; return; }
      } catch { msg.textContent = '현황판 서버에 연결하지 못했어요. 잠시 뒤 다시 눌러 주세요.'; btn.disabled = false; return; }
      msg.textContent = '새 버전을 받았어요. 서버를 다시 켜는 중…';
      for (let i = 0; i < 40; i++) { // 최대 80초 기다린 뒤 새로고침
        await new Promise(ok => setTimeout(ok, 2000));
        try { const v2 = await post('/version'); if (!v2.update) break; } catch {}
      }
      location.reload();
    };
  }).catch(() => {});
};
