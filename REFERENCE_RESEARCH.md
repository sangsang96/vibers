# 바이브스테이지 레퍼런스 조사와 도입 기준 (2026-12-05)

조사 범위는 세 갈래입니다. 각 사이트는 2026-12-05에 직접 열어 확인했고, 확인하지 못한 내용은 원문 보고서에서 별도로 표시했습니다.

1. 해외 런칭/메이커 플랫폼: Product Hunt, Peerlist Launchpad, Indie Hackers, Show HN, Devpost, BetaList, Uneed, Microlaunch, Fazier
2. AI로 만든 앱 갤러리: Lovable 템플릿, v0 템플릿, Bolt(공식 갤러리 종료, 팬 사이트 madewithbolt), Replit Gallery, Hugging Face Spaces, Vercel Templates, Made with Supabase, vibecoding.gallery, ClaudedWithLove, Claude Builds, VibeCodingList, MadeWithStack, Cursor 포럼
3. 국내와 크리에이티브: 디스콰이엇, 지피터스, GeekNews Show GN, 클리앙 개발한당, OKKY, 커서코리아, Awwwards, itch.io, CodePen, Dribbble, Behance

## 1. 조사에서 나온 가장 중요한 사실 다섯 가지

1. **갤러리만으로는 사람이 오지 않습니다.**
   - Lovable Launched, Bolt 공식 갤러리, Made with Supabase가 모두 종료되거나 방치됐습니다.
   - GeekNews에 올라온 "바이브코딩으로 만든 한국 AI 제품 갤러리"도 반응이 거의 없었습니다(news.hada.io/topic?id=27914).
   - 살아남은 곳은 피드백(VibeCodingList), 챌린지(CodePen, itch.io, Devpost), 꾸준한 큐레이션(HF Spaces of the week)을 돌리는 곳입니다.
2. **여러 도구를 아우르는 중립 쇼케이스 자리는 비어 있습니다.**
   - 기존 쇼케이스는 거의 전부 도구 하나에 묶여 있습니다(Lovable, Bolt, v0, Claude 전용).
   - "어떤 AI 도구로, 어떻게 만들었나"를 1급 정보로 다루는 곳은 vibecoding.gallery, MadeWithStack 정도뿐이고 규모가 작습니다.
3. **분류의 주축은 "용도/대상"입니다.**
   - Replit은 일/개인, Indie Hackers는 무엇을 하나 × 누구를 위한 것, 지피터스는 업무 자동화, 데이터, 바이브코딩 같은 해결하는 문제 기준입니다.
   - AI 도구와 기술 스택은 보조 축(칩, 도구별 페이지)으로만 씁니다.
   - 지금 바이브스테이지 칩은 형태(웹앱, 모바일, 크롬확장)와 용도(자동화/봇, AI도구)가 섞여 있습니다.
4. **작은 규모에서는 알고리즘보다 운영 리듬이 이깁니다.**
   - Peerlist는 주 단위 런치, HF는 날짜가 붙은 이번 주 픽, Microlaunch는 월간 묶음, CodePen은 주간 챌린지와 주간 뉴스레터로 운영합니다.
   - 일간 리더보드와 점수판은 작품이 적으면 "죽은 사이트" 신호가 됩니다.
5. **한국 사용자는 과정 중심 서사와 소속감에 반응합니다.**
   - "제작기", "시행착오 N가지", "첨 만든 앱" 같은 제목이 많습니다.
   - 지피터스는 반말 질문형 템플릿("어떤 시행착오를 겪었어?")을 쓰고, 반응도 좋아요 대신 "공감"입니다.
   - 기수와 회차 태그로 소속감을 만듭니다.
   - 반응 수 0~3이 일상이라 숫자를 화면 중심에 두면 안 됩니다.

## 2. 도입 기준 (필터 6개)

레퍼런스에서 아이디어를 가져올 때 아래 6개를 모두 통과해야 1순위로 넣습니다. 하나라도 걸리면 "나중" 또는 "제외"입니다.

| # | 기준 | 질문 | 근거 |
|---|---|---|---|
| 1 | 콜드스타트 | 작품 2~20개, 방문자 몇 명일 때도 빈 화면이 아니라 꽉 차 보이는가? | 일간 리더보드, 별점 평균은 표본이 적으면 무의미 |
| 2 | 바이브코딩다움 | "나도 이거 만들 수 있을까? 어떻게 만들었지?"에 답하는가? | 일반 런칭 사이트와 갈리는 유일한 지점, 중립 쇼케이스 자리가 비어 있음 |
| 3 | 메이커 가치 | 방문자가 적어도 올린 사람이 얻는 게 있는가(피드백, 기록, 배지)? | VibeCodingList 후기: 가치는 노출이 아니라 피드백 |
| 4 | 운영 부담 | 운영자 1명이 주 1~2시간으로 굴릴 수 있는가? | 팬이 혼자 운영하던 Made with Supabase가 조용히 멈춤 |
| 5 | 한국 정서 | 겸손한 과정 서사, 공감, 소속감에 맞는가? 날 선 비평이나 경쟁을 강요하지 않는가? | 지피터스, 클리앙, Show GN 관찰 |
| 6 | 바깥 루프 | 사이트 밖(README, 카톡, 스레드)으로 퍼져서 다시 사람을 데려오는가? | Fazier/ClaudedWithLove 배지, 주간 다이제스트 |

## 3. 후보 아이디어 판정

