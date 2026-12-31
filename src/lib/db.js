// ============================================================
//  데이터 접근 레이어 — 작품/댓글/좋아요/라이선스
//  · 실제 Supabase 연결 시: projects/comments/likes/licenses 테이블 사용
//    (테이블은 supabase/schema_marketplace.sql 로 생성)
//  · 키 없는 미리보기(mock) 모드: 메모리 배열로 동일하게 동작(새로고침 시 초기화)
//  화면(App.jsx)은 이 함수들만 호출하므로, 모드가 바뀌어도 UI 코드는 그대로입니다.
// ============================================================
import { supabase, isMock } from "./supabase";

// 댓글 DB행(username) → 화면이 쓰는 형태(who)로 정규화
const toComment = (r) => ({ id: r.id, who: r.username, text: r.text, kind: r.kind || null, at: r.created_at || null });

// 쿼리07(schema_bundle1.sql) 실행 전이면 새 열이 없어 저장이 실패한다.
// 그때는 예전 열만 골라 다시 저장해서, SQL 실행 전 배포에도 등록이 깨지지 않게 한다.
const LEGACY_COLS = ["title", "cat", "story", "demo", "github", "sns", "stacks", "builder", "hue", "thumb"];
const isMissingCol = (e) => !!e && (e.code === "PGRST204" || e.code === "42703" || /column|schema cache/i.test(e.message || ""));
const legacyOnly = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => LEGACY_COLS.includes(k)));
// "Could not find the 'form' column ..." → 'form'
const missingColName = (e) => ((e?.message || "").match(/'([a-z_]+)' column/) || [])[1];
// 없는 열 하나씩 빼며 다시 시도 (쿼리07만 실행되고 08은 아직일 때 challenge_id 만 빠지게), 마지막엔 예전 열만
async function withColFallback(run, obj) {
  let cur = { ...obj };
  for (let i = 0; i < 4; i++) {
    const res = await run(cur);
    if (!isMissingCol(res.error)) return res;
    const col = missingColName(res.error);
    if (!col || !(col in cur)) break;
    delete cur[col];
  }
  return run(legacyOnly(obj));
}
// 새 열이 DB에 있는지 (작품 행 하나에 ai_tools 키가 있으면 쿼리07 실행됨)
export const hasBundle1 = (rows) => isMock || (rows || []).some((r) => r && "ai_tools" in r);

