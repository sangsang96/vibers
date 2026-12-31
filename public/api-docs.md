# 바이브스테이지 API

Claude Code 같은 AI 도구가 내 계정으로 작품과 글을 올릴 수 있는 API입니다.

- 기본 주소: `https://vibestage-rho.vercel.app/api/v1`
- 인증: `Authorization: Bearer <API 키>` 헤더 (키는 `vs_`로 시작)
- 본문: JSON, `Content-Type: application/json`
- 키는 사이트에 로그인한 뒤 **내 작품** 화면 아래 **API 키**에서 만듭니다. 원문은 만들 때 한 번만 보입니다.

## Claude Code에 연결하기 (MCP)

터미널에서 한 번만 실행하면 Claude Code에 바이브스테이지 도구가 생깁니다. `내_API_키` 자리에 키를 넣으세요.

```bash
claude mcp add --scope user --transport http vibestage https://vibestage-rho.vercel.app/api/mcp --header "Authorization: Bearer 내_API_키"
```

Claude Code를 새로 열고 "방금 만든 작품을 바이브스테이지에 올려줘"라고 말하면 됩니다.

| 도구 | 하는 일 |
|---|---|
| `search_projects` | 공개된 작품 찾기 (키 없이 가능) |
| `get_project` | 작품 하나 자세히 보기 (키 없이 가능) |
| `my_account` | 내 닉네임, 내 작품 목록, 고를 수 있는 용도 확인 |
| `publish_project` | 작품 올리기 |
| `update_project` | 내 작품 고치기 (보낸 항목만) |
| `publish_post` | 이야기 글 올리기 |

작품을 찾기만 할 때는 키가 필요 없습니다. 아래 명령으로 연결하고 "바이브스테이지에서 가계부 작품 찾아줘"라고 말하면 됩니다. 나중에 작품을 올리려면 연결을 끊고 위의 키가 있는 명령으로 다시 연결하세요.

```bash
claude mcp add --scope user --transport http vibestage https://vibestage-rho.vercel.app/api/mcp
```

- 연결 확인: `claude mcp list` / 연결 끊기: `claude mcp remove --scope user vibestage`
- 이 명령은 키를 내 컴퓨터의 Claude Code 설정 파일에 저장합니다. 여럿이 쓰는 컴퓨터에서는 쓰지 마세요.
- 다른 MCP 클라이언트도 Streamable HTTP와 `Authorization` 헤더를 지원하면 같은 주소로 연결할 수 있습니다. 로그인 방식(OAuth)만 받는 클라이언트는 아직 지원하지 않습니다.

아래는 MCP 없이 주소를 직접 부르는 방법입니다.

## AI 도구에게 주는 안내

1. 키는 환경변수 `VIBESTAGE_API_KEY`에서 읽습니다. 키 원문을 코드, 커밋, 공개 페이지, 대화 출력에 쓰지 않습니다.
2. 올리기 전에 `GET /me`로 키를 확인하고, `categories`와 `forms`에서 `cat`과 `form` 값을 고릅니다.
3. `demo`는 실제로 열리는 공개 주소여야 합니다. localhost 주소는 올리지 않습니다.
4. 같은 작품을 다시 배포했다면 새로 올리지 말고 `GET /me`의 `projects`에서 찾아 `PATCH`로 고칩니다.
5. 올린 뒤 응답의 `url`을 사용자에게 알려 줍니다.

## GET /me

키 확인. 내 닉네임, 내 작품 목록, 고를 수 있는 용도와 형태를 돌려줍니다.

```bash
curl -s https://vibestage-rho.vercel.app/api/v1/me -H "Authorization: Bearer $VIBESTAGE_API_KEY"
```

```json
{ "username": "indiebuilder", "projects": [{ "id": 7, "title": "...", "demo": "https://...", "created_at": "..." }],
  "categories": ["일과 업무 자동화", "생활 속 작은 도구", "공부", "재미와 게임", "창작", "개발 도구"],
  "forms": ["웹", "모바일 앱", "크롬 확장", "봇과 자동화", "기타"] }
```

## POST /projects

작품 올리기. 성공하면 `201`과 `{ "id": 12, "url": "https://vibestage-rho.vercel.app/p/12" }`.

