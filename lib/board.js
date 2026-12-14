// 현황 페이지: 자동화 시스템\배포현황.html 을 다시 만든다 (make/run/check 끝날 때마다 호출)
// 자동 새로고침은 없음 (저장·가져오기 후에만 새로고침).
const fs = require('fs');
const path = require('path');
const { DATA } = require('./browser');
const { categories, accountNames } = require('./config');
const { readMailCands } = require('./collabimport');

const { manualStates } = require('./manual');
const weekplan = require('./weekplan');
const PORT = require('./config').port; // board_server.js (켜기/끄기·링크 저장), 기본 5181
const NAMES = { instagram: '인스타', naverclip: '클립 영상', tiktok: '틱톡', youtube: '유튜브' };
// 인스타는 묶음에 영상이 있으면 릴스, 아니면 피드
const nm = (p, m) => (p === 'instagram' ? (m.video ? '인스타 릴스' : '인스타 피드') : NAMES[p] || p);
const LOOK = {
  posted: ['게시됨', '#22804a', '#e6f6ec'],
  prepared: ['게시 대기', '#8a5a12', '#fff6e0'],
  ready: ['준비', '#777', '#f1f1f1'],
  error: ['오류', '#d64545', '#fdeaea'],
};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const PLAN_FILE = path.join(DATA, '콘텐츠계획.json');
const readWorks = () => { try { const w = JSON.parse(fs.readFileSync(path.join(DATA, '작업물목록.json'), 'utf8')); delete w._설명; return w; } catch { return {}; } };
const readPlans = () => { try { return JSON.parse(fs.readFileSync(PLAN_FILE, 'utf8')); } catch { return []; } };