// ── 미리보기(mock) 메모리 스토어 ────────────────────────────
const SEED = [
  { id: 1, title: "구독 해지 방어 대시보드", cat: "일과 업무 자동화", form: "웹", stacks: ["React", "Supabase"], demo: "https://example.com/d1", github: "https://github.com/supabase/supabase", builder: "indiebuilder", hue: 18, story: "우리 서비스 이탈률을 보다가 답답해서 만든 리텐션 대시보드. 이탈 점수를 자동으로 계산합니다.", likes: 142, comments: 18, demo_clicks: 12, github_clicks: 5, clone_clicks: 3,
    ai_tools: ["Cursor", "ChatGPT"], experience: "개발자", build_time: "주말", stage: "MVP", ask: "이탈 점수 기준이 납득되시나요?", no_signup: true, env_vars: ["SUPABASE_URL", "SUPABASE_ANON_KEY"],
    try_info: { result: "고객별 이탈 위험 점수와 이번 주 연락할 고객 목록", input: "결제 기록과 로그인 기록 CSV 파일", limits: "고객이 100명보다 적으면 점수가 잘 맞지 않아요", storage: "내 기기에만 저장", ai: "보내지 않음" },
    prompt: "결제 테이블과 로그인 기록만으로 이탈 위험 점수를 0~100으로 계산하는 SQL 뷰를 만들어줘.",
    making: { why: "매주 엑셀로 이탈 고객을 뽑는 게 지겨웠습니다.", stuck: "점수 기준을 정하는 게 코드보다 어려웠어요.", learned: "", next: "슬랙 알림을 붙일 예정입니다." } },
  { id: 2, title: "인스타 릴스 자동 생성 봇", cat: "창작", form: "봇과 자동화", stacks: ["n8n", "Python"], demo: "https://example.com/d2", github: "https://github.com/n8n-io/n8n", builder: "automate_kr", hue: 268, story: "키워드를 넣으면 대본, 자막, 썸네일을 만들어 예약 업로드까지. n8n 워크플로우 하나로 끝납니다.", likes: 301, comments: 44, demo_clicks: 30, github_clicks: 9, clone_clicks: 7,
    ai_tools: ["n8n", "Claude Code"], experience: "조금 해봄", build_time: "2주 안", stage: "운영 중", making: {}, env_vars: [] },
  { id: 3, challenge_id: 1, title: "동네 모임 매칭 앱", cat: "생활 속 작은 도구", form: "모바일 앱", stacks: ["Flutter", "Supabase"], demo: "https://example.com/d3", builder: "moim_dev", hue: 150, story: "혼자 살다 외로워서 만든 위치 기반 소모임 매칭 앱. 구경용으로 공개합니다.", likes: 0, comments: 0, demo_clicks: 4, github_clicks: 0,
    ai_tools: ["Lovable"], experience: "처음", build_time: "주말", stage: "아이디어 검증", ask: "이런 앱이 있으면 쓰실 건가요?", making: { why: "이사 온 동네에 아는 사람이 하나도 없었어요." }, env_vars: [] },
  { id: 4, title: "노션 회의록 자동 요약기", cat: "일과 업무 자동화", form: "웹", stacks: ["Next.js", "TypeScript"], demo: "https://example.com/d4", builder: "pm_sang", hue: 38, story: "회의 녹음을 던지면 노션에 액션 아이템까지 정리합니다. 매주 2시간을 아낍니다.", likes: 256, comments: 31, demo_clicks: 21, github_clicks: 0 },
];
const DEFAULT_CATS = ["일과 업무 자동화", "생활 속 작은 도구", "공부", "재미와 게임", "창작", "개발 도구"];
const mem = {
  projects: SEED.map((p) => ({ ...p })),
  comments: {},      // { [projectId]: [{id, who, text}] }
  likes: {},         // { [projectId]: true }
  bookmarks: {},     // { [projectId]: true }
  cats: [...DEFAULT_CATS],
  stages: [
    { id: 1, week_no: 1, project_id: 4, title: "노션 회의록 자동 요약기", builder: "pm_sang", note: "매주 2시간을 아낀다는 말이 구체적이라 골랐어요.", picked_at: "2026-11-24T00:00:00Z" },
    { id: 2, week_no: 2, project_id: 1, title: "구독 해지 방어 대시보드", builder: "indiebuilder", note: "점수 기준을 공개하고 피드백을 받는 태도가 좋았어요.", picked_at: "2026-12-01T00:00:00Z" },
  ],
  challenges: [
    { id: 1, slug: "2026-12", label: "12월 챌린지", title: "연말 정리 도우미 만들기", theme: "한 해를 정리하거나 새해를 준비하는 작은 도구라면 무엇이든. 가계부 결산, 사진 정리, 회고 질문 생성기 같은 것도 좋아요.", starts_at: "2026-12-01T00:00:00+09:00", ends_at: "2026-12-31T23:59:59+09:00" },
    { id: 0, slug: "2026-11", label: "11월 챌린지", title: "출근길 10분 도구", theme: "출근길에 쓰는 작은 도구", starts_at: "2026-11-01T00:00:00+09:00", ends_at: "2026-11-30T23:59:59+09:00" },
  ],
  posts: [
    { id: 2, user_id: "mock-u2", username: "indiebuilder", kind: "tip", project_id: 1, source: "web",
      title: "Cursor로 대시보드 만들 때 프롬프트를 이렇게 나눴어요",
      body: "처음에는 한 번에 '이탈 고객 대시보드 만들어줘'라고 했더니 화면만 그럴듯하고 계산이 엉망이었습니다.\n\n1. 데이터 구조부터 설명하고\n2. 점수 계산 함수만 따로 만들게 하고\n3. 마지막에 화면을 붙였더니 훨씬 안정적이었어요.\n\n참고한 글: https://example.com/prompt-tips.",
      created_at: "2026-12-10T12:00:00Z", updated_at: "2026-12-10T12:00:00Z" },
    { id: 1, user_id: "mock-u3", username: "moim_dev", kind: "question", project_id: null, source: "web",
      title: "Lovable에서 만든 앱 로그인 붙이기, 다들 어떻게 하세요?",
      body: "Supabase 로그인을 붙이려는데 미리보기에서는 되고 배포하면 안 됩니다. 비슷한 경험 있으신 분 계실까요?",
      created_at: "2026-12-08T09:30:00Z", updated_at: "2026-12-08T09:30:00Z" },
  ],
  seq: 1000,
};
const nextId = () => ++mem.seq;

