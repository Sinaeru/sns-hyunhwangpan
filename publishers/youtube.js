// 유튜브 스튜디오 업로드(쇼츠): 영상 → 제목/설명 → 아동용 아님 → 다음×3 → 공개 선택 → (게시는 사람이 누름)
const path = require('path');
const { pause, clickText, setFiles, typeInto } = require('../lib/browser');

module.exports = async function prepare(ctx, dir, m) {
  const page = await ctx.newPage();
  await page.goto('https://www.youtube.com/upload');
  await setFiles(page, path.join(dir, m.video), { timeout: 30000 });
  const title = page.locator('#title-textarea #textbox').first();
  await title.waitFor({ timeout: 60000 });
  await pause(2000, 3000);
  const t = m.title.includes('#Shorts') ? m.title : `${m.title} #Shorts`;
  await typeInto(page, title, t.slice(0, 100));
  await typeInto(page, page.locator('#description-textarea #textbox').first(), m.caption);
  await page.locator('tp-yt-paper-radio-button[name="VIDEO_MADE_FOR_KIDS_NOT_MFK"]').click();
  for (let i = 0; i < 3; i++) { await pause(); await clickText(page, ['다음', 'Next']); }
  await pause();
  await page.locator('tp-yt-paper-radio-button[name="PUBLIC"]').click();
  return page;
};

// 자동 게시: [게시] 클릭 → '동영상 게시됨'/'처리 중' 창 확인. (첫 실행은 같이 확인)
module.exports.post = async (page) => {
  await page.locator('#done-button').first().click();
  await page.getByText(/게시됨|게시되었습니다|published|처리 중|processing/i).first().waitFor({ timeout: 180000 });
  await page.waitForTimeout(3000);
};