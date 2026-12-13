// 네이버 클립 크리에이터(PC): 업로드 → 동영상 업로드 → 영상 → 설명 → 커버(첫 화면) → 카테고리 1차/2차 → (등록은 사람이 누름)
// 영상을 넣는 순간 임시저장(draft)이 생긴다. 협찬이면 '광고・협찬 설정'은 화면에서 확인.
const path = require('path');
const { pause, clickText, setFiles, typeInto } = require('../lib/browser');

// 고르고 나면 버튼 글자가 바뀌므로 클래스로 찾는다 (1차 = dropdownPrimary, 2차 = dropdownSecondary)
async function pickCategory(page, level, name) {
  const button = level === 1 ? '1차 카테고리' : '2차 카테고리';
  await page.locator(`button[class*="${level === 1 ? 'dropdownPrimary' : 'dropdownSecondary'}"]`).first().click();
  await pause(600, 1000);
  // 옵션 글자에 특수 공백이 섞여 있어 공백을 빼고 비교한다
  const opts = page.locator('button[class*="dropdownOption"]');
  const all = (await opts.allInnerTexts()).map((t) => t.trim());
  const i = all.findIndex((t) => t.replace(/\s/g, '') === name.replace(/\s/g, ''));
  if (i >= 0) { await opts.nth(i).click(); return true; }
  await page.keyboard.press('Escape');
  throw new Error(`${button} '${name}' 없음. 가능한 값: ${all.join(', ')}`);
}

async function setReserve(page, when) {
  const [d, t] = when.split(' '), [hh, mm] = t.split(':');
  const cb = page.locator('input[data-nlog-area="content_upload.publish.schedule"]');
  if (!(await cb.isChecked())) await cb.check({ force: true });
  await pause(600, 900);
  const dateTxt = await page.locator('[class*=datePickerDateText]').first().innerText();
  if (dateTxt.trim() !== d.replace(/-/g, '.')) {
    const cal = page.locator('[class*=calendarDropdown]').first();
    for (let i = 0; i < 2 && !(await cal.isVisible().catch(() => false)); i++) {
      await page.locator('button[class*=datePickerDateBtn]').first().click();
      await pause(500, 800);
    }
    for (let i = 0; i < 12; i++) {
      if (await page.locator(`td[data-day="${d}"] button`).count()) break;
      await page.locator('button[title="다음월"]').first().click(); await pause(300, 500);
    }
    await page.locator(`td[data-day="${d}"] button`).first().click();
    await pause(500, 800);
    await cal.getByRole('button', { name: '저장' }).click(); // 달력은 [저장]을 눌러야 날짜가 바뀜
    await pause(500, 800);
  }
  for (const [label, v] of [['시간', hh], ['분', mm]]) {
    await page.locator(`button[aria-label="${label}"]`).first().click();
    await pause(400, 700);
    const opt = page.locator(`[role=listbox][aria-label="${label}"] [role=option]`).filter({ hasText: new RegExp(`^${v}$`) }).first();
    if (!(await opt.count())) throw new Error(`공개 예약 ${label} '${v}' 없음 (분은 5·10분 단위일 수 있어요)`);
    await opt.scrollIntoViewIfNeeded(); await opt.click();
    await pause(400, 700);
  }
  const got = await page.locator('[class*=datePickerWrap]').first().innerText();
  if (!got.replace(/\s/g, '').includes(`${d.replace(/-/g, '.')}${hh}:${mm}`)) throw new Error(`공개 예약 확인 실패: ${got}`);
}

module.exports = async function prepare(ctx, dir, m) {
  const page = await ctx.newPage();
  await page.goto('https://clipcreators.naver.com/web/dashboard');
  await pause(2500, 4000);
  // 공지 팝업이 업로드 버튼을 가림 → 있으면 닫기
  await page.getByText('다시 보지 않기', { exact: true }).first().click({ timeout: 3000 }).catch(() => {});
  await page.keyboard.press('Escape').catch(() => {});
  await pause(600, 1000);
  await clickText(page, ['업로드']);
  await pause();
  await clickText(page, ['동영상 업로드']);
  await setFiles(page, path.join(dir, m.video), { timeout: 30000 });
  const box = page.locator('textarea').first();
  await box.waitFor({ timeout: 90000 });
  await pause(2000, 3000);
  // 클립 설명은 12월 추천 해시태그가 들어간 별도 캡션(clipCaption)이 있으면 그걸 쓴다
  await typeInto(page, box, m.clipCaption || m.caption);
  await pause();
  // 커버: 항상 첫 화면
  await page.locator('img[alt="커버 1"]').first().click().catch(() => {});
  await pause();
  const c = m.clip || {};
  if (c.category1) { await pickCategory(page, 1, c.category1); await pause(); }
  if (c.category2) await pickCategory(page, 2, c.category2);
  // 공개 예약 (12-12 확인한 화면): manifest.clip.reserve = "YYYY-MM-DD HH:mm"
  if (c.reserve) await setReserve(page, c.reserve);
  return page;
};

module.exports.setReserve = setReserve;

// 자동 게시: 영상 업로드가 끝나 [등록] 버튼이 켜지면 누른다. (첫 실행은 같이 확인 — 버튼 이름 미검증)
module.exports.post = async (page) => {
  const btn = page.getByRole('button', { name: /^(등록|등록하기|게시|게시하기|예약|예약하기|예약 등록)$/ }).last();
  await btn.waitFor({ timeout: 60000 });
  for (let i = 0; i < 90 && await btn.isDisabled(); i++) await page.waitForTimeout(2000); // 업로드 끝날 때까지 최대 3분
  await btn.click();
  await page.waitForTimeout(8000);
  await page.getByRole('button', { name: /^(확인|등록)$/ }).last().click({ timeout: 5000 }).catch(() => {}); // 확인 창이 한 번 더 뜨면
  await page.waitForTimeout(5000);
};