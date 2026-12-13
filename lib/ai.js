const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { ROOT, DATA } = require('./config');

function findClaude() {
  const extensions = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : [''];
  for (const dir of process.env.PATH.split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of extensions) {
      const file = path.join(dir.replace(/^"|"$/g, ''), 'claude' + ext);
      if (fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return file;
    }
  }
  const home = process.env.USERPROFILE || require('os').homedir();
  if (process.platform === 'win32') return path.join(home, '.local', 'bin', 'claude.exe');
  // 맥: 예약 실행(launchd)은 PATH가 짧아서 흔한 설치 위치를 직접 찾는다
  return [path.join(home, '.local', 'bin', 'claude'), path.join(home, '.claude', 'local', 'claude'),
    '/opt/homebrew/bin/claude', '/usr/local/bin/claude']
    .find(file => fs.existsSync(file)) || 'claude';
}

const notice = path.join(DATA, '.ai-warning.txt');
function warning() {
  try {
    if (Date.now() - fs.statSync(notice).mtimeMs < 3600000) return fs.readFileSync(notice, 'utf8');
  } catch {}
  return '';
}

function run(input, files) {
  const file = findClaude();
  const args = ['-p', '--output-format', 'text', '--tools', files.length ? 'Read' : 'WebSearch,WebFetch',
    '--allowedTools', files.length ? 'Read' : 'WebSearch,WebFetch'];
  const opts = { cwd: files.length ? path.dirname(path.resolve(files[0])) : ROOT, windowsHide: true };
  return new Promise((resolve, reject) => {
    const child = /\.(cmd|bat)$/i.test(file)
      ? spawn('cmd.exe', ['/d', '/s', '/c', '""%CLAUDE_ENTRY%" ' + args.join(' ') + '"'],
        { ...opts, windowsVerbatimArguments: true, env: { ...process.env, CLAUDE_ENTRY: file } })
      : spawn(file, args, opts);
    let out = '';
    const timer = setTimeout(() => {
      reject(new Error('응답 시간 초과'));
      if (process.platform === 'win32' && child.pid) {
        execFile('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true },
          err => { if (err) child.kill(); });
      } else child.kill('SIGKILL');
    }, 120000);
    child.on('error', err => { clearTimeout(timer); reject(err); });
    child.stdout.setEncoding('utf8').on('data', chunk => { out += chunk; });
    child.stderr.resume();
    child.stdin.on('error', reject);
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0 || !out.trim()) reject(new Error('실행 실패 또는 빈 응답'));
      else resolve(out.trim());
    });
    child.stdin.end(input);
  });
}

async function ask(prompt, { json = false, files = [], task = 'AI 작업', validate } = {}) {
  try {
    if (files.length) prompt += '\nRead 도구로 다음 이미지 파일을 읽으세요.\n' + files.map(f => path.resolve(f)).join('\n');
    if (json) prompt += '\n설명이나 코드 블록 없이 JSON만 출력하세요.';
    const answer = await run(prompt, files);
    const result = json ? JSON.parse(answer.replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')) : answer;
    if (result === null || (validate && !validate(result))) throw new Error('응답 형식 오류');
    return result;
  } catch (err) {
    const reason = err instanceof SyntaxError ? 'JSON 응답 오류' : err.code || err.message;
    const message = task + ' 실패 (' + reason + '). Claude Code 설치와 로그인 상태를 확인하세요.';
    try { fs.writeFileSync(notice, new Date().toLocaleTimeString('ko-KR') + ' · ' + message); } catch {}
    throw new Error(message, { cause: err });
  }
}
module.exports = { ask, findClaude, warning };
