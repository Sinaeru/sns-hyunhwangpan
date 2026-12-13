// 계정별 크롬 프로필을 "진짜 크롬"으로 띄우고 CDP로 연결한다.
// (Playwright가 직접 띄운 크롬은 구글 로그인이 막히므로 이 방식을 쓴다)
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const { ROOT, DATA, loadAccount } = require('./config');
const MAC_CHROME = path.join('Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome');
const CHROME = (process.platform === 'darwin'
  ? ['/Applications', path.join(require('os').homedir(), 'Applications')].map(dir => path.join(dir, MAC_CHROME))
  : [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
    .filter(Boolean)
    .map(dir => path.join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe')))
  .find(file => fs.existsSync(file));

async function tryConnect(port) {
  try { return await require('playwright-core').chromium.connectOverCDP(`http://127.0.0.1:${port}`); } catch { return null; }
}

async function openBrowser(account) {
  let b = await tryConnect(account.port);
  if (!b) {
    const dir = path.join(ROOT, 'profiles', account.name);
    fs.mkdirSync(dir, { recursive: true });
    if (!CHROME) throw new Error('Chrome 설치 경로를 확인하세요.');
    spawn(CHROME, [`--user-data-dir=${dir}`, `--remote-debugging-port=${account.port}`,
      '--no-first-run', '--no-default-browser-check', 'about:blank'],
      { detached: true, stdio: 'ignore' }).unref();
    for (let i = 0; i < 30 && !b; i++) { await sleep(500); b = await tryConnect(account.port); }
    if (!b) throw new Error('크롬에 연결하지 못했어요');
  }
  const ctx = b.contexts()[0];
  return { browser: b, ctx };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 사람처럼 약간씩 다른 간격
const pause = (min = 800, max = 1800) => sleep(min + Math.random() * (max - min));

// 보이는 글자 중 하나를 가진 버튼/링크를 클릭
async function clickText(page, texts, { timeout = 15000 } = {}) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    for (const t of texts) {
      const cands = [page.getByRole('button', { name: t, exact: true }),
        page.getByRole('link', { name: t, exact: true }), page.getByText(t, { exact: true })];
      for (const c of cands) {
        const n = await c.count().catch(() => 0);
        for (let i = 0; i < n; i++) {
          const el = c.nth(i);
          if (await el.isVisible().catch(() => false)) { await el.click(); return t; }
        }
      }
    }
    await sleep(400);
  }
  throw new Error(`버튼을 못 찾았어요: ${texts.join(' / ')}`);
}

async function setFiles(page, files, { timeout = 20000, accept } = {}) {
  const sel = accept ? `input[type=file][accept*="${accept}"]` : 'input[type=file]';
  const input = page.locator(sel).first();
  await input.waitFor({ state: 'attached', timeout });
  // 같은 PC의 크롬이므로 파일 내용을 보내지 않고 경로만 넘긴다 (50MB 넘는 영상도 가능)
  const list = Array.isArray(files) ? files : [files];
  await input.evaluate((el) => el.setAttribute('data-ap-file', '1'));
  const s = await page.context().newCDPSession(page);
  const { result } = await s.send('Runtime.evaluate', { expression: 'document.querySelector("[data-ap-file]")' });
  await s.send('DOM.setFileInputFiles', { files: list, objectId: result.objectId });
  await s.detach();
}

// contenteditable/textarea에 글 넣기 (기존 내용 지우고)
async function typeInto(page, locator, text) {
  await locator.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(text);
}

module.exports = { CHROME, ROOT, DATA, loadAccount, openBrowser, sleep, pause, clickText, setFiles, typeInto };
