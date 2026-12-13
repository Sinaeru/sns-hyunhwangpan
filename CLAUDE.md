# 설치 안내 (Claude Code용)

수강생이 이 저장소 링크를 주며 "설치해 줘"라고 하면 아래 순서대로 진행한다. 수강생은 코딩을 모른다. 설명은 한국어로 짧게 하고, 명령어를 따라 치게 하지 말고 직접 실행한다.

## 1. 설치 위치 — 반드시 원드라이브 밖

- 기본 위치: `%USERPROFILE%\sns-hyunhwangpan` (예: `C:\Users\<이름>\sns-hyunhwangpan`).
- 바탕화면·문서·OneDrive 폴더 안에는 설치하지 않는다. `profiles\`(크롬 로그인 정보)가 클라우드로 올라가면 안 된다.
- 이미 폴더가 있으면 덮어쓰지 말고 수강생에게 묻는다.

## 2. 필요한 프로그램

없을 때만 설치한다(winget 사용, 설치 전 수강생에게 한 줄로 알림).

- Node.js LTS: `winget install -e --id OpenJS.NodeJS.LTS`
- Git: `winget install -e --id Git.Git` (Git 없이 ZIP으로 받아도 된다)
- Chrome이 없으면 설치를 안내한다.

설치 직후 새 터미널에서 `node -v` 로 확인한다.

## 3. 받기와 준비

```
git clone https://github.com/Sinaeru/sns-hyunhwangpan.git "%USERPROFILE%\sns-hyunhwangpan"
cd "%USERPROFILE%\sns-hyunhwangpan"
npm install
copy accounts\예시계정.json.example accounts\내계정.json
node setup.js
```

- `accounts\내계정.json`의 `name`을 파일명과 같게(`내계정`) 맞춘다. 수강생이 계정 이름(예: 육아)을 말하면 파일명과 name을 그 이름으로 바꾼다.
- `node setup.js`가 데이터 폴더(기본: 바탕화면\자동화 시스템)와 `제작법\<카테고리>.md`를 만들고 마지막 줄에 `배포현황.html` 경로를 출력한다.

## 4. 현황판 서버 켜기 + 자동 시작

- `board_hidden.vbs`를 실행해 현황판 서버(127.0.0.1:5181)를 창 없이 켠다.
- PC를 켤 때마다 자동으로 켜지도록 작업 스케줄러에 등록한다:
  `schtasks /Create /TN "SNS 현황판 서버" /SC ONLOGON /TR "wscript.exe \"<설치폴더>\board_hidden.vbs\"" /F`
- `배포현황.html`을 기본 브라우저로 연다. 현황판이 보이면 설치 완료라고 알린다.

## 5. 초기 세팅 (수강생과 대화로)

1. 내 채널 주소: 블로그(blog.naver.com/아이디), 클립(clip.naver.com/@아이디), 인스타(instagram.com/아이디), 쓰면 틱톡·유튜브. 받아서 계정 JSON의 `profiles`에 넣는다. 여러 개면 모두 넣는다. 로그인은 필요 없다.
2. 자동 업로드나 협업 가져오기를 쓸 때만: `node login.js <계정이름>`으로 업로드 전용 크롬을 띄우고, 수강생이 직접 로그인하게 한다. 비밀번호를 묻거나 받지 않는다.
3. [배포 새로고침]을 눌러 최근 글이 체크되는지 함께 확인한다.

## 지켜야 할 것

- `autopost.json`은 모두 false로 둔다. 수강생이 한 번 지켜보며 성공한 채널만 켠다.
- 계획 데이터(`콘텐츠계획.json` 등)를 고칠 땐 먼저 백업하고, 내가 만든 항목만 고친다.
- `lib\*.js`를 고친 뒤에는 현황판 서버를 다시 시작한다(실행 중인 board_server.js 노드 프로세스를 끄고 board_hidden.vbs 실행).
- 설정 항목 설명은 `설정안내.txt`를 따른다.
