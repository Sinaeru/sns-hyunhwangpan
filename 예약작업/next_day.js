const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { ROOT, DATA, getMake } = require('../lib/config');

const day = new Date().toLocaleDateString('sv-SE');
const only = (i => i > 0 ? String(process.argv[i + 1] || '').replace(/[^\w-]/g, '') : '')(process.argv.indexOf('--id')); // [🤖 지금 만들기]
const log = fs.openSync(path.join(__dirname, 'next_day_log_' + day + (only ? '_' + only : '') + '.txt'), 'a');
function note(text) { fs.writeSync(log, '\n' + new Date().toISOString() + ' ' + text + '\n'); }

const { findClaude } = require('../lib/ai');
try {
  if (!only && !getMake().on) { note('자동 제작 꺼짐'); return; }
  const prompt = fs.readFileSync(path.join(__dirname, 'next_day_prompt.txt'), 'utf8')
    .replace(/{{(DATA|ROOT|PORT|ONLY)}}/g, (_, key) => ({ DATA, ROOT, PORT: require('../lib/config').port, ONLY: only ? fs.readFileSync(path.join(__dirname, 'make_now_prompt.txt'), 'utf8').split('<id>').join(only) : '' })[key]);
  const file = findClaude();
  note('시작 ' + file);
  const options = { cwd: ROOT, windowsHide: true, stdio: ['pipe', log, log] };
  // npm 배치 실행기의 경우 cmd가 프롬프트의 특수문자를 해석하지 않도록 표준 입력 사용
  const result = /\.(cmd|bat)$/i.test(file)
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', '""%CLAUDE_ENTRY%" -p --permission-mode auto"'],
      { ...options, windowsVerbatimArguments: true, input: prompt, env: { ...process.env, CLAUDE_ENTRY: file } })
    : spawnSync(file, ['-p', prompt, '--permission-mode', 'auto'], options);
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
  note('종료 코드 ' + process.exitCode);
} catch (e) {
  note(e.message);
  process.exitCode = 1;
} finally { fs.closeSync(log); }