// ── 작품 ────────────────────────────────────────────────────
export async function fetchProjects() {
  if (isMock) return mem.projects.map((p) => ({ ...p }));
  const { data, error } = await supabase
    .from("projects").select("*")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false }); // 생성시각이 같을 때(시드 등) 순서 고정
  if (error) throw error;
  return data || [];
}

export async function insertProject(proj, userId) {
  if (isMock) {
    const row = { ...proj, id: nextId(), likes: 0, comments: 0 };
    mem.projects.unshift(row);
    return { ...row };
  }
  const { builder_id, ...rest } = proj;
  const { data, error } = await withColFallback(
    (o) => supabase.from("projects").insert({ ...o, builder_id: userId }).select().single(), rest);
  if (error) throw error;
  return data;
}

// 작품 주인이 자기 작품 정보를 보완 (쿼리07의 projects_update_own 정책 필요)
export async function updateProject(id, patch) {
  if (isMock) {
    const p = mem.projects.find((x) => x.id === id);
    if (p) Object.assign(p, patch);
    return { ...p };
  }
  const { data, error } = await withColFallback(
    (o) => supabase.from("projects").update(o).eq("id", id).select().single(), patch);
  if (error) {
    // PGRST116 = 바뀐 행이 0개 → 주인 수정 정책(쿼리07) 없음 또는 남의 작품
    if (error.code === "PGRST116") console.error("[updateProject] 수정 권한 없음: schema_bundle1.sql(쿼리07) 실행 여부 확인");
    throw error;
  }
  return data;
}

export async function deleteProject(id) {
  if (isMock) {
    mem.projects = mem.projects.filter((p) => p.id !== id);
    delete mem.comments[id];
    return;
  }
  const { error } = await supabase.from("projects").delete().eq("id", id);
  if (error) throw error;
}

// ── 좋아요 ──────────────────────────────────────────────────
export async function fetchMyLikes(userId) {
  if (isMock) return Object.keys(mem.likes).map(Number);
  if (!userId) return [];
  const { data, error } = await supabase.from("likes").select("project_id").eq("user_id", userId);
  if (error) throw error;
  return (data || []).map((r) => r.project_id);
}

// on=true 면 이미 좋아요 상태 → 취소(delete), 아니면 추가(insert)
export async function toggleLike(projectId, userId, on) {
  if (isMock) {
    const p = mem.projects.find((x) => x.id === projectId);
    if (on) { delete mem.likes[projectId]; if (p) p.likes = Math.max(0, p.likes - 1); }
    else { mem.likes[projectId] = true; if (p) p.likes += 1; }
    return;
  }
  if (on) {
    const { error } = await supabase.from("likes").delete().eq("project_id", projectId).eq("user_id", userId);
    if (error) throw error;
  } else {
    const { error } = await supabase.from("likes").insert({ project_id: projectId, user_id: userId });
    if (error) throw error;
  }
}

// ── 댓글 ────────────────────────────────────────────────────
export async function fetchComments(projectId) {
  if (isMock) return (mem.comments[projectId] || []).map((c) => ({ ...c }));
  const { data, error } = await supabase
    .from("comments").select("*").eq("project_id", projectId).order("created_at", { ascending: true });
  if (error) throw error;
  return (data || []).map(toComment);
}

