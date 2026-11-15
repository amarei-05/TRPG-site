# TRPG 로그 아카이브

Roll20 채팅 로그 HTML을 `logs/` 폴더에 올리면 GitHub Actions가 자동으로 정리해서
GitHub Pages 사이트에 세션 항목을 만들어 줍니다. 서버나 DB는 필요 없어요.

## 처음 한 번 설정

1. GitHub에서 새 **공개(Public)** 저장소를 만들고 이 폴더의 파일을 전부 올립니다.
   (`.github` 폴더도 꼭 같이 올라가야 해요)
2. 저장소 **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 바꿉니다.
3. **Actions** 탭에서 "로그 사이트 빌드·배포"가 초록색 체크가 되면
   `https://<아이디>.github.io/<저장소이름>/` 에서 사이트를 볼 수 있어요.

## 로그 올리기

1. Roll20 Chat Archive에서 원하는 세션 페이지를 열고 **Ctrl+S**로 저장합니다.
   ("웹페이지, 전체"로 저장해도 되고, 같이 생기는 `_files` 폴더는 올릴 필요 없어요)
2. GitHub 저장소의 `logs` 폴더로 들어가 **Add file → Upload files**로 HTML 파일을 끌어다 놓고 **Commit changes**.
3. 1~2분 뒤 사이트에 세션이 자동으로 생깁니다.

- 날짜·시간, 참여자, 아바타는 로그에서 자동으로 뽑아요.
- Roll20 게임 이름 앞의 `[DKBG]` 같은 대괄호는 **태그**가 됩니다.

## 세션 정보 직접 정하기 (`site.config.json`)

```json
{
  "siteTitle": "TRPG 로그 아카이브",
  "defaults": { "privateMessages": "toggle" },
  "sessions": {
    "logs 폴더 안의 파일이름.html": {
      "title": "목록에 보일 제목",
      "tags": ["DKBG", "1회차"],
      "system": "사용한 룰",
      "summary": "한 줄 소개",
      "privateMessages": "remove",
      "hidden": false
    }
  }
}
```

| 항목 | 설명 |
|---|---|
| `privateMessages: "toggle"` | 기본값. 귓속말·비밀 굴림을 데이터에 넣고, 사이트에서 **"귓속말·비밀 굴림 보기"** 토글로 켜고 끕니다(처음엔 꺼짐). |
| `privateMessages: "remove"` | 귓속말·비밀 굴림을 사이트 데이터에서 아예 뺍니다. |
| `hidden: true` | 그 로그를 사이트에 올리지 않습니다. |
| `hiddenSpeakers: ["Nu O."]` | 처음 열었을 때 숨겨 둘 발언자(사담 등). 보는 사람이 이름표를 눌러 다시 켤 수 있어요. |

로그 화면 위쪽의 참여자 이름표를 누르면 그 사람의 대사를 숨기거나 다시 볼 수 있어요.
숨긴 이름은 그 브라우저에 기억돼서 다른 세션에도 똑같이 적용됩니다.

`defaults`에 적은 값은 모든 세션에 적용되고, `sessions`에 적은 값이 우선합니다.

> ⚠️ 공개 사이트라서 `"toggle"`이어도 누구나 토글을 켜면 볼 수 있어요.
> 그리고 `"remove"`여도 **`logs/`에 올린 원본 HTML 파일 자체는 공개 저장소에 그대로 남아요.**
> 꼭 숨겨야 하는 내용이 있으면 Roll20에서 **Hide Whispers / Hide Private Rolls**를 켠 상태로 저장해 주세요.

## 내 컴퓨터에서 미리 보기 (선택)

Node.js가 설치되어 있다면:

```
npm install
npm run build
npx serve _site
```

## 폴더 구조

```
logs/                  Roll20 로그 HTML 올리는 곳
site.config.json       세션 제목·태그·비공개 설정
index.html             세션 목록
session.html           로그 보기 (session.html?id=...)
js/roll20-parser.js    Roll20 HTML → 정리된 JSON
js/log-viewer.js       JSON → 화면
css/style.css          디자인
scripts/build.mjs      logs/ → _site/ 만드는 빌드 스크립트
.github/workflows/     자동 빌드·배포 설정
```
