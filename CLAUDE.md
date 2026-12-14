# 설치 안내 (Claude Code용)

수강생이 이 저장소 링크를 주며 "설치해 줘"라고 하면 아래 순서대로 진행한다. 수강생은 코딩을 모른다. 설명은 한국어로 짧게 하고, 명령어를 따라 치게 하지 말고 직접 실행한다.

**먼저 운영체제를 확인한다** (윈도우 / 맥). 아래에서 해당하는 쪽만 따른다.

## 1. 설치 위치 — 클라우드 동기화 폴더 밖

- 윈도우: `%USERPROFILE%\sns-hyunhwangpan` (예: `C:\Users\<이름>\sns-hyunhwangpan`). 바탕화면·문서·OneDrive 안에는 설치하지 않는다.
- 맥: `~/sns-hyunhwangpan` (예: `/Users/<이름>/sns-hyunhwangpan`). 데스크탑·문서·iCloud Drive 안에는 설치하지 않는다.
- 이유: `profiles` 폴더(크롬 로그인 정보)가 클라우드로 올라가면 안 된다.
- 이미 폴더가 있으면 덮어쓰지 말고 수강생에게 묻는다.

## 2. 필요한 프로그램

없을 때만 설치한다(설치 전 수강생에게 한 줄로 알림).

| | 윈도우 | 맥 |
| --- | --- | --- |
| 설치 도구 | winget (기본 내장) | Homebrew 없으면 설치: https://brew.sh 의 한 줄 명령 (맥 비밀번호는 수강생이 직접 입력) |
| Node.js LTS | `winget install -e --id OpenJS.NodeJS.LTS` | `brew install node` |
| Git | `winget install -e --id Git.Git` | `xcode-select --install` 또는 `brew install git` |
| ffmpeg (배경음악) | `winget install -e --id Gyan.FFmpeg` | `brew install ffmpeg` |
| Chrome | 없으면 설치 안내 | 없으면 설치 안내 (`/Applications/Google Chrome.app`) |

설치 직후 새 터미널에서 `node -v` 로 확인한다.

## 3. 받기와 준비

윈도우:
```
git clone https://github.com/Sinaeru/sns-hyunhwangpan.git "%USERPROFILE%\sns-hyunhwangpan"
cd "%USERPROFILE%\sns-hyunhwangpan"
npm install
copy accounts\예시계정.json.example accounts\내계정.json
node setup.js
```

맥:
```
git clone https://github.com/Sinaeru/sns-hyunhwangpan.git ~/sns-hyunhwangpan
cd ~/sns-hyunhwangpan
npm install
cp accounts/예시계정.json.example accounts/내계정.json
node setup.js
```

- `accounts/내계정.json`의 `name`을 파일명과 같게(`내계정`) 맞춘다. 수강생이 계정 이름(예: 육아)을 말하면 파일명과 name을 그 이름으로 바꾼다.
- `node setup.js`가 데이터 폴더(기본: 바탕화면/데스크탑의 `자동화 시스템`)와 `제작법/<카테고리>.md`를 만들고 마지막 줄에 `배포현황.html` 경로를 출력한다.

## 4. 현황판 서버 켜기 + 자동 시작

윈도우:
- `node setup.js`가 이미 서버(127.0.0.1:5181)를 창 없이 켜고, 로그인 시 자동 시작을 시작프로그램 폴더에 등록한다(`SNS 현황판 서버.vbs`, 관리자 권한 불필요).
- winget으로 Node.js를 방금 설치했다면, 자동 시작이 node를 찾도록 PC를 한 번 다시 시작하라고 안내해도 좋다.

맥:
- `node setup.js`가 이미 서버를 켜고 로그인 시 자동 시작까지 등록한다(`~/Library/LaunchAgents/com.sns-hyunhwangpan.server.plist`).
- 확인: `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:5181/` 가 응답하면 된다. 안 되면 `launchctl print gui/$(id -u)/com.sns-hyunhwangpan.server` 로 원인을 본다.
- 전날 자동 제작은 `com.sns-hyunhwangpan.nextday.plist` 로 등록된다(현황판에서 켜고 시간 저장 시). 맥이 잠자기 중이면 깨어난 뒤 실행된다.

공통: `배포현황.html`을 기본 브라우저로 연다(맥: `open "<경로>"`). 현황판이 보이면 설치 완료라고 알린다.
- 수강생에게 두 가지를 알린다: ① 현황판은 바탕화면 **SNS 현황판** 아이콘으로 연다(서버가 꺼져 있으면 켜고 크롬으로 엶 · `open_board.js`). 크롬 즐겨찾기도 되지만 서버가 꺼져 있으면 버튼이 안 되니 아이콘을 쓰게 한다. 안 열리면 프로그램 폴더 `현황판열기_오류.txt`를 본다. `http://127.0.0.1:5181`은 서버 주소일 뿐이다. ② 데이터 폴더 `자동화 시스템`이 어디에 생겼는지(바탕화면이 OneDrive면 OneDrive 바탕화면). 로그인 정보는 프로그램 폴더에 있어서 괜찮다.