export async function addComment(projectId, userId, username, text, kind = null) {
  if (isMock) {
    const row = { id: nextId(), who: username, text, kind, at: new Date().toISOString() };
    mem.comments[projectId] = [...(mem.comments[projectId] || []), row];
    const p = mem.projects.find((x) => x.id === projectId);
    if (p) p.comments += 1;
    return { ...row };
  }
  const base = { project_id: projectId, user_id: userId, username, text };
  let { data, error } = await supabase
    .from("comments").insert(kind ? { ...base, kind } : base).select().single();
  if (kind && isMissingCol(error)) {
    ({ data, error } = await supabase.from("comments").insert(base).select().single());
  }
  if (error) throw error;
  return toComment(data);
}

export async function deleteComment(projectId, commentId) {
  if (isMock) {
    mem.comments[projectId] = (mem.comments[projectId] || []).filter((c) => c.id !== commentId);
    const p = mem.projects.find((x) => x.id === projectId);
    if (p) p.comments = Math.max(0, p.comments - 1);
    return;
  }
  const { error } = await supabase.from("comments").delete().eq("id", commentId);
  if (error) throw error;
}

// ── 보관함(북마크) ──────────────────────────────────────────
export async function fetchMyBookmarks(userId) {
  if (isMock) return Object.keys(mem.bookmarks).map(Number);
  if (!userId) return [];
  const { data, error } = await supabase.from("bookmarks").select("project_id").eq("user_id", userId);
  if (error) throw error;
  return (data || []).map((r) => r.project_id);
}

// on=true 면 이미 저장됨 → 해제(delete), 아니면 저장(insert)
export async function toggleBookmark(projectId, userId, on) {
  if (isMock) {
    if (on) delete mem.bookmarks[projectId];
    else mem.bookmarks[projectId] = true;
    return;
  }
  if (on) {
    const { error } = await supabase.from("bookmarks").delete().eq("project_id", projectId).eq("user_id", userId);
    if (error) throw error;
  } else {
    const { error } = await supabase.from("bookmarks").insert({ project_id: projectId, user_id: userId });
    if (error) throw error;
  }
}

// ── 카테고리 (관리자 편집) ──────────────────────────────────
export async function fetchCategories() {
  if (isMock) return [...mem.cats];
  const { data, error } = await supabase
    .from("categories").select("name").order("sort", { ascending: true }).order("name", { ascending: true });
  if (error) throw error;
  const list = (data || []).map((r) => r.name);
  return list.length ? list : DEFAULT_CATS; // 테이블 비었으면 기본값
}

export async function addCategory(name) {
  if (isMock) { if (!mem.cats.includes(name)) mem.cats.push(name); return; }
  const { error } = await supabase.from("categories").insert({ name, sort: 100 });
  if (error) throw error;
}

export async function deleteCategory(name) {
  if (isMock) { mem.cats = mem.cats.filter((c) => c !== name); return; }
  const { error } = await supabase.from("categories").delete().eq("name", name);
  if (error) throw error;
}

// ── 데모/깃허브 클릭 측정 ────────────────────────────────────
// 방문자가 "라이브 데모"나 "GitHub 소스" 버튼을 누르면 기록.
// 트리거(schema_clicks.sql)가 작품의 누적 카운트를 자동 +1 한다.
export async function trackClick(projectId, kind, userId) {
  if (isMock) {
    const p = mem.projects.find((x) => x.id === projectId);
    if (p) {
      const col = `${kind}_clicks`;
      p[col] = (p[col] || 0) + 1;
    }
    return;
  }
  const { error } = await supabase
    .from("clicks").insert({ project_id: projectId, kind, user_id: userId || null });
  if (error) throw error;
}

// ── 인앱 알림 ───────────────────────────────────────────────
// 내 작품에 좋아요/댓글이 달리면 DB 트리거(schema_growth.sql)가 행을 만들어준다.
export async function fetchUnreadCount(userId) {
  if (isMock || !userId) return 0;
  const { count } = await supabase
    .from("notifications").select("*", { count: "exact", head: true })
    .eq("user_id", userId).eq("is_read", false);
  return count || 0;
}

export async function fetchNotifications(userId) {
  if (isMock || !userId) return [];
  const { data, error } = await supabase
    .from("notifications").select("*")
    .eq("user_id", userId).order("created_at", { ascending: false }).limit(30);
  if (error) throw error;
  return data || [];
}