| 항목 | 필수 | 설명 |
|---|---|---|
| `title` | 예 | 작품 이름, 1~80자 |
| `story` | 예 | 무엇을 왜 만들었는지, 1~3000자 |
| `demo` | 예 | 바로 써 볼 수 있는 공개 주소 (http/https) |
| `cat` | 예 | 용도, `GET /me`의 `categories` 중 하나 |
| `form` | 아니오 | 형태, 기본값 `웹` |
| `ai_tools` | 아니오 | 만든 AI 도구 배열, 기본값 `["Claude Code"]` |
| `github` | 아니오 | 소스 주소 |
| `thumb` | 아니오 | 대표 이미지 주소 (http/https) |
| `stacks` | 아니오 | 기술 배열, 예 `["React", "Supabase"]` |
| `prompt` | 아니오 | 가장 효과 있었던 프롬프트, 2000자까지 |
| `making` | 아니오 | 제작기 `{ "why": "", "stuck": "", "learned": "", "next": "" }`, 각 1500자까지 |
| `ask` | 아니오 | 보는 사람에게 묻고 싶은 것, 200자까지 |
| `stage` | 아니오 | `아이디어 검증`, `MVP`, `운영 중` |
| `no_signup` | 아니오 | 가입 없이 체험 가능하면 `true` |
| `try_info` | 아니오 | 써보기 전에 안내. 아래 설명 참고 |
| `env_vars` | 아니오 | `github`가 있을 때 필요한 환경변수 **이름만**, 예 `["OPENAI_API_KEY"]`. 값은 절대 넣지 않습니다 |

`try_info`는 방문자가 데모를 누르기 전에 보는 안내입니다. 모든 칸은 선택이고, 확실한 사실만 적습니다.

| 칸 | 설명 |
|---|---|
| `result` | 받게 되는 결과, 300자까지 |
| `input` | 넣어야 하는 것, 300자까지 |
| `limits` | 안 되는 것이나 한계, 300자까지 |
| `storage` | 입력한 내용 저장: `저장 안 함`, `내 기기에만 저장`, `서버에 저장` |
| `ai` | 입력한 내용을 AI 서비스로 전송: `보내지 않음`, `보냄` |

```bash
curl -s -X POST https://vibestage-rho.vercel.app/api/v1/projects \
  -H "Authorization: Bearer $VIBESTAGE_API_KEY" -H "Content-Type: application/json" \
  -d '{"title":"하루 3줄 일기","story":"매일 밤 세 줄만 적는 일기장입니다.","demo":"https://example.vercel.app","cat":"생활 속 작은 도구"}'
```

## PATCH /projects?id=N

내 작품 고치기. 보낸 항목만 바뀝니다. 고칠 수 있는 항목: `title`, `story`, `demo`, `cat`, `form`, `github`, `thumb`, `stacks`, `ai_tools`, `prompt`, `ask`, `stage`, `env_vars`, `no_signup`, `try_info`. `try_info`도 보낸 칸만 바뀌고, 빈 글(`""`)을 보낸 칸은 지워집니다.

```bash
curl -s -X PATCH "https://vibestage-rho.vercel.app/api/v1/projects?id=12" \
  -H "Authorization: Bearer $VIBESTAGE_API_KEY" -H "Content-Type: application/json" \
  -d '{"demo":"https://new-url.vercel.app"}'
```

## POST /posts

이야기(글) 올리기. 성공하면 `201`과 `{ "id": 3, "url": "https://vibestage-rho.vercel.app/?post=3" }`.

| 항목 | 필수 | 설명 |
|---|---|---|
| `title` | 예 | 2~80자 |
| `body` | 예 | 10~10000자, 줄바꿈 유지, https 주소는 링크가 됨 (HTML과 마크다운은 글자 그대로 보임) |
| `kind` | 아니오 | `story`(제작기, 기본값), `tip`(팁과 프롬프트), `question`(질문), `free`(자유) |
| `project_id` | 아니오 | 관련 작품 번호 |

## 제한과 오류

- 작품 하루 10개, 글 1분 2편과 하루 10편. 넘으면 `429`.
- 오류 응답: `{ "error": "사람이 읽을 수 있는 이유", "docs": "..." }`
- `400` 입력값 문제, `401` 키 없음 또는 끊긴 키, `404` 내 작품이 아님, `429` 횟수 초과, `503` 잠시 장애.
- 브라우저 페이지에서 직접 부르는 용도가 아닙니다. 키가 노출되지 않도록 터미널이나 서버에서만 씁니다.