## 5. 설치 점검 (반드시)

- `node 점검.js` 를 실행하고 결과표를 수강생에게 그대로 보여 준다.
- ❌ 항목은 옆에 적힌 방법대로 고친 뒤 다시 실행한다. ❌가 0개가 될 때까지 반복한다.
- 'Claude Docs 연결'이 ❌이면 수강생에게 claude.ai(클로드 앱) 설정 → 커넥터에서 Claude Docs를 켜 달라고 한다. 꺼져 있으면 자동 제작·지금 만들기로 만든 글이 클로드 앱에 보이지 않는다.
- ⚠️ 항목(Git, ffmpeg, 전날 자동 제작 꺼짐, 채널 주소 비어 있음 등)은 설명만 하고 넘어가도 된다. 채널 주소는 다음 단계에서 넣는다.
- 고치지 못하면 결과표 화면을 캡처해 강사에게 보내라고 안내한다.

## 6. 초기 세팅 (수강생과 대화로)

1. 내 채널 주소: 현황판 왼쪽 메뉴 **⚙️ 내 채널**에서 수강생이 직접 넣고 [저장]한다(블로그 blog.naver.com/아이디, 클립 clip.naver.com/@아이디, 인스타 instagram.com/아이디, 쓰면 틱톡·유튜브; 여러 개면 [+ 주소 추가]). 수강생이 원하면 대신 받아서 계정 JSON의 `profiles`에 넣어도 된다. 로그인은 필요 없다.
2. 자동 업로드나 협업 가져오기를 쓸 때만: `node login.js <계정이름>`으로 업로드 전용 크롬을 띄우고, 수강생이 직접 로그인하게 한다. 비밀번호를 묻거나 받지 않는다.
3. [배포 새로고침]을 눌러 최근 글이 체크되는지 함께 확인한다.

## 7. 숏츠 편집기 + 내 목소리 (같은 저장소 안에 함께 들어 있음)

설치 폴더 안 `shorts-editor/`(숏츠 편집기, 5178)와 `my-voice/`(내 목소리 TTS, 5179). 현황판 설치가 끝나면 이어서 설치한다(수강생이 "편집기는 나중에"라고 하면 건너뛴다).

1. **필요한 것:** Node.js, ffmpeg(위 2번 표). 내 목소리는 **Voicebox**(무료 오픈소스, GitHub `jamiepine/voicebox` 최신 릴리스)가 더 필요하다. 받기 전에 "목소리 엔진 Voicebox를 설치할게요"라고 한 줄 알린다. 윈도우는 설치 파일(`%LOCALAPPDATA%\Voicebox\voicebox-server.exe`가 생김), 맥은 dmg(`/Applications/Voicebox.app`). 다른 곳에 깔렸으면 실행 파일 경로를 환경변수 `VOICEBOX_EXE`로 준다.
2. `npm install`은 필요 없다(두 프로그램 모두 node 기본 모듈만 씀).
3. **바탕화면 바로가기 두 개**를 만든다.
   - 윈도우: `숏츠 편집기.lnk` → `shorts-editor\start.bat`, `내 목소리.lnk` → `my-voice\start.bat` (작업 폴더 = 각 폴더, 창 최소화로 실행). 실행하면 서버가 켜지고 브라우저가 열린다.
   - 맥: `숏츠 편집기.command` / `내 목소리.command` (내용: `cd <폴더> && open http://localhost:5178 & node server.js` 식, `chmod +x`).
4. **확인:** 둘 다 켜서 `http://localhost:5178`, `http://localhost:5179`가 열리면 된다. 내 목소리는 오른쪽 위가 "목소리 엔진 준비됨"이 될 때까지(처음엔 모델 받느라 몇 분) 기다린다.
5. **내 목소리는 비어 있는 상태로 시작한다.** 강사의 녹음·목소리는 들어 있지 않다. 수강생과 함께 `my-voice/사용법.md` 순서대로 ① 녹음(10~20문장) → ★·◆ 고르기 → ② 새 문장 2줄 만들어 들어 보기까지 진행한다. 안 닮으면 녹음 음량부터 확인하고 ★를 바꿔 본다.
6. 숏츠 편집기 사용법은 `shorts-editor/사용법.md`. 기본 목소리(윈도우 음성)는 윈도우에서만 된다. 맥은 내 목소리를 쓰거나 목소리 파일을 넣는다.
7. 수강생 작업물 폴더(`shorts-editor/projects`, `my-voice/recordings`·`output`·`voicebox-data`·`state.json`)는 깃허브에 올라가지 않고, 업데이트 때도 지우거나 덮어쓰지 않는다.

