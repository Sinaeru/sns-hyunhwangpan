// CapCut 프로젝트(draft_content.json) → 숏츠 편집기 make_project cfg
// 사용: node tools/capcut_to_cfg.js "<CapCut 프로젝트 이름>" <style.json> <out cfg.json>
// style.json: 폰트별 크기 배율/스타일(실제 CapCut 결과물에서 잰 값), 필터 vf, 제목 나누기 등
const fs = require('fs'), path = require('path');
const [name, stylePath, outPath] = process.argv.slice(2);
const dir = path.join(process.env.LOCALAPPDATA, 'CapCut', 'User Data', 'Projects', 'com.lveditor.draft', name);
const d = JSON.parse(fs.readFileSync(path.join(dir, 'draft_content.json'), 'utf8'));
const style = JSON.parse(fs.readFileSync(stylePath, 'utf8').replace(/^﻿/, ''));
const s = us => us / 1e6;
const M = {}; for (const arr of Object.values(d.materials)) if (Array.isArray(arr)) for (const m of arr) if (m && m.id) M[m.id] = m;

const vtrack = d.tracks.find(t => t.type === 'video');
const cuts = vtrack.segments.map(g => {
  const m = M[g.material_id]; const a = s(g.target_timerange.start), b = a + s(g.target_timerange.duration);
  return { a, b, clip: m.path.replace(/\//g, '\\'), start: +s(g.source_timerange.start).toFixed(3), speed: +(+g.speed).toFixed(4), vol: g.volume };
});
const texts = d.tracks.filter(t => t.type === 'text').flatMap(t => t.segments).map(g => {
  const m = M[g.material_id]; let j = {}; try { j = JSON.parse(m.content); } catch { }
  const fontKey = Object.keys(style.fonts).find(k => (m.font_path || '').includes(k));
  return { a: s(g.target_timerange.start), b: s(g.target_timerange.start + g.target_timerange.duration), text: j.text || '', fontKey,
    sizes: (j.styles || []).map(x => ({ size: x.size, range: x.range })), x: g.clip.transform.x, y: g.clip.transform.y, scale: g.clip.scale.x };
}).sort((p, q) => p.a - q.a);

const overlaysFor = cut => {
  const res = [];
  for (const t of texts) {
    if (!(t.a < cut.b - 0.02 && t.b > cut.a + 0.02)) continue; // 이 컷과 겹치는 글자
    const f = style.fonts[t.fontKey]; if (!f) continue;
    const special = (style.split || []).find(sp => sp.text === t.text);
    if (special) { for (const o of special.overlays) res.push({ ...f.style, ...o }); continue; }
    const size = +(Math.max(...t.sizes.map(z => z.size)) * t.scale * f.pxPerUnit).toFixed(1);
    const lines = t.text.split('\n').length;
    res.push({ ...f.style, text: t.text, size, x: +(0.5 + t.x / 2).toFixed(4), y: +(0.5 - t.y / 2).toFixed(4), line: lines > 1 ? (f.lineMulti || 1.3) : f.style.line || 1.15 });
  }
  return res;
};
const scenes = cuts.map(c => ({
  text: '', silent: true, silentDur: +(c.b - c.a).toFixed(3), clip: c.clip, start: c.start, speed: c.speed,
  videoVol: c.vol > 0 ? c.vol : 0, overlays: overlaysFor(c),
}));
const cfg = { name: style.name || name, aspect: '9:16', vf: style.vf, fonts: Object.values(style.fonts).map(f => ({ file: f.file, family: f.style.font })), scenes };
fs.writeFileSync(outPath, JSON.stringify(cfg, null, 1));
console.log(`컷 ${scenes.length}개, 글자 ${texts.length}개, 총 ${cuts[cuts.length - 1].b.toFixed(2)}초 → ${outPath}`);
