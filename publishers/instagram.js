// 인스타그램 웹: 만들기 → 파일 → 다음 → 다음 → 문구 입력 → (공유하기는 사람이 누름)
const path = require('path');
const { pause, clickText, setFiles, typeInto } = require('../lib/browser');

module.exports = async function prepare(ctx, dir, m) {
  const page = await ctx.newPage();
  await page.goto('https://www.instagram.com/');
  await pause(2500, 4000);
  await page.locator('svg[aria-label="새로운 게시물"], svg[aria-label="New post"]').first().click();
  await pause();
  // 메뉴가 펼쳐지는 화면이면 '게시물' 선택
  await clickText(page, ['게시물', 'Post'], { timeout: 3000 }).catch(() => {});
  const files = m.images.length ? m.images : [m.video];
  await setFiles(page, files.map((f) => path.join(dir, f)));
  await pause(2500, 3500);
  // PC 기본값은 1:1 자르기 → 비율 버튼에서 원본(4:5 캐러셀 그대로)으로 바꾼다
  await page.locator('svg[aria-label="자르기 선택"], svg[aria-label="Select crop"]').first().click();
  await pause(600, 1000);
  await clickText(page, ['원본', 'Original', '4:5'], { timeout: 5000 });
  await pause();
  await clickText(page, ['다음', 'Next']); await pause();
  await clickText(page, ['다음', 'Next']); await pause();
  const box = page.locator('div[role="dialog"] div[contenteditable="true"]').first();
  await box.waitFor({ timeout: 15000 });
  await typeInto(page, box, m.caption);
  return page; // '공유하기' 직전에서 멈춤
};

// 자동 게시: '공유하기' 클릭 → 공유 완료 문구(또는 편집 창이 닫힘)까지 기다림. 12-11 수동 검증됨(ig_share.js)
module.exports.post = async (page) => {
  const d = page.locator('div[role="dialog"]').last();
  await d.getByRole('button', { name: /^공유하기$|^Share$/ }).first().click()
    .catch(() => d.getByText(/^공유하기$|^Share$/).first().click());
  const done = page.getByText(/공유되었습니다|has been shared/).first();
  await done.waitFor({ timeout: 180000 }).catch(async () => {
    if (await page.locator('div[role="dialog"] div[contenteditable="true"]').count()) throw new Error('공유 완료를 확인 못 함');
  });
};