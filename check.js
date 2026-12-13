// 배포 체크: 각 플랫폼 내 계정 페이지에서 방금 글이 보이는지 확인 → 스크린샷 + 리포트
// 사용법: node check.js <outbox 폴더> [--blog "블로그 글 제목 일부"]
const fs = require('fs');
const path = require('path');
const { loadAccount, openBrowser, pause } = require('./lib/browser');

const { profileIds } = require('./lib/config');
const norm = (s) => (s || '').replace(/\s+/g, '');

async function firstPostText(page, profileUrl, linkSel) {
  await page.goto(profileUrl); await pause(3000, 4500);
  const a = page.locator(linkSel).first();
  await a.waitFor({ timeout: 20000 });
  const url = new URL(await a.getAttribute('href'), profileUrl).href;
  await page.goto(url); await pause(3000, 4500);
  return { url, text: await page.locator('body').innerText() };
}

const CHECKS = {
  instagram: (page, acc) => firstPostText(page, `https://www.instagram.com/${acc.profiles.instagram}/`, 'a[href*="/p/"]'),
  tiktok: (page, acc) => firstPostText(page, `https://www.tiktok.com/@${acc.profiles.tiktok}`, 'a[href*="/video/"]'),
  youtube: async (page, acc) => {
    const id = acc.profiles.youtube;
    const url = `https://www.youtube.com/${id.startsWith('channel/') ? id : '@' + id}/shorts`;
    await page.goto(url); await pause(3000, 4500);
    return { url, text: await page.locator('body').innerText() };
  },
  naverclip: async (page, acc) => {
    const id = acc.profiles.naverclip;
    const url = id ? `https://clip.naver.com/@${id}?tab=all` : 'https://clipcreators.naver.com/';
    await page.goto(url); await pause(3000, 4500);
    return { url, text: await page.locator('body').innerText() };
  },
};

(async () => {
  const dir = path.resolve(process.argv[2]);
  const blogIdx = process.argv.indexOf('--blog');
  const blogKey = blogIdx > 0 ? process.argv[blogIdx + 1] : null;
  const mf = path.join(dir, 'manifest.json');
  const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
  const acc = loadAccount(m.account);
  const { ctx } = await openBrowser(acc);
  const page = await ctx.newPage();
  // 캡션 첫 줄 앞부분 / 제목 앞부분으로 확인
  const keys = [norm(m.caption.split('\n')[0]).slice(0, 15), norm(m.title).slice(0, 15)];
  const rows = [];

  for (const p of m.platforms) {
    let ok = false, url = '', note = '';
    try {
      if (p !== 'naverclip' && !acc.profiles[p]) throw new Error(`accounts/${acc.name}.json에 ${p} 아이디가 비어 있어요`);
      const ids = ['instagram', 'naverclip'].includes(p) ? profileIds(acc.name, p) : [acc.profiles[p]];
      if (!ids.length && p === 'naverclip') ids.push('');
      if (!ids.length) throw Error('프로필 주소를 확인하세요');
      for (const id of ids) {
        try {
          const r = await CHECKS[p](page, { ...acc, profiles: { ...acc.profiles, [p]: id } });
          url = r.url;
          ok = keys.some(k => k && norm(r.text).includes(k));
          if (ok) break;
        } catch (e) { if (id === ids.at(-1) && !url) throw e; }
      }
      note = ok ? '게시 확인' : '최신 글에서 못 찾음';
    } catch (e) { note = e.message.split('\n')[0]; }
    const shot = `check_${p}.png`;
    await page.screenshot({ path: path.join(dir, shot) }).catch(() => {});
    if (ok) m.status[p] = 'posted';
    rows.push({ p, ok, url, note, shot });
    console.log(`${ok ? '✔' : '✘'} ${p}: ${note}`);
  }

  if (blogKey) for (const id of profileIds(acc.name, 'naverblog')) { // 블로그는 직접 쓰지만 확인은 RSS로 자동
    const xml = await (await fetch(`https://rss.blog.naver.com/${id}.xml`)).text();
    const ok = norm(xml).includes(norm(blogKey));
    rows.push({ p: 'naverblog', ok, url: `https://blog.naver.com/${id}`, note: ok ? '새 글 확인' : 'RSS에 아직 없음', shot: '' });
    console.log(`${ok ? '✔' : '✘'} naverblog: ${ok ? '새 글 확인' : 'RSS에 아직 없음'}`);
  }

  m.checked = new Date().toISOString();
  fs.writeFileSync(mf, JSON.stringify(m, null, 2));
  const html = `<!DOCTYPE html><meta charset="utf-8"><title>배포 체크 - ${m.title}</title>
<style>body{font-family:sans-serif;max-width:900px;margin:30px auto}td{padding:8px;border-bottom:1px solid #eee;vertical-align:top}img{width:280px}</style>
<h2>${m.account} · ${m.title}</h2><p>${m.checked}</p><table>
${rows.map((r) => `<tr><td>${r.ok ? '✅' : '❌'} <b>${r.p}</b><br>${r.note}<br><a href="${r.url}">${r.url}</a></td><td>${r.shot ? `<img src="${r.shot}">` : ''}</td></tr>`).join('\n')}
</table><h3>직접 할 일</h3><ul><li>네이버 블로그 글 (확인: --blog "제목 일부")</li><li>네이버 클립 피드</li></ul>`;
  fs.writeFileSync(path.join(dir, 'report.html'), html);
  console.log(`\n리포트: ${path.join(dir, 'report.html')}`);
  require('./lib/board').writeBoard();
  process.exit(0);
})();
