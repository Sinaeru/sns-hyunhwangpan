// 틱톡 스튜디오 업로드: 영상 → 설명 입력 → (게시는 사람이 누름)
const path = require('path');
const { pause, clickText, setFiles, typeInto } = require('../lib/browser');

module.exports = async function prepare(ctx, dir, m) {
  const page = await ctx.newPage();
  await page.goto('https://www.tiktok.com/tiktokstudio/upload');
  await setFiles(page, path.join(dir, m.video), { timeout: 30000 });
  const box = page.locator('div[contenteditable="true"]').first();
  await box.waitFor({ timeout: 60000 });
  await pause(3000, 5000); // 파일명이 설명칸에 자동으로 들어간 뒤 덮어쓰기
  // '새로운 편집 기능' 같은 안내 팝업이 화면을 가리면 닫기
  await clickText(page, ['확인', '닫기', 'Got it'], { timeout: 3000 }).catch(() => {});
  await page.keyboard.press('Escape').catch(() => {});
  await typeInto(page, box, m.caption);
  return page;
};

// 자동 게시: 업로드가 끝나 [게시] 버튼이 켜지면 누르고, 콘텐츠 목록으로 넘어가는지 확인. (첫 실행은 같이 확인)
module.exports.post = async (page) => {
  const btn = page.locator('button[data-e2e="post_video_button"]').first();
  await btn.waitFor({ timeout: 60000 }).catch(() => {});
  const b = (await btn.count()) ? btn : page.getByRole('button', { name: /^(게시|Post)$/ }).last();
  for (let i = 0; i < 90 && await b.isDisabled().catch(() => false); i++) await page.waitForTimeout(2000);
  await b.click();
  await page.getByRole('button', { name: /^(지금 게시|Post now)$/ }).click({ timeout: 5000 }).catch(() => {}); // 확인 창이 뜨는 경우
  await page.waitForURL(/tiktokstudio\/content|manage/, { timeout: 180000 });
};