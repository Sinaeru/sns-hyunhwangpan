// 모션 프롬프트 사전 탭: js/motion-prompts.json 이 있으면 보여 줌 (수강생용 배포본에는 없음)
const $ = s => document.querySelector(s);
const data = await fetch('js/motion-prompts.json').then(r => r.ok ? r.json() : null).catch(() => null) || { cats: [], effects: [] };
const list = $('#mpList'), q = $('#mpSearch'), sel = $('#mpCat');
let open = null;

sel.innerHTML = `<option value="all">전체 (${data.effects.length})</option>` +
  `<option value="pick">★ 처음이면 이것부터 (${data.effects.filter(e => e.pick).length})</option>` +
  data.cats.map(c => `<option value="${c.id}">${c.icon} ${c.name} (${data.effects.filter(e => e.cat === c.id).length})</option>`).join('');

async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); }
  catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
  const l = btn.textContent; btn.textContent = '✓ 복사됨'; setTimeout(() => btn.textContent = l, 1300);
}

function render() {
  const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const c = sel.value;
  const items = data.effects.filter(e =>
    (c === 'all' || (c === 'pick' ? e.pick : e.cat === c)) &&
    words.every(w => `${e.name} ${e.term} ${e.what} ${e.say} ${e.catName}`.toLowerCase().includes(w)));
  $('#mpCount').textContent = `${items.length}개`;
  list.replaceChildren(...items.map(e => {
    const li = document.createElement('li');
    li.className = 'mp-item';
    li.innerHTML = `<div class="mp-head"><span><b>${e.pick ? '★ ' : ''}${e.name}</b> <small class="muted">${e.term}</small><br><small class="muted">${e.what}</small></span><button>복사</button></div>`;
    const btn = li.querySelector('button');
    btn.onclick = ev => { ev.stopPropagation(); copy(e.prompt, btn); };
    li.onclick = () => {
      const pre = li.querySelector('pre');
      if (pre) { pre.remove(); open = null; return; }
      const p = document.createElement('pre'); p.className = 'mp-prompt'; p.textContent = e.prompt; li.appendChild(p);
      open = e.name;
    };
    if (open === e.name) li.click();
    return li;
  }));
}
q.addEventListener('input', render);
sel.addEventListener('change', render);
render();