| 아이디어 | 출처 | 1 | 2 | 3 | 4 | 5 | 6 | 판정 |
|---|---|---|---|---|---|---|---|---|
| 제작기 질문 템플릿(왜 만들었어? / 어떤 도구로? / 막힌 순간은? / 배운 점 / 다음 계획) | 지피터스, Devpost | O | O | O | O | O | - | **1순위** |
| "만든 방법" 구조화 필드: AI 도구 칩, 코딩 경험, 걸린 시간, 단계(아이디어/MVP/운영중), 핵심 프롬프트 | vibecoding.gallery, Claude Builds, Peerlist | O | O | O | O | O | O | **1순위** |
| 분류 개편: 용도 주축 + 형태 필터 + 도구별 페이지 | Replit, IH, 지피터스, MadeWithStack | O | O | - | O | O | O | **1순위** |
| 피드백 질문 하나 + 구조화 반응(써봤어요 / 버그 찾음 / 아이디어 있어요 / 가져갔어요) | PH 메이커 댓글, VibeCodingList, Microlaunch | O | O | O | O | O | - | **1순위** |
| 카드 말머리 배지: 피드백 환영, 가입 없이 체험, 코드 공개, 첫 작품 | 클리앙, Show GN 규칙 | O | O | O | O | O | - | **1순위** |
| "가져가기" 버튼: 클론 명령, 필요한 환경변수 이름, 가져간 횟수, 리믹스 원본 링크 | Replit Remix, Vercel, Dribbble Rebound | O | O | O | O | O | O | **1순위** (오픈소스 축의 핵심) |
| 번호와 날짜가 붙은 주간 무대 + 주차 아카이브 | Peerlist, HF Spaces of the week | O | - | O | O | O | O | **2순위** |
| 월간 미니 챌린지(주제 + 마감 + 태그) | CodePen, itch.io, Devpost, 커서코리아 | O | O | O | 중간 | O | O | **2순위** (작품 공급 엔진) |
| 주간 다이제스트(카톡 채널/메일/스레드) | CodePen Spark, BetaList, 지피터스 월요 뉴스레터 | O | - | O | 중간 | O | O | **2순위** |
| 업데이트/회고 글 + 작품 팔로우 | 디스콰이엇, itch.io devlog, IH | 중간 | O | O | O | O | - | 나중 (사용자 20명 이후) |
| 피드백 많이 준 사람 작품을 먼저 노출(karma) | itch.io, VibeCodingList | X | - | O | O | O | - | 나중 (사람이 있어야 작동) |
| 데모 iframe 임베드 | Lovable, HF | O | O | O | O | O | - | 나중 (외부 사이트 X-Frame-Options 막힘 다수, 기술 검증 필요) |
| 아이디어 점수 / 완성도 점수 분리 | Microlaunch, Awwwards | X | O | O | O | 중간 | - | 나중 (운영자 픽 기준 공개용으로만) |
| 일간 리더보드, 별점 평균, 업보트 경쟁 | PH, Uneed, Fazier | X | X | - | O | X | - | **제외** |
| 유료 노출, 유료 대기열, 매출 정렬 | BetaList, Uneed, IH | X | X | X | - | X | - | **제외** |
| 잔뜩 많은 필터, 긴 멀티 이미지 케이스 스터디 강제 | itch.io, Behance | X | - | X | X | - | - | **제외** |

## 4. 분류 개편안 (초안)

- **용도 (주축, 6개):** 일과 업무 자동화 / 생활과 나만의 작은 도구 / 공부 / 재미와 게임 / 창작 / 개발 도구
- **형태 (필터):** 웹 / 모바일 / 크롬 확장 / 봇과 자동화
- **만든 AI 도구 (칩, 도구별 페이지):** Claude Code, Cursor, Lovable, v0, Bolt, Replit, Codex, ChatGPT, Gemini, n8n 등
- **상태 말머리:** 아이디어 / MVP / 운영 중, 피드백 환영, 가입 없이 체험, 코드 공개
- **기술 스택(React 등):** 상세 페이지 보조 정보로 내림

## 5. 원문 출처 (주요)

- 지피터스 사례: https://www.gpters.org/cases
- GeekNews Show 규칙: https://news.hada.io/guidelines , 한국 바이브코딩 갤러리 선례: https://news.hada.io/topic?id=27914
- 디스콰이엇 프로덕트: https://disquiet.io/products
- Peerlist Launchpad: https://help.peerlist.io/individual/launchpad/introduction
- Product Hunt 제품 페이지 가이드: https://help.producthunt.com/en/articles/17834537-4-build-your-product-page
- Indie Hackers 제품 디렉터리: https://www.indiehackers.com/products
- Show HN 규칙: https://news.ycombinator.com/showhn.html
- Devpost 작품 예시: https://devpost.com/software/nest-wars
- Uneed 운영 방식: https://www.uneed.best/how-it-works
- Microlaunch: https://microlaunch.net/
- Replit Remix 문서: https://docs.replit.com/features/projects-and-artifacts/remix-an-app
- Hugging Face Spaces: https://huggingface.co/spaces
- Lovable 템플릿: https://lovable.dev/templates
- v0 템플릿: https://v0.app/templates
- vibecoding.gallery: https://vibecoding.gallery/en/projects/
- ClaudedWithLove: https://claudedwithlove.com
- VibeCodingList: https://vibecodinglist.com
- MadeWithStack: https://madewithstack.com/built-with/cursor
- CodePen 픽 기준: https://blog.codepen.io/documentation/faq/how-are-picked-pens-chosen/
- itch.io 잼 문서: https://itch.io/docs/creators/game-jams
- Awwwards 평가 기준: https://www.awwwards.com/about-evaluation/
