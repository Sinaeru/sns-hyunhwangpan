// 배포현황.html에 넣는 브라우저 코드
module.exports = function weekPanel(weeks, next, plans, api, h, names, categories, make, blogs = {}, blogText = id => id) {
  const panel = document.getElementById('weekplan');
  const form = panel.querySelector('#makeForm'), edit = panel.querySelector('#makeEdit');
  const message = panel.querySelector('#makeMessage');
  function showSettings(open) {
    panel.querySelector('#makeState').textContent = '전날 자동 제작: '+(make.on ? '켜짐 '+make.time : '꺼짐');
    form.hidden = !open;
    edit.setAttribute('aria-expanded', String(open));
    form.elements.enabled.checked = make.on;
    form.elements.clock.value = make.time;
    message.textContent = '';
  }
  showSettings(false);
  edit.onclick = () => showSettings(form.hidden);
  form.querySelector('button[type=button]').onclick = () => showSettings(false);
  form.onsubmit = async event => {
    event.preventDefault();
    const value = { on: form.elements.enabled.checked, time: form.elements.clock.value };
    edit.disabled = form.inert = true;
    message.textContent = '저장 중…';
    try {
      const r = await fetch(api+'/make', {method:'POST', body:JSON.stringify(value)});
      if (!r.ok) throw Error(await r.text() || '현황판 서버를 다시 시작하세요.');
      make = value;
      showSettings(false);
      message.textContent = '저장했어요.';
    } catch (e) { message.textContent = '저장 실패 · '+e.message; }
    finally { edit.disabled = form.inert = false; }
  };
  const box = panel.querySelector('section'), status = panel.querySelector('#weekStatus');
  const shift = n => new Date(Date.parse(week) + n * 86400000).toISOString().slice(0, 10);
  let week = sessionStorage.getItem('weekReturn') || next;
  sessionStorage.removeItem('weekReturn');
  let dirty = false, armed = false;
  const button = (action, label, cls = '') => '<button class="btn '+cls+'" data-action="'+action+'">'+label+'</button>';
  function row(x, i, locked) {
    const disabled = locked || x.planId ? ' disabled' : '';
    const input = (key, label, type = 'text') => '<input type="'+type+'" data-key="'+key+'" aria-label="'+label+
      '" placeholder="'+label+'" value="'+h(key === 'platforms' ? x.platforms.join(', ') : x[key])+'"'+disabled+'>';
    const cat = disabled || x.workId ? '<span class="chip">'+h(x.cat)+'</span>' :
      '<select class="chip" aria-label="카테고리" data-key="cat">'+[...new Set([x.cat,...categories])]
        .map(c => '<option>'+h(c)+'</option>').join('')+'</select>';
    return '<div class="wpRow" data-i="'+i+'">'+cat+input('title','제목')+'<select aria-label="계정" data-key="account"'+disabled+'>'+names.map(n=>'<option'+(n===x.account?' selected':'')+'>'+h(n)+'</option>').join('')+'</select>'+
      // 본블·부블: 계정에 블로그가 2개 이상일 때만 고르는 칸 (12-14 수강생 요청)
      ((blogs[x.account]||[]).length > 1 || x.blogId ? '<select aria-label="올릴 블로그" title="올릴 블로그" data-key="blogId"'+disabled+'>'+
        [['','블로그 아무거나'], ...(blogs[x.account]||[]).map(b => [b,blogText(b).replace(/ \(.*\)$/,'')]), ...(x.blogId && !(blogs[x.account]||[]).includes(x.blogId) ? [[x.blogId,x.blogId]] : [])]
        .map(([v,t]) => '<option value="'+h(v)+'"'+(v===(x.blogId||'')?' selected':'')+'>'+h(t)+'</option>').join('')+'</select>' : '<span></span>')+
      input('platforms','올릴 곳 (쉼표로 구분)')+
input('time','시간','time')+input('memo','메모')+
      '<span class="meta">'+h(x.source)+'</span>'+(disabled ? '' : button('remove','삭제','del'))+'</div>';
  }
  function draw() {
    const w = weeks[week], approved = w?.status === '승인됨', locked = approved || w?.making;
    document.getElementById('planCount').textContent = w?.items.length || '';
    const state = w?.making ? '만드는 중… · 완료 후 F5' : approved ? '승인됨 · '+new Date(w.approvedAt).toLocaleString('ko-KR') : w?.status || '초안 없음';
    status.textContent = week+' ~ '+shift(6)+' · '+state+(w?.error ? ' · ⚠ '+w.error : '');
    const actions = approved ? button('unapprove','승인 취소')+' 수정은 콘텐츠 관리의 캘린더에서 해 주세요.' :
      w?.making ? '' : button('save','💾 저장')+button('draft',w?.status || dirty ? '🤖 초안 다시 만들기' : '🤖 초안 만들기')+
      (w?.items.length ? button('approve','✅ 승인 → 캘린더에 넣기','pri') : '');
    let html = '<div class="calbar">'+button('prev','◀')+'<b>'+week+' ~ '+shift(6)+'</b>'+button('next','▶')+actions+'</div>'+
      '<div class="rn w" role="status"></div>';
    if (!approved && w?.items.some(x => x.planId)) html += '<p class="meta">이미 넣은 계획은 콘텐츠 관리의 캘린더에서 수정해 주세요. 재승인하면 새 항목만 추가돼요.</p>';
    for (let d = 0; d < 7; d++) {
      const date = shift(d);
      html += '<div class="wpDay" data-date="'+date+'"><div class="dh">'+date.slice(5)+' ('+'월화수목금토일'[d]+')'+
        (locked ? '' : button('add','+ 추가'))+'</div>';
      w?.items.forEach((x,i) => { if (x.date === date) html += row(x,i,locked); });
      html += '</div>';
    }
    const due = plans.filter(p => p.kind === '협업' && p.status !== '완료' && p.collab?.stage !== '결과 제출 완료' &&
      p.collab?.due >= week && p.collab.due <= shift(6)).sort((a,b) => a.collab.due.localeCompare(b.collab.due));
    box.innerHTML = html+'<div class="collab"><b>🤝 이번 주 마감 협업</b>'+
      (due.map(p => '<span class="dl">'+h(p.collab.due)+' · '+h(p.collab.brand)+' '+h(p.title)+'</span>').join('') || '없어요')+'</div>';
  }
  async function send(action, extra = {}) {
    const r = await fetch(api+'/weekplan',{method:'POST',body:JSON.stringify({action,week,...extra})});
    if (!r.ok) throw new Error(await r.text());
  }
  box.oninput = e => {
    const key = e.target.dataset.key;
    if (!key) return;
    const x = weeks[week].items[e.target.closest('.wpRow').dataset.i];
    x[key] = key === 'platforms' ? e.target.value.split(',').map(s => s.trim()).filter(Boolean) : e.target.value;
    dirty = true;
    armed = false;
    box.querySelector('[data-action=draft]').textContent = '🤖 초안 다시 만들기';
    if (key === 'account') { x.blogId = ''; draw(); } // 계정을 바꾸면 그 계정 블로그로 다시 그림
  };
  box.onclick = async e => {
    const action = e.target.dataset.action;
    if (!action) return;
    const msg = box.querySelector('[role=status]');
    const w = weeks[week] ||= { items: [] };
    if (action === 'draft' && (w.status || dirty) && !armed) {
      armed = true;
      e.target.textContent = '기존 초안을 바꿀까요? 한 번 더 클릭';
      return;
    }
    armed = false;
    if (action === 'prev' || action === 'next') {
      if (dirty) { msg.textContent = '주를 옮기기 전에 저장해 주세요.'; return; }
      week = shift(action === 'prev' ? -7 : 7);
      return draw();
    }
    if (action === 'remove' || action === 'add') {
      if (action === 'remove') w.items.splice(+e.target.closest('.wpRow').dataset.i, 1);
      else w.items.push({date:e.target.closest('.wpDay').dataset.date, cat:categories[0]||'', account:names[0]||'', platforms:['블로그'], title:'', memo:'', time:'', source:'직접'});
      dirty = true;
      return draw();
    }
    box.inert = true;
    try {
      if (action === 'draft') {
        await send(action,{force:!!w.status});
        weeks[week] = {making:true,items:[]};
      } else if (action === 'unapprove') {
        await send(action);
        w.status = '초안';
      } else {
        if (action === 'save' || dirty) await send('save',{items:w.items});
        if (action === 'approve') await send('approve');
        sessionStorage.setItem('weekReturn',week);
        location.reload();
        return;
      }
      dirty = false;
      draw();
    } catch (err) { msg.textContent = '처리하지 못했어요. '+err.message; }
    finally { box.inert = false; }
  };
  draw();
};