export async function markNotificationsRead(userId) {
  if (isMock || !userId) return;
  await supabase.from("notifications").update({ is_read: true })
    .eq("user_id", userId).eq("is_read", false);
}

// ── 이번 주의 무대 (Weekly Pick, 관리자 전용) ────────────────
export async function setFeatured(projectId, note) {
  if (isMock) {
    mem.projects.forEach((p) => { p.featured_at = null; p.featured_note = null; });
    const p = mem.projects.find((x) => x.id === projectId);
    if (p) {
      p.featured_at = new Date().toISOString(); p.featured_note = note;
      const no = Math.max(0, ...mem.stages.map((s) => s.week_no)) + 1;
      mem.stages.unshift({ id: nextId(), week_no: no, project_id: p.id, title: p.title, builder: p.builder, note, picked_at: p.featured_at });
    }
    return;
  }
  // 이전 픽 해제 후 새 픽 지정 (히어로엔 최신 featured_at 1개만 노출되지만 깔끔하게 정리)
  await supabase.from("projects").update({ featured_at: null, featured_note: null }).not("featured_at", "is", null);
  const { error } = await supabase.from("projects")
    .update({ featured_at: new Date().toISOString(), featured_note: note || null })
    .eq("id", projectId);
  if (error) throw error;
  // 회차 기록 (쿼리08 실행 전이면 조용히 건너뜀)
  const { data: last } = await supabase.from("stage_weeks").select("week_no").order("week_no", { ascending: false }).limit(1);
  if (Array.isArray(last)) {
    const { data: proj } = await supabase.from("projects").select("title, builder").eq("id", projectId).single();
    await supabase.from("stage_weeks").insert({
      week_no: (last[0]?.week_no || 0) + 1, project_id: projectId,
      title: proj?.title || "", builder: proj?.builder || null, note: note || null,
    });
  }
}

// ── 주간 무대 기록 (쿼리08) ─────────────────────────────────
// 테이블이 없으면(쿼리08 실행 전) 빈 배열 → 화면에서 회차 표시와 기록 페이지가 숨는다
export async function fetchStageWeeks() {
  if (isMock) return mem.stages.map((s) => ({ ...s }));
  const { data, error } = await supabase.from("stage_weeks").select("*").order("week_no", { ascending: false });
  if (error) return [];
  return data || [];
}

// ── 월간 챌린지 (쿼리08) ────────────────────────────────────
export async function fetchChallenges() {
  if (isMock) return mem.challenges.map((c) => ({ ...c }));
  const { data, error } = await supabase.from("challenges").select("*").order("starts_at", { ascending: false });
  if (error) return [];
  return data || [];
}

// ── 이야기(글) — 쿼리11 실행 전에는 null을 돌려 화면에서 메뉴를 숨긴다 ──
export async function fetchPosts() {
  if (isMock) return mem.posts.map((x) => ({ ...x })).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const { data, error } = await supabase.from("posts").select("*").order("created_at", { ascending: false }).limit(300);
  if (error) return null;
  return data || [];
}

export async function insertPost(post, userId, username) {
  if (isMock) {
    const now = new Date().toISOString();
    const row = { ...post, id: nextId(), user_id: userId, username, source: "web", created_at: now, updated_at: now };
    mem.posts.unshift(row);
    return { ...row };
  }
  const { data, error } = await supabase.from("posts").insert({ ...post, user_id: userId }).select().single();
  if (error) throw error;
  return data;
}

