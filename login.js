// 사용법: node login.js 예시계정
// 계정 전용 크롬을 열고 각 플랫폼 로그인 화면을 띄운다. 한 번 로그인하면 계속 유지된다.
const { loadAccount, openBrowser } = require('./lib/browser');

const URLS = {
  instagram: 'https://www.instagram.com/accounts/login/',
  naverclip: 'https://clipcreators.naver.com/',
  tiktok: 'https://www.tiktok.com/login',
  youtube: 'https://studio.youtube.com/',
};

(async () => {
  const account = loadAccount(process.argv[2]);
  const { browser, ctx } = await openBrowser(account);
  for (const p of account.platforms) {
    const page = await ctx.newPage();
    await page.goto(URLS[p]).catch(() => {});
  }
  console.log(`[${account.name}] 크롬에서 각 탭에 로그인해 주세요. 로그인은 이 프로필에 저장돼요.`);
  process.exit(0); // 연결만 끊고 크롬 창은 그대로 둔다
})();
