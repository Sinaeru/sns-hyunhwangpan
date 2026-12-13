const fs = require('fs');
const path = require('path');

function manualStates(dir, m) {
  // 직접 올리는 것(블로그·클립 피드): 현황 페이지의 켜기/끄기 버튼이나 링크 칸(board_server.js가 manifest.manual에 저장)
  // 예전 방식 '직접올린링크.txt'도 계속 읽는다
  const linkFile = path.join(dir, '직접올린링크.txt');
  const links = fs.existsSync(linkFile) ? (fs.readFileSync(linkFile, 'utf8').match(/https?:\/\/\S+/g) || []) : [];


  // manualKeys가 있으면 그 목록(예: 블로그·클립 영상), 없으면 블로그·클립 피드
  const RE = { 블로그: /blog\.naver\.com/ };
  const keys = m.manualKeys || ['블로그', '클립 피드'];
  return keys.map((label) => [label, RE[label] || /clip\.naver\.com|naver\.me/]).map(([label, re]) => {
    const st = m.manual?.[label] || {};
    const url = st.url || links.find((u) => re.test(u)) || '';
    const on = st.on ?? !!url;
    return { label, url, on };
  });
}
module.exports = { manualStates };