export async function updatePost(id, patch) {
  if (isMock) {
    const x = mem.posts.find((r) => r.id === id);
    if (x) Object.assign(x, patch, { updated_at: new Date().toISOString() });
    return { ...x };
  }
  const { data, error } = await supabase.from("posts").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function deletePost(id) {
  if (isMock) { mem.posts = mem.posts.filter((r) => r.id !== id); return; }
  const { error } = await supabase.from("posts").delete().eq("id", id);
  if (error) throw error;
}

// ── 작품 신고 (쿼리14) ──────────────────────────────────────
// 신고 내용은 관리자만 읽을 수 있어서, 넣은 행을 다시 받아오지 않는다.
export async function submitReport(projectId, reason, detail, userId) {
  if (isMock) {
    mem.reports = mem.reports || [];
    if (mem.reports.some((r) => r.project_id === projectId && r.reporter_id === userId && r.status === "open")) throw new Error("이미 신고한 작품이에요. 운영자가 확인하고 있어요.");
    const p = mem.projects.find((x) => x.id === projectId) || {};
    mem.reports.unshift({ id: nextId(), project_id: projectId, project_title: p.title, project_builder: p.builder, reporter_id: userId, reporter: "mock", reason, detail: detail || null, status: "open", created_at: new Date().toISOString() });
    return;
  }
  const { error } = await supabase.from("reports").insert({ project_id: projectId, reason, detail: detail || null });
  if (error && error.code === "23505") throw new Error("이미 신고한 작품이에요. 운영자가 확인하고 있어요.");
  if (error) throw error;
}

// 관리자: 아직 확인하지 않은 신고. 불러오지 못하면 null (0건으로 보이면 안 된다)
export async function fetchOpenReports() {
  if (isMock) return (mem.reports || []).filter((r) => r.status === "open").map((r) => ({ ...r }));
  const { data, error } = await supabase.from("reports")
    .select("id, project_id, project_title, project_builder, reason, detail, created_at, profiles(username)")
    .eq("status", "open").order("created_at", { ascending: false }).limit(200);
  if (error) { console.error("[fetchOpenReports]", error.message); return null; }
  return data.map(({ profiles, ...r }) => ({ ...r, reporter: profiles?.username || null }));
}

export async function closeReports(ids, status) {
  if (isMock) { (mem.reports || []).forEach((r) => { if (ids.includes(r.id)) r.status = status; }); return; }
  const { error } = await supabase.from("reports").update({ status }).in("id", ids);
  if (error) throw error;
}

// ── API 키 (쿼리12) ─────────────────────────────────────────
// 표가 아직 없으면 null → 화면에서 API 키 칸을 숨긴다
export async function listApiKeys() {
  if (isMock) return (mem.apiKeys || []).map((k) => ({ ...k }));
  const { data, error } = await supabase.from("api_keys")
    .select("id,name,prefix,created_at,last_used_at,revoked_at").order("id", { ascending: false });
  if (error) { console.warn("[listApiKeys]", error.message); return null; }
  return data;
}

// 원문 키는 이 응답에서 한 번만 받는다
export async function createApiKey(name) {
  if (isMock) {
    const hex = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
    const key = `vs_${hex}`;
    mem.apiKeys = [{ id: nextId(), name: name || "Claude", prefix: key.slice(0, 10), created_at: new Date().toISOString(), last_used_at: null, revoked_at: null }, ...(mem.apiKeys || [])];
    return key;
  }
  const { data, error } = await supabase.rpc("create_api_key", { p_name: name });
  if (error) throw error;
  return data;
}

export async function revokeApiKey(id) {
  if (isMock) { const k = (mem.apiKeys || []).find((x) => x.id === id); if (k) k.revoked_at = new Date().toISOString(); return; }
  const { error } = await supabase.rpc("revoke_api_key", { p_id: id });
  if (error) throw error;
}

export async function createChallenge(c) {
  if (isMock) { const row = { ...c, id: nextId() }; mem.challenges.unshift(row); return { ...row }; }
  const { data, error } = await supabase.from("challenges").insert(c).select().single();
  if (error) throw error;
  return data;
}

export async function deleteChallenge(id) {
  if (isMock) { mem.challenges = mem.challenges.filter((c) => c.id !== id); return; }
  const { error } = await supabase.from("challenges").delete().eq("id", id);
  if (error) throw error;
}

// ── 썸네일 업로드 (2MB 이하 이미지 → 공개 URL 반환) ──────────
export async function uploadThumb(file, prefix) {
  if (isMock) throw new Error("미리보기 모드에서는 업로드할 수 없습니다");
  const ext = (file.name.split(".").pop() || "png").toLowerCase();
  const path = `${prefix || "u"}/${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from("thumbnails").upload(path, file);
  if (error) throw error;
  const { data } = supabase.storage.from("thumbnails").getPublicUrl(path);
  return data.publicUrl;
}

// ── 관리자: 통계 ────────────────────────────────────────────
// 가입자 수, 작품 수, 댓글/좋아요 수, 데모·깃허브 누적 클릭
export async function fetchStats() {
  if (isMock) {
    const comments = Object.values(mem.comments).reduce((s, a) => s + a.length, 0);
    const demoClicks = mem.projects.reduce((s, p) => s + (p.demo_clicks || 0), 0);
    const githubClicks = mem.projects.reduce((s, p) => s + (p.github_clicks || 0), 0);
    return {
      users: 0, projects: mem.projects.length, comments,
      likes: Object.keys(mem.likes).length, demoClicks, githubClicks, mock: true,
    };
  }
  // count 만 필요하므로 head:true 로 데이터 없이 개수만 받는다(빠름).
  const countOf = async (table) => {
    const { count } = await supabase.from(table).select("*", { count: "exact", head: true });
    return count || 0;
  };
  const [users, projects, comments, likes] = await Promise.all([
    countOf("profiles"), countOf("projects"), countOf("comments"), countOf("likes"),
  ]);
  // 누적 클릭은 projects 의 카운트 컬럼 합산 (컬럼이 없으면 0 — schema_clicks.sql 실행 전)
  let demoClicks = 0, githubClicks = 0;
  const { data: rows } = await supabase.from("projects").select("demo_clicks, github_clicks");
  (rows || []).forEach((r) => {
    demoClicks += r.demo_clicks || 0;
    githubClicks += r.github_clicks || 0;
  });
  return { users, projects, comments, likes, demoClicks, githubClicks };
}

// ── 관리자: 전체 댓글 목록 (작품 제목 포함) ──────────────────
export async function fetchAllComments() {
  if (isMock) {
    return Object.entries(mem.comments).flatMap(([pid, arr]) => {
      const p = mem.projects.find((x) => x.id === Number(pid));
      return arr.map((c) => ({ ...c, itemId: Number(pid), itemTitle: p?.title || "(삭제된 작품)" }));
    });
  }
  const { data, error } = await supabase
    .from("comments")
    .select("id, project_id, username, text, created_at, projects(title)")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data || []).map((r) => ({
    id: r.id, who: r.username, text: r.text,
    itemId: r.project_id, itemTitle: r.projects?.title || "(삭제된 작품)",
  }));
}

// ── 관리자: 사용자 목록 (username, role, 가입일, 작품수) ────────
export async function fetchUsers() {
  if (isMock) return [];
  const { data, error } = await supabase
    .from("profiles").select("id, username, role, created_at").order("created_at", { ascending: false });
  if (error) throw error;
  const { data: projs } = await supabase.from("projects").select("builder_id");
  const byUser = {};
  (projs || []).forEach((p) => { if (p.builder_id) byUser[p.builder_id] = (byUser[p.builder_id] || 0) + 1; });
  return (data || []).map((u) => ({ ...u, projectCount: byUser[u.id] || 0 }));
}

// ── 관리자: 사용자 완전 삭제 ────────────────────────────────
// 브라우저(anon)로는 남의 계정을 못 지우므로, 서버(Edge Function)에서
// "요청자가 admin 인지" 확인한 뒤 auth 계정까지 삭제한다.
// 함수 배포 방법: supabase/functions/delete-user/README 및 ADMIN_SETUP.md 참고.
// 주의: Supabase에 배포된 함수 slug 가 'swift-handler'(대시보드 기본 생성 이름)라서
// 여기서 그 이름으로 호출합니다. 나중에 'delete-user'로 재배포하면 이 문자열만 바꾸면 됩니다.
export const DELETE_USER_FN = "swift-handler";
export async function deleteUser(userId) {
  if (isMock) return; // 미리보기 모드에선 실제 삭제 없음
  const { data, error } = await supabase.functions.invoke(DELETE_USER_FN, { body: { userId } });
  if (error) throw error;
  if (data && data.error) throw new Error(data.error);
  return data;
}
