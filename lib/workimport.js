// [🔄 클로드 앱 작업물 불러오기]: 현황판에서 기간을 골라 '클로드코드에 붙여 넣을 말'을 복사 →
// 클로드코드(대화창, 클로드 앱 도구가 있는 곳)가 그 기간 작업물을 읽어 POST /works 로 보내면 여기서 작업물목록.json에 합친다.
// (claude -p 백그라운드 실행에는 클로드 앱 목록 도구가 없어서 서버가 직접 못 읽음 — 12-14 확인)
const fs = require('fs');
const path = require('path');
const { DATA, categories } = require('./config');

const FILE = path.join(DATA, '작업물목록.json');
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s));

// items: [{ id, title, date, cat }]
function addWorks(items) {
  if (!Array.isArray(items)) throw new Error('items 배열이 필요해요.');
  let works = {};
  try { works = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
  if (!works._설명) works._설명 = "계획 창 '작업물 고르기' 목록. { 카테고리: [[묶음 이름(월), 제목, 클로드 앱 id]] } · id = claude.ai/artifact/<id>";
  const have = new Set(Object.values(works).filter(Array.isArray).flat().map((x) => x[2]));
  let added = 0;
  for (const w of items) {
    const id = String(w?.id || '').replace(/^.*\/artifact\//, '').replace(/[?#].*$/, '').trim();
    if (!/^[\w-]{6,}$/.test(id) || have.has(id) || !w.title) continue;
    const cat = categories.includes(w.cat) ? w.cat : '기타';
    const group = isDay(w.date) ? w.date.slice(0, 4) + '년 ' + Number(w.date.slice(5, 7)) + '월' : '불러온 작업물';
    (works[cat] = works[cat] || []).push([group, String(w.title).slice(0, 120), id]);
    have.add(id); added++;
  }
  fs.writeFileSync(FILE, JSON.stringify(works, null, 2));
  return { got: items.length, added };
}

module.exports = { addWorks };