function writeBoard() {
  const aiWarning = require('./ai').warning();
  const names = accountNames();
  const { getCollab, profileIds, loadAccount } = require('./config');
  const extraChannels = [];
  const channelData = accountNames().map(n => { try { return { name: n, profiles: loadAccount(n).profiles || {} }; } catch { return null; } }).filter(Boolean);
  for (const a of channelData) for (const c of (Array.isArray(a.profiles.extra) ? a.profiles.extra : [])) { const n = String(c.name || '').trim(); if (n && !extraChannels.includes(n) && !['인스타 피드', '인스타 릴스', '클립 영상', '클립 피드', '틱톡', '유튜브', '블로그', '맘카페'].includes(n)) extraChannels.push(n); }
  const settings = getCollab();
  const blogs = Object.fromEntries(names.map(name => [name, profileIds(name, 'naverblog')]));
  const blogLabel = Object.assign({}, ...names.map(n => require('./config').blogLabels(n))); // { 아이디: 별명 }
  const manualSites = settings.sites.filter(s => s.on && s.url);
  const activeSites = settings.sites.filter(s => s.on && !s.url).map(s => s.name);
  if (settings.mail.on) activeSites.push('네이버 메일');
  const scriptData = value => JSON.stringify(value).replace(/</g, '\\u003c');
  let weeks = {};
  try { weeks = weekplan.load().weeks; } catch (e) { console.error('주간 계획표', e.message); }
  const root = path.join(DATA, '배포');
  const items = fs.existsSync(root) ? fs.readdirSync(root).sort().reverse() : [];
  const bundles = []; // 캘린더용 요약
  const doneCards = []; // 게시 완료 → 작은 썸네일
  const cards = items.map((name) => {
    const dir = path.join(root, name);
    let m; try { m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); } catch { return ''; }
    const thumb = m.images?.[0] ? `<img src="배포/${encodeURI(name)}/${m.images[0]}">`
      : m.video ? `<video src="배포/${encodeURI(name)}/${m.video}#t=0.5" muted preload="metadata"></video>` : '';
    const chips = m.platforms.map((p) => {
      const [label, fg, bg] = LOOK[m.status[p]] || [m.status[p], '#777', '#f1f1f1'];
      return `<span class="chip" style="color:${fg};background:${bg}">${nm(p, m)} · ${label}</span>`;
    }).join('');
    const states = manualStates(dir, m);
    const mOn = states.map(({ label, on }) => [label, on]);
    const manual = states.map(({ label, url, on }) => {
      const [txt, fg, bg] = on ? LOOK.posted : ['직접 올리기', '#7c5ce6', '#f1edfd'];
      const chip = `<span class="chip" style="color:${fg};background:${bg}">${label} · ${txt}</span>`;
      return `<div class="man">${url ? `<a href="${esc(url)}" target="_blank">${chip}</a>` : chip}
        <button class="tg${on ? ' on' : ''}" data-b="${esc(name)}" data-k="${label}" data-on="${on ? 0 : 1}">${on ? '끄기' : '올렸어요'}</button>
        <form class="lk" data-b="${esc(name)}" data-k="${label}"><input name="u" placeholder="${label} 링크 붙여넣기" value="${esc(url)}"><button>저장</button></form></div>`;
    }).join('');
    const all = m.platforms.every((p) => m.status[p] === 'posted') && states.every(x => x.on);
    bundles.push({ name, date: name.slice(0, 10), account: m.account, title: m.title, done: all,
      st: [...m.platforms.map((p) => [nm(p, m), m.status[p] === 'posted']), ...mOn] });
    const report = fs.existsSync(path.join(dir, 'report.html')) ? `<a href="배포/${encodeURI(name)}/report.html">체크 리포트 보기</a>` : '체크 전';
    // 게시 완료된 묶음은 아래 '게시 완료' 칸에 작은 썸네일로만 (어둡게)
    if (all) {
      const href = fs.existsSync(path.join(dir, 'report.html')) ? `배포/${encodeURI(name)}/report.html` : '';
      const tip = `${m.account} · ${m.title} (${name.slice(0, 10)})`;
      doneCards.push(`<a class="mini" data-account="${esc(m.account)}"${href ? ` href="${href}" target="_blank"` : ''} title="${esc(tip)}">${thumb || '<div class="nt"></div>'}<span>${esc(m.title)}</span></a>`);
      return '';
    }
    return `<div class="card" data-account="${esc(m.account)}">${thumb}<div class="body">
      <div class="acc">${esc(m.account)}${all ? ' · ✅ 전부 게시 완료' : ''}</div>
      <div class="title">${esc(m.title)}</div><div class="chips">${chips}</div>${manual}
      <div class="meta">BGM: ${esc(m.bgm?.file?.replace(/-\d+\.mp3$/, '') || '없음')}<br>
      체크: ${m.checked ? esc(new Date(m.checked).toLocaleString('ko-KR')) : '아직 안 함'} · ${report}</div></div></div>`;
  }).filter(Boolean).join('\n');
  const html =`<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>자동배포 현황</title><style>
body{font-family:'Pretendard','Malgun Gothic',sans-serif;background:#f7f7f9;margin:0;color:#252530;font-size:14px}
h1{font-size:19px;margin:0 0 12px}.sub{color:#666673;font-size:12px;line-height:1.7;margin-top:auto}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px}
.card{background:#fff;border-radius:14px;box-shadow:0 2px 8px rgba(0,0,0,.06);overflow:hidden;display:flex}
.card.done{opacity:.75}.card img,.card video{width:96px;height:120px;object-fit:cover;flex:none;background:#eee}
.body{padding:12px 14px;min-width:0}.acc{font-size:12px;color:#7c5ce6;font-weight:bold}
.title{font-weight:bold;margin:4px 0 8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chip{display:inline-block;font-size:12px;padding:3px 8px;border-radius:20px;margin:0 4px 4px 0;font-weight:bold}
.meta{font-size:12px;color:#666673;margin-top:4px;line-height:1.6}a{color:#7c5ce6}
.man{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin:2px 0 6px}.man .chip{margin:0}
.man button{font:bold 12px 'Malgun Gothic',sans-serif;border:0;border-radius:20px;padding:4px 10px;cursor:pointer;background:#7c5ce6;color:#fff}
.man button.on{background:#eee;color:#777}.lk{display:flex;gap:4px;width:100%}
.lk input{flex:1;min-width:0;font-size:12px;padding:4px 8px;border:1px solid #ddd;border-radius:8px}.lk button{background:#7c5ce6}
#err{display:none;background:#fdeaea;color:#d64545;padding:8px 12px;border-radius:8px;margin-bottom:12px;font-size:13px}
h2{font-size:18px;margin:28px 0 10px}
.wk{margin:10px 0}.wk ul{margin:4px 0 0;padding-left:18px;columns:2;column-gap:28px}.wk li{margin:3px 0;break-inside:avoid}
.donebox{margin:22px 0 0;background:#f7f7f9;border-radius:12px;padding:10px 14px}
.donebox summary{cursor:pointer;font-weight:bold;color:#666;font-size:14px}.donebox summary span{font-weight:normal;font-size:12px;color:#666673}
.minis{display:flex;flex-wrap:wrap;gap:10px;margin-top:10px}
.mini{width:72px;text-decoration:none;color:#777;font-size:11px;line-height:1.3}
.mini img,.mini video,.mini .nt{width:72px;height:90px;object-fit:cover;border-radius:8px;display:block;background:#ccc;filter:brightness(.55) grayscale(.4)}
.mini:hover img,.mini:hover video{filter:none}.mini span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin-top:3px}
.calbar{display:flex;align-items:center;gap:8px;margin:0 0 10px}.calbar b{font-size:15px;min-width:170px;text-align:center}
.calbar button,.btn{font:bold 13px 'Malgun Gothic',sans-serif;border:0;border-radius:20px;padding:6px 14px;cursor:pointer;background:#fff;color:#7c5ce6;box-shadow:0 1px 4px rgba(0,0,0,.08)}
.btn.pri{background:#7c5ce6;color:#fff}.btn.del{background:#fdeaea;color:#d64545}
[hidden]{display:none!important}
#acct button[aria-pressed="true"]{background:#7c5ce6;color:white}
.cal{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px}
.day{background:#fff;border-radius:12px;min-height:170px;padding:8px;box-shadow:0 2px 8px rgba(0,0,0,.05);display:flex;flex-direction:column;gap:6px}
.day.today{outline:2px solid #7c5ce6}.day.past{background:#fbfafa}
.dh{display:flex;justify-content:space-between;align-items:center;font-size:13px;font-weight:bold;color:#555}
.dh.sun{color:#d64545}.dh.sat{color:#3b6fd4}
.add{border:0;background:#f1edfd;color:#7c5ce6;border-radius:50%;width:22px;height:22px;cursor:pointer;font-weight:bold}
.it{border-radius:8px;padding:6px 7px;font-size:12px;line-height:1.4;cursor:pointer;border-left:4px solid}
.it .t{font-weight:bold;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.it .a{font-size:11px;opacity:.85}.pt{display:inline-block;font-size:10px;padding:1px 5px;border-radius:8px;margin:2px 2px 0 0;background:rgba(255,255,255,.7)}
.pt.ok{background:#22804a;color:#fff}
.legend{font-size:12px;color:#666673;margin:8px 0 0}.legend span{display:inline-block;width:10px;height:10px;border-radius:3px;margin:0 4px 0 10px;vertical-align:-1px}
.collab{display:flex;flex-wrap:wrap;align-items:center;gap:6px;background:#fff;border-radius:12px;padding:10px 12px;margin:0 0 10px;box-shadow:0 2px 8px rgba(0,0,0,.05);font-size:13px}
.cc{border:0;border-radius:20px;padding:5px 10px;font:bold 12px 'Malgun Gothic',sans-serif;cursor:pointer;background:#f1edfd;color:#7c5ce6}.cc.late{background:#fdeaea;color:#d64545}
.money #msum{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center}.money .n{font-size:15px;font-weight:bold;color:#22804a}.money .n.w{color:#8a5a12}.money .n.g{color:#555}
.pay{font-size:11px;font-weight:bold;color:#2e7d4f;background:#e6f6ec;border-radius:8px;padding:4px 7px;cursor:pointer}.pay.w{color:#8a5a12;background:#fff6e0}
.dl{font-size:11px;font-weight:bold;color:#d64545;background:#fdeaea;border-radius:8px;padding:4px 7px;cursor:pointer}
.kd{font-size:10px;font-weight:bold;border-radius:6px;padding:0 4px;margin-right:3px;background:#fff;color:#7c5ce6}
.rn{font-size:11px;margin-top:3px;font-weight:bold;color:#22804a}.rn.w{color:#c0392b}
#ed{display:none;position:fixed;inset:0;padding:24px 0;overflow-y:auto;overscroll-behavior:contain;align-items:flex-start!important;background:rgba(0,0,0,.35);align-items:center;justify-content:center;z-index:9}
#ed form{margin:auto;box-sizing:border-box;background:#fff;border-radius:16px;padding:20px 22px;width:min(440px,92vw);display:flex;flex-direction:column;gap:10px;font-size:13px}
#ed label{display:flex;flex-direction:column;gap:4px;font-weight:bold;color:#555}
#ed input,#ed select,#ed textarea{font:13px 'Malgun Gothic',sans-serif;padding:7px 9px;border:1px solid #ddd;border-radius:8px}
#ed .row{display:flex;gap:8px}#ed .row label{flex:1}.pf{display:flex;flex-wrap:wrap;gap:6px 12px;font-weight:normal}
.pf label{flex-direction:row!important;align-items:center;font-weight:normal!important}
#ed .bt{display:flex;gap:8px;justify-content:flex-end;margin-top:4px}#ed .bt .del{margin-right:auto}
#ed form{padding-bottom:0;gap:14px;width:min(490px,94vw)}
#ed [hidden]{display:none!important}
#ed label{font-size:13px;gap:6px;min-width:0}
#ed input:not([type=checkbox]),#ed select,#ed textarea{background:#f4f5f7;border:1px solid transparent;border-radius:11px;padding:11px;min-width:0;max-width:100%;box-sizing:border-box}
#ed .major input{font-size:16px;padding:13px 9px}
#ed details{border-top:1px solid #eee;padding-top:12px}
#ed summary{cursor:pointer;font-weight:bold;color:#414151}
#ed .fields{display:grid;grid-template-columns:minmax(0,1fr);gap:13px;margin-top:13px}
#ed .switch{flex-direction:row;align-items:center;cursor:pointer}
#ed #costToggle{appearance:none;width:38px;height:22px;border:0;border-radius:20px;padding:3px;background:#ccc;cursor:pointer}
#costToggle:before{content:'';display:block;width:16px;height:16px;background:white;border-radius:50%}
#ed #costToggle:checked{background:#7956db}
#costToggle:checked:before{transform:translateX(16px)}
#ed .bt{position:sticky;bottom:-24px;z-index:2;background:white;padding:12px 0;border-top:1px solid #eee}
#ed .pf{align-items:center}


#ed #morePf{order:99;color:#7051c3;cursor:pointer;border:0;background:none;font-weight:bold}
#ed .limited label:not(.primaryPf),#ed .limited [name=pfx]{display:none!important}
#ed #memoBox summary{list-style:none}
#ed #memoBox[open] summary span{display:none}
#ed textarea{width:100%;margin-top:8px;resize:vertical}
@media(max-width:450px){#ed form{padding-inline:12px}#ed .major input[type=date]{font-size:13px;padding:12px 3px}#ed #wrow{flex-direction:column}}
#weekplan{font-size:13px}
#weekStatus{color:#686877;overflow-wrap:anywhere}

#weekplan .calbar{flex-wrap:wrap;margin-top:12px}
#weekplan .dl{cursor:default}
.wpDay{background:white;border-radius:12px;padding:8px 12px;margin:8px 0}
.wpRow{display:grid;grid-template-columns:96px 2.6fr 1fr 1.5fr 2fr 116px 1.5fr 42px 56px;align-items:center;gap:6px;margin-top:6px}
.wpRow input,.wpRow select{min-width:0;font:13px 'Malgun Gothic',sans-serif;border:1px solid #ddd;border-radius:8px;padding:6px}
.wpRow .chip{background:#f1edfd;color:#7c5ce6;border:0;text-align:center;margin:0}


aside{position:fixed;inset:0 auto 0 0;width:240px;box-sizing:border-box;background:white;border-right:1px solid #ebebf0;padding:30px 18px;display:flex;flex-direction:column;overflow:auto}
aside h1,.sub,nav small{padding:0 12px}
nav small{display:block;color:#666673;font-weight:600;margin:26px 0 9px}
nav button,.tabs button,.task{background:none;border:none;color:#535360;cursor:pointer;font:inherit;font-weight:600}
nav button{display:flex;align-items:center;gap:10px;width:100%;padding:13px 12px;border-radius:10px;text-align:left;margin:2px 0}
nav button:hover,.task:hover,tbody tr:hover{background:#f8f7fc}
nav button[aria-current]{background:#efeafd;color:#5b3fc4}
nav i{margin-left:auto;background:#f2f2f6;color:#71717e;border-radius:20px;padding:2px 7px;font-style:normal;font-size:12px}
nav i:empty{display:none}nav [aria-current] i{background:white;color:inherit}
main{margin-left:240px;padding:clamp(18px,3vw,48px)}
main>section{max-width:1480px;margin:auto;padding:clamp(18px,2.2vw,36px);background:white;border-radius:16px;box-shadow:0 3px 18px #25234408}
.head,.head h2,.tabs,.options{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.mk{display:flex;gap:14px;padding:14px 0;border-bottom:1px solid #eee}.mkd{min-width:74px;font-weight:bold;color:#444}.mkd small{display:block;font-weight:normal;color:#555}.mkd.now{color:#6B4EE6}.mkd.late{color:#b42318}.mkb{flex:1;min-width:0}.mkt{font-weight:600;margin-bottom:2px}.mks{margin:6px 0;font-size:14px}.mka{display:flex;gap:8px;flex-wrap:wrap}.mka a.btn{text-decoration:none}.mkm{margin-top:10px;background:#f7f5fd;border-radius:12px;padding:12px}.mkm label{display:block;margin:0 0 10px}.mkm textarea{width:100%;box-sizing:border-box;padding:8px}
.head{margin-bottom:22px}.head h2{margin:0 auto 0 0;font-size:20px}
.head em{font-style:normal;background:#f1edfd;border-radius:12px;padding:9px;line-height:22px}
main button,main .btn,main .calbar button,main .man button,.wpRow input,.wpRow select{font-family:inherit}
main button:hover{filter:brightness(.965)}
main .btn:not(.del),.calbar button{padding:9px 13px;border-radius:10px;box-shadow:none;background:#f6f6fa;color:#494955}
main .btn.pri:not(.del){background:#7c5ce6;color:white}
.calbar{flex-wrap:wrap}.calbar b{min-width:110px}
.options{color:#757582;font-size:13px;margin:16px 0}
.options .calbar{margin:0}.options button{border-radius:24px;padding:7px 13px}
.options [aria-pressed=true]{background:#f1edfd;color:#7c5ce6}
.tabs{gap:26px;border-bottom:1px solid #ededf2;margin-bottom:22px}
.tabs button{padding:0 4px 13px;color:#82828e;border-bottom:2px solid transparent}
.tabs [aria-pressed=true]{border-color:#7c5ce6;color:#20202a;font-weight:750}
.scroll{overflow:auto;padding:4px}.cal{min-width:875px}.day{overflow-wrap:anywhere}
.day,.wpDay,.task,.collab{box-shadow:0 1px 6px #24213809;border:1px solid #efeff4}
.wpRow .btn{padding:6px}.wpDay{padding:13px}
.grid{grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr))}
.collab{padding:16px;gap:12px;margin-bottom:16px}
#todayStats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:8px}#todayStats .st{cursor:default!important;text-align:center}#todayStats .st:nth-child(4){background:#f3f0fb;color:#5b3fc4}.tsec{font-size:14px;margin:18px 0 8px;display:flex;gap:6px;align-items:center}.tsec span{background:#eef0f4;border-radius:10px;padding:0 8px;font-size:12px}.tnone{color:#666673;font-size:13px;margin:0 0 4px 4px}
#partnerStats{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:16px}
#partnerStats button,#todayStats .st{background:#fff0f5;color:#bc3268;border:2px solid transparent;border-radius:14px;padding:13px 2px;font-size:13px;font-weight:bold;cursor:pointer}
#partnerStats button:nth-child(2),#todayStats .st:nth-child(2){background:#fff4e6;color:#b35108}
#partnerStats button:nth-child(3),#todayStats .st:nth-child(3){background:#edf5ff;color:#2761bf}
#partnerStats button[aria-pressed=true]{border-color:currentColor}
#partnerStats strong,#todayStats strong{display:block;font-size:24px;margin-top:4px}
#clist{display:grid;width:100%;gap:10px}
.partnerCard{display:flex;align-items:center;gap:13px;border:1px solid #e9e9ef;border-radius:14px;padding:0 14px}
.partnerCard:hover{background:#faf9ff;border-color:#dcd3ff}
.partnerCard button{cursor:pointer;background:none}
.partnerCard .finish{flex:none;width:28px;height:28px;border-radius:50%;border:2px solid #cbc7da;color:#7355cc;padding:0}
.finish:hover:before,.finish:focus-visible:before{content:'✓'}
#clist .cc{flex:1;text-align:left;border-radius:0;padding:15px 0;min-width:0;overflow-wrap:anywhere;color:#7355cc}
#clist .late{color:#cc3535}
#clist small{font-weight:400;font-size:12px;color:#737384;margin-left:9px}
#clist strong{display:block;font-size:16px;color:#292938;margin:6px 0}
#clist span{display:inline-block;background:#f1f2f7;color:#545467;border-radius:7px;padding:4px 7px;margin:2px 5px 0 0;font-weight:400}
#clist .waiting{background:#edf5ff;color:#2761bf}
#mlist,#mlist>div{min-width:0;flex-wrap:wrap}#mlist>div{padding:8px 0}
#msum{width:100%;color:#666673}
.task{width:100%;border-radius:12px;padding:17px;display:flex;align-items:center;text-align:left;gap:10px;flex-wrap:wrap;margin-bottom:10px}
.task strong{flex:1 1 180px;font-size:15px;overflow-wrap:anywhere}
.task small,.quiet{color:#666673;font-size:13px;font-weight:400}
.task:after{content:'›';color:#9898aa;font-size:20px}
.tag{display:inline-block;padding:5px 10px;border-radius:24px;background:#f1edfd;color:#7050ce;font-size:12px;font-weight:600;white-space:nowrap}
.tag.warn{background:#fdeaea;color:#d64545}
.blank{text-align:center;padding:54px 0;color:#757582}
table{border-collapse:collapse;width:100%;min-width:620px;text-align:left;font-size:13px}
th,td{padding:14px 10px}th{background:#f7f7fa;color:#727280}td{border-bottom:1px solid #eeeef4}
tbody tr{cursor:pointer}td:first-child{white-space:nowrap}td:nth-child(2){width:35%;overflow-wrap:anywhere;font-weight:bold}
td .tag{margin:2px}
@media(max-width:1200px){.wpRow{grid-template-columns:1fr 2fr;border-top:1px solid #eee;padding-top:8px}}
@media(max-width:860px){
 aside{position:sticky;top:0;z-index:4;width:auto;padding:10px 12px;border:0;border-bottom:1px solid #eee}
 aside h1{font-size:16px;margin:0 0 6px}nav{display:flex;overflow-x:auto;gap:4px}
 nav small,.sub{display:none}nav button{width:auto;white-space:nowrap;padding:10px;gap:6px}
 main{margin:0;padding:12px}main>section{padding:16px}.head{gap:8px}.head h2{width:100%}
 .calbar button{padding:8px}.calbar b{min-width:0}.task{padding:12px}
}
</style></head><body>
<aside><h1>📋 콘텐츠 관리</h1>
<nav aria-label="작업 화면">
<small>오늘</small>
<button data-view="today">🏠 오늘 할 일<i id="todayCount"></i></button>
<small>콘텐츠 제작</small>
<button data-view="planning">📝 기획<i id="planCount"></i></button>
<button data-view="making">✏️ 콘텐츠 만들기<i id="makingCount"></i></button>
<button data-view="content">📅 콘텐츠 관리</button>
<button data-view="bundles">📦 콘텐츠 묶음<i id="bundleCount"></i></button>
<small>SNS 운영</small>
<button data-view="partners">🤝 협업·정산<i id="partnerCount"></i></button>
<button data-view="channels">⚙️ 내 채널</button>
</nav>
<div class="sub">마지막 갱신<br>${new Date().toLocaleString('ko-KR')}<br>F5로 새로고침</div></aside>
<main>
${aiWarning ? '<p role="alert">⚠ ' + esc(aiWarning) + '</p>' : ''}
<div id="updateBar" class="collab" style="display:block;margin-bottom:16px;border:2px solid #6B4EE6" hidden></div>
<div id="err">저장 프로그램이 꺼져 있어요. 1분쯤 뒤 다시 눌러 주세요 (자동으로 다시 켜져요).</div>
<section id="today">
<header class="head"><h2><em>🏠</em>오늘 할 일</h2><span class="quiet" id="todayDate"></span></header>
<div id="todayStats"><div class="st">오늘 협업 마감<strong>0</strong></div><div class="st">오늘 발행할 협업<strong>0</strong></div><div class="st">오늘 입금 예정<strong>0</strong></div><div class="st">오늘 계획된 글<strong>0</strong></div></div>
<div id="tasks"></div>
</section>
<section id="planning" hidden>
<div id="weekplan"><header class="head"><h2><em>📝</em>다음 주 계획표</h2><span id="weekStatus"></span></header>
<details class="collab" style="display:block;margin:8px 0 14px"><summary style="cursor:pointer"><b>✍️ 카테고리와 주제 기준</b> <span class="quiet">— 클로드가 이 내용을 보고 다음 주 주제를 찾아요</span></summary>
<p style="margin:10px 0 6px"><b>매주 규칙적으로 어떤 작업을 하고 싶으신가요?</b> <span class="quiet">여러 개 고르면 한 묶음으로 같이 만들어요</span></p><div id="topicWorks" style="display:flex;gap:6px;flex-wrap:wrap"></div>
<div id="topicBody" hidden><div id="topicRows"></div><button type="button" class="btn" id="topicAdd">+ 카테고리 추가</button></div> <button type="button" class="btn pri" id="topicSave">저장</button> <span role="status" id="topicMsg"></span></details>
<div class="calbar"><b id="makeState"></b><button class="btn" id="makeEdit" aria-expanded="false">시간 설정</button><span class="quiet">승인한 계획과 🤖 자동 제작을 체크한 글을, 정한 시간(올릴 날 전날 새벽)에 클로드가 만들어 클로드 앱 문서와 콘텐츠 묶음으로 준비해 둬요. 컴퓨터가 켜져 있어야 해요.</span>
<form id="makeForm" hidden><label><input type="checkbox" name="enabled"> 켜기</label>
<label>매일 <input type="time" name="clock" required></label> <button class="btn pri">저장</button>
<button type="button" class="btn">취소</button></form><span role="status" id="makeMessage"></span></div>
<section></section></div>
</section>
<section id="making" hidden>
<header class="head"><h2><em>✏️</em>콘텐츠 만들기</h2><span class="quiet">아직 콘텐츠 묶음이 없는 계획 · 날짜순</span></header>
<p class="quiet" style="margin-top:-10px">[🤖 지금 만들기]를 누르면 클로드가 글(협업은 초안과 촬영 리스트)을 써요. 사진을 찍었으면 [📷 사진·영상 넣기]로 올리면 콘텐츠 묶음이 만들어져 계획에 연결돼요.</p>
<div id="makingList"></div>
</section>
<section id="content" hidden>
<header class="head"><h2><em>📅</em>콘텐츠 관리</h2><button class="btn" id="refresh">🔄 배포 새로고침</button></header>
<div class="tabs"><button aria-pressed="true" aria-controls="calendarView">캘린더</button><button aria-pressed="false" aria-controls="listView">리스트</button></div>
<div class="calbar"><button id="prev">◀ 지난주</button><b id="wk"></b><button id="next">다음주 ▶</button><button id="thisw">이번 주</button><span style="flex:1"></span><span id="rmsg" class="quiet">블로그·클립 피드에 올라간 글 찾기</span></div>
<div id="contentOptions"><div class="options" id="accountOptions">계정 <div class="calbar" id="acct" role="group" aria-label="계정 필터"><button>전체</button>${names.map(n => '<button>'+esc(n)+'</button>').join('')}</div></div></div>
<div id="calendarView"><div class="scroll"><div class="cal" id="cal"></div></div>
<div class="legend">상태:<span style="background:#9b8fc9"></span>기획<span style="background:#e0a33a"></span>제작중<span style="background:#3b82f6"></span>예약<span style="background:#22804a"></span>완료 ·초록 칩 = 그 플랫폼 게시됨</div><p class="quiet">날짜의 [+]로 기획을 추가하고 항목을 눌러 수정하세요.</p></div>
<div id="listView" hidden>
<div class="options">상태<div id="statusFilters" class="calbar" role="group" aria-label="상태 필터"><button>전체</button><button>기획</button><button>제작중</button><button>예약</button><button>완료</button></div></div>
<div class="scroll"><table><thead><tr><th>날짜</th><th>제목</th><th>계정</th><th>상태</th><th>올릴 곳</th></tr></thead><tbody id="planRows"></tbody></table></div>
<p class="blank" id="noRows">이번 주에 조건에 맞는 계획이 없어요.</p></div>
</section>
<section id="bundles" hidden>
<header class="head"><h2><em>📦</em>콘텐츠 묶음</h2><span class="quiet">아직 다 안 올라간 것</span><button class="btn pri" id="vbToggle" type="button">🎬 영상으로 묶음 만들기</button></header>
<form id="vbForm" class="collab" style="display:block;margin-bottom:16px" hidden>
<b>🎬 영상 하나를 여러 채널에 (미러링)</b>
<p class="quiet" style="margin:4px 0 10px">영상을 고르고 캡션과 올릴 곳을 정하면 콘텐츠 묶음이 만들어져요. 그다음 계획 창에서 이 묶음을 연결하고 &#39;예약&#39;하면 올라가요.</p>
<label style="display:block;margin:8px 0">계정 <select name="account" style="padding:6px"></select></label>
<label style="display:block;margin:8px 0">영상 파일 <input type="file" name="video" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm"></label>
<label style="display:block;margin:8px 0">제목 (유튜브·클립 제목, 비우면 캡션 첫 줄)<input name="title" maxlength="90" style="width:100%;box-sizing:border-box;padding:8px;margin-top:4px"></label>
<label style="display:block;margin:8px 0">캡션 <span id="vbTags" class="quiet">해시태그 0/5</span><textarea name="caption" rows="4" style="width:100%;box-sizing:border-box;padding:8px;margin-top:4px" placeholder="캡션과 해시태그 (5개까지)"></textarea></label>
<div style="margin:8px 0">자동으로 올릴 곳 <label><input type="checkbox" name="vp" value="instagram" checked>인스타 릴스</label> <label><input type="checkbox" name="vp" value="naverclip" checked>클립 영상</label> <label><input type="checkbox" name="vp" value="tiktok">틱톡</label> <label><input type="checkbox" name="vp" value="youtube">유튜브 쇼츠</label></div>
<p class="quiet" id="vbManual" style="margin:4px 0 10px"></p>
<button class="btn pri">묶음 만들기</button> <span role="status" id="vbMsg"></span>
</form>
<div id="bundleOptions"></div>
<div class="grid">${cards}</div>
<p id="empty" style="color:#666673">올릴 콘텐츠 묶음이 없어요.</p>
${doneCards.length ? `<details class="donebox"><summary>✅ 게시 완료 <b id="doneCount">${doneCards.length}</b>개 <span>(눌러서 펼치기 · 썸네일을 누르면 체크 리포트)</span></summary><div class="minis">${doneCards.join('')}</div></details>` : ''}
${(() => { const w = readWorks(); const cats = Object.keys(w).filter(k => Array.isArray(w[k]) && w[k].length); const n = cats.reduce((a, k) => a + w[k].length, 0); return n ? `<details class="donebox" open><summary>🗂 클로드 앱 작업물 <b>${n}</b>개 <span>(클로드 앱에서 만든 글·캐러셀 페이지)</span></summary>${cats.map(k => `<div class="wk"><b>${esc(k)}</b> <span class="quiet">${w[k].length}편</span><ul>${w[k].slice().reverse().map(x => `<li><span class="quiet">${esc(x[0] || '')}</span> <a target="_blank" rel="noopener" href="https://claude.ai/artifact/${encodeURIComponent(x[2] || '')}">${esc(x[1] || '')}</a></li>`).join('')}</ul></div>`).join('')}</details>` : `<p class="quiet" style="margin-top:22px">🗂 클로드 앱 작업물이 아직 없어요. 계획 창 '작업물 연결'의 [🔄 클로드 앱 작업물 불러오기]로 가져올 수 있어요.</p>`; })()}
</section>
<section id="channels" hidden>
<header class="head"><h2><em>⚙️</em>내 채널 주소</h2></header>
<div id="channelForms"></div>
</section>
<section id="partners" hidden>
<header class="head"><h2><em>🤝</em>협업·정산</h2><button class="btn" id="siteToggle">사이트 설정</button><button class="btn" id="imp">📥 협업 가져오기</button><button class="btn pri" id="addc">+ 협업 추가</button></header>
<div id="partnerStats"><button type="button" aria-pressed="false">오늘 협업 마감<strong>0</strong></button><button type="button" aria-pressed="false">오늘 발행할 협업<strong>0</strong></button><button type="button" aria-pressed="false">정산 대기<strong>0</strong></button></div>
<form id="sitePanel" hidden>
<div class="collab" style="display:block">
<b>사이트 설정</b><div id="siteRows"></div>
<button type="button" class="btn" id="siteNew">+ 직접 확인할 사이트 추가</button>
<p><label><input type="checkbox" id="mailOn"> 네이버 메일 협찬 메일 찾기 · 자동 읽기 지원</label></p>
<label>메일 제목 검색어 (쉼표로 구분)<input style="width:100%;padding:8px;margin:8px 0" id="mailWords"></label>
<button class="btn pri">설정 저장</button> <span role="status" id="siteMsg"></span>
</div></form>
<p class="quiet" id="imsg">자동 읽기 · ${esc(activeSites.join(', ') || '꺼짐')}</p>
${manualSites.length ? '<div class="collab"><b>직접 확인할 사이트</b>'+manualSites.map(s => '<a class="btn" target="_blank" rel="noopener noreferrer" href="'+esc(s.url)+'">'+esc(s.name)+' ↗</a>').join('')+'</div>' : ''}
<div class="collab"><b id="partnerTitle">진행 중인 협업</b><div id="clist"></div></div>
<div class="collab" id="mbox" style="display:none"><b id="mtog" style="cursor:pointer">📧 메일로 온 협찬</b><span style="font-size:12px;color:#666673">진행할 건 [추가], 아닌 건 [무시]</span><div id="mlist" style="display:flex;flex-direction:column;gap:4px;width:100%"></div></div>
<div class="collab money"><b>💰 협업 정산</b><button class="btn" id="mprev">◀</button><b id="mlabel"></b><button class="btn" id="mnext">▶</button><span id="msum"></span></div>
</section>
</main>
<div id="ed"><form id="ef">
<b style="font-size:16px" id="etitle">기획 추가</b>
<label>종류<select name="kind"><option value="기획물">기획물 (주간 계획표)</option><option value="수시글">자유 글 (그때그때)</option><option value="협업">협업</option></select></label>
<div id="cb" hidden><label>업체·브랜드<input name="brand" placeholder="예) 더순해"></label></div>
<div class="major"><label>주제 / 제목<input name="title" placeholder="예) 아기띠 10종 비교"></label></div>
<div class="row major"><label>날짜 (올릴 날)<input type="date" name="date" required></label><label id="dueLabel" hidden>게시 마감일<input type="date" name="due"></label></div>
<div id="dueWarn" class="rn w" role="alert" style="display:none"></div>
<details id="publishBox"><summary>📤 올릴 곳 · 자동배포</summary><div class="fields">
<div><b>올릴 곳</b><div class="pf" id="pfBox"><button id="morePf" type="button">더보기</button>${['블로그', '인스타 릴스', '인스타 피드', '클립 영상', '클립 피드', '틱톡', '유튜브', '맘카페', ...extraChannels].map((p) => `<label><input type="checkbox" name="pf" value="${esc(p)}">${esc(p)}</label>`).join('')}<label><input type="checkbox" name="pfo">기타</label><input name="pfx" placeholder="직접 입력 (쉼표로 여러 개)" style="display:none;flex:1;min-width:140px"></div></div>
<label>자동배포 예약 시간<input type="time" name="time"><span style="font-weight:normal"><input type="checkbox" name="auto" style="width:auto;vertical-align:-2px"> 자동배포 예약하기</span></label>
<div id="amRow"><span style="font-weight:normal"><input type="checkbox" name="autoMake" style="width:auto;vertical-align:-2px"> <span id="amTxt">🤖 글이 없으면 전날 새벽에 자동 제작</span></span>${require('./config').getMake().on ? '' : ' <span class="quiet">(지금 자동 제작이 꺼져 있어요 · 기획 화면에서 켜요)</span>'}
<label id="amCat" style="margin-top:10px">제작법 (카테고리)<select name="mcat">${categories.map(n => '<option>' + esc(n) + '</option>').join('')}</select></label></div>
<div class="row"><label>계정<select name="account">${names.map(n => '<option>'+esc(n)+'</option>').join('')}</select></label>
<label hidden>상태<select name="status"><option>기획</option><option>제작중</option><option>예약</option><option>완료</option></select></label></div>
<label id="blogChoice">올릴 블로그<select name="blogId"></select></label>
<label id="kwrow">블로그 키워드 3개<span style="font-weight:normal;color:#666673">(띄어쓰기로 구분 · 비워두면 제목에서 자동 · 3개 중 2개가 블로그 제목에 있으면 올린 걸로 체크)</span><input name="kw" placeholder="예) 아기띠 비교 포그내"></label>
<div id="bstat" style="font-size:12px;display:none"></div>
<label>연결할 콘텐츠 묶음<select name="bundle"><option value="">(아직 없음)</option>${items.map((n) => `<option>${esc(n)}</option>`).join('')}</select></label>
<div id="pst" style="display:flex;flex-direction:column;gap:4px;font-size:12px"></div>
</div></details>
<details id="infoBox" hidden><summary>🤝 협업 정보</summary><div class="fields">
<label>체험단 사이트<input name="site" list="sites" placeholder="예) 레뷰"></label>
<datalist id="sites">${settings.sites.map(s=>'<option>'+esc(s.name)+'</option>').join('')}<option>메일</option><option>직접 연락</option></datalist>
<label>진행 단계<select name="stage"><option>선정</option><option>제품 받음</option><option>작성 중</option><option>검수 요청</option><option>게시 완료</option><option>결과 제출 완료</option></select></label>
<label>캠페인 링크<input name="curl" placeholder="https://..."></label>
<a id="clink" target="_blank" style="display:none;font-size:12px">캠페인 페이지 열기 ↗</a></div>
</details>
<details id="costBox" hidden><summary>💰 고료 · 정산</summary>
<label class="switch" style="margin-top:12px"><input type="checkbox" role="switch" id="costToggle">비용 관리</label>
<div class="fields" id="costFields" hidden>
<div class="row"><label>고료 (원)<input name="fee" type="number" min="0" step="1" placeholder="0"></label><label>제품 가격 (원)<input name="price" type="number" min="0" step="1" placeholder="0"></label></div>
<div class="row"><label>정산 예정일<input type="date" name="payDate"></label><label style="justify-content:flex-end" id="paidRow"><span><input type="checkbox" name="paid" style="width:auto;vertical-align:-2px"> 정산 받았어요</span></label></div>
</div></details>
<details id="workBox"><summary>📁 작업물 연결</summary><div class="fields">
<div class="row" id="wrow"><label>1차 카테고리<select name="wcat"><option value="">(직접 입력)</option>${[...categories, ...(readWorks()['기타'] && !categories.includes('기타') ? ['기타'] : [])].map(n => '<option>'+esc(n)+'</option>').join('')}</select></label>
<label style="flex:2">작업물 고르기<select name="work"><option value="">먼저 1차 카테고리를 골라요</option></select></label></div>
<div id="wimp" style="font-size:12px;display:flex;flex-wrap:wrap;gap:6px;align-items:center"><span style="color:#666673">목록에 없나요?</span><b>🔄 클로드 앱 작업물 불러오기</b><span style="color:#666673">기간</span><input type="date" id="wfrom"> ~ <input type="date" id="wto"><button type="button" class="btn" id="wgo">클로드코드에 붙여 넣을 말 복사</button><span id="wmsg" role="status"></span></div>
<a id="wlink" target="_blank" style="display:none;font-size:12px">작업물 페이지 열기 ↗</a>
</div></details>
<details id="memoBox"><summary><span>+ </span>메모</summary><textarea aria-label="메모" name="memo" rows="3" placeholder="훅, 대본 아이디어, 협찬 필수 키워드·해시태그·가이드 등"></textarea></details>
<button type="button" class="btn pri" id="cdone" style="display:none;margin-top:10px;width:100%">✅ 협업 끝 (결과 제출 완료로 저장)</button>
<div class="bt"><button type="button" class="btn del" id="edel">삭제</button><button type="button" class="btn" id="ecancel">취소</button><button class="btn pri">저장</button></div>
</form></div>
<script>
const API='http://127.0.0.1:${PORT}';
const DATAURL=${JSON.stringify(require('url').pathToFileURL(DATA).href)};
const PLANS=${JSON.stringify(readPlans()).replace(/</g, '\\u003c')};
const WORKS=${JSON.stringify(readWorks()).replace(/</g, '\\u003c')};
const BUNDLES=${JSON.stringify(bundles).replace(/</g, '\\u003c')};
const MAILS=${JSON.stringify(readMailCands()).replace(/</g, '\\u003c')};
const err=()=>document.getElementById('err').style.display='block';
const post=async(u,b)=>{try{const r=await fetch(API+u,{method:'POST',body:JSON.stringify(b)});if(!r.ok)throw 0;location.reload()}catch{err()}};
const send=(b)=>post('/mark',b);
document.querySelectorAll('.tg').forEach(t=>t.onclick=()=>send({bundle:t.dataset.b,key:t.dataset.k,on:t.dataset.on==='1'}));
document.querySelectorAll('.lk').forEach(f=>f.onsubmit=e=>{e.preventDefault();send({bundle:f.dataset.b,key:f.dataset.k,url:f.u.value.trim()})});
// ---- 주간 캘린더 ----
const COL={기획:'#9b8fc9',제작중:'#e0a33a',예약:'#3b82f6',완료:'#22804a'};
const BG={기획:'#f3f0fb',제작중:'#fdf4e3',예약:'#e8f0fe',완료:'#e6f6ec'};
const h=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const ymd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
let off=parseInt(location.hash.slice(1))||0;
const filters=[...document.querySelectorAll('#acct button')];
let acct='전체';
try{const saved=localStorage.getItem('acctFilter');if(filters.some(b=>b.textContent===saved))acct=saved}catch{}
const matchesAccount=x=>acct==='전체'||x.account===acct;
function filterCards(){
  filters.forEach(b=>b.setAttribute('aria-pressed',String(b.textContent===acct)));
  document.querySelectorAll('[data-account]').forEach(el=>el.hidden=!matchesAccount(el.dataset));
  document.getElementById('empty').hidden=!!document.querySelector('.card:not([hidden])');
  const done=document.querySelector('.donebox');
  if(done){
    const count=done.querySelectorAll('.mini:not([hidden])').length;
    {const dc=document.getElementById('doneCount');if(dc)dc.textContent=count}
    done.hidden=!count;
  }
}
filters.forEach(b=>b.onclick=()=>{
  acct=b.textContent;
  try{localStorage.setItem('acctFilter',acct)}catch{}
  filterCards();draw();
});
const byId=id=>document.getElementById(id);
const menu=[...document.querySelectorAll('nav button')];
function showView(view){
  if(!menu.some(b=>b.dataset.view===view))view='today';
  menu.forEach(b=>{
    const active=b.dataset.view===view;
    byId(b.dataset.view).hidden=!active;
    if(active)b.setAttribute('aria-current','page');
    else b.removeAttribute('aria-current');
  });
  byId(view==='bundles'?'bundleOptions':'contentOptions').append(byId('accountOptions'));
  if(view==='today')drawToday();
}
menu.forEach(b=>b.onclick=()=>{
  showView(b.dataset.view);
  try{localStorage.setItem('boardView',b.dataset.view)}catch{}
  window.scrollTo(0,0);
});
const tabs=document.querySelectorAll('.tabs button');
tabs.forEach(tab=>tab.onclick=()=>tabs.forEach(b=>{
  b.setAttribute('aria-pressed',String(b===tab));
  byId(b.getAttribute('aria-controls')).hidden=b!==tab;
}));
const statusButtons=document.querySelectorAll('#statusFilters button');
let listStatus='전체';
statusButtons.forEach(b=>b.onclick=()=>{listStatus=b.textContent;draw()});
const planStatus=p=>DONEB.has(p.bundle)?'완료':p.status;
const chronological=(a,b)=>(a.date||'').localeCompare(b.date||'')||(a.time||'99').localeCompare(b.time||'99');
const tag=t=>'<span class="tag">'+h(t)+'</span>';
function drawList(plans,start,end){
  statusButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.textContent===listStatus)));
  const rows=plans.filter(p=>p.date>=start&&p.date<=end&&(listStatus==='전체'||planStatus(p)===listStatus)).sort(chronological);
  byId('noRows').hidden=!!rows.length;
  byId('planRows').innerHTML=rows.map(p=>{
    const bundle=BUNDLES.find(b=>b.name===p.bundle);
    const platforms=new Set([...(p.platforms||[]),...(bundle?.st||[]).map(x=>x[0])]);
    return '<tr tabindex="0"><td>'+h(p.date)+' '+h(p.time)+'</td><td>'+h(p.title||p.collab?.brand||'')+'</td><td>'+h(p.account)+'</td><td>'+tag(planStatus(p))+'</td><td>'+[...platforms].map(tag).join(' ')+'</td></tr>';
  }).join('');
  byId('planRows').querySelectorAll('tr').forEach((row,i)=>{
    row.onclick=()=>open(rows[i]);
    row.onkeydown=e=>{if(e.key==='Enter')row.click()};
  });
}
function drawToday(){
  const now=new Date(),today=ymd(now),tasks=byId('tasks');
  byId('todayDate').textContent=now.toLocaleDateString('ko-KR',{dateStyle:'full'});
  tasks.replaceChildren();
  const all=PLANS.slice().sort(chronological),co=p=>p.kind==='협업'&&p.collab;
  const missed=p=>planStatus(p)==='예약'&&p.run?.state!=='done'&&p.run?.state!=='running'&&((p.date&&p.date<today)||(p.date===today&&p.time&&new Date(today+'T'+p.time)<now));
  const groups=[
    ['📌 오늘 협업 마감',all.filter(p=>co(p)&&p.collab.due===today&&p.collab.stage!=='결과 제출 완료')],
    ['🚀 오늘 발행할 협업',all.filter(p=>co(p)&&p.date===today&&p.status!=='완료')],
    ['💰 오늘 입금 예정',all.filter(p=>co(p)&&p.collab.payDate===today&&!p.collab.paid&&p.collab.fee>0)],
    ['📝 오늘 계획된 글',all.filter(p=>!co(p)&&(p.date===today||missed(p)))]
  ];
  byId('todayStats').querySelectorAll('strong').forEach((s,i)=>s.textContent=groups[i][1].length);
  const seen=new Set();
  groups.forEach(([name,list],gi)=>{
    const hd=document.createElement('h3');hd.className='tsec';hd.innerHTML=h(name)+' <span>'+list.length+'</span>';tasks.append(hd);
    if(!list.length){tasks.insertAdjacentHTML('beforeend','<p class="tnone">없어요</p>');return}
    for(const p of list){
      seen.add(p.id);
      const button=document.createElement('button');button.className='task';
      button.innerHTML='<small>'+h(p.date===today?'오늘':p.date)+' '+h(p.time)+'</small><strong>'+h(p.title||p.collab?.brand)+'</strong>'+
        '<small>'+h(p.account)+'</small>'+tag(planStatus(p))+
        (gi===0?'<span class="tag warn">오늘 마감</span>':'')+
        (gi===2?'<span class="tag">입금 예정 '+(+p.collab.fee||0).toLocaleString()+'원</span>':'')+
        (missed(p)?'<span class="tag warn">예약 놓침</span>':'');
      button.onclick=()=>open(p);tasks.append(button);
    }
  });
  byId('todayCount').textContent=seen.size||'';
}
function draw(){
  const plans=PLANS.filter(matchesAccount),bundles=BUNDLES.filter(matchesAccount);
  const s=new Date();s.setHours(0,0,0,0);s.setDate(s.getDate()-((s.getDay()+6)%7)+off*7);
  const e=new Date(s);e.setDate(e.getDate()+6);
  drawList(plans,ymd(s),ymd(e));
  document.getElementById('wk').textContent=(s.getMonth()+1)+'/'+s.getDate()+' ~ '+(e.getMonth()+1)+'/'+e.getDate();
  const today=ymd(new Date()),linked=new Set(PLANS.map(p=>p.bundle).filter(Boolean));let html='';
  for(let i=0;i<7;i++){
    const d=new Date(s);d.setDate(d.getDate()+i);const k=ymd(d);
    const wd='월화수목금토일'[i];
    let items=plans.filter(p=>p.date===k).sort((a,b)=>(a.time||'99').localeCompare(b.time||'99')).map(p=>{
      const b=bundles.find(x=>x.name===p.bundle);const st=b&&b.done?'완료':p.status;
      const bn=b?b.st.map(x=>x[0]):[];
      const tags=(b?b.st.map(([n,ok])=>'<span class="pt'+(ok||isP(p,n)?' ok':'')+'">'+h(n)+'</span>').join(''):'')+(p.platforms||[]).filter(n=>!bn.includes(n)).map(n=>'<span class="pt'+(isP(p,n)?' ok':'')+'">'+h(n)+'</span>').join('')+Object.values(p.warn||{}).map(w=>'<div class="rn w">⚠ '+h(w)+'</div>').join('');
      return '<div class="it" data-id="'+h(p.id)+'" style="border-color:'+COL[st]+';background:'+BG[st]+'"><div class="a">'+(p.time?h(p.time)+' · ':'')+h(p.account)+(p.work?' · '+h(p.work.cat):'')+' · '+st+'</div><div class="t">'+kBadge(p)+h(p.title||p.collab?.brand||'')+'</div>'+tags+runTxt(p)+'</div>';
    }).join('');
    // 일정에 연결 안 된 콘텐츠 묶음은 달력에 안 보임 (12-12 그녀 요청) — 아래 콘텐츠 묶음 카드 목록에만
    items+=plans.filter(p=>p.kind==='협업'&&p.collab&&p.collab.due===k&&p.collab.stage!=='결과 제출 완료').map(p=>'<div class="dl" data-id="'+h(p.id)+'">⏰ 마감 · '+h(p.collab.brand||p.title)+'</div>').join('');
    items+=plans.filter(p=>p.kind==='협업'&&p.collab&&p.collab.payDate===k).map(p=>'<div class="pay'+(p.collab.paid?'':' w')+'" data-id="'+h(p.id)+'">'+(p.collab.paid?'✅ 정산 받음':'💰 정산 예정')+' · '+h(p.collab.brand||p.title)+(p.collab.fee?' '+won(p.collab.fee):'')+'</div>').join('');
    html+='<div class="day'+(k===today?' today':k<today?' past':'')+'"><div class="dh'+(i==6?' sun':i==5?' sat':'')+'">'+(d.getMonth()+1)+'/'+d.getDate()+' ('+wd+')<button class="add" data-d="'+k+'" title="기획 추가">+</button></div>'+items+'</div>';
  }
  const c=document.getElementById('cal');c.innerHTML=html;
  c.querySelectorAll('.add').forEach(b=>b.onclick=()=>open({date:b.dataset.d,status:'기획',account:names[0]||''}));
  c.querySelectorAll('.it[data-id],.dl[data-id],.pay[data-id]').forEach(x=>x.onclick=()=>open(PLANS.find(p=>p.id===x.dataset.id)));
  drawPartners(today);
}
let partnerFilter=-1;
function drawPartners(today){
  const act=PLANS.filter(p=>p.kind==='협업'&&p.collab&&(p.collab.stage!=='결과 제출 완료'||(p.collab.fee>0&&!p.collab.paid)));
  const waiting=c=>c.fee>0&&!c.paid&&['게시 완료','결과 제출 완료'].includes(c.stage);
  const groups=[
    act.filter(p=>p.collab.due===today&&p.collab.stage!=='결과 제출 완료'),
    PLANS.filter(p=>p.kind==='협업'&&p.collab&&p.date===today&&p.status!=='완료'),
    act.filter(p=>waiting(p.collab)),
    PLANS.filter(p=>p.kind==='협업'&&p.collab&&p.date===today&&p.status!=='완료'),
    PLANS.filter(p=>p.kind==='협업'&&p.collab&&p.collab.payDate===today&&!p.collab.paid&&p.collab.fee>0)
  ];
  byId('partnerStats').querySelectorAll('button').forEach((b,i)=>{
    b.querySelector('strong').textContent=groups[i].length;
    b.setAttribute('aria-pressed',String(i===partnerFilter));
    b.onclick=()=>{partnerFilter=i===partnerFilter?-1:i;drawPartners(ymd(new Date()))};
  });
  
  byId('partnerTitle').textContent=['오늘 협업 마감','오늘 발행할 협업','정산 대기','오늘 발행할 협업','오늘 입금 예정'][partnerFilter]||'진행 중인 협업';
  const list=groups[partnerFilter]||act,cl=byId('clist');
  cl.innerHTML=list.length?list.slice().sort((a,b)=>
    (a.collab?.due||'9').localeCompare(b.collab?.due||'9')
  ).map(p=>{
    const c=p.collab||{},d=dday(c.due),id=h(p.id);
    const label=d===null?(p.kind==='협업'?'마감일 미정':'오늘 올릴 것'):d<0?'마감 '+(-d)+'일 지남':d===0?'오늘 마감':'D-'+d;
    const until=c.due?c.due.slice(5).replace('-','.')+'('+'일월화수목금토'[new Date(c.due+'T00:00:00').getDay()]+') 까지':'';
    const title=[...new Set([c.brand,p.title].filter(Boolean))].join(' / ')||'제목 없음';
    const badges=[c.site,waiting(c)?'정산 대기':c.stage||p.kind,c.fee>0?'고료 '+won(c.fee):'']
      .filter(Boolean).map(t=>'<span'+(t==='정산 대기'?' class="waiting"':'')+'>'+h(t)+'</span>').join('');
    return '<div class="partnerCard"><button type="button" class="finish" data-id="'+id+'" aria-label="'+h(title)+' 완료" title="완료"></button>'+
      '<button type="button" class="cc'+(d<0?' late':'')+'" data-id="'+id+'">'+label+'<small>'+h(until)+'</small><strong>'+h(title)+'</strong>'+badges+'</button></div>';
  }).join(''):'<span class="quiet">해당하는 일정이 없어요</span>';
  cl.querySelectorAll('.finish').forEach(x=>x.onclick=()=>{
    const p=PLANS.find(p=>p.id===x.dataset.id);
    open(p);
    if(p.kind==='협업')byId('cdone').click();
    else{f.elements.status.value='완료';f.requestSubmit()}
  });
  cl.querySelectorAll('.cc').forEach(x=>x.onclick=()=>open(PLANS.find(p=>p.id===x.dataset.id)));
  byId('partnerCount').textContent=act.length+MAILS.length||'';
}
// 월별 정산: 정산 예정일이 있으면 그 달, 없으면 게시 마감일, 그것도 없으면 올릴 날의 달로 센다
const won=n=>Number(n||0).toLocaleString('ko-KR')+'원';
let moff=parseInt(sessionStorage.getItem('moff')||'0');
function drawMoney(){const t=new Date();t.setDate(1);t.setMonth(t.getMonth()+moff);const ym=t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0');
  document.getElementById('mlabel').textContent=t.getFullYear()+'년 '+(t.getMonth()+1)+'월';
  const L=PLANS.filter(p=>p.kind==='협업'&&p.collab&&(p.collab.payDate||p.collab.due||p.date||'').slice(0,7)===ym);
  const fee=L.reduce((a,p)=>a+(+p.collab.fee||0),0),got=L.filter(p=>p.collab.paid).reduce((a,p)=>a+(+p.collab.fee||0),0),prod=L.reduce((a,p)=>a+(+p.collab.price||0),0);
  document.getElementById('msum').innerHTML=L.length?'<span>고료 <span class="n">'+won(fee)+'</span></span><span>받음 <span class="n">'+won(got)+'</span></span><span>받을 돈 <span class="n w">'+won(fee-got)+'</span></span><span>제품 <span class="n g">'+won(prod)+'</span></span><span>합계(고료+제품) <span class="n g">'+won(fee+prod)+'</span></span><span style="color:#666673">'+L.length+'건</span>':'<span style="color:#666673">이 달 협업이 없어요</span>'}
document.getElementById('mprev').onclick=()=>{moff--;sessionStorage.setItem('moff',moff);drawMoney()};
document.getElementById('mnext').onclick=()=>{moff++;sessionStorage.setItem('moff',moff);drawMoney()};
function dday(due){if(!due)return null;const t=new Date();t.setHours(0,0,0,0);return Math.round((new Date(due+'T00:00:00')-t)/86400000)}
function kBadge(p){if(p.kind==='협업'){const d=dday(p.collab&&p.collab.due);return '<span class="kd">🤝 협업'+(d===null?'':d<0?' 지남':' D-'+d)+'</span>'}return p.kind==='수시글'?'<span class="kd">✍️ 자유</span>':''}
// 올렸는지: posted[올릴 곳](자동 확인·직접 체크) 우선, 예전 기록(blog/clipfeed)도 인정
function isP(p,n){if(p.posted&&p.posted[n])return !!p.posted[n].on;return (n==='블로그'&&!!p.blog)||((n==='클립'||n==='클립 피드')&&!!p.clipfeed)}
function runTxt(p){if(!p.bundle&&p.makeNow&&p.makeNow.state==='making')return '<div class="rn">⏳ 클로드가 만드는 중…</div>';if(!p.bundle&&p.draft)return '<div class="rn">📄 초안 있음 · 사진 넣기</div>';const r=p.run;const ab=p.autoBundle;if(!r&&p.status==='예약'&&!p.bundle&&p.work&&ab){const A={making:'⏳ 콘텐츠 묶음 만드는 중…','no-source':'⚠ 원본이 없어요 · Claude에게 "'+h(p.work.title)+' 원본 넣어줘"','no-platform':'⚠ 올릴 곳(인스타·클립 영상·틱톡·유튜브)을 골라 주세요',error:'⚠ 묶음 만들기 실패 · Claude에게 알려 주세요'};return '<div class="rn w">'+(A[ab.state]||'')+'</div>'}
  if(!r&&ab&&ab.state==='done'&&p.bundle===ab.bundle&&!p.time)return '<div class="rn">🧪 콘텐츠 묶음 자동 연결됨 · 시간을 넣으면 자동배포</div>';
  if(!r&&ab&&ab.state==='done'&&p.bundle===ab.bundle)return '<div class="rn">🧪 콘텐츠 묶음 자동 연결됨</div>';
  if(!r){return p.status==='예약'&&!p.bundle?'<div class="rn w">⚠ 콘텐츠 묶음을 연결해야 자동배포돼요</div>':p.status==='예약'&&!p.time?'<div class="rn w">⚠ 시간을 넣어야 자동배포돼요</div>':''}
  const T={running:'⏳ 자동배포 중…',done:'✅ 자동배포 완료',partial:'⚠ 일부만 올라감 (콘텐츠 묶음 확인)',missed:'⚠ 컴퓨터가 꺼져 있어 놓쳤어요 · 시간을 바꾸면 다시 예약',\'no-bundle\':'⚠ 콘텐츠 묶음이 없어 못 올렸어요'};
  return '<div class="rn'+(r.state==='done'?'':' w')+'">'+(T[r.state]||r.state)+'</div>'}
const go=n=>{off=n;location.hash=off||'';draw()};
document.getElementById('prev').onclick=()=>go(off-1);
document.getElementById('next').onclick=()=>go(off+1);
document.getElementById('thisw').onclick=()=>go(0);
const ed=document.getElementById('ed'),f=document.getElementById('ef'),del=document.getElementById('edel');
let cur=null,clearBlog=false;const wl=document.getElementById('wlink');
(${require('./sitepanel').toString()})(API, ${scriptData(settings)});
(${require('./channelpanel').toString()})(API, ${scriptData(channelData)});
(${require('./makingpanel').toString()})(API, PLANS, DATAURL, h, p=>open(p));
(${require('./updatebanner').toString()})(API);
(${require('./videopanel').toString()})(API, ${scriptData({ accounts: names, extra: extraChannels })});
(${require('./topicpanel').toString()})(API, ${scriptData({ categories, perDay: require('./config').weekplan.perDay || {}, rules: require('./config').topicRules(), blogs: require('./config').topicBlogs(), works: require('./config').weekplan.works || [], catWorks: require('./config').topicWorks(), blogIds: [...new Set(Object.values(blogs).flat())], labels: blogLabel })});
const blogs=${scriptData(blogs)};
const blogLabel=${scriptData(blogLabel)};
const blogText=id=>blogLabel[id]?blogLabel[id]+' ('+id+')':id;
const names=${JSON.stringify(names).replace(/</g, '\\u003c')};
const categories=${JSON.stringify(categories).replace(/</g, '\\u003c')};
(${require('./weekpanel').toString()})(${JSON.stringify(weeks).replace(/</g, '\\u003c')},'${weekplan.nextMonday()}',PLANS,API,h,names,categories,${JSON.stringify(require('./config').getMake())},blogs,blogText);
// 이미 게시 완료된 콘텐츠 묶음·작업물은 고르기 목록에서 숨김 (지금 연결된 것은 보임)
const DONEB=new Set(BUNDLES.filter(b=>b.done).map(b=>b.name));
const slugOf=s=>String(s).replace(/[\\/:*?"<>|\s]+/g,'_');
const WDONE=new Set(${JSON.stringify((() => { try { return JSON.parse(fs.readFileSync(path.join(DATA, '작업물완료.json'), 'utf8')).ids || []; } catch { return []; } })())});
function workDone(x){return WDONE.has(x[2])||PLANS.some(p=>p.work&&p.work.id===x[2]&&(p.status==='완료'||DONEB.has(p.bundle)))||BUNDLES.some(b=>b.done&&(b.title===x[1]||b.name.split('_').slice(2).join('_')===slugOf(x[1])))}
function fillWorks(cat,id){const A=WORKS[cat]||[];const L=A.filter(x=>x[2]===id||!workDone(x));const hid=A.length-L.length;const groups=[...new Set(L.map(x=>x[0]))];
  f.elements.work.innerHTML=cat?'<option value="">— '+h(cat)+' '+L.length+'편 중에서 골라요'+(hid?' (게시 완료 '+hid+'편 숨김)':'')+' —</option>'+groups.map(g=>'<optgroup label="'+h(g)+'">'+L.filter(x=>x[0]===g).map(x=>'<option value="'+x[2]+'">'+h(x[1])+'</option>').join('')+'</optgroup>').join(''):'<option value="">먼저 1차 카테고리를 골라요</option>';
  f.elements.work.value=id||'';showLink()}
function showLink(){const id=f.elements.work.value;wl.style.display=id?'':'none';if(id)wl.href='https://claude.ai/artifact/'+id}
f.elements.wcat.onchange=()=>fillWorks(f.elements.wcat.value);
f.elements.work.onchange=()=>{const x=(WORKS[f.elements.wcat.value]||[]).find(x=>x[2]===f.elements.work.value);if(x)f.elements.title.value=x[1];showLink()};
const cb=document.getElementById('cb'),cln=document.getElementById('clink');
// 상태 칸 대신 '자동배포 예약하기' 체크 = 상태 '예약' (제작중·완료는 자동으로 바뀜)
let preAuto='기획';
f.elements.auto.onchange=()=>{const st=f.elements.status;if(f.elements.auto.checked){if(st.value!=='예약')preAuto=st.value==='완료'?'제작중':st.value;st.value='예약'}else if(st.value==='예약')st.value=f.elements.bundle.value?'제작중':(preAuto==='예약'?'기획':preAuto)};
function showMorePf(show){
  byId('pfBox').classList.toggle('limited',!show);
  byId('morePf').textContent=show?'접기':'더보기';
  byId('morePf').setAttribute('aria-expanded',String(show));
}
// 화면 순서만 조정하고 저장할 때의 체크박스 순서는 유지한다.
f.querySelectorAll('[name=pf]').forEach(input=>{
  if(['블로그','인스타 피드','클립 영상'].includes(input.value))input.parentElement.classList.add('primaryPf');
  if(input.value==='블로그')input.parentElement.classList.add('blogPf');
});
byId('morePf').onclick=()=>showMorePf(byId('pfBox').classList.contains('limited'));
byId('costToggle').onchange=()=>byId('costFields').hidden=!byId('costToggle').checked;
function resetSections(p,c){
  showMorePf(!!f.querySelector('#pfBox label:not(.primaryPf) input:checked'));
  byId('publishBox').open=!!(p.platforms?.length||p.time||p.status==='예약'||p.blogId||p.blog||p.kw?.length||p.bundle||Object.keys(PST).length||(p.account&&p.account!==names[0]));
  byId('infoBox').open=!!(c.site||c.url||(c.stage&&(p.id||c.stage!=='선정')));
  byId('costBox').open=byId('costToggle').checked=!!(c.fee>0||c.price>0||c.payDate||c.paid);
  byId('costToggle').onchange();
  byId('workBox').open=!!p.work;
  byId('memoBox').open=!!p.memo;
}
function kindUI(){
  const k=f.elements.kind.value;
  cb.hidden=byId('dueLabel').hidden=byId('infoBox').hidden=byId('costBox').hidden=k!=='협업';
  byId('workBox').hidden=k!=='기획물';
  byId('amRow').hidden=!!(cur&&cur.weekplan);byId('amCat').hidden=k==='협업'||!f.elements.autoMake.checked;byId('amTxt').textContent=k==='협업'?'🤖 전날 새벽에 협업 초안·촬영 리스트 자동 작성':'🤖 글이 없으면 전날 새벽에 자동 제작'; // 주간 계획표에서 온 기획물은 원래 자동 제작
  const inPlan=!document.getElementById('planning').hidden;document.getElementById('cdone').style.display=k==='협업'&&!inPlan&&cur&&cur.id?'':'none';document.getElementById('paidRow').hidden=inPlan; // 기획 화면에서 연 창엔 [협업 끝] 없음
  // 협업은 처음 넣을 때 주제·제목을 모를 수 있어서 비워도 됨 (목록엔 브랜드로 보임)
  f.elements.title.required=k!=='협업';f.elements.title.placeholder=k==='협업'?'아직 몰라도 돼요 · 나중에 정해도 돼요':'예) 아기띠 10종 비교';document.getElementById('wrow').style.display=k==='기획물'?'':'none';document.getElementById('wimp').style.display=k==='기획물'?'flex':'none';if(k==='기획물'){const a=document.getElementById('wfrom'),b=document.getElementById('wto');if(!b.value)b.value=ymd(new Date());if(!a.value)a.value=ymd(new Date(Date.now()-6*864e5))}wl.style.display=k==='기획물'&&f.elements.work.value?'':'none';dueCheck()}
// 협업: 올릴 날이 게시 마감일보다 늦으면 경고
function dueCheck(){const d=f.elements.date.value,u=f.elements.due.value,w=document.getElementById('dueWarn'),late=f.elements.kind.value==='협업'&&d&&u&&d>u;w.style.display=late?'':'none';if(late)w.textContent='⚠ 올릴 날('+d+')이 게시 마감일('+u+')보다 늦어요. 마감 전으로 날짜를 바꿔 주세요.'}
f.elements.date.addEventListener('input',dueCheck);f.elements.due.addEventListener('input',dueCheck);
f.elements.kind.onchange=kindUI;
f.elements.autoMake.onchange=()=>byId('amCat').hidden=f.elements.kind.value==='협업'||!f.elements.autoMake.checked;
{const wf=document.getElementById('wfrom'),wt=document.getElementById('wto'),wm=document.getElementById('wmsg'),wg=document.getElementById('wgo');
 wt.value=ymd(new Date());wf.value=ymd(new Date(Date.now()-6*864e5));
 wg.onclick=async()=>{if(!wf.value||!wt.value||wf.value>wt.value){wm.textContent='기간을 바르게 골라 주세요';return}
  const cats=[...new Set([...categories,'기타'])];
  const say='클로드 앱에서 '+wf.value+' ~ '+wt.value+' 사이에 내가 만들거나 고친 작업물(내 것만)을 list_artifacts로 읽어서 현황판 작업물 목록에 넣어줘. 각 작업물을 '+cats.join(', ')+' 중 맞는 카테고리 하나로 나누고(애매하면 기타), '+API+'/works 에 UTF-8 JSON {"items":[{"id":"claude.ai/artifact/ 뒤 id","title":"제목","date":"YYYY-MM-DD","cat":"카테고리"}]} 로 POST 해줘. 작업물은 만들거나 고치지 말고, 끝나면 몇 개 들어갔는지 알려줘.';
  try{await navigator.clipboard.writeText(say);wm.textContent='✅ 복사했어요. 클로드코드에 붙여 넣고 끝나면 현황판을 새로고침하세요.'}
  catch{prompt('아래 말을 복사해서 클로드코드에 붙여 넣으세요',say)}}}
f.elements.curl.oninput=()=>{const u=f.elements.curl.value.trim();cln.style.display=/^https?:/.test(u)?'':'none';cln.href=u};
document.getElementById('addc').onclick=()=>open({date:ymd(new Date()),status:'기획',account:names[0]||'',kind:'협업',collab:{stage:'선정'}});
function open(p){cur=p;f.reset();
  [...f.elements.bundle.options].forEach(o=>{o.hidden=!!o.value&&DONEB.has(o.value)&&o.value!==p.bundle});
  ['date','time','account','status','title','bundle','memo'].forEach(k=>{if(p[k]!=null)f.elements[k].value=p[k]});
  f.querySelectorAll('[name=pf]').forEach(c=>c.checked=(p.platforms||[]).includes(c.value));
  {const known=[...f.querySelectorAll('[name=pf]')].map(c=>c.value),ex=(p.platforms||[]).filter(x=>!known.includes(x));f.elements.pfo.checked=ex.length>0;f.elements.pfx.value=ex.join(', ');f.elements.pfx.style.display=ex.length?'':'none'}
  f.elements.kw.value=(p.kw||[]).join(' ');fillBlogs(p.blogId);kwUI();clearBlog=false;
  PST=JSON.parse(JSON.stringify(p.posted||{}));(p.platforms||[]).forEach(n=>{if(!PST[n]&&isP(p,n))PST[n]={on:true,auto:true,url:(n==='블로그'?p.blog&&p.blog.url:p.clipfeed&&p.clipfeed.url)||''}});PST0=JSON.parse(JSON.stringify(PST));document.getElementById('pst').innerHTML='';renderPst();const bs=document.getElementById('bstat');
  if(p.blog){bs.style.display='';bs.innerHTML='✅ 블로그 글 찾음: <a target="_blank" href="'+h(p.blog.url)+'">'+h(p.blog.title)+'</a> <button type="button" class="btn" id="bre" style="padding:2px 8px;font-size:11px">잘못 찾았어요 · 다시 찾기</button>';document.getElementById('bre').onclick=()=>{clearBlog=true;bs.innerHTML='저장하면 다시 찾아요'}}
  else if((p.platforms||[]).includes('블로그')&&p.id){bs.style.display='';bs.textContent='🔎 블로그 글 아직 못 찾음 ([배포 새로고침]을 누르면 찾아요)'}else bs.style.display='none';
  f.elements.wcat.value=p.work?p.work.cat:'';fillWorks(f.elements.wcat.value,p.work&&p.work.id);
  f.elements.kind.value=p.kind||'기획물';const c=p.collab||{};['brand','site','due','stage','fee','price','payDate'].forEach(k=>{if(c[k]!=null&&c[k]!=='')f.elements[k].value=c[k]});f.elements.paid.checked=!!c.paid;f.elements.auto.checked=f.elements.status.value==='예약';preAuto=f.elements.status.value;f.elements.curl.value=c.url||'';f.elements.curl.oninput();f.elements.autoMake.checked=p.id?!!p.autoMake:true;f.elements.mcat.value=p.cat||(p.work&&p.work.cat)||categories[0]||'';kindUI();
  resetSections(p,c);
  document.getElementById('etitle').textContent=(p.id?'수정 · ':'추가 · ')+f.elements.kind.selectedOptions[0].text.split(' (')[0];
  del.style.display=p.id?'':'none';del.textContent='삭제';ed.style.display='flex';ed.scrollTop=0;document.body.style.overflow='hidden';f.elements.title.focus()}
// [✅ 협업 끝] 단계 '결과 제출 완료' + 상태 '완료'로 바로 저장 (12-14 수강생 요청)
document.getElementById('cdone').onclick=()=>{f.elements.stage.value='결과 제출 완료';f.elements.status.value='완료';if(+f.elements.fee.value>0&&!f.elements.paid.checked&&confirm('고료 정산도 받으셨어요?\\n[확인] 정산 받았어요 체크 · [취소] 정산 대기로 남겨 둠'))f.elements.paid.checked=true;f.requestSubmit()};
f.elements.stage.onchange=()=>{const S={'선정':'기획','제품 받음':'기획','작성 중':'제작중','검수 요청':'제작중','게시 완료':'완료','결과 제출 완료':'완료'}[f.elements.stage.value];if(S&&!(f.elements.status.value==='예약'&&S!=='완료'))f.elements.status.value=S;f.elements.auto.checked=f.elements.status.value==='예약'};
const closeEd=()=>{ed.style.display='none';document.body.style.overflow=''};
document.getElementById('ecancel').onclick=closeEd;
ed.onclick=e=>{if(e.target===ed)closeEd()};
del.onclick=()=>{if(del.textContent==='삭제'){del.textContent='정말 삭제할까요?';return}post('/plan',{action:'delete',id:cur.id})};
f.onsubmit=e=>{e.preventDefault();post('/plan',{action:'save',item:{id:cur.id,date:f.date.value,time:f.time.value,account:f.account.value,blogId:f.elements.blogId.value,status:f.status.value,
  title:f.elements.title.value.trim(),autoMake:f.elements.kind.value!=='협업'&&f.elements.autoMake.checked,cat:f.elements.mcat.value,bundle:f.elements.bundle.value,work:f.elements.kind.value==='기획물'&&f.elements.work.value?{cat:f.elements.wcat.value,id:f.elements.work.value,title:f.elements.work.selectedOptions[0].text}:null,memo:f.memo.value,kw:f.elements.kw.value,kind:f.elements.kind.value,collab:f.elements.kind.value==='협업'?{brand:f.elements.brand.value.trim(),site:f.elements.site.value.trim(),url:f.elements.curl.value.trim(),due:f.elements.due.value,stage:f.elements.stage.value,fee:+f.elements.fee.value||0,price:+f.elements.price.value||0,payDate:f.elements.payDate.value,paid:f.elements.paid.checked}:null,clearBlog,posted:pstOut(),platforms:[...f.querySelectorAll('[name=pf]:checked')].map(c=>c.value).concat(f.elements.pfo.checked?f.elements.pfx.value.split(',').map(s=>s.trim()).filter(Boolean):[])}})};
// 블로그 키워드 칸은 올릴 곳에 블로그를 체크했을 때만 보임
function fillBlogs(selected){
  const select=f.elements.blogId, ids=blogs[f.account.value]||[];
  select.replaceChildren(new Option('아무 블로그나',''));
  ids.forEach(id=>select.add(new Option(blogText(id),id)));
  if(selected&&!ids.includes(selected))select.add(new Option(selected+' (계정에서 삭제됨)',selected));
  select.value=selected||'';
}
f.account.addEventListener('change',()=>{fillBlogs();kwUI()});
const kwUI=()=>{
  const show=f.querySelector('[name=pf][value="블로그"]').checked;
  document.getElementById('kwrow').style.display=show?'':'none';
  const sel=f.elements.blogId;
  document.getElementById('blogChoice').style.display=show&&(sel.options.length>2||sel.value)?'':'none';
};
f.querySelectorAll('[name=pf]').forEach(c=>c.addEventListener('change',kwUI));
// 올릴 곳마다 [올렸어요] 체크 + 링크 칸 (자동 확인으로 찾으면 미리 체크돼 있음)
let PST={},PST0={};
const pfList=()=>[...f.querySelectorAll('[name=pf]:checked')].map(c=>c.value).concat(f.elements.pfo.checked?f.elements.pfx.value.split(',').map(s=>s.trim()).filter(Boolean):[]);
function syncPst(){document.querySelectorAll('#pst [data-n]').forEach(r=>{const n=r.dataset.n;PST[n]={...(PST[n]||{}),on:r.querySelector('input[type=checkbox]').checked,url:r.querySelector('input[type=text]').value.trim()}})}
function renderPst(){syncPst();const L=pfList(),box=document.getElementById('pst');
  box.innerHTML=L.length?'<b style="color:#555">올렸는지 체크</b>'+L.map(n=>{const x=PST[n]||{},w=cur&&cur.warn&&cur.warn[n];
    return '<div data-n="'+h(n)+'" style="display:flex;gap:6px;align-items:center"><span style="min-width:72px;font-weight:bold">'+h(n)+'</span><label style="flex-direction:row!important;align-items:center;font-weight:normal!important;white-space:nowrap"><input type="checkbox"'+(x.on?' checked':'')+'> 올렸어요</label><input type="text" placeholder="게시물 링크 (선택)" value="'+h(x.url||'')+'" style="flex:1;min-width:0;padding:4px 7px!important;font-size:12px!important">'+(x.on&&x.auto?'<span style="color:#22804a;white-space:nowrap">자동 확인</span>':'')+(x.url?'<a target="_blank" href="'+h(x.url)+'">열기</a>':'')+'</div>'+(w?'<div style="color:#c0392b;margin-left:78px">⚠ '+h(w)+'</div>':'')}).join(''):''}
f.querySelectorAll('[name=pf]').forEach(c=>c.addEventListener('change',renderPst));
f.elements.pfx.addEventListener('input',renderPst);f.elements.pfo.addEventListener('change',renderPst);
function pstOut(){syncPst();const o={};pfList().forEach(n=>{const x=PST[n]||{},y=PST0[n]||{};if(x.on||y.on)o[n]={on:!!x.on,url:x.url||'',changed:!!x.on!==!!y.on||(x.url||'')!==(y.url||'')}});return o}
f.elements.pfo.onchange=()=>{f.elements.pfx.style.display=f.elements.pfo.checked?'':'none';if(f.elements.pfo.checked)f.elements.pfx.focus()};
document.getElementById('refresh').onclick=async()=>{const b=document.getElementById('refresh'),m=document.getElementById('rmsg');b.disabled=true;m.textContent='찾는 중… 클립은 자동배포 크롬 창이 잠깐 열려요 (30초쯤)';
  try{const r=await (await fetch(API+'/refresh',{method:'POST'})).json();m.textContent='블로그 '+r.blog+'건 · 클립 '+(r.clip<0?'확인 실패':r.clip+'건')+' · 인스타 '+(r.ig<0?'확인 실패':r.ig+'건')+' 새로 찾았어요';setTimeout(()=>location.reload(),1500)}catch{err();b.disabled=false}};
filterCards();draw();drawMoney();
byId('bundleCount').textContent=BUNDLES.filter(b=>!b.done).length||'';
let initialView;
try{initialView=localStorage.getItem('boardView')}catch{}
showView(initialView);
if(byId('today').hidden)drawToday();
// 입력 중이거나 편집 창이 열려 있으면 새로고침하지 않음
document.getElementById('imp').onclick=async()=>{const b=document.getElementById('imp'),m=document.getElementById('imsg');b.disabled=true;m.textContent='켜진 사이트를 확인하는 중…';
  try{const r=await (await fetch(API+'/import',{method:'POST'})).json();m.textContent='새 협업 '+r.added.length+'건 · 메일 후보 '+r.mails+'건'+(r.errors.length?' · 못 읽음: '+r.errors.join(', ')+' (로그인 확인)':'');sessionStorage.setItem('importMessage',m.textContent);location.reload()}catch{err();b.disabled=false}};
{const mb=document.getElementById('mbox'),ml=document.getElementById('mlist');
  // 접기/펼치기: 제목을 누르면 토글, 상태는 브라우저에 기억 (처음엔 접힘)
  const mt=document.getElementById('mtog'),setM=o=>{ml.style.display=o?'flex':'none';mt.textContent=(o?'▾':'▸')+' 📧 메일로 온 협찬 '+MAILS.length+'건'+(o?'':' (눌러서 펼치기)')};
  mt.onclick=()=>{const o=ml.style.display==='none';localStorage.setItem('mopen',o?'1':'0');setM(o)};
  if(MAILS.length){mb.style.display='flex';setTimeout(()=>setM(localStorage.getItem('mopen')==='1'));ml.innerHTML=MAILS.map((x,i)=>'<div style="display:flex;gap:6px;align-items:center;font-size:12px"><a target="_blank" href="'+h(x.url)+'" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+h(x.subject)+'</a><span style="color:#666673;white-space:nowrap">'+h(x.from)+' · '+h(x.when)+'</span><button class="cc" data-a="'+i+'">추가</button><button class="cc" style="background:#eee;color:#777" data-g="'+i+'">무시</button></div>').join('');
    ml.querySelectorAll('[data-a]').forEach(b=>b.onclick=()=>{const x=MAILS[b.dataset.a];const t=x.subject.replace(/^((RE|FW|FWD)\\s*:\\s*)+/i,'').replace(/^\\(광고\\)\\s*/,'');open({date:ymd(new Date()),status:'기획',account:names[0]||'',kind:'협업',title:t,memo:'메일: '+x.from+' · '+x.subject,collab:{stage:'선정',site:'메일',brand:(t.match(/\\[([^\\]]+)\\]/)||[])[1]||'',url:x.url}})});
    ml.querySelectorAll('[data-g]').forEach(b=>b.onclick=()=>post('/mailignore',{key:MAILS[b.dataset.g].key}))}}
// 자동 새로고침 없음 (12-11 그녀 요청: 팝업 작성 중 꺼짐). 저장·가져오기 후에만 새로고침, 그 외엔 F5
</script></body></html>`;
  fs.writeFileSync(path.join(DATA, '배포현황.html'), html);
}

module.exports = { writeBoard, PORT };
if (require.main === module) { writeBoard(); console.log(path.join(DATA, '배포현황.html')); }