## 업데이트 ("최신 버전으로 업데이트해 줘")

1. 설치 폴더에 `.git`이 있으면 `git pull`. 없으면(ZIP 설치) https://github.com/Sinaeru/sns-hyunhwangpan/archive/refs/heads/main.zip 을 임시 폴더에 받아 풀고, 프로그램 파일만 설치 폴더에 덮어쓴다.
   - 절대 덮어쓰거나 지우지 말 것: `accounts/`, `config.json`, `profiles/`, `제작법/`, `autopost.json`(수강생이 켠 값), 데이터 폴더(`자동화 시스템`), `shorts-editor/projects/`, `my-voice/`의 `recordings/`·`output/`·`voicebox-data/`·`state.json`.
   - 숏츠 편집기·내 목소리가 켜져 있었다면 업데이트 뒤 각 창을 닫고 바로가기로 다시 켜게 한다.
2. `npm install` → `node setup.js` (기존 설정·데이터는 유지된다).
3. 현황판 서버 다시 시작 (새 코드는 재시작해야 적용된다):
   - 윈도우: 명령줄에 `board_server.js`가 있는 node 프로세스만 끄고 `board_hidden.vbs` 실행.
   - 맥: `launchctl kickstart -k gui/$(id -u)/com.sns-hyunhwangpan.server`
4. `node 점검.js` 로 확인하고, 현황판을 새로고침(F5)하라고 알린다.

## 클로드 앱 작업물을 현황판에 넣기 ("클로드 앱 작업물 불러와 줘")

현황판 계획 창의 '작업물 고르기'는 데이터 폴더의 `작업물목록.json`을 보여 준다. 수강생이 클로드 앱에서 만든 작업물을 넣어 달라고 하면:
1. **기간을 꼭 묻는다** (예: 이번 주, 12/1~12/14). 전체를 불러오지 않는다.
2. `list_artifacts`로 그 기간에 바뀐 '내 것(mine)'만 고른다 (지운 것 제외). 작업물을 만들거나 고치지 않는다.
3. 각 작업물을 `config.json`의 categories 중 하나로 나눈다 (애매하면 `기타`).
4. `POST http://127.0.0.1:5181/works` 에 UTF-8 JSON `{"items":[{"id":"<claude.ai/artifact/ 뒤 id>","title":"제목","date":"YYYY-MM-DD","cat":"카테고리"}]}` 를 보낸다. 이미 있는 id는 서버가 알아서 건너뛴다. JSON 파일을 직접 고치지 않는다.
5. 들어간 개수를 알리고 현황판 새로고침 → [+ 계획 추가] → 기획물 → 카테고리 → '작업물 고르기'에서 고르면 스케줄표에 들어간다고 안내한다.
(현황판 계획 창의 '🔄 클로드 앱 작업물 불러오기'에서 기간을 고르면 이 부탁 문장이 복사된다.)

## 지켜야 할 것

- **프로그램 파일(.js 등)은 되도록 고치지 않는다.** 현황판의 [업데이트] 버튼이 새 버전으로 덮어쓰기 때문이다(고친 파일은 `백업/업데이트전_날짜`에 보관되지만 다시 합쳐야 한다). 수강생이 새 기능을 원하면 먼저 화면에 있는 기능(⚙️ 내 채널의 '다른 채널', 계획 창의 '기타' 올릴 곳 등)으로 되는지 보고, 안 되면 "강사에게 요청하세요"라고 안내한다. 채널 주소·설정·제작법처럼 데이터/설정 파일을 고치는 건 괜찮다.
- `VERSION` 파일은 고치지 않는다(업데이트 알림 기준).

- `autopost.json`은 모두 false로 둔다. 수강생이 한 번 지켜보며 성공한 채널만 켠다.
- 계획 데이터(`콘텐츠계획.json` 등)를 고칠 땐 먼저 백업하고, 내가 만든 항목만 고친다.
- `lib/*.js`를 고친 뒤에는 현황판 서버를 다시 시작한다.
  - 윈도우: 실행 중인 board_server.js 노드 프로세스를 끄고 board_hidden.vbs 실행.
  - 맥: `launchctl kickstart -k gui/$(id -u)/com.sns-hyunhwangpan.server`
- 맥은 처음 자동 업로드 때 "터미널/node가 크롬을 제어하려 합니다" 같은 권한 창이 뜰 수 있다. 수강생에게 [허용]을 누르게 한다.
- 설정 항목 설명은 `설정안내.txt`를 따른다.
