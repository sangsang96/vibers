import React, { useState, useMemo, useEffect, useRef } from "react";
import { supabase, isMock } from "./lib/supabase";
import * as db from "./lib/db";
// 약관/개인정보처리방침은 열 때만 내려받는다 (첫 화면 용량 줄이기)
const LegalModal = React.lazy(() => import("./legal.jsx").then((m) => ({ default: m.LegalModal })));
import {
  Heart, ChatCircle, Play, BookmarkSimple, Bell, GithubLogo, LinkSimple,
  Check, LockKey, Prohibit, Users, Package, X, MagnifyingGlass, ArrowSquareOut,
  Sparkle, Copy, GitFork, PencilSimple, Flag,
} from "@phosphor-icons/react";

// ============================================================
//  바이버스(Vibers) — 뎁스 고도화 + Supabase 인증(회원가입/로그인)
//  · 레이어드 그림자 (ambient + key)
//  · 진입 staggered 모션 + 마이크로 인터랙션
//  · 피드(밀도) / 상세·페이월(여백) 리듬 대비
//  · Gumroad 스타일 페이월 (백드롭 블러 + 스프링 등장)
//  · 회원가입/로그인: Supabase Auth (이메일+비밀번호)
//  · 관리자: 하드코딩 비번 제거 → 서버 profiles.role='admin' 기반
//  실제 연동 방법은 SUPABASE_SETUP.md 를 참고하세요.
// ============================================================

// 분류 체계 (REFERENCE_RESEARCH.md, DESIGN_BUNDLE1.md)
// 용도(cat)가 주축 — 관리자가 편집 가능해서 DB에서 불러오고, 이건 기본값(폴백).
const DEFAULT_CATS = ["일과 업무 자동화", "생활 속 작은 도구", "공부", "재미와 게임", "창작", "개발 도구"];
const FORMS = ["웹", "모바일 앱", "크롬 확장", "봇과 자동화", "기타"];
const AI_TOOLS = ["Claude Code", "Cursor", "Lovable", "v0", "Bolt", "Replit", "Codex", "ChatGPT", "Gemini", "n8n"];
const EXPERIENCES = ["처음", "조금 해봄", "개발자"];
const BUILD_TIMES = ["하루 안", "주말", "2주 안", "한 달 이상"];
const STAGES = ["아이디어 검증", "MVP", "운영 중"];
const MAKING_QS = [["why", "왜 만들었어?"], ["stuck", "어디서 제일 막혔어?"], ["learned", "해보니까 배운 점은?"], ["next", "다음엔 뭘 붙일 거야?"]];
// 써보기 전에: 메이커가 스스로 적는 내용이고 사이트가 확인한 정보가 아니다 (쿼리13)
const TRY_QS = [["result", "받게 되는 결과"], ["input", "넣어야 하는 것"], ["limits", "안 되는 것"]];
const TRY_STORAGE = ["저장 안 함", "내 기기에만 저장", "서버에 저장"];
const TRY_AI = ["보내지 않음", "보냄"];
const REPORT_REASONS = [
  ["harmful", "악성 코드나 사기가 의심돼요"],
  ["rights", "내 저작권이나 초상권을 침해해요"],
  ["privacy", "개인정보가 드러나 있어요"],
  ["offensive", "음란하거나 폭력적이거나 혐오스러워요"],
  ["spam", "광고나 도배예요"],
  ["other", "다른 이유예요"],
];
const REPORT_LABEL = Object.fromEntries(REPORT_REASONS);
const CMT_KINDS = [["tried", "써봤어요"], ["bug", "버그 제보"], ["idea", "아이디어"], ["question", "질문"]];
const KIND_LABEL = Object.fromEntries(CMT_KINDS);
const KIND_TONE = { bug: { background: "#F6E3DE", color: "#8A3324" }, idea: { background: "#E3EAEF", color: "#3F5A70" } };
const ENV_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
// 폰에서 하단 고정 "작품 자랑하기"를 띄우는 화면 (상세는 자체 데모 바, 폼 화면엔 불필요)
const SHARE_BAR_VIEWS = ["feed", "saved", "mine"];
const STACKS = ["React", "Next.js", "Python", "n8n", "LangGraph", "Supabase", "Flutter", "TypeScript"];

function useIsMobile(bp = 720) {
  const [m, setM] = useState(typeof window !== "undefined" ? window.innerWidth < bp : false);
  useEffect(() => {
    const on = () => setM(window.innerWidth < bp);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, [bp]);
  return m;
}

// ── 인증 상태 훅 ────────────────────────────────────────────
// session: 로그인 세션, user: 유저 객체, profile: profiles 테이블 행(username, role)
// isAdmin: 서버 profiles.role === "admin" 일 때만 true (클라이언트에서 위조 불가)
function useAuth() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => { active = false; sub.subscription.unsubscribe(); };
  }, []);

  // 세션이 바뀌면 본인 프로필(=username, role)을 서버에서 다시 읽는다.
  useEffect(() => {
    if (!supabase || !session?.user) { setProfile(null); return; }
    let active = true;
    supabase
      .from("profiles")
      .select("username, role")
      .eq("id", session.user.id)
      .single()
      .then(({ data }) => { if (active) setProfile(data); });
    return () => { active = false; };
  }, [session]);

  return {
    session,
    user: session?.user || null,
    profile,
    username: profile?.username || session?.user?.email?.split("@")[0] || null,
    isAdmin: profile?.role === "admin",
    loading,
  };
}

export default function App() {
  const auth = useAuth();
  const { user, username, isAdmin } = auth;

  const [view, setView] = useState("feed");
  const [items, setItems] = useState([]);
  const [loaded, setLoaded] = useState(false); // 첫 작품 목록을 받기 전엔 빈 화면 문구 대신 자리표시
  const [loadErr, setLoadErr] = useState(false); // 서버(DB)에 닿지 못함: "작품 없음"과 구분해서 보여준다
  const [sel, setSel] = useState(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("전체");
  const [tool, setTool] = useState("전체");   // 만든 AI 필터 (/?tool=cursor 로 공유 가능)
  const [chal, setChal] = useState(null);     // 챌린지 참가작 필터 (slug, /?challenge=2026-12)
  const [stages, setStages] = useState([]);   // 주간 무대 기록 (쿼리08)
  const [challenges, setChallenges] = useState([]); // 월간 챌린지 (쿼리08)
  const [editing, setEditing] = useState(null); // 정보 보완하기 중인 작품
  const [posts, setPosts] = useState(null);       // 이야기(글). null = 쿼리11 전이라 메뉴 숨김
  const [postId, setPostId] = useState(null);     // 열어 본 글 id (/?post=12)
  const [draftPost, setDraftPost] = useState(null); // 쓰거나 고치는 중인 글 ({} | {project_id} | 기존 글)
  const [toast, setToast] = useState("");
  const [liked, setLiked] = useState({});      // { [작품id]: true } — 내가 누른 작품
  const [saved, setSaved] = useState({});       // { [작품id]: true } — 내가 보관한 작품
  const [cats, setCats] = useState(DEFAULT_CATS); // 카테고리 목록(관리자 편집)
  const [comments, setComments] = useState({}); // { [작품id]: [{id, who, text}] }
  const [authNext, setAuthNext] = useState(null); // 로그인 후 돌아갈 view
  const [stats, setStats] = useState(null);   // 관리자 통계
  const [users, setUsers] = useState([]);     // 관리자: 사용자 목록
  const [adminComments, setAdminComments] = useState([]); // 관리자: 전체 댓글
  const [reports, setReports] = useState(undefined); // 관리자: 확인할 신고 (undefined 불러오는 중, null 실패)
  const [reportFor, setReportFor] = useState(null); // 신고 칸을 펼친 작품 id. 로그인하고 돌아와도 이어서 쓴다
  const [unread, setUnread] = useState(0);   // 안 읽은 알림 수
  const [notis, setNotis] = useState([]);    // 알림 목록
  const [legalDoc, setLegalDoc] = useState(null); // 'terms' | 'privacy' | null (약관 모달)
  const isMobile = useIsMobile(880); // Detail 2단 그리드 — 본문 칼럼이 340px 사이드바에 짓눌리지 않는 지점부터
  const isPhone = useIsMobile(560);  // 폰: 헤더 CTA 대신 엄지 닿는 하단 고정 버튼

  // 연속 호출 시 이전 타이머가 새 토스트를 조기 종료시키지 않게 타이머를 관리
  const toastTimer = useRef();
  const flash = (t, kind) => {
    clearTimeout(toastTimer.current);
    setToast({ text: t, error: kind === "error" });
    toastTimer.current = setTimeout(() => setToast(""), 2800);
  };

  // ── URL ↔ 화면 상태 동기화 ──────────────────────────────
  // 탭·상세가 주소에 남아 딥링크 공유와 브라우저 뒤로가기가 동작한다.
  // /?p=123 → 작품 상세, /?v=saved → 해당 탭, /p/123 (OG rewrite 경유) 도 지원.
  const ROUTE_VIEWS = ["feed", "saved", "mine", "noti", "admin", "share", "auth", "archive", "posts"];
  const routeReady = useRef(false); // 첫 applyLocation 전엔 URL을 덮어쓰지 않음
  const popNav = useRef(false);     // 뒤로가기로 인한 변경이면 pushState 생략
  const itemsRef = useRef([]);
  useEffect(() => { itemsRef.current = items; }, [items]);

  const applyLocation = (rows) => {
    const sp = new URLSearchParams(window.location.search);
    const pathPid = (window.location.pathname.match(/^\/p\/(\d+)$/) || [])[1];
    const pid = Number(sp.get("p") || pathPid || 0);
    routeReady.current = true;
    if (pid) {
      const target = rows.find((x) => x.id === pid);
      if (target) {
        setSel(target); setView("detail");
        db.fetchComments(pid).then((cs) => setComments((prev) => ({ ...prev, [pid]: cs }))).catch(() => {});
        return;
      }
      flash("찾는 작품이 없거나 무대에서 내려갔어요. 다른 작품을 둘러보세요.");
    }
    const postQ = Number(sp.get("post") || 0);
    if (postQ) { setPostId(postQ); setView("post"); return; }
    const v = sp.get("v");
    const ts = sp.get("tool");
    if (ts) {
      const all = [...AI_TOOLS, ...rows.flatMap((r) => arr(r.ai_tools))];
      setTool(all.find((t) => toolSlug(t) === ts) || "전체");
    } else setTool("전체");
    setChal(sp.get("challenge") || null);
    setView(ROUTE_VIEWS.includes(v) ? v : "feed");
  };

  // 화면 상태 → URL
  useEffect(() => {
    if (!routeReady.current) return;
    if (popNav.current) { popNav.current = false; return; }
    const url = view === "detail" && sel ? `/?p=${sel.id}`
      : view === "post" && postId ? `/?post=${postId}`
      : view === "write" ? "/?v=posts"
      : view === "feed" ? (chal ? `/?challenge=${encodeURIComponent(chal)}` : tool !== "전체" ? `/?tool=${toolSlug(tool)}` : "/")
      : view === "edit" ? "/?v=mine" : `/?v=${view}`;
    if (window.location.pathname + window.location.search !== url) window.history.pushState(null, "", url);
  }, [view, sel, tool, chal, postId]);

  // 뒤로가기/앞으로가기 → URL을 다시 읽어 화면 복원
  useEffect(() => {
    const onPop = () => { popNav.current = true; applyLocation(itemsRef.current); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // 서버에 닿지 못했을 때 "다시 불러오기" 버튼
  const retryLoad = () => {
    setLoaded(false);
    db.fetchProjects()
      .then((rows) => { setItems(rows); setLoadErr(false); setLoaded(true); })
      .catch((e) => { console.error("[fetchProjects]", e); setLoadErr(true); setLoaded(true); });
  };

  // 작품 목록은 처음 한 번 서버에서 불러온다. 로드 후 현재 URL에 맞는 화면을 연다.
  useEffect(() => {
    let active = true;
    db.fetchProjects()
      .then((rows) => {
        if (!active) return;
        setItems(rows);
        applyLocation(rows);
        setLoadErr(false);
        setLoaded(true);
      })
      .catch((e) => {
        console.error("[fetchProjects]", e);
        if (active) { setLoadErr(true); setLoaded(true); }
      });
    db.fetchCategories().then((cs) => { if (active && cs.length) setCats(cs); }).catch(() => {});
    db.fetchStageWeeks().then((r) => { if (active) setStages(r); }).catch(() => {});
    db.fetchChallenges().then((r) => { if (active) setChallenges(r); }).catch(() => {});
    db.fetchPosts().then((r) => { if (active) setPosts(r); }).catch(() => {});
    return () => { active = false; };
  }, []);

  // 로그인 상태가 바뀌면 내가 누른 좋아요 / 보관한 작품 / 안 읽은 알림 수를 다시 읽는다.
  useEffect(() => {
    let active = true;
    if (!user) { setLiked({}); setSaved({}); setUnread(0); setNotis([]); return; }
    db.fetchMyLikes(user.id).then((ids) => {
      if (active) setLiked(Object.fromEntries(ids.map((id) => [id, true])));
    }).catch(() => {});
    db.fetchMyBookmarks(user.id).then((ids) => {
      if (active) setSaved(Object.fromEntries(ids.map((id) => [id, true])));
    }).catch(() => {});
    db.fetchUnreadCount(user.id).then((n) => { if (active) setUnread(n); }).catch(() => {});
    return () => { active = false; };
  }, [user]);

  // 작품 상세를 열 때 해당 작품 댓글을 서버에서 읽어온다.
  const openDetail = (p) => {
    setSel(p);
    setView("detail");
    window.scrollTo(0, 0); // 피드에서 내려간 스크롤 위치 그대로 열리면 제목·뒤로가기가 화면 밖에 있다
    db.fetchComments(p.id)
      .then((cs) => setComments((prev) => ({ ...prev, [p.id]: cs })))
      .catch(() => {});
  };

  // 알림함 열기: 목록 불러오고 전부 읽음 처리
  const openNoti = async () => {
    if (!requireAuth("noti")) return;
    setView("noti");
    try {
      const rows = await db.fetchNotifications(user.id);
      setNotis(rows);
      await db.markNotificationsRead(user.id);
      setUnread(0);
    } catch { /* 테이블 미생성 시 조용히 빈 목록 */ }
  };

  // 관리자: 이번 주의 무대 지정
  const pickFeatured = async (id, note) => {
    try {
      await db.setFeatured(id, note);
      const rows = await db.fetchProjects();
      setItems(rows);
      db.fetchStageWeeks().then(setStages).catch(() => {});
      flash("이번 주의 무대를 지정했습니다");
    } catch { flash("지정 실패: schema_growth.sql(쿼리06) 실행 여부를 확인하세요", "error"); }
  };

  // 로그인 안 되어 있으면 인증 화면으로 보내고, 로그인 후 원래 하려던 곳으로 복귀
  const requireAuth = (next) => {
    if (user) return true;
    setAuthNext(next || view);
    setView("auth");
    flash("로그인이 필요합니다");
    return false;
  };

  // ── 이야기(글) ──
  const openPost = (id) => { setPostId(id); setView("post"); window.scrollTo(0, 0); };
  const startWrite = (preset) => {
    setDraftPost(preset || {}); // 로그인하고 돌아와도 쓰던 대상(관련 작품)을 그대로 이어서 쓴다
    if (!requireAuth("write")) return;
    setView("write"); window.scrollTo(0, 0);
  };
  const savePost = async (form) => {
    try {
      if (draftPost && draftPost.id) {
        const row = await db.updatePost(draftPost.id, form);
        setPosts((ps) => (ps || []).map((x) => (x.id === row.id ? row : x)));
        flash("글을 고쳤습니다"); openPost(row.id);
      } else {
        const row = await db.insertPost(form, user.id, username);
        setPosts((ps) => [row, ...(ps || [])]);
        flash("글을 올렸습니다"); openPost(row.id);
      }
      setDraftPost(null);
    } catch (e) {
      console.error("[savePost]", e);
      const m = String((e && e.message) || "");
      flash(/[가-힣]/.test(m) ? m : "글을 올리지 못했습니다. 쓴 내용은 그대로 있으니 다시 시도해 주세요.", "error");
    }
  };
  const removePost = async (id) => {
    try { await db.deletePost(id); }
    catch (e) { console.error("[deletePost]", e); flash("글을 지우지 못했습니다. 잠시 뒤 다시 시도해 주세요.", "error"); return; }
    setPosts((ps) => (ps || []).filter((x) => x.id !== id));
    setView("posts"); flash("글을 지웠습니다");
  };

  // 관리자 전용: 작품 삭제 (UI 게이트 + 서버 RLS 정책으로 이중 보호)
  const deleteItem = async (id) => {
    try { await db.deleteProject(id); }
    catch (e) { console.error("[deleteProject]", e); flash("작품을 내리지 못했습니다. 잠시 뒤 다시 시도해 주세요.", "error"); return; }
    setItems((it) => it.filter((p) => p.id !== id));
    setComments((cs) => { const n = { ...cs }; delete n[id]; return n; });
    flash("작품을 무대에서 내렸습니다");
    return true;
  };

  // ── 신고 ──
  const startReport = (id) => { setReportFor(id); requireAuth("detail"); };
  const submitReport = async (id, reason, detail) => {
    try { await db.submitReport(id, reason, detail, user.id); return true; }
    catch (e) {
      console.error("[submitReport]", e);
      const m = String((e && e.message) || "");
      flash(/[가-힣]/.test(m) ? m : "신고를 보내지 못했습니다. 쓴 내용은 그대로 있으니 다시 시도해 주세요.", "error");
      return false;
    }
  };
  const closeReport = async (r, remove) => {
    // 작품을 내리면 그 작품에 들어온 다른 신고도 함께 끝난다
    const ids = remove ? reports.filter((x) => x.project_id === r.project_id).map((x) => x.id) : [r.id];
    if (remove && !(await deleteItem(r.project_id))) return;
    try { await db.closeReports(ids, remove ? "resolved" : "dismissed"); }
    catch (e) { console.error("[closeReports]", e); flash("신고 처리를 저장하지 못했습니다. 다시 시도해 주세요.", "error"); db.fetchOpenReports().then(setReports); return; }
    setReports((rs) => (rs || []).filter((x) => !ids.includes(x.id)));
    if (!remove) flash("신고를 문제 없음으로 끝냈습니다");
  };
  // 관리자 전용: 댓글 삭제
  const deleteComment = async (itemId, cmtId) => {
    try { await db.deleteComment(itemId, cmtId); }
    catch { flash("삭제에 실패했습니다 (권한 확인)", "error"); return; }
    setComments((cs) => ({ ...cs, [itemId]: (cs[itemId] || []).filter((c) => c.id !== cmtId) }));
    setAdminComments((cs) => cs.filter((c) => c.id !== cmtId));
    setItems((it) => it.map((p) => p.id === itemId ? { ...p, comments: Math.max(0, p.comments - 1) } : p));
    flash("댓글을 삭제했습니다");
  };

  useEffect(() => {
    if (view === "share" && !auth.loading && !user) { setAuthNext("share"); setView("auth"); }
  }, [view, auth.loading, user]);

  // 관리자 화면에 들어오고 권한이 있을 때만 통계·사용자 목록을 불러온다.
  const loadAdminData = () => {
    db.fetchStats().then(setStats).catch(() => {});
    db.fetchUsers().then(setUsers).catch(() => {});
    db.fetchAllComments().then(setAdminComments).catch(() => {});
    db.fetchOpenReports().then(setReports).catch(() => setReports(null));
  };
  useEffect(() => {
    if (view === "admin" && isAdmin) loadAdminData();
  }, [view, isAdmin]);

  // 관리자 전용: 사용자 완전 삭제 (Edge Function 경유 — 서버에서 관리자 검증)
  const deleteUser = async (id) => {
    try { await db.deleteUser(id); }
    catch (e) {
      const m = String(e?.message || "");
      if (/Function not found|not found|Failed to fetch|non-2xx/i.test(m))
        flash("사용자 삭제 함수가 아직 배포되지 않았습니다 (ADMIN_SETUP.md 참고)", "error");
      else flash("사용자 삭제 실패: " + (m || "권한 확인"), "error");
      return;
    }
    setUsers((us) => us.filter((u) => u.id !== id));
    flash("사용자를 삭제했습니다");
    loadAdminData();
    db.fetchProjects().then(setItems).catch(() => {}); // 작성자 표시 갱신
  };

  const now = Date.now();
  const activeChallenge = challenges.find((c) => now >= new Date(c.starts_at) && now <= new Date(c.ends_at)) || null;
  const chalById = useMemo(() => Object.fromEntries(challenges.map((c) => [c.id, c])), [challenges]);
  const chalObj = chal ? challenges.find((c) => c.slug === chal) || null : null;
  const weekOf = useMemo(() => Object.fromEntries([...stages].reverse().filter((s) => s.project_id).map((s) => [s.project_id, s.week_no])), [stages]);
  const goChallenge = (slug) => { setChal(slug); setTool("전체"); setCat("전체"); setQ(""); setView("feed"); window.scrollTo(0, 0); };
  // 챌린지 말머리: 진행 중인 챌린지 참가작에만 (끝난 챌린지는 상세에서만 표시)
  const chalLabel = (p) => (activeChallenge && p.challenge_id === activeChallenge.id ? activeChallenge.label : null);

  const filtered = useMemo(() =>
    items.filter((p) => {
      if (chal) return chalObj ? p.challenge_id === chalObj.id : false;
      if (cat !== "전체" && p.cat !== cat) return false;
      if (tool !== "전체" && !arr(p.ai_tools).includes(tool)) return false;
      if (q && !([p.title, p.story, p.builder, ...arr(p.stacks), ...arr(p.ai_tools)].join(" ")).toLowerCase().includes(q.toLowerCase())) return false;
      return true;
    }), [items, cat, tool, q, chal, chalObj]);

  // 메이커별 첫 등록작 → "첫 작품" 말머리
  const firstIds = useMemo(() => {
    const first = {};
    items.forEach((p) => {
      const cur = first[p.builder];
      if (!cur || new Date(p.created_at || 0) < new Date(cur.created_at || 0) || (p.created_at === cur.created_at && p.id < cur.id)) first[p.builder] = p;
    });
    return new Set(Object.values(first).map((p) => p.id));
  }, [items]);
  // 필터에 보일 AI 도구: 기본 목록 중 실제 작품이 있는 것 + 직접 입력된 도구
  const toolOptions = useMemo(() => {
    const used = new Set(items.flatMap((p) => arr(p.ai_tools)));
    return [...AI_TOOLS.filter((t) => used.has(t)), ...[...used].filter((t) => !AI_TOOLS.includes(t))];
  }, [items]);
  const schemaReady = db.hasBundle1(items);
  // 상세 아래 "이어서 볼 작품": 같은 AI 도구 > 같은 용도 > 최신 순으로 최대 3개
  const related = useMemo(() => {
    if (!sel) return [];
    const me = items.find((x) => x.id === sel.id) || sel;
    const myTools = new Set(arr(me.ai_tools));
    const score = (p) => (arr(p.ai_tools).some((t) => myTools.has(t)) ? 2 : 0) + (p.cat === me.cat ? 1 : 0);
    return items.filter((p) => p.id !== me.id)
      .map((p) => ({ p, s: score(p) }))
      .sort((a, b) => b.s - a.s || new Date(b.p.created_at || 0) - new Date(a.p.created_at || 0) || b.p.id - a.p.id)
      .slice(0, 3).map((x) => x.p);
  }, [items, sel]);
  const goTool = (t) => { setTool(t); setChal(null); setCat("전체"); setQ(""); setView("feed"); window.scrollTo(0, 0); };
  const startEdit = (p) => { setEditing(p); setView("edit"); window.scrollTo(0, 0); };
  const saveEdit = async (patch) => {
    try {
      const row = await db.updateProject(editing.id, patch);
      setItems((it) => it.map((x) => x.id === editing.id ? { ...x, ...patch, ...(row || {}) } : x));
      flash("작품 정보를 저장했습니다");
      openDetail({ ...editing, ...patch });
      setEditing(null);
    } catch (e) { console.error("[updateProject]", e); flash("저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", "error"); }
  };

  // 한 사람당 한 번: 이미 눌렀으면 취소(-1), 아니면 +1 (로그인 필요)
  // 화면을 먼저 바꾸고(낙관적), 서버 반영이 실패하면 되돌린다.
  const like = (id) => {
    if (!requireAuth()) return;
    const on = !!liked[id];
    setItems((it) => it.map((p) => p.id === id ? { ...p, likes: p.likes + (on ? -1 : 1) } : p));
    setLiked((lk) => { const n = { ...lk }; if (on) delete n[id]; else n[id] = true; return n; });
    db.toggleLike(id, user.id, on).catch(() => {
      setItems((it) => it.map((p) => p.id === id ? { ...p, likes: p.likes + (on ? 1 : -1) } : p));
      setLiked((lk) => { const n = { ...lk }; if (on) n[id] = true; else delete n[id]; return n; });
      flash("공감을 반영하지 못했습니다. 다시 눌러주세요.", "error");
    });
  };

  // 보관함 저장/해제 (로그인 필요) — 화면 먼저 바꾸고 서버 반영
  const toggleSave = (id) => {
    if (!requireAuth()) return;
    const on = !!saved[id];
    setSaved((s) => { const n = { ...s }; if (on) delete n[id]; else n[id] = true; return n; });
    db.toggleBookmark(id, user.id, on).catch(() => {
      setSaved((s) => { const n = { ...s }; if (on) n[id] = true; else delete n[id]; return n; });
      flash("보관하지 못했습니다. 다시 눌러주세요.", "error");
    });
    flash(on ? "보관함에서 뺐어요" : "보관함에 담았어요");
  };

  // 관리자: 월간 챌린지 만들기/삭제
  const addChallenge = async (c) => {
    try { const row = await db.createChallenge(c); setChallenges((cs) => [row, ...cs]); flash("챌린지를 만들었어요"); return true; }
    catch (e) { console.error("[createChallenge]", e); flash("챌린지를 만들지 못했습니다. 쿼리08 실행 여부와 주소(slug) 중복을 확인하세요.", "error"); return false; }
  };
  const removeChallenge = async (id) => {
    try { await db.deleteChallenge(id); setChallenges((cs) => cs.filter((c) => c.id !== id)); flash("챌린지를 삭제했어요"); }
    catch { flash("챌린지를 삭제하지 못했습니다", "error"); }
  };

  // 관리자: 카테고리 추가/삭제
  const addCat = async (name) => {
    const n = name.trim();
    if (!n || cats.includes(n)) return;
    try { await db.addCategory(n); setCats((c) => [...c, n]); flash("카테고리를 추가했어요"); }
    catch { flash("카테고리 추가 실패 (권한 확인)", "error"); }
  };
  const deleteCat = async (name) => {
    try { await db.deleteCategory(name); setCats((c) => c.filter((x) => x !== name)); flash("카테고리를 삭제했어요"); }
    catch { flash("카테고리 삭제 실패 (권한 확인)", "error"); }
  };

  const addComment = async (id, text, kind) => {
    if (!requireAuth("detail")) return;
    try {
      const row = await db.addComment(id, user.id, username, text, kind);
      setComments((cs) => ({ ...cs, [id]: [...(cs[id] || []), row] }));
      setItems((it) => it.map((p) => p.id === id ? { ...p, comments: p.comments + 1 } : p));
    } catch (e) { console.error("[addComment]", e); flash("후기를 등록하지 못했습니다. 다시 시도해 주세요.", "error"); }
  };

  // 데모/깃허브 버튼 클릭 측정 — 화면 카운트를 먼저 올리고 서버에 기록
  const trackClick = (p, kind) => {
    const key = `${kind}_clicks`;
    setItems((it) => it.map((x) => x.id === p.id ? { ...x, [key]: (x[key] || 0) + 1 } : x));
    db.trackClick(p.id, kind, user?.id).catch(() => {});
  };

  const logout = async () => {
    if (supabase) await supabase.auth.signOut();
    flash("로그아웃했습니다");
    setView("feed");
  };

  return (
    <div style={{ ...S.app, ...(isPhone && (SHARE_BAR_VIEWS.includes(view) || view === "detail") ? { paddingBottom: 84 } : {}) }}>
      <style>{CSS}</style>
      <a href="#main" className="skip-link">본문으로 건너뛰기</a>
      {isMock && <MockBanner />}
      <Header
        view={view} setView={setView} savedCount={Object.keys(saved).length}
        user={user} username={username} isAdmin={isAdmin}
        onShare={() => requireAuth("share") && setView("share")}
        onLogout={logout}
        onLogin={() => { setAuthNext("feed"); setView("auth"); }}
        onBell={openNoti} unread={unread} hasArchive={stages.length > 0 || challenges.length > 0}
        hasPosts={posts !== null}
      />
      <main id="main" style={S.main}>
        {!loaded && <LoadingStage deep={/[?&]p=\d|^\/p\/\d/.test(window.location.search + window.location.pathname)} />}
        {loaded && view === "feed" && (
          <Feed list={filtered} q={q} setQ={setQ} cat={cat} setCat={setCat} cats={cats}
            tool={tool} setTool={setTool} toolOptions={toolOptions} firstIds={firstIds}
            onShare={() => requireAuth("share") && setView("share")}
            weekOf={weekOf} activeChallenge={activeChallenge} chalObj={chalObj} chal={chal}
            setChal={setChal} goChallenge={goChallenge} chalLabel={chalLabel} onArchive={() => setView("archive")}
            onOpen={openDetail} onLike={like} liked={liked} onSave={toggleSave} saved={saved} total={items.length}
            loadErr={loadErr} onRetry={retryLoad}
            featured={
              // 관리자 픽 우선, 없으면 최신 작품이 자동으로 무대에 오른다 (무대는 비워두지 않는다)
              [...items].filter((p) => p.featured_at).sort((a, b) => new Date(b.featured_at) - new Date(a.featured_at))[0]
              || [...items].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))[0]
            } />
        )}
        {view === "noti" && <Noti list={notis} onBrowse={() => setView("feed")} onAdmin={() => setView("admin")} onOpen={(pid) => { const p = items.find((x) => x.id === pid); if (p) openDetail(p); }} />}
        {view === "saved" && (
          <Bookmarks list={items.filter((p) => saved[p.id])} onOpen={openDetail} onBrowse={() => setView("feed")}
            loggedIn={!!user} onLogin={() => { setAuthNext("saved"); setView("auth"); }} chalLabel={chalLabel}
            onLike={like} liked={liked} onSave={toggleSave} saved={saved} firstIds={firstIds} />
        )}
        {view === "detail" && sel && (
          <Detail p={items.find((x) => x.id === sel.id) || sel} onBack={() => setView("feed")}
            onLike={like} liked={liked} comments={comments[sel.id] || []} onComment={addComment}
            onTrack={trackClick} isMobile={isMobile} canWrite={!!user}
            isOwner={!!user && (items.find((x) => x.id === sel.id) || sel).builder === username}
            onSave={toggleSave} isSaved={!!saved[sel.id]} isFirst={firstIds.has(sel.id)}
            onTool={goTool} onEdit={() => startEdit(items.find((x) => x.id === sel.id) || sel)}
            related={related} onOpen={openDetail} onShare={() => requireAuth("share") && setView("share")}
            challenge={chalById[(items.find((x) => x.id === sel.id) || sel).challenge_id] || null} onChallenge={goChallenge}
            weekNo={weekOf[sel.id]}
            stories={posts === null ? null : posts.filter((x) => x.project_id === sel.id)}
            onOpenPost={openPost} onWriteAbout={() => startWrite({ project_id: sel.id, kind: "story" })}
            reporting={!!user && reportFor === sel.id} onStartReport={() => startReport(sel.id)}
            onCloseReport={() => setReportFor(null)} onReport={(reason, detail) => submitReport(sel.id, reason, detail)} />
        )}
        {view === "auth" && (
          <Auth onDone={() => { setView(authNext || "feed"); setAuthNext(null); window.scrollTo(0, 0); flash("환영합니다"); }}
            onCancel={() => setView("feed")} onOpenLegal={setLegalDoc} />
        )}
        {view === "share" && (
          <Share builder={username} cats={cats} schemaReady={schemaReady} activeChallenge={activeChallenge} onSubmit={async (proj) => {
            try {
              const row = await db.insertProject({ ...proj, hue: (proj.title.length * 37) % 360 }, user.id);
              setItems((ps) => [row, ...ps]);
              flash("작품이 무대에 올라갔습니다"); openDetail(row);
            } catch (e) { console.error("[insertProject]", e); flash("작품을 올리지 못했습니다. 입력한 내용은 그대로 있으니 다시 시도해 주세요.", "error"); }
          }} />
        )}
        {view === "edit" && editing && (
          <Share key={editing.id} builder={username} cats={cats} schemaReady={schemaReady} initial={editing} activeChallenge={activeChallenge}
            onCancel={() => { openDetail(editing); setEditing(null); }} onSubmit={saveEdit} />
        )}
        {view === "posts" && posts && (
          <PostsBoard posts={posts} items={items} onOpen={openPost} onWrite={() => startWrite()} />
        )}
        {view === "post" && (
          <PostView post={(posts || []).find((x) => x.id === postId)} loading={posts === null && !loaded}
            project={items.find((x) => x.id === ((posts || []).find((y) => y.id === postId) || {}).project_id)}
            canEdit={!!user && ((posts || []).find((x) => x.id === postId) || {}).user_id === user.id}
            canDelete={!!user && (isAdmin || ((posts || []).find((x) => x.id === postId) || {}).user_id === user.id)}
            onBack={() => setView("posts")} onOpenProject={openDetail}
            onEdit={(x) => startWrite(x)} onDelete={removePost} />
        )}
        {view === "write" && draftPost && (
          <PostForm initial={draftPost} items={items} username={username}
            onCancel={() => { setDraftPost(null); setView(postId && draftPost.id ? "post" : "posts"); }} onSubmit={savePost} />
        )}
        {view === "archive" && (
          <Archive stages={stages} challenges={challenges} items={items} onOpen={openDetail} onChallenge={goChallenge}
            onShare={() => requireAuth("share") && setView("share")} />
        )}
        {view === "mine" && <Mine items={items} username={username} onShare={() => requireAuth("share") && setView("share")} onEdit={startEdit} onOpen={openDetail}
          loggedIn={!!user} onLogin={() => { setAuthNext("mine"); setView("auth"); }} onDelete={deleteItem} />}
        {view === "mine" && user && <ApiKeys flash={flash} />}
        {view === "admin" && (
          <Admin isAdmin={isAdmin} user={user} onGoLogin={() => { setAuthNext("admin"); setView("auth"); }}
            items={items} allComments={adminComments} onDeleteItem={deleteItem} onDeleteComment={deleteComment}
            stats={stats} users={users} onDeleteUser={deleteUser}
            cats={cats} onAddCat={addCat} onDeleteCat={deleteCat} onPickFeatured={pickFeatured}
            challenges={challenges} onAddChallenge={addChallenge} onDeleteChallenge={removeChallenge} stages={stages}
            reports={reports} onCloseReport={closeReport} onOpenItem={(id) => { const p = items.find((x) => x.id === id); if (p) openDetail(p); }} />
        )}
      </main>
      {isPhone && SHARE_BAR_VIEWS.includes(view) && (
        <div style={S.bottomBar}>
          <button onClick={() => requireAuth("share") && setView("share")} style={S.bottomCta} className="cta">
            + 작품 자랑하기
          </button>
        </div>
      )}
      <div role="status" aria-live="polite">
        {toast && (
          <div style={{ ...S.toast, ...(toast.error ? S.toastError : {}),
            ...(isPhone && (SHARE_BAR_VIEWS.includes(view) || view === "detail") ? { bottom: "calc(92px + env(safe-area-inset-bottom))" } : {}) }}
            className="toast-in">{toast.text}</div>
        )}
      </div>
      {legalDoc && <React.Suspense fallback={null}><LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} /></React.Suspense>}
      <footer style={S.footer}>
        공유, 데모, 오픈소스는 전부 무료. 상업적 이용은 빌더에게 수익이 돌아가는 방식으로 준비 중이에요.
        <div style={S.footerLinks}>
          <button onClick={() => setLegalDoc("terms")} style={S.footerLink} className="link">이용약관</button>
          <span style={S.footerSep}>·</span>
          <button onClick={() => setLegalDoc("privacy")} style={S.footerLink} className="link">개인정보처리방침</button>
          {isAdmin && <>
            <span style={S.footerSep}>·</span>
            <button onClick={() => setView("admin")} style={S.footerAdmin} className="link">관리자</button>
          </>}
        </div>
      </footer>
    </div>
  );
}

// 첫 로드 자리표시: 빈 화면 문구가 번쩍이지 않게 카드 모양 뼈대를 보여준다
function LoadingStage({ deep }) {
  return (
    <div role="status" aria-label="작품을 불러오는 중" style={{ paddingTop: deep ? 24 : 56 }}>
      {deep ? (
        <div style={{ maxWidth: 640 }}>
          <span className="skel" style={{ ...S.skelLine, width: 160 }} />
          <span className="skel" style={{ ...S.skelLine, height: 34, width: "70%", marginTop: 14 }} />
          <span className="skel" style={{ ...S.skelLine, width: "90%", marginTop: 18 }} />
          <span className="skel" style={{ ...S.skelLine, width: "60%" }} />
          <span className="skel" style={{ ...S.skelBlock, height: 180, marginTop: 24 }} />
        </div>
      ) : (
        <>
          <span className="skel" style={{ ...S.skelLine, height: 40, width: "min(420px, 80%)" }} />
          <span className="skel" style={{ ...S.skelLine, height: 40, width: "min(300px, 60%)", marginTop: 10 }} />
          <section style={{ ...S.grid, marginTop: 48 }}>
            {[0, 1, 2].map((i) => (
              <div key={i} style={S.card}>
                <span className="skel" style={{ ...S.skelBlock, height: 150, borderRadius: 0 }} />
                <div style={S.cardBody}>
                  <span className="skel" style={{ ...S.skelLine, width: "40%" }} />
                  <span className="skel" style={{ ...S.skelLine, height: 20, width: "75%", marginTop: 10 }} />
                  <span className="skel" style={{ ...S.skelLine, width: "95%", marginTop: 12 }} />
                </div>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}

function MockBanner() {
  return (
    <div style={S.mockBanner}>
      <b>미리보기 모드</b>: Supabase 키가 없어 임시(mock) 인증으로 동작 중입니다.
      가입 데이터는 새로고침 시 사라져요. 실제 연동은 <code style={S.mockCode}>SUPABASE_SETUP.md</code> 참고.
    </div>
  );
}

// 무대 조명 마크: 위에서 떨어지는 빛 + 무대 바닥
function BrandMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" style={{ flex: "none" }}>
      <rect x="1" y="1" width="18" height="18" rx="5" fill={C.ink} />
      <path d="M10 4 L15 14 H5 Z" fill="#F7F4EF" opacity=".9" />
      <rect x="4" y="14.5" width="12" height="1.6" rx=".8" fill={C.accentTint} />
    </svg>
  );
}

function Header({ view, setView, savedCount, user, username, isAdmin, onShare, onLogout, onLogin, onBell, unread, hasArchive, hasPosts }) {
  const compact = useIsMobile(560); // 좁은 화면에선 라벨을 줄여 헤더 넘침 방지
  const Tab = ({ id, label, badge }) => (
    <button onClick={() => setView(id)} className="tab" aria-current={view === id ? "page" : undefined}
      style={{ ...S.tab, ...(view === id || (id === "posts" && (view === "post" || view === "write")) ? S.tabActive : {}) }}>
      {label}{badge ? <span style={S.badge}>{badge}</span> : null}
    </button>
  );
  return (
    <header style={S.header} className="header-blur">
      <div style={S.headerTop}>
        <a href="/" style={S.brand} onClick={(e) => { e.preventDefault(); setView("feed"); }}>
          <BrandMark />
          <span style={S.brandName}>바이브스테이지</span>
        </a>
        <div style={S.headerRight}>
          {user ? (
            <>
              <span style={S.userChip}>
                <span style={{ ...S.userName, maxWidth: compact ? 72 : 140 }}>@{username}</span>{isAdmin && <span style={S.adminTag}>관리자</span>}
              </span>
              <button onClick={onBell} style={S.bellBtn} className="chip"
                aria-label={unread > 0 ? `알림, 안 읽음 ${unread}개` : "알림"}>
                <Bell size={16} aria-hidden="true" />{unread > 0 && <span style={S.bellBadge} aria-hidden="true">{unread > 9 ? "9+" : unread}</span>}
              </button>
              <button onClick={onLogout} style={S.ghostBtn} className="chip">로그아웃</button>
              {!compact && <button onClick={onShare} style={S.cta} className="cta">+ 작품 자랑하기</button>}
            </>
          ) : (
            <>
              <button onClick={onLogin} style={S.ghostBtn} className="chip">{compact ? "로그인" : "로그인 / 회원가입"}</button>
              {!compact && <button onClick={onShare} style={S.cta} className="cta">+ 작품 자랑하기</button>}
            </>
          )}
        </div>
      </div>
      <nav style={S.nav} className="tabscroll">
        <Tab id="feed" label="쇼케이스" />
        <Tab id="saved" label="보관함" badge={savedCount || null} />
        {hasPosts && <Tab id="posts" label="이야기" />}
        <Tab id="mine" label="내 작품" />
        {hasArchive && <Tab id="archive" label="무대 기록" />}
      </nav>
    </header>
  );
}

// ── 회원가입 / 로그인 화면 ──────────────────────────────────
function Auth({ onDone, onCancel, onOpenLegal }) {
  const [mode, setMode] = useState("signup"); // "signup" | "login"
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [ageOk, setAgeOk] = useState(false);   // 만 14세 이상 동의
  const [agreeOk, setAgreeOk] = useState(false); // 이용약관·개인정보처리방침 동의
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const pwOk = pw.length >= 8;
  const usernameOk = /^[a-zA-Z0-9_]{3,20}$/.test(username.trim());

  // 비밀번호 강도(시각 피드백용): 길이/대문자/숫자/특수문자
  const pwScore = [pw.length >= 8, /[A-Z]/.test(pw), /[0-9]/.test(pw), /[^A-Za-z0-9]/.test(pw)]
    .filter(Boolean).length;

  const valid = mode === "login"
    ? emailOk && pw.length > 0
    : emailOk && pwOk && usernameOk && pw === pw2 && ageOk && agreeOk;

  const submit = async () => {
    setErr(""); setInfo("");
    if (!supabase) {
      setErr("Supabase가 설정되지 않았습니다. .env.local에 URL과 anon 키를 넣어주세요.");
      return;
    }
    if (!valid) return;
    setBusy(true);
    try {
      if (mode === "signup") {
        // 비밀번호 해싱·저장·세션은 전부 Supabase 서버가 처리합니다.
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password: pw,
          // username 은 profiles 트리거에서 사용. 동의 증빙(만 14세 이상 + 약관/개인정보)을 가입 시각과 함께 기록.
          options: { data: {
            username: username.trim(),
            age_consent: true,
            terms_consent: true,
            consent_at: new Date().toISOString(),
          } },
        });
        if (error) throw error;
        // 이메일 확인이 켜져 있으면 session이 없습니다 → 메일 인증 안내
        if (!data.session) {
          setInfo("가입 확인 메일을 보냈습니다. 메일의 링크를 눌러 인증을 완료해주세요.");
          setBusy(false);
          return;
        }
        onDone();
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password: pw,
        });
        if (error) throw error;
        onDone();
      }
    } catch (e) {
      // 보안상 "이메일이 없음/비번 틀림"을 구분해서 알려주지 않습니다.
      const msg = String(e?.message || "");
      if (/already registered|already exists/i.test(msg)) setErr("이미 가입된 이메일입니다. 로그인해주세요.");
      else if (/invalid login credentials/i.test(msg)) setErr("이메일 또는 비밀번호가 올바르지 않습니다.");
      else if (/duplicate key|profiles_username/i.test(msg)) setErr("이미 사용 중인 닉네임입니다. 다른 닉네임을 골라주세요.");
      else if (/rate/i.test(msg)) setErr("시도가 너무 많습니다. 잠시 후 다시 시도해주세요.");
      else setErr("처리 중 문제가 발생했습니다. 잠시 후 다시 시도해주세요.");
      setBusy(false);
    }
  };

  const switchMode = (m) => { setMode(m); setErr(""); setInfo(""); setAgeOk(false); setAgreeOk(false); };

  return (
    <div style={S.authOuter}>
      {/* 21st.dev Dot Pattern(Magic UI 계열)을 웜 라이트로 적응 — 카드 뒤에 은은한 도트 필드 */}
      <div style={S.authDots} aria-hidden="true" />
      <div style={S.authWrap} className="rise">
      <div style={S.authTabs} className="rise-1">
        <button onClick={() => switchMode("signup")} aria-pressed={mode === "signup"}
          style={{ ...S.authTab, ...(mode === "signup" ? S.authTabOn : {}) }}>회원가입</button>
        <button onClick={() => switchMode("login")} aria-pressed={mode === "login"}
          style={{ ...S.authTab, ...(mode === "login" ? S.authTabOn : {}) }}>로그인</button>
      </div>

      <h1 style={S.formH1} className="rise-1">{mode === "signup" ? "바이브스테이지 시작하기" : "다시 오셨네요"}</h1>
      <p style={S.formSub} className="rise-2">
        {mode === "signup"
          ? "작품을 무대에 올리고 댓글·좋아요를 남기려면 가입이 필요해요. 30초면 끝나요."
          : "이메일과 비밀번호로 로그인하세요."}
      </p>

      <div className="rise-3">
        <Field label="이메일">
          <input style={{ ...S.in, borderColor: email && !emailOk ? C.danger : undefined }}
            type="email" autoComplete="email" inputMode="email" spellCheck={false} value={email}
            aria-invalid={email && !emailOk ? true : undefined} aria-describedby={email && !emailOk ? "email-err" : undefined}
            onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          {email && !emailOk && <span id="email-err" style={S.errText}>올바른 이메일 형식이 아닙니다.</span>}
        </Field>

        {mode === "signup" && (
          <Field label="닉네임 (영문/숫자/_ , 3~20자)">
            <input style={{ ...S.in, borderColor: username && !usernameOk ? C.danger : undefined }}
              autoComplete="username" spellCheck={false} autoCapitalize="none"
              aria-invalid={username && !usernameOk ? true : undefined} aria-describedby={username && !usernameOk ? "username-err" : undefined}
              value={username} onChange={(e) => setUsername(e.target.value)} placeholder="indiebuilder" />
            {username && !usernameOk && <span id="username-err" style={S.errText}>영문/숫자/밑줄(_)만, 3~20자로 입력해주세요.</span>}
          </Field>
        )}

        <Field label="비밀번호 (8자 이상)">
          <div style={S.pwWrap}>
            <input style={{ ...S.in, paddingRight: 64, borderColor: pw && !pwOk ? C.danger : undefined }}
              type={showPw ? "text" : "password"}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              aria-invalid={pw && !pwOk ? true : undefined} aria-describedby={pw && !pwOk ? "pw-err" : undefined}
              value={pw} onChange={(e) => setPw(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && valid && submit()}
              placeholder="••••••••" />
            <button type="button" onClick={() => setShowPw((v) => !v)} style={S.pwToggle} className="link">
              {showPw ? "숨김" : "표시"}
            </button>
          </div>
          {mode === "signup" && pw && (
            <div style={S.pwMeterRow}>
              {[0, 1, 2, 3].map((i) => (
                <span key={i} style={{ ...S.pwMeterSeg, background: i < pwScore ? pwScoreColor(pwScore) : C.line }} />
              ))}
              <span style={S.pwMeterLabel}>{pwScoreText(pwScore)}</span>
            </div>
          )}
          {pw && !pwOk && <span id="pw-err" style={S.errText}>비밀번호는 8자 이상이어야 합니다.</span>}
        </Field>

        {mode === "signup" && (
          <Field label="비밀번호 확인">
            <input style={{ ...S.in, borderColor: pw2 && pw !== pw2 ? C.danger : undefined }}
              type={showPw ? "text" : "password"} autoComplete="new-password" value={pw2}
              aria-invalid={pw2 && pw !== pw2 ? true : undefined} aria-describedby={pw2 && pw !== pw2 ? "pw2-err" : undefined}
              onChange={(e) => setPw2(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && valid && submit()}
              placeholder="••••••••" />
            {pw2 && pw !== pw2 && <span id="pw2-err" style={S.errText}>비밀번호가 일치하지 않습니다.</span>}
          </Field>
        )}

        {mode === "signup" && (
          <div style={S.consentWrap}>
            <label style={S.consentRow}>
              <input type="checkbox" checked={ageOk} onChange={(e) => setAgeOk(e.target.checked)} style={S.ageCheck} />
              <span style={S.ageText}>
                <b>[필수]</b> 저는 <b>만 14세 이상</b>입니다.
                <span style={S.ageSub}>만 14세 미만은 법정대리인 동의가 필요해 가입할 수 없어요.</span>
              </span>
            </label>
            <div style={S.consentDiv} />
            <label style={S.consentRow}>
              <input type="checkbox" checked={agreeOk} onChange={(e) => setAgreeOk(e.target.checked)} style={S.ageCheck} />
              <span style={S.ageText}>
                <b>[필수]</b>{" "}
                <button type="button" className="link" style={S.linkBtn} onClick={() => onOpenLegal("terms")}>이용약관</button>
                {" 및 "}
                <button type="button" className="link" style={S.linkBtn} onClick={() => onOpenLegal("privacy")}>개인정보처리방침</button>
                에 동의합니다.
                <span style={S.ageSub}>파란 글씨를 누르면 전문을 확인할 수 있어요.</span>
              </span>
            </label>
          </div>
        )}

        {err && <div style={S.authError} role="alert">{err}</div>}
        {info && <div style={S.authInfo} role="status">{info}</div>}

        <button disabled={!valid || busy} onClick={submit}
          style={{ ...S.cta, width: "100%", marginTop: 8, opacity: (valid && !busy) ? 1 : 0.45 }} className="cta">
          {busy ? "처리 중…" : (mode === "signup" ? "가입하기" : "로그인")}
        </button>

        <div style={S.authSwitch}>
          {mode === "signup" ? (
            <>이미 계정이 있나요? <button className="link" style={S.linkBtn} onClick={() => switchMode("login")}>로그인</button></>
          ) : (
            <>처음이신가요? <button className="link" style={S.linkBtn} onClick={() => switchMode("signup")}>회원가입</button></>
          )}
          <span style={S.footerSep}>·</span>
          <button className="link" style={S.linkBtn} onClick={onCancel}>둘러보기로 돌아가기</button>
        </div>

        <p style={S.note}>
          비밀번호는 바이브스테이지 서버에 저장되지 않습니다. Supabase가 해싱하여 안전하게 관리합니다.
        </p>
      </div>
      </div>
    </div>
  );
}

const pwScoreColor = (s) => (s <= 1 ? "#A8A29E" : s === 2 ? "#8A837C" : s === 3 ? "#57534E" : "#1C1917");

// 클립보드 복사 + 버튼 라벨 피드백 (2초 뒤 원복)
const arr = (v) => (Array.isArray(v) ? v : []);
const toolSlug = (t) => t.toLowerCase().replace(/[^a-z0-9가-힣]+/g, "-").replace(/^-|-$/g, "");

// 카드 메타 한 줄: "Cursor 외 1 · 주말 · MVP" (정보가 없으면 null)
function howLine(p) {
  const tools = arr(p.ai_tools);
  const parts = [];
  if (tools.length) parts.push(tools.length > 1 ? `${tools[0]} 외 ${tools.length - 1}` : tools[0]);
  if (p.build_time) parts.push(p.build_time);
  if (p.stage) parts.push(p.stage);
  return parts.length ? parts.join(" · ") : null;
}

// 말머리: 첫 작품 > 피드백 환영 > 가입 없이 체험 > 코드 공개 순
function heads(p, isFirst, chLabel) {
  const h = [];
  if (chLabel) h.push(chLabel);
  if (isFirst) h.push("첫 작품");
  if (p.ask) h.push("피드백 환영");
  if (p.no_signup) h.push("가입 없이 체험");
  if (p.github) h.push("코드 공개");
  return h;
}

// 사용자가 넣은 링크는 http(s)만 연다. javascript: 같은 주소가 API로 직접 들어와도
// 클릭 한 번에 이 사이트에서 스크립트가 실행되지 않도록 화면에서 한 번 더 거른다.
function safeUrl(u) {
  const s = String(u || "").trim();
  return /^https?:\/\/[^\s]+$/i.test(s) ? s : null;
}

// github.com/user/repo/tree/main → https://github.com/user/repo (clone 주소)
function repoBase(url) {
  const m = String(url || "").match(/^https?:\/\/(www\.)?github\.com\/([\w.-]+)\/([\w.-]+)/i);
  return m ? `https://github.com/${m[2]}/${m[3].replace(/\.git$/, "")}` : null;
}

// AI 도구 원형 마크 색 — 도구 이름으로 고정된 저채도 색
function toolColor(t) {
  let h = 0;
  for (const ch of t) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 32% 38%)`;
}

function copyText(text, setCopied, key) {
  try { navigator.clipboard.writeText(text); } catch { /* 클립보드 미지원 시 무시 */ }
  setCopied(key);
  setTimeout(() => setCopied(""), 2000);
}

// 알림 시간 표시: "방금", "n분 전", "n시간 전", 날짜
function timeAgo(iso) {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return "방금";
  if (diff < 3600) return `${Math.floor(diff / 60)}분 전`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}시간 전`;
  return new Date(iso).toLocaleDateString("ko-KR");
}

function Noti({ list, onOpen, onBrowse, onAdmin }) {
  return (
    <div style={S.formWrap} className="rise">
      <h1 style={S.formH1} className="rise-1">알림</h1>
      <p style={S.formSub} className="rise-2">내 작품에 달린 공감과 후기가 여기에 모여요.</p>
      {list.length === 0 ? (
        <div style={S.empty}>
          아직 알림이 없습니다. 작품을 무대에 올리면 반응이 도착해요.
          <div style={{ marginTop: 14 }}>
            <button className="chip" style={S.catChip} onClick={onBrowse}>쇼케이스 둘러보기</button>
          </div>
        </div>
      ) : list.map((n) => (
        <a key={n.id} href={n.type === "report" ? "/?v=admin" : n.project_id ? `/?p=${n.project_id}` : "/"}
          style={{ ...S.notiRow, color: "inherit", textDecoration: "none", ...(n.is_read ? {} : S.notiUnread) }}
          onClick={(e) => { e.preventDefault(); if (n.type === "report") onAdmin(); else if (n.project_id) onOpen(n.project_id); }}>
          <span style={S.notiIcon} aria-hidden="true">{n.type === "report" ? <Flag size={16} weight="fill" /> : n.type === "like" ? <Heart size={16} weight="fill" /> : <ChatCircle size={16} weight="fill" />}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={S.notiText}>
              {n.type === "report" ? <><b>{n.project_title}</b>에 신고가 들어왔어요</> : <>
                <b>@{n.actor_username}</b>님이 <b>{n.project_title}</b>에
                {n.type === "like" ? " 공감했어요" : " 후기를 남겼어요"}
              </>}
            </div>
            {n.comment_text && <div style={S.notiComment}>“{n.comment_text}”</div>}
            <div style={S.notiTime}>
              {!n.is_read && <span style={S.unreadDot} aria-hidden="true" />}
              {!n.is_read && <span className="sr-only">안 읽은 알림 · </span>}
              {timeAgo(n.created_at)}
            </div>
          </div>
        </a>
      ))}
    </div>
  );
}
const pwScoreText = (s) => (s <= 1 ? "약함" : s === 2 ? "보통" : s === 3 ? "좋음" : "강함");

// "이번 주의 무대" 스포트라이트 — 21st.dev의 Aceternity UI Spotlight(MIT, Manu Arora)를
// Tailwind 없이 인라인 스타일로 이식. 어두운 무대 카드 위로 조명이 켜지는 연출.
function Spotlight({ fill = "white", style }) {
  return (
    <svg
      className="spotlight"
      style={{ position: "absolute", zIndex: 1, pointerEvents: "none", height: "169%", width: "138%", opacity: 0, top: "-30%", left: "-10%", ...style }}
      xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3787 2842" fill="none" aria-hidden="true"
    >
      <g filter="url(#vs_spot_blur)">
        <ellipse cx="1924.71" cy="273.501" rx="1924.71" ry="273.501"
          transform="matrix(-0.822377 -0.568943 -0.568943 0.822377 3631.88 2291.09)"
          fill={fill} fillOpacity="0.21" />
      </g>
      <defs>
        <filter id="vs_spot_blur" x="0.860352" y="0.838989" width="3785.16" height="2840.26"
          filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend mode="normal" in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="151" result="effect1_foregroundBlur" />
        </filter>
      </defs>
    </svg>
  );
}

function Feed({ list, q, setQ, cat, setCat, cats, tool, setTool, toolOptions, onOpen, onLike, liked, onSave, saved, total, featured, firstIds, onShare,
  weekOf = {}, activeChallenge, chalObj, chal, setChal, goChallenge, chalLabel = () => null, onArchive, loadErr, onRetry }) {
  const [copied, setCopied] = useState("");
  const chips = ["전체", ...cats];
  const toolMode = tool !== "전체";
  const chalMode = !!chal;
  const showFeat = featured && !toolMode && !chalMode && cat === "전체" && !q;
  const featWeek = featured && featured.featured_at ? weekOf[featured.id] : null;
  const grid = list.filter((p) => !showFeat || p.id !== featured.id);
  return (
    <div>
      <section style={S.hero} className="rise" >
        <h1 style={S.h1} className="rise-1">내가 만든 거,<br /><em style={S.em} className="hl-sweep">일단 자랑부터.</em></h1>
        <p style={S.heroP} className="rise-2">
          AI로 만든 작품을 무대에 올리고, 어떤 도구로 어떻게 만들었는지까지 나눠요. 써보고 후기를 남기고, 코드는 가져가세요.
        </p>
        <div className="rise-3">
          <div style={S.searchWrap}>
            <MagnifyingGlass size={16} color={C.muted} style={S.searchIcon} aria-hidden="true" />
            <input style={S.search} type="search" enterKeyHint="search" placeholder="검색: 가계부, 받아쓰기, Cursor…" aria-label="작품 검색"
              value={q} onChange={(e) => setQ(e.target.value)} />
            {q && (
              <button onClick={() => setQ("")} style={S.searchClear} className="chip" aria-label="검색어 지우기"><X size={13} /></button>
            )}
          </div>
          <div style={S.cats} role="group" aria-label="용도">
            {chips.map((c) => (
              <button key={c} onClick={() => { setCat(c); setChal(null); }} className="chip" aria-pressed={!chalMode && cat === c}
                style={{ ...S.catChip, ...(!chalMode && cat === c ? S.catChipActive : {}) }}>
                {c}{c === "전체" && total > 0 ? ` ${total}` : ""}
              </button>
            ))}
          </div>
          {toolOptions.length > 0 && <label style={S.toolSel}>
            <span>만든 AI</span>
            <select value={tool} onChange={(e) => { setTool(e.target.value); setChal(null); }} style={S.toolSelect}>
              <option value="전체">전체</option>
              {toolOptions.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>}
        </div>
      </section>

      {activeChallenge && !chalMode && !toolMode && (
        <ChallengeBanner c={activeChallenge} count={null} onSee={() => goChallenge(activeChallenge.slug)} onJoin={onShare} />
      )}

      {chalMode && (
        <div style={S.toolHead} className="rise-2">
          <h2 style={S.toolH2}>
            <Flag size={18} weight="fill" color={C.accentDark} aria-hidden="true" />
            {chalObj ? `${chalObj.label} 참가작 ${list.length}개` : "찾는 챌린지가 없어요"}
          </h2>
          <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {chalObj && activeChallenge && chalObj.id === activeChallenge.id && (
              <button className="chip" style={S.catChip} onClick={onShare}>+ 참가하기</button>
            )}
            <button className="chip" style={S.catChip} onClick={() => setChal(null)}>모든 작품 보기</button>
          </span>
          {chalObj && <p style={S.chalSub}>{chalObj.title}{chalObj.theme ? `. ${chalObj.theme}` : ""}</p>}
        </div>
      )}

      {toolMode && !chalMode && (
        <div style={S.toolHead} className="rise-2">
          <h2 style={S.toolH2}><Sparkle size={18} weight="fill" color={C.accentDark} aria-hidden="true" /> {tool}로 만든 작품 {list.length}개</h2>
          <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="chip" style={S.catChip}
              onClick={() => copyText(`${window.location.origin}/tool/${toolSlug(tool)}`, setCopied, "tool")}>
              {copied === "tool" ? <><Check size={13} style={{ verticalAlign: "-2px" }} /> 링크 복사됨</> : <><LinkSimple size={13} style={{ verticalAlign: "-2px" }} /> 모음 링크 공유</>}
            </button>
            <button className="chip" style={S.catChip} onClick={() => setTool("전체")}>모든 도구 보기</button>
          </span>
        </div>
      )}

      {showFeat && (
        <section style={S.featWrap} className="rise-2">
          <div style={S.featLabelRow}>
            <span style={S.featLabel}>{featWeek ? `제${featWeek}회 이번 주의 무대` : "이번 주의 무대"}</span>
            {featWeek && <button className="link" style={S.featArchive} onClick={onArchive}>지난 무대 보기</button>}
          </div>
          <a href={`/?p=${featured.id}`} style={{ ...S.featCard, color: "inherit", textDecoration: "none" }}
            className="card-dark" onClick={(e) => { e.preventDefault(); onOpen(featured); }}>
            <Spotlight />
            {/* 썸네일이 없으면 빈 틀 대신 무대 전체를 텍스트가 쓴다 — 조명 아래 제목이 주인공 */}
            {featured.thumb && (
              <div style={{ ...S.featThumb, background: thumbGrad(featured.hue) }}>
                <img src={featured.thumb} alt={featured.title} style={S.thumbImg} />
              </div>
            )}
            <div style={{ ...S.featBody, ...(featured.thumb ? {} : S.featBodyFull), position: "relative", zIndex: 2 }}>
              <div style={{ ...S.builderRow, ...S.featBuilderStage }}>@{featured.builder} · {featured.cat}</div>
              <h2 style={{ ...S.featTitle, ...S.featTitleStage, ...(featured.thumb ? {} : S.featTitleFull) }}>{featured.title}</h2>
              <p style={{ ...S.featDesc, ...S.featDescStage }}>{featured.story}</p>
              {howLine(featured) && <p style={{ ...S.featDesc, ...S.featDescStage, fontSize: 14, fontWeight: 500 }}>{howLine(featured)}</p>}
              {featured.featured_note && (
                <p style={{ ...S.featNote, ...S.featNoteStage }}>“{featured.featured_note}” <span style={{ ...S.featNoteBy, ...S.featNoteByStage }}>- 운영자 코멘트</span></p>
              )}
              <span style={{ ...S.featMeta, ...S.featMetaStage }}>
                <span style={S.metaItem}><Heart size={13} weight="fill" /> 공감 {featured.likes}</span>
                <span style={S.metaItem}><ChatCircle size={13} weight="fill" /> 후기 {featured.comments}</span>
                <span style={S.metaItem}><Play size={13} weight="fill" /> {featured.demo_clicks || 0}</span>
              </span>
            </div>
          </a>
        </section>
      )}

      <section style={S.grid}>
        {grid.map((p, i) => (
          <Card key={p.id} p={p} i={i} onOpen={onOpen} onLike={onLike} isLiked={!!liked[p.id]}
            onSave={onSave} isSaved={!!saved[p.id]} isFirst={firstIds.has(p.id)} chLabel={chalLabel(p)} />
        ))}
        {list.length > 0 && !q && (
          <button style={S.inviteCard} className="card card-rise" onClick={onShare}>
            <span style={S.inviteSpot} aria-hidden="true" />
            <b style={S.inviteTitle}>다음 무대는 당신 차례</b>
            <span style={S.inviteText}>
              {chalMode && chalObj ? `${chalObj.label} 주제로 만든 작품이 있다면 올려주세요.`
                : toolMode ? `${tool}로 만든 작품이 있다면 올려주세요.` : "주말에 AI로 만든 작은 도구도 충분해요. 어떻게 만들었는지 나누면 첫 후기가 달려요."}
            </span>
            <span style={S.inviteCta}>+ 작품 자랑하기</span>
          </button>
        )}
        {list.length === 0 && loadErr && (
          <div style={{ ...S.empty, gridColumn: "1 / -1" }} role="alert">
            <b style={{ display: "block", color: C.ink, marginBottom: 6 }}>작품을 불러오지 못했어요</b>
            잠깐 서버와 연결이 끊겼습니다. 작품은 그대로 있으니 조금 뒤 다시 시도해 주세요.
            <div style={{ marginTop: 14 }}>
              <button className="chip" style={S.catChip} onClick={onRetry}>다시 불러오기</button>
            </div>
          </div>
        )}
        {list.length === 0 && !loadErr && (
          <div style={{ ...S.empty, gridColumn: "1 / -1" }}>
            {chalMode ? "아직 참가작이 없어요. 첫 참가작의 주인공이 되어보세요."
              : toolMode ? `아직 ${tool}로 만든 작품이 없습니다. 첫 번째 주인공이 되어보세요.`
              : (q || cat !== "전체") ? "조건에 맞는 작품이 없습니다." : "아직 올라온 작품이 없어요. 첫 무대의 주인공이 되어보세요."}
            {(q || cat !== "전체" || toolMode || chalMode) && (
              <div style={{ marginTop: 14 }}>
                <button className="chip" style={S.catChip} onClick={() => { setQ(""); setCat("전체"); setTool("전체"); setChal(null); }}>검색과 필터 초기화</button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

// D-day: 마감까지 남은 날 (오늘 마감이면 "오늘 마감")
function dday(iso) {
  const days = Math.ceil((new Date(iso) - Date.now()) / 86400000);
  return days <= 0 ? "오늘 마감" : `D-${days}`;
}
const ymd = (iso) => new Date(iso).toLocaleDateString("ko-KR", { month: "long", day: "numeric" });

function ChallengeBanner({ c, onSee, onJoin }) {
  return (
    <section style={S.chalBanner} className="rise-2" aria-labelledby="chal-h">
      <div style={S.chalTop}>
        <span style={S.chalLabel}><Flag size={14} weight="fill" aria-hidden="true" /> {c.label}</span>
        <span style={S.chalDday}>{dday(c.ends_at)} · {ymd(c.ends_at)}까지</span>
      </div>
      <h2 id="chal-h" style={S.chalTitle}>{c.title}</h2>
      {c.theme && <p style={S.chalTheme}>{c.theme}</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
        <button className="cta" style={S.cta} onClick={onJoin}>참가작 올리기</button>
        <button className="chip" style={S.catChip} onClick={onSee}>참가작 보기</button>
      </div>
    </section>
  );
}

// 무대 기록: 주간 무대 회차 + 월간 챌린지 목록
// ── 이야기(글) ─────────────────────────────────────────────
const POST_KINDS = { story: "제작기", tip: "팁과 프롬프트", question: "질문", free: "자유" };

// 본문은 HTML로 해석하지 않는다. 줄바꿈은 그대로, http(s) 주소만 링크로 바꾼다.
function PostBody({ text }) {
  const parts = String(text || "").split(/(https?:\/\/[^\s<>"']+)/g);
  return (
    <div style={S.postBody}>
      {parts.map((t, i) => {
        const href = i % 2 === 1 ? safeUrl(t.replace(/[).,!?]+$/, "")) : null;
        if (!href) return <React.Fragment key={i}>{t}</React.Fragment>;
        const tail = t.slice(href.length);
        return <React.Fragment key={i}><a href={href} target="_blank" rel="noopener noreferrer nofollow ugc" style={S.postLink}>{href}</a>{tail}</React.Fragment>;
      })}
    </div>
  );
}

function PostRow({ post, project, onOpen }) {
  return (
    <a href={`/?post=${post.id}`} className="link" style={S.postRow}
      onClick={(e) => { e.preventDefault(); onOpen(post.id); }}>
      <span style={S.archMeta}>
        <span style={S.archStatus}>{POST_KINDS[post.kind] || "자유"}</span>
        @{post.username || "익명"} · {ymd(post.created_at)}
        {project && <span style={S.postProj}>{project.title}</span>}
      </span>
      <b style={S.archTitle}>{post.title}</b>
      <span style={S.postExcerpt}>{String(post.body || "").replace(/\s+/g, " ").slice(0, 110)}</span>
    </a>
  );
}

function PostsBoard({ posts, items, onOpen, onWrite }) {
  const [kind, setKind] = useState("all");
  const byId = Object.fromEntries(items.map((p) => [p.id, p]));
  const list = kind === "all" ? posts : posts.filter((x) => x.kind === kind);
  return (
    <div style={S.formWrap} className="rise">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ ...S.formH1, marginBottom: 0 }} className="rise-1">이야기</h1>
        <button className="cta" style={S.cta} onClick={onWrite}>글쓰기</button>
      </div>
      <p style={{ ...S.formSub, marginTop: 8 }} className="rise-2">만들면서 막혔던 곳, 통했던 프롬프트, 써 본 후기를 글로 나눠요.</p>
      <div role="group" aria-label="글 종류" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
        {[["all", "전체"], ...Object.entries(POST_KINDS)].map(([k, label]) => (
          <button key={k} className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}
            style={{ ...S.catChip, ...(kind === k ? S.catChipActive : {}) }}>{label}</button>
        ))}
      </div>
      {list.length === 0
        ? <p style={{ ...S.note, fontSize: 14, marginTop: 24 }}>{posts.length === 0 ? "아직 올라온 글이 없어요. 첫 이야기를 남겨 주세요." : "이 종류의 글은 아직 없어요."}</p>
        : list.map((x) => <PostRow key={x.id} post={x} project={byId[x.project_id]} onOpen={onOpen} />)}
    </div>
  );
}

function PostView({ post, loading, project, canEdit, canDelete, onBack, onOpenProject, onEdit, onDelete }) {
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (post) document.title = `${post.title} · 바이브스테이지`;
    return () => { document.title = "바이브스테이지: 만든 거, 일단 자랑부터"; };
  }, [post && post.title]);
  if (!post) {
    return (
      <div style={S.formWrap}>
        <button onClick={onBack} style={S.back} className="link">← 이야기 목록</button>
        <p style={{ ...S.note, fontSize: 14 }}>{loading ? "글을 불러오는 중입니다." : "찾는 글이 없거나 지워졌어요."}</p>
      </div>
    );
  }
  const edited = post.updated_at && new Date(post.updated_at) - new Date(post.created_at) > 60000;
  return (
    <article style={S.formWrap} className="rise">
      <button onClick={onBack} style={S.back} className="link">← 이야기 목록</button>
      <div style={{ ...S.archMeta, marginTop: 14 }}>
        <span style={S.archStatus}>{POST_KINDS[post.kind] || "자유"}</span>
        @{post.username || "익명"} · {ymd(post.created_at)}{edited ? " · 고침" : ""}
      </div>
      <h1 style={{ ...S.formH1, marginTop: 10 }}>{post.title}</h1>
      {project && (
        <button className="card" style={S.postProjCard} onClick={() => onOpenProject(project)}>
          <span style={{ ...S.relSwatch, background: coverGrad(project.hue) }} aria-hidden="true">
            {project.thumb && <img src={project.thumb} alt="" loading="lazy" style={S.relImg} />}
          </span>
          <span style={{ minWidth: 0, textAlign: "left" }}>
            <span style={S.archMeta}>관련 작품</span>
            <b style={S.relTitle}>{project.title}</b>
          </span>
        </button>
      )}
      <PostBody text={post.body} />
      {(canEdit || canDelete) && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 28, paddingTop: 18, borderTop: `1px solid ${C.line}` }}>
          {canEdit && <button className="chip" style={S.ghostBtn} onClick={() => onEdit(post)}>고치기</button>}
          {canDelete && !confirm && <button className="chip" style={S.ghostBtn} onClick={() => setConfirm(true)}>지우기</button>}
          {confirm && (
            <span role="alertdialog" aria-label="글 지우기 확인" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ fontSize: 13.5, color: C.sub }}>지운 글은 되돌릴 수 없어요.</span>
              <button className="cta" style={{ ...S.cta, background: C.danger, borderColor: C.danger }} onClick={() => onDelete(post.id)}>지우기</button>
              <button className="chip" style={S.ghostBtn} onClick={() => setConfirm(false)}>취소</button>
            </span>
          )}
        </div>
      )}
    </article>
  );
}

function PostForm({ initial, items, username, onCancel, onSubmit }) {
  const [f, setF] = useState({
    kind: initial.kind || "story", title: initial.title || "", body: initial.body || "",
    project_id: initial.project_id || "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const mine = items.filter((p) => p.builder === username);
  const others = items.filter((p) => p.builder !== username);
  const titleOk = f.title.trim().length >= 2;
  const bodyOk = f.body.trim().length >= 10;
  const submit = async (e) => {
    e.preventDefault();
    if (!titleOk || !bodyOk || busy) return;
    setBusy(true);
    await onSubmit({ kind: f.kind, title: f.title.trim(), body: f.body.trim(), project_id: f.project_id ? Number(f.project_id) : null });
    setBusy(false);
  };
  return (
    <form style={S.formWrap} className="rise" onSubmit={submit}>
      <h1 style={S.formH1}>{initial.id ? "글 고치기" : "이야기 쓰기"}</h1>
      <p style={S.formSub}>작품을 만든 과정, 막혔다 풀린 방법, 써 본 후기처럼 다른 사람에게 도움이 될 이야기를 남겨 주세요.</p>
      <Field label="종류" as="div">
        <div role="group" aria-label="글 종류" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {Object.entries(POST_KINDS).map(([k, label]) => (
            <button type="button" key={k} className="chip" aria-pressed={f.kind === k} onClick={() => set("kind", k)}
              style={{ ...S.catChip, ...(f.kind === k ? S.catChipActive : {}) }}>{label}</button>
          ))}
        </div>
      </Field>
      <Field label="제목" hint={`${f.title.length}/80`}>
        <input style={S.in} value={f.title} maxLength={80} required onChange={(e) => set("title", e.target.value)}
          placeholder="예: Cursor로 결제 화면 붙이다 막힌 3가지" />
      </Field>
      <Field label="관련 작품 (선택)">
        <select style={S.in} value={f.project_id} onChange={(e) => set("project_id", e.target.value)}>
          <option value="">연결하지 않음</option>
          {mine.length > 0 && <optgroup label="내 작품">{mine.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</optgroup>}
          {others.length > 0 && <optgroup label="다른 작품">{others.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</optgroup>}
        </select>
      </Field>
      <Field label="본문" hint={`${f.body.length.toLocaleString()}/10,000`}>
        <textarea style={{ ...S.in, minHeight: 260, lineHeight: 1.7 }} value={f.body} maxLength={10000} required
          onChange={(e) => set("body", e.target.value)}
          placeholder={"무엇을 만들려고 했는지, 어디서 막혔고 어떻게 풀었는지 적어 주세요.\n주소(https://...)는 자동으로 링크가 됩니다."} />
      </Field>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 8 }}>
        <button type="button" className="chip" style={S.ghostBtn} onClick={onCancel}>취소</button>
        <button type="submit" className="cta" style={{ ...S.cta, opacity: titleOk && bodyOk && !busy ? 1 : 0.5 }}
          disabled={!titleOk || !bodyOk || busy}>{busy ? "올리는 중" : initial.id ? "고친 내용 저장" : "글 올리기"}</button>
      </div>
      {!bodyOk && f.body.length > 0 && <p style={S.note}>본문은 10자 이상 적어 주세요.</p>}
    </form>
  );
}

function Archive({ stages, challenges, items, onOpen, onChallenge, onShare }) {
  const now = Date.now();
  const byId = Object.fromEntries(items.map((p) => [p.id, p]));
  const entries = (c) => items.filter((p) => p.challenge_id === c.id).length;
  return (
    <div style={S.formWrap} className="rise">
      <h1 style={S.formH1} className="rise-1">무대 기록</h1>
      <p style={S.formSub} className="rise-2">매주 한 작품을 무대에 올리고, 매달 작은 주제로 함께 만들어요. 지나간 무대도 여기 남습니다.</p>

      <h2 style={S.archH}>월간 챌린지</h2>
      {challenges.length === 0 ? <p style={S.note}>아직 열린 챌린지가 없어요.</p> : challenges.map((c) => {
        const live = now >= new Date(c.starts_at) && now <= new Date(c.ends_at);
        const soon = now < new Date(c.starts_at);
        return (
          <div key={c.id} style={{ ...S.archRow, flexWrap: "wrap" }}>
            <div style={{ minWidth: 0, flex: "1 1 240px" }}>
              <div style={S.archMeta}>
                <span style={{ ...S.archStatus, ...(live ? S.archLive : {}) }}>{live ? `진행 중 · ${dday(c.ends_at)}` : soon ? "예정" : "종료"}</span>
                {c.label} · {ymd(c.starts_at)} ~ {ymd(c.ends_at)}
              </div>
              <b style={S.archTitle}>{c.title}</b>
              <span style={S.archNote}>참가작 {entries(c)}개</span>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
              {live && <button className="cta" style={{ ...S.cta, padding: "8px 12px", fontSize: 13 }} onClick={onShare}>참가하기</button>}
              <button className="chip" style={S.catChip} onClick={() => onChallenge(c.slug)}>참가작 보기</button>
            </div>
          </div>
        );
      })}

      <h2 style={S.archH}>이번 주의 무대 기록</h2>
      {stages.length === 0 ? <p style={S.note}>첫 무대를 준비하고 있어요.</p> : [...stages].sort((a, b) => b.week_no - a.week_no).map((st) => {
        const p = st.project_id ? byId[st.project_id] : null;
        return (
          <div key={st.id} style={S.archRow}>
            <span style={S.weekNo}>제{st.week_no}회</span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={S.archMeta}>{ymd(st.picked_at)}{st.builder ? ` · @${st.builder}` : ""}</div>
              {p
                ? <button className="link" style={{ ...S.archTitle, ...S.archLink }} onClick={() => onOpen(p)}>{st.title}</button>
                : <b style={{ ...S.archTitle, color: C.muted }}>{st.title} (내려간 작품)</b>}
              {st.note && <span style={S.archNote}>“{st.note}”</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// 마우스 추적 글로우+틸트 — 호버 가능한 기기 & 모션 허용 사용자에게만
const FANCY_HOVER = typeof window !== "undefined"
  && window.matchMedia("(hover: hover)").matches
  && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function Card({ p, i, onOpen, onLike, isLiked, onSave, isSaved, isFirst, chLabel }) {
  const [burst, setBurst] = useState(false);
  const cardRef = useRef(null);
  const onMove = (e) => {
    if (!FANCY_HOVER || !cardRef.current) return;
    const el = cardRef.current, r = el.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    el.style.setProperty("--mx", `${x}px`);
    el.style.setProperty("--my", `${y}px`);
    el.style.setProperty("--rx", `${(y / r.height - 0.5) * -3.5}deg`);
    el.style.setProperty("--ry", `${(x / r.width - 0.5) * 3.5}deg`);
  };
  const onLeave = () => {
    const el = cardRef.current;
    if (el) { el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg"); }
  };
  const doLike = (e) => {
    e.stopPropagation();
    if (!isLiked) { setBurst(true); setTimeout(() => setBurst(false), 500); }
    onLike(p.id);
  };
  const doSave = (e) => { e.stopPropagation(); onSave(p.id); };
  const hs = heads(p, isFirst, chLabel).slice(0, 2); // 카드엔 말머리 최대 2개
  const how = howLine(p);
  const quiet = !p.likes && !p.comments;
  return (
    <article ref={cardRef} onMouseMove={onMove} onMouseLeave={onLeave}
      style={{ ...S.card, animationDelay: `${Math.min(i, 8) * 70}ms`, position: "relative" }} className="card card-rise">
      <div className="card-glow" />
      <a href={`/?p=${p.id}`} style={S.cardLink} onClick={(e) => { e.preventDefault(); onOpen(p); }}>
        <div style={{ ...S.cardThumb, background: p.thumb ? thumbGrad(p.hue) : coverGrad(p.hue) }}>
          {p.thumb && <img src={p.thumb} alt={p.title} style={S.thumbImg} loading="lazy" />}
          {/* 썸네일이 없으면 제목 포스터 — 작품마다 다른 색 무대 위에 제목이 조명을 받는다 */}
          {!p.thumb && <span style={{ ...S.coverTitle, color: coverInk(p.hue) }} aria-hidden="true">{p.title}</span>}
          {hs.length > 0 && (
            <span style={S.heads}>{hs.map((h) => <span key={h} style={{ ...S.head, ...(h === "첫 작품" ? S.headFirst : {}), ...(/챌린지/.test(h) ? S.headChal : {}) }}>{h}</span>)}</span>
          )}
        </div>
        <div style={S.cardBody}>
          <div style={S.builderRow}>@{p.builder} · {p.cat}</div>
          <h3 style={S.cardTitle}>{p.title}</h3>
          <p style={S.cardDesc}>{p.story}</p>
          {how && <div style={S.howRow}><Sparkle size={14} weight="fill" color={C.accentDark} aria-hidden="true" /><span>{how}</span></div>}
        </div>
      </a>
      <div style={S.cardFoot}>
        <div style={S.footLeft}>
          <button className="reactBtn" aria-pressed={isLiked} aria-label={isLiked ? `공감 취소 (현재 ${p.likes}개)` : `공감하기 (현재 ${p.likes}개)`}
            style={{ ...S.reactBtn, color: isLiked ? C.accentDark : C.sub, fontWeight: isLiked ? 700 : 600 }} onClick={doLike}>
            <span style={{ position: "relative", display: "inline-flex" }}>
              <Heart size={15} weight={isLiked ? "fill" : "regular"} />
              {burst && <span style={S.heartBurst} className="burst"><Heart size={15} weight="fill" /></span>}
            </span> {p.likes ? `공감 ${p.likes}` : "공감"}
          </button>
          <button className="reactBtn" aria-pressed={isSaved} aria-label={isSaved ? "보관함에서 빼기" : "보관함에 담기"} title={isSaved ? "보관함에서 빼기" : "보관함에 담기"}
            style={{ ...S.reactBtn, color: isSaved ? C.accentDark : C.sub, fontWeight: isSaved ? 700 : 600 }} onClick={doSave}>
            <BookmarkSimple size={15} weight={isSaved ? "fill" : "regular"} /> 보관
          </button>
        </div>
        {quiet
          ? <span style={S.firstNudge}>첫 후기를 남겨주세요</span>
          : (
            <span style={S.meta} aria-label={`후기 ${p.comments}개, 데모 체험 ${p.demo_clicks || 0}회`}>
              <span style={S.metaItem} aria-hidden="true"><ChatCircle size={13} /> {p.comments}</span>
              <span style={S.metaItem} aria-hidden="true"><Play size={13} /> {p.demo_clicks || 0}</span>
            </span>
          )}
      </div>
    </article>
  );
}

function Bookmarks({ list, onOpen, onLike, liked, onSave, saved, onBrowse, firstIds, loggedIn, onLogin, chalLabel }) {
  return (
    <div className="rise">
      <h1 style={S.formH1} className="rise-1">보관함</h1>
      <p style={S.formSub} className="rise-2">나중에 써볼 작품을 담아두는 곳. 카드의 보관 버튼으로 추가할 수 있어요.</p>
      {!loggedIn ? (
        <div style={S.empty}>
          로그인하면 나중에 써볼 작품을 여기 모아둘 수 있어요.
          <div style={{ marginTop: 14 }}>
            <button className="chip" style={S.catChip} onClick={onLogin}>로그인하고 보관함 쓰기</button>
          </div>
        </div>
      ) : list.length === 0 ? (
        <div style={S.empty}>
          아직 보관한 작품이 없어요. 쇼케이스에서 마음에 드는 작품을 보관해보세요.
          <div style={{ marginTop: 14 }}>
            <button className="chip" style={S.catChip} onClick={onBrowse}>쇼케이스 둘러보기</button>
          </div>
        </div>
      ) : (
        <section style={S.grid}>
          {list.map((p, i) => (
            <Card key={p.id} p={p} i={i} onOpen={onOpen} onLike={onLike} isLiked={!!liked[p.id]}
              onSave={onSave} isSaved={!!saved[p.id]} isFirst={firstIds.has(p.id)} chLabel={chalLabel(p)} />
          ))}
        </section>
      )}
    </div>
  );
}

// 신고 칸: 보내고 나면 확인 문구로 바뀐다
function ReportForm({ onReport, onClose }) {
  const [reason, setReason] = useState("");
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const boxRef = useRef(null);
  useEffect(() => { boxRef.current?.focus(); boxRef.current?.scrollIntoView({ block: "nearest" }); }, [sent]);
  if (sent) {
    return (
      <div ref={boxRef} tabIndex={-1} role="status" style={S.reportBox}>
        <b style={S.reportH}>신고를 받았어요</b>
        <p style={S.reportNote}>운영자가 확인하고, 문제가 있으면 작품을 내려요. 신고한 사람은 작품을 올린 사람에게 알려지지 않아요.</p>
        <button className="chip" style={S.ghostBtn} onClick={onClose}>닫기</button>
      </div>
    );
  }
  const needDetail = reason === "other" && detail.trim().length < 5;
  const ready = reason && !needDetail && !busy;
  const send = async () => {
    if (!ready) return;
    setBusy(true);
    const done = await onReport(reason, detail.trim());
    setBusy(false);
    if (done) setSent(true);
  };
  return (
    <div ref={boxRef} tabIndex={-1} role="group" aria-labelledby="report-h" style={S.reportBox}>
      <b id="report-h" style={S.reportH}>어떤 문제가 있나요?</b>
      {REPORT_REASONS.map(([k, label]) => (
        <label key={k} style={S.reportOpt}>
          <input type="radio" name="report-reason" value={k} checked={reason === k} onChange={() => setReason(k)} style={S.checkbox} />
          {label}
        </label>
      ))}
      <textarea style={{ ...S.in, minHeight: 76, marginTop: 8, fontSize: 14.5 }} value={detail} maxLength={1000} aria-label="자세한 설명"
        onChange={(e) => setDetail(e.target.value)}
        placeholder={reason === "rights" ? "원본 주소와 권리자임을 알 수 있는 내용을 적어주세요" : reason === "other" ? "무엇이 문제인지 5자 이상 적어주세요" : "어디가 문제인지 적어주시면 더 빨리 확인할 수 있어요 (선택)"} />
      <p style={S.reportNote}>데모가 안 열리는 문제라면 후기에서 "버그 제보"로 남겨주세요. 메이커가 바로 볼 수 있어요.</p>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="cta" style={{ ...S.cta, ...(ready ? {} : S.ctaOff) }} disabled={!ready} onClick={send}>{busy ? "보내는 중" : "신고 보내기"}</button>
        <button className="chip" style={S.ghostBtn} onClick={onClose}>취소</button>
      </div>
    </div>
  );
}

function Detail({ p, onBack, onLike, liked, comments, onComment, onTrack, isMobile, canWrite, onSave, isSaved, isOwner, isFirst, onTool, onEdit, related = [], onOpen, onShare, challenge, onChallenge, weekNo, stories = null, onOpenPost, onWriteAbout, reporting, onStartReport, onCloseReport, onReport }) {
  const isLiked = !!liked[p.id];
  // 탭 제목·브라우저 기록에 작품 이름이 남도록
  useEffect(() => {
    const prev = document.title;
    document.title = `${p.title} · 바이브스테이지`;
    return () => { document.title = prev; };
  }, [p.title]);
  const draftKey = `vs-draft-${p.id}`;
  const [draft, setDraftRaw] = useState(() => { try { return sessionStorage.getItem(draftKey) || ""; } catch { return ""; } });
  const setDraft = (v) => {
    setDraftRaw(v);
    try { if (v) sessionStorage.setItem(draftKey, v); else sessionStorage.removeItem(draftKey); } catch { /* 저장소 막힘 */ }
  };
  const [kind, setKind] = useState(null);
  const [copied, setCopied] = useState("");
  const cmtRef = useRef(null);

  const openComment = () => {
    setTimeout(() => cmtRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
    setTimeout(() => cmtRef.current?.focus(), 200);
  };
  const submit = () => {
    if (!draft.trim()) return;
    onComment(p.id, draft.trim(), kind);
    if (!canWrite) return; // 로그인하러 가는 동안 쓴 글은 그대로 둔다
    setDraft("");
    setKind(null);
  };

  const tools = arr(p.ai_tools);
  const making = MAKING_QS.filter(([k]) => (p.making?.[k] || "").trim());
  const tryInfo = p.try_info || {};
  const tryRows = TRY_QS.map(([k, label]) => [label, tryInfo[k]]);
  tryRows.push(["입력한 내용", [tryInfo.storage, tryInfo.ai && `AI 서비스로 ${tryInfo.ai}`].filter(Boolean).join(", ")]);
  const tryShown = tryRows.filter(([, v]) => v);
  if (tryShown.length && p.no_signup) tryShown.push(["가입", "없이 바로 써볼 수 있어요"]);
  const facts = [["코딩 경험", p.experience], ["걸린 시간", p.build_time], ["단계", p.stage]].filter(([, v]) => v);
  const stacks = arr(p.stacks);
  const envs = arr(p.env_vars);
  const hasHow = tools.length || facts.length || p.prompt || stacks.length;
  const hs = heads(p, isFirst);
  const repo = repoBase(p.github);
  const demoHref = safeUrl(p.demo);
  const ghHref = safeUrl(p.github);

  // 데스크톱: 본문(위·아래) | 사이드바 2단. 모바일: 소개 → 만든 방법 → 제작기 → 후기 → 가져가기 → 기타 정보 한 줄.
  const gridStyle = isMobile ? S.detailStack : S.detailGrid;
  const asideStyle = isMobile
    ? { ...S.buyBox, position: "static", top: "auto", boxShadow: "none", order: 3, padding: 18 }
    : { ...S.buyBox, gridColumn: 2, gridRow: "1 / span 2" };

  const demoLink = (style, freePill) => demoHref && (
    <a href={demoHref} target="_blank" rel="noreferrer" style={style} className="cta"
      onClick={() => onTrack(p, "demo")}>
      <Play size={15} weight="fill" /> 데모 써보기 <ArrowSquareOut size={14} aria-hidden="true" />
      {freePill && <span style={S.freePill}>무료</span>}
      <span className="sr-only">(새 탭에서 열림)</span>
    </a>
  );
  const ghLink = (style, iconOnly) => ghHref && (
    <a href={ghHref} target="_blank" rel="noreferrer" style={style} className="cta"
      onClick={() => onTrack(p, "github")} aria-label={iconOnly ? "GitHub 소스 보기 (새 탭)" : undefined}>
      <GithubLogo size={iconOnly ? 18 : 15} />{!iconOnly && <> GitHub 소스 보기 <span style={S.osPill}>코드 공개</span></>}
    </a>
  );

  const howPanel = (
    <section style={S.howPanel} aria-labelledby="how-h">
      <h2 id="how-h" style={S.panelH}><Sparkle size={16} weight="fill" color={C.accentDark} aria-hidden="true" /> 만든 방법</h2>
      {hasHow ? (
        <>
          {tools.length > 0 && (
            <div style={S.toolRow}>
              {tools.map((t) => (
                <button key={t} className="chip" style={S.toolChip} onClick={() => onTool(t)} title={`${t}로 만든 작품 모아보기`}>
                  <span style={{ ...S.toolDot, background: toolColor(t) }} aria-hidden="true">{t[0]}</span>{t}
                </button>
              ))}
            </div>
          )}
          {facts.length > 0 && (
            <div style={S.facts}>
              {facts.map(([k, v]) => <div key={k} style={S.fact}><small style={S.factK}>{k}</small><b style={S.factV}>{v}</b></div>)}
            </div>
          )}
          {p.prompt && (
            <div style={S.promptBox}>
              <div style={S.promptHead}>
                <span>가장 효과 있었던 프롬프트</span>
                <button className="chip" style={S.miniBtn} onClick={() => copyText(p.prompt, setCopied, "prompt")}>
                  {copied === "prompt" ? <><Check size={13} /> 복사됨</> : <><Copy size={13} /> 복사</>}
                </button>
              </div>
              <p style={S.promptText}>{p.prompt}</p>
            </div>
          )}
          {stacks.length > 0 && <p style={S.stackLine}>기술 스택: {stacks.join(", ")}</p>}
        </>
      ) : (
        <p style={S.stackLine}>아직 만든 방법이 적혀 있지 않아요.</p>
      )}
      {isOwner && !tools.length && (
        <button className="chip" style={{ ...S.catChip, marginTop: 12 }} onClick={onEdit}>만든 방법 채우기</button>
      )}
    </section>
  );

  const takePanel = repo && (
    <section style={S.takePanel} aria-labelledby="take-h">
      <h2 id="take-h" style={S.panelH}><GitFork size={16} aria-hidden="true" /> 가져가서 내 걸로 만들기</h2>
      {(p.clone_clicks || 0) > 0 && <p style={S.takeCnt}>{p.clone_clicks.toLocaleString("ko-KR")}명이 가져감</p>}
      <div style={S.cmdRow}>
        <code style={S.cmdText}>git clone {repo}</code>
        <button style={S.cmdCopy} onClick={() => { copyText(`git clone ${repo}`, setCopied, "clone"); if (copied !== "clone") onTrack(p, "clone"); }}>
          {copied === "clone" ? "복사됨" : "복사"}
        </button>
      </div>
      {envs.length > 0 && (
        <p style={S.envLine}>필요한 환경변수: {envs.map((e) => <code key={e} style={S.envCode}>{e}</code>)}</p>
      )}
      <p style={S.takeNote}>키 값은 직접 발급해서 넣으세요. 상업적으로 쓰려면 메이커 @{p.builder} 의 라이선스를 확인하세요.</p>
    </section>
  );

  return (
    <div style={S.detailWrap}>
      <button onClick={onBack} style={S.back} className="link">← 쇼케이스로</button>
      <div style={gridStyle}>
        <div className="rise" style={isMobile ? undefined : { gridColumn: 1, gridRow: 1 }}>
          {/* 썸네일이 있을 때만 히어로 — 없으면 카드 표지가 이미 그 역할을 했고, 빈 틀은 제목만 밀어낸다 */}
          {p.thumb && (
            <div style={{ ...S.detailHero, background: thumbGrad(p.hue) }} className="rise-1">
              <img src={p.thumb} alt={p.title} style={S.thumbImg} />
            </div>
          )}
          <div style={S.builderRow} className="rise-2">@{p.builder} 의 작품 · {p.cat}{p.form ? ` · ${p.form}` : ""}</div>
          <h1 style={S.detailTitle} className="rise-2">{p.title}</h1>
          <p style={S.detailDesc} className="rise-3">{p.story}</p>
          {(challenge || weekNo) && (
            <div style={{ ...S.tagRow, marginTop: 12 }}>
              {weekNo && <span style={{ ...S.head, ...S.headFirst }}>제{weekNo}회 이번 주의 무대</span>}
              {challenge && (
                <button className="chip" style={{ ...S.head, ...S.headChal, cursor: "pointer" }} onClick={() => onChallenge(challenge.slug)}>
                  {challenge.label} 참가작: {challenge.title}
                </button>
              )}
            </div>
          )}
          {hs.length > 0 && (
            <div style={{ ...S.tagRow, marginTop: 12 }}>
              {hs.map((h) => <span key={h} style={{ ...S.head, ...(h === "첫 작품" ? S.headFirst : {}), ...(/챌린지/.test(h) ? S.headChal : {}) }}>{h}</span>)}
            </div>
          )}
          <div style={S.reactBar} className="rise-3">
            <button className="reactBtnLg" aria-pressed={isLiked}
              style={{ ...S.reactBtnLg, background: isLiked ? C.accentDark : C.paper, color: isLiked ? "#fff" : C.ink, borderColor: isLiked ? C.accentDark : C.line }}
              onClick={() => onLike(p.id)}>
              <Heart size={15} weight={isLiked ? "fill" : "regular"} /> 공감 {p.likes}
            </button>
            <button className="reactBtnLg" style={S.reactBtnLg} onClick={openComment}><ChatCircle size={15} /> 후기 {p.comments}</button>
            <button className="reactBtnLg" aria-pressed={isSaved}
              style={{ ...S.reactBtnLg, background: isSaved ? C.accentDark : C.paper, color: isSaved ? "#fff" : C.ink, borderColor: isSaved ? C.accentDark : C.line }}
              onClick={() => onSave(p.id)}>
              <BookmarkSimple size={15} weight={isSaved ? "fill" : "regular"} /> {isSaved ? "보관됨" : "보관하기"}
            </button>
            <button className="reactBtnLg" style={S.reactBtnLg}
              onClick={() => copyText(`${window.location.origin}/p/${p.id}`, setCopied, "link")}>
              {copied === "link" ? <><Check size={15} /> 복사됨</> : <><LinkSimple size={15} /> 링크 공유</>}
            </button>
            {isOwner && (
              <button className="reactBtnLg" style={S.reactBtnLg} onClick={onEdit}><PencilSimple size={15} /> 정보 보완하기</button>
            )}
          </div>
        </div>

        <div style={isMobile ? { order: 2 } : { gridColumn: 1, gridRow: 2 }}>
          {tryShown.length > 0 && (
            <section style={S.tryPanel} aria-labelledby="try-h">
              <h2 id="try-h" style={S.panelH}>써보기 전에</h2>
              <dl style={S.tryList}>
                {tryShown.map(([k, v]) => (
                  <div key={k} style={S.tryRow}><dt style={S.tryK}>{k}</dt><dd style={S.tryV}>{v}</dd></div>
                ))}
              </dl>
              <p style={S.tryNote}>메이커가 직접 적은 내용이에요. 바이브스테이지가 확인한 정보는 아니에요.</p>
            </section>
          )}
          {isOwner && !tryShown.length && (
            <div style={S.tryPanel}>
              <h2 style={S.panelH}>써보기 전에</h2>
              <p style={{ ...S.stackLine, margin: "0 0 12px" }}>무엇을 넣으면 무엇이 나오는지, 입력한 내용이 저장되는지 적어 두면 방문자가 안심하고 눌러 봐요. 이 안내는 나에게만 보여요.</p>
              <button className="chip" style={S.catChip} onClick={onEdit}>써보기 전에 채우기</button>
            </div>
          )}

          {isMobile && howPanel}

          {making.length > 0 && (
            <section style={S.makingWrap} aria-labelledby="making-h">
              <h2 id="making-h" style={S.makingH}>제작기</h2>
              {making.map(([k, q]) => (
                <div key={k}>
                  <p style={S.qText}>{q}</p>
                  <p style={S.aText}>{p.making[k]}</p>
                </div>
              ))}
            </section>
          )}

          {p.ask && (
            <div style={S.askBox}>
              <small style={S.askLabel}>메이커가 묻습니다</small>
              <p style={S.askText}>{p.ask}</p>
            </div>
          )}

          <h2 style={S.secTitle}>후기 {p.comments}</h2>
          <div style={S.kindRow} role="group" aria-label="후기 종류">
            {CMT_KINDS.map(([k, label]) => (
              <button key={k} className="chip" aria-pressed={kind === k} onClick={() => setKind(kind === k ? null : k)}
                style={{ ...S.kindChip, ...(kind === k ? S.catChipActive : {}) }}>{label}</button>
            ))}
          </div>
          <div style={S.cmtInputRow}>
            <input ref={cmtRef} style={{ ...S.in, flex: 1 }} value={draft} aria-label="후기 입력"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && submit()}
              placeholder={canWrite ? (kind === "bug" ? "어떤 환경에서 무엇이 안 됐나요?" : kind === "idea" ? "이런 게 있으면 좋겠어요" : "써본 느낌을 남겨주세요") : "후기를 쓰려면 로그인하세요"} />
            <button onClick={submit} disabled={!draft.trim()} style={{ ...S.cta, opacity: draft.trim() ? 1 : 0.45 }} className="cta">등록</button>
          </div>
          {comments.map((c) => (
            <div key={c.id} style={S.comment}>
              <div style={S.cmtWho}>
                <b style={{ color: C.ink }}>@{c.who}</b>
                {c.kind && <span style={{ ...S.kindTag, ...(KIND_TONE[c.kind] || {}) }}>{KIND_LABEL[c.kind]}</span>}
                {c.at && <span style={S.cmtTime}>{timeAgo(c.at)}</span>}
              </div>
              {c.text}
            </div>
          ))}
          {comments.length === 0 && <p style={S.empty}>아직 후기가 없어요. 써보고 첫 후기를 남겨주세요.</p>}

          {isMobile && takePanel}
        </div>

        <aside style={asideStyle} className="rise-2">
          {/* 모바일에선 데모·소스 버튼이 하단 고정 바로 내려간다 (엄지 닿는 곳) */}
          {!isMobile && demoLink(S.demoBtn, true)}
          {!isMobile && (p.github ? ghLink(S.ghBtn) : (
            <div style={S.noGh}>메이커가 아직 코드를 공개하지 않았어요.</div>
          ))}
          {!isMobile && <div style={{ marginTop: 20 }}>{howPanel}</div>}
          {!isMobile && takePanel}
          <div style={{ ...S.clickRow, ...(isMobile ? { marginTop: 0, paddingTop: 0, borderTop: "none" } : {}) }}>
            <span style={S.clickStat}><Play size={12} /> 데모 체험 <b>{(p.demo_clicks || 0).toLocaleString("ko-KR")}</b>회</span>
            <span style={S.clickStat}><GithubLogo size={12} /> 소스 방문 <b>{(p.github_clicks || 0).toLocaleString("ko-KR")}</b>회</span>
          </div>
          {isMobile && !p.github && <div style={S.noGh}>메이커가 아직 코드를 공개하지 않았어요.</div>}
          {/* README 배지는 작품 주인의 도구 — 방문자에겐 소음이라 주인에게만 보인다 */}
          {isOwner && (
            <div style={S.gateBox}>
              <div style={S.gateLabel}>GitHub README에 배지 달기</div>
              <div style={S.badgeBox}>
                <img src="/badge.svg" alt="VibeStage에 전시 중" style={{ height: 24, display: "block" }} />
                <p style={S.badgeHint}>내 저장소 README에 붙이면 방문자가 이 무대로 들어와요.</p>
                <button className="chip" style={S.badgeCopy}
                  onClick={() => copyText(
                    `[![VibeStage에 전시 중](${window.location.origin}/badge.svg)](${window.location.origin}/p/${p.id})`,
                    setCopied, "badge")}>
                  {copied === "badge" ? "복사됨. README에 붙여넣으세요" : "마크다운 복사"}
                </button>
              </div>
            </div>
          )}
          <div style={S.gateBox}>
            <div style={S.gateLabel}>이용 안내</div>
            <div style={S.noComm}>
              구경, 데모 체험, 코드 활용까지 전부 <b>무료</b>입니다.
              <b> 상업적 이용</b>은 메이커 @{p.builder} 에게 수익이 정산되는 방식으로 준비 중이에요.
            </div>
            {!isOwner && (reporting
              ? <ReportForm key={p.id} onReport={onReport} onClose={onCloseReport} />
              : <button className="link" style={S.reportLink} onClick={onStartReport}><Flag size={14} aria-hidden="true" /> 이 작품 신고하기</button>)}
          </div>
        </aside>
      </div>
      {stories && (
        <section style={S.relWrap} aria-labelledby="story-h">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <h2 id="story-h" style={{ ...S.relH, margin: 0 }}>이 작품 이야기{stories.length ? ` ${stories.length}` : ""}</h2>
            <button className="chip" style={S.ghostBtn} onClick={onWriteAbout}>이 작품에 대해 글쓰기</button>
          </div>
          {stories.length === 0
            ? <p style={{ ...S.note, fontSize: 13.5 }}>만든 과정, 써 본 후기, 응용한 방법을 긴 글로 남겨 보세요.</p>
            : stories.slice(0, 5).map((x) => <PostRow key={x.id} post={x} onOpen={onOpenPost} />)}
        </section>
      )}
      <section style={S.relWrap} aria-labelledby="rel-h">
        <h2 id="rel-h" style={S.relH}>{related.length ? "이어서 볼 작품" : "다음 무대는 당신 차례"}</h2>
        <div style={S.relGrid}>
          {related.map((r) => (
            <a key={r.id} href={`/?p=${r.id}`} style={S.relCard} className="card"
              onClick={(e) => { e.preventDefault(); onOpen(r); }}>
              <span style={{ ...S.relSwatch, background: coverGrad(r.hue) }} aria-hidden="true">
                {r.thumb && <img src={r.thumb} alt="" loading="lazy" style={S.relImg} />}
              </span>
              <span style={{ minWidth: 0 }}>
                <b style={S.relTitle}>{r.title}</b>
                <span style={S.relDesc}>{howLine(r) || r.story}</span>
              </span>
            </a>
          ))}
          <button style={S.relInvite} className="card" onClick={onShare}>
            <b style={S.relTitle}>나도 하나 올려볼까?</b>
            <span style={S.relDesc}>주말에 만든 작은 도구도 충분해요. 필수는 6칸이에요.</span>
          </button>
        </div>
      </section>
      {isMobile && (
        <div style={S.bottomBar}>
          {demoLink(S.bottomCta)}
          {p.github && ghLink(S.bottomGh, true)}
        </div>
      )}
    </div>
  );
}

// 작품 자랑하기 + 정보 보완하기(수정) 겸용 폼. initial 이 있으면 수정 모드.
function Share({ onSubmit, builder, cats, initial, onCancel, schemaReady, activeChallenge }) {
  const editing = !!initial;
  const [f, setF] = useState(() => ({
    title: initial?.title || "", story: initial?.story || "", demo: initial?.demo || "",
    cat: initial && cats.includes(initial.cat) ? initial.cat : "",
    form: initial?.form || "",
    ai_tools: arr(initial?.ai_tools), experience: initial?.experience || "",
    build_time: initial?.build_time || "", stage: initial?.stage || "", prompt: initial?.prompt || "",
    making: { why: "", stuck: "", learned: "", next: "", ...(initial?.making || {}) },
    ask: initial?.ask || "", no_signup: !!initial?.no_signup,
    try_info: { result: "", input: "", limits: "", storage: "", ai: "", ...(initial?.try_info || {}) },
    github: initial?.github || "", env: arr(initial?.env_vars).join(", "),
    sns: arr(initial?.sns).length ? arr(initial.sns) : [""], stacks: arr(initial?.stacks), thumb: initial?.thumb || "",
    join: initial ? !!activeChallenge && initial.challenge_id === activeChallenge.id : false,
  }));
  const [customTool, setCustomTool] = useState("");
  const [thumbBusy, setThumbBusy] = useState(false);
  const [thumbErr, setThumbErr] = useState("");
  const [busy, setBusy] = useState(false);

  // 썸네일 선택 즉시 업로드 (2MB 이하 이미지)
  const onThumbFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setThumbErr("");
    if (file.size > 2 * 1024 * 1024) { setThumbErr("2MB 이하 이미지만 올릴 수 있어요."); return; }
    if (!/^image\//.test(file.type)) { setThumbErr("이미지 파일만 올릴 수 있어요."); return; }
    setThumbBusy(true);
    try {
      const url = await db.uploadThumb(file, builder || "u");
      setF((s) => ({ ...s, thumb: url }));
    } catch (err) {
      setThumbErr(String(err?.message || "업로드 실패: schema_growth.sql(쿼리06) 실행 여부를 확인하세요"));
    }
    setThumbBusy(false);
  };
  // 작성 중 새로고침·창 닫기 시 입력 유실 경고 (새 등록에서 내용이 하나라도 있으면, 수정은 항상)
  const dirty = editing || !!(f.title || f.story || f.demo || f.github || f.thumb || f.ai_tools.length || Object.values(f.making).some(Boolean) || Object.values(f.try_info).some(Boolean));
  useEffect(() => {
    if (!dirty) return;
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const pick = (k, v) => setF((s) => ({ ...s, [k]: s[k] === v ? "" : v })); // 한 번 더 누르면 해제
  const toggleIn = (k, v) => setF((s) => ({ ...s, [k]: s[k].includes(v) ? s[k].filter((x) => x !== v) : [...s[k], v] }));
  const setTry = (k, v) => setF((s) => ({ ...s, try_info: { ...s.try_info, [k]: v } }));
  const setMaking = (k, v) => setF((s) => ({ ...s, making: { ...s.making, [k]: v } }));
  const addCustomTool = () => {
    const t = customTool.trim().slice(0, 30);
    if (t && !f.ai_tools.includes(t)) set("ai_tools", [...f.ai_tools, t]);
    setCustomTool("");
  };
  const setSns = (i, v) => setF((s) => ({ ...s, sns: s.sns.map((x, idx) => idx === i ? v : x) }));
  const addSns = () => setF((s) => ({ ...s, sns: [...s.sns, ""] }));
  const removeSns = (i) => setF((s) => ({ ...s, sns: s.sns.filter((_, idx) => idx !== i) }));

  const demoOk = /^https?:\/\/.+\..+/.test(f.demo.trim());
  // 환경변수는 이름만. 값처럼 생긴 것(=, 소문자, 하이픈 등)이 섞이면 저장을 막는다.
  const envList = f.env.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
  const envBad = envList.filter((x) => !ENV_NAME.test(x));
  const reqs = [!!f.title.trim(), !!f.story.trim(), demoOk, !!f.cat, !!f.form, f.ai_tools.length > 0];
  const reqDone = reqs.filter(Boolean).length;
  const valid = reqDone === reqs.length && envBad.length === 0;
  const allTools = [...AI_TOOLS, ...f.ai_tools.filter((t) => !AI_TOOLS.includes(t))];

  const submit = async () => {
    if (!valid || busy) return;
    const making = Object.fromEntries(Object.entries(f.making).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
    const try_info = Object.fromEntries(Object.entries(f.try_info).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
    const payload = {
      title: f.title.trim(), story: f.story.trim(), demo: f.demo.trim(), cat: f.cat, form: f.form,
      github: f.github.trim(), sns: f.sns.map((s) => s.trim()).filter(Boolean), stacks: f.stacks,
      ai_tools: f.ai_tools, experience: f.experience || null, build_time: f.build_time || null, stage: f.stage || null,
      prompt: f.prompt.trim() || null, making, ask: f.ask.trim() || null, no_signup: f.no_signup, try_info,
      env_vars: f.github.trim() ? envList : [],
      ...(f.thumb || editing ? { thumb: f.thumb || null } : {}), // 쿼리06 실행 전에도 등록이 깨지지 않게
      ...(editing ? {} : { builder: builder || "me" }),
      // 진행 중인 챌린지가 있을 때만 이 열을 보낸다 (쿼리08 전에는 챌린지가 없으니 자연히 빠짐)
      ...(activeChallenge ? {
        challenge_id: f.join ? activeChallenge.id
          : (initial?.challenge_id && initial.challenge_id !== activeChallenge.id ? initial.challenge_id : null),
      } : {}),
    };
    setBusy(true);
    await onSubmit(payload);
    setBusy(false);
  };

  const chipGroup = (k, options, label) => (
    <div style={S.tagRow} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o} type="button" onClick={() => pick(k, o)} className="chip" aria-pressed={f[k] === o}
          style={{ ...S.formChip, ...(f[k] === o ? S.catChipActive : {}) }}>{o}</button>
      ))}
    </div>
  );

  const tryChips = (k, options, label) => (
    <div style={S.tagRow} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o} type="button" onClick={() => setTry(k, f.try_info[k] === o ? "" : o)} className="chip" aria-pressed={f.try_info[k] === o}
          style={{ ...S.formChip, ...(f.try_info[k] === o ? S.catChipActive : {}) }}>{o}</button>
      ))}
    </div>
  );

  return (
    <div style={S.formWrap} className="rise">
      <h1 style={S.formH1} className="rise-1">{editing ? "작품 정보 보완하기" : "작품 자랑하기"}</h1>
      <p style={S.formSub} className="rise-2">
        {editing
          ? "만든 방법과 제작기를 채우면 구경하는 사람이 훨씬 오래 머물고 후기도 더 많이 남겨요."
          : <>공유는 무료입니다. 필수는 6칸이고 나머지는 원하는 만큼만 적으면 돼요. (게시자: @{builder})</>}
      </p>
      {!schemaReady && (
        <p style={S.schemaNote}>지금은 DB 업데이트(쿼리07) 전이라 제목, 소개, 링크, 용도만 저장되고 만든 방법과 제작기는 저장되지 않아요.</p>
      )}

      <div className="rise-3">
        {activeChallenge && (
          <label style={{ ...S.chalJoin, ...(f.join ? S.chalJoinOn : {}) }}>
            <input type="checkbox" checked={f.join} onChange={(e) => set("join", e.target.checked)} style={S.checkbox} />
            <span>
              <b style={{ display: "block", fontSize: 14.5 }}>{activeChallenge.label} 참가작으로 올리기</b>
              <span style={{ fontSize: 13, color: C.sub }}>주제: {activeChallenge.title} · {dday(activeChallenge.ends_at)}</span>
            </span>
          </label>
        )}
        <section style={S.formSec}>
          <h2 style={S.formSecH}>작품 <small style={S.formSecSmall}>필수</small></h2>
          <Field label="제목"><input style={S.in} value={f.title} maxLength={60} onChange={(e) => set("title", e.target.value)} placeholder="예: 영단어 받아쓰기 게임" /></Field>
          <Field label="한 줄 소개" hint="카드에 그대로 나가요">
            <input style={S.in} value={f.story} maxLength={editing ? undefined : 80} onChange={(e) => set("story", e.target.value)} placeholder="누구의 어떤 불편을 덜어주나요?" />
          </Field>
          <Field label="라이브 데모 주소">
            <input style={{ ...S.in, borderColor: f.demo && !demoOk ? C.danger : undefined }} type="url" inputMode="url" spellCheck={false} value={f.demo}
              aria-invalid={f.demo && !demoOk ? true : undefined} aria-describedby={f.demo && !demoOk ? "demo-err" : undefined}
              onChange={(e) => set("demo", e.target.value)} placeholder="https://…" />
            {f.demo && !demoOk && <span id="demo-err" style={S.errText}>https:// 로 시작하는 주소를 넣어주세요.</span>}
          </Field>
          <Field label="용도" as="div">{chipGroup("cat", cats, "용도")}</Field>
          <Field label="형태" as="div">{chipGroup("form", FORMS, "형태")}</Field>
          <Field label="썸네일 (선택)" hint="1200×630 권장, 2MB 이하. 카톡 공유 미리보기에도 쓰여요">
            <input type="file" accept="image/*" onChange={onThumbFile} style={S.in} disabled={thumbBusy} />
            {thumbBusy && <span style={S.note}>업로드 중…</span>}
            {thumbErr && <span style={S.errText}>{thumbErr}</span>}
            {f.thumb && (
              <div style={S.thumbPreviewWrap}>
                <img src={f.thumb} alt="썸네일 미리보기" style={S.thumbPreview} />
                <button type="button" className="chip" style={S.delCancel} onClick={() => set("thumb", "")}>제거</button>
              </div>
            )}
          </Field>
        </section>

        <section style={S.formSec}>
          <h2 style={S.formSecH}>써보기 전에 <small style={S.formSecSmall}>선택, 아는 것만</small></h2>
          <p style={S.formHint}>방문자가 데모를 누르기 전에 확인하는 내용이에요. 실제와 다르면 안 되니 확실한 것만 적어주세요.</p>
          <Field label="받게 되는 결과"><input style={S.in} value={f.try_info.result} maxLength={300} onChange={(e) => setTry("result", e.target.value)} placeholder="예: 이번 달 지출을 항목별로 정리한 표" /></Field>
          <Field label="넣어야 하는 것"><input style={S.in} value={f.try_info.input} maxLength={300} onChange={(e) => setTry("input", e.target.value)} placeholder="예: 영수증 사진 1장, 10MB 이하" /></Field>
          <Field label="안 되는 것"><input style={S.in} value={f.try_info.limits} maxLength={300} onChange={(e) => setTry("limits", e.target.value)} placeholder="예: 손글씨 영수증은 잘 못 읽어요" /></Field>
          <Field label="입력한 내용을 저장하나요?" as="div">{tryChips("storage", TRY_STORAGE, "입력한 내용 저장")}</Field>
          <Field label="입력한 내용을 AI 서비스로 보내나요?" hint="ChatGPT, Claude API 등" as="div">{tryChips("ai", TRY_AI, "AI 서비스로 전송")}</Field>
          <label style={S.checkRow}>
            <input type="checkbox" checked={f.no_signup} onChange={(e) => set("no_signup", e.target.checked)} style={S.checkbox} />
            가입 없이 바로 써볼 수 있어요
          </label>
        </section>

        <section style={S.formSec}>
          <h2 style={S.formSecH}>만든 방법 <small style={S.formSecSmall}>AI만 필수</small></h2>
          <p style={S.formHint}>구경하는 사람이 제일 궁금해하는 부분이에요.</p>
          <Field label="만든 AI" hint="여러 개 고를 수 있어요" as="div">
            <div style={S.tagRow} role="group" aria-label="만든 AI">
              {allTools.map((t) => (
                <button key={t} type="button" onClick={() => toggleIn("ai_tools", t)} className="chip" aria-pressed={f.ai_tools.includes(t)}
                  style={{ ...S.formChip, ...(f.ai_tools.includes(t) ? S.catChipActive : {}) }}>{t}</button>
              ))}
            </div>
            <div style={{ ...S.snsRow, marginTop: 8 }}>
              <input style={{ ...S.in, flex: 1 }} value={customTool} maxLength={30} aria-label="목록에 없는 AI 도구 이름"
                onChange={(e) => setCustomTool(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); addCustomTool(); } }}
                placeholder="목록에 없으면 직접 입력 (예: Windsurf)" />
              <button type="button" onClick={addCustomTool} disabled={!customTool.trim()} style={S.snsAdd} className="chip">추가</button>
            </div>
          </Field>
          <Field label="코딩 경험" as="div">{chipGroup("experience", EXPERIENCES, "코딩 경험")}</Field>
          <Field label="걸린 시간" as="div">{chipGroup("build_time", BUILD_TIMES, "걸린 시간")}</Field>
          <Field label="단계" as="div">{chipGroup("stage", STAGES, "단계")}</Field>
          <details style={S.fold} open={!!f.prompt}>
            <summary style={S.foldSum}>가장 효과 있었던 프롬프트 (선택)</summary>
            <textarea style={{ ...S.in, minHeight: 84, marginTop: 10 }} value={f.prompt} maxLength={2000} aria-label="가장 효과 있었던 프롬프트"
              onChange={(e) => set("prompt", e.target.value)} placeholder="그대로 복사해서 써볼 수 있게 적어주세요. 개인정보나 키는 빼고요." />
          </details>
        </section>

        <section style={S.formSec}>
          <h2 style={S.formSecH}>제작기 <small style={S.formSecSmall}>선택, 원하는 질문만</small></h2>
          <p style={S.formHint}>하나도 안 써도 올릴 수 있어요. 한 줄이라도 쓰면 후기가 훨씬 많이 달려요.</p>
          {MAKING_QS.map(([k, q]) => (
            <details key={k} style={S.fold} open={!!f.making[k]}>
              <summary style={S.foldSum}>{q}</summary>
              <textarea style={{ ...S.in, minHeight: 84, marginTop: 10 }} value={f.making[k]} maxLength={1500} aria-label={q}
                onChange={(e) => setMaking(k, e.target.value)} />
            </details>
          ))}
        </section>

        <section style={S.formSec}>
          <h2 style={S.formSecH}>피드백과 공개 <small style={S.formSecSmall}>선택</small></h2>
          <Field label="써본 분께 묻고 싶은 것 하나" hint={'적으면 "피드백 환영"이 붙어요'}>
            <input style={S.in} value={f.ask} maxLength={200} onChange={(e) => set("ask", e.target.value)} placeholder="예: 아이가 혼자 쓰기에 글씨 크기가 괜찮나요?" />
          </Field>
          <Field label="GitHub 주소" hint={'적으면 "코드 공개"가 붙고 가져가기 안내가 생겨요'}>
            <input style={S.in} type="url" inputMode="url" spellCheck={false} value={f.github} onChange={(e) => set("github", e.target.value)} placeholder="https://github.com/username/repo" />
          </Field>
          {f.github.trim() && (
            <Field label="필요한 환경변수 이름" hint="쉼표로 구분">
              <input style={{ ...S.in, borderColor: envBad.length ? C.danger : undefined }} value={f.env} spellCheck={false} autoCapitalize="characters"
                aria-invalid={envBad.length ? true : undefined}
                onChange={(e) => set("env", e.target.value)} placeholder="예: OPENAI_API_KEY, SUPABASE_URL" />
              {envBad.length
                ? <span style={S.errText}>이름만 적어주세요(대문자, 숫자, _). 확인이 필요한 항목: {envBad.slice(0, 3).join(", ")}</span>
                : <span style={S.warnText}>키 값은 절대 적지 마세요. 이름만 공개됩니다.</span>}
            </Field>
          )}
          <details style={S.fold} open={f.sns.some(Boolean) || f.stacks.length > 0}>
            <summary style={S.foldSum}>SNS, 기술 스택 더 적기</summary>
            <div style={{ marginTop: 12 }}>
              <Field label="SNS" as="div">
                {f.sns.map((url, i) => (
                  <div key={i} style={S.snsRow}>
                    <input style={{ ...S.in, flex: 1 }} type="url" inputMode="url" spellCheck={false} value={url} aria-label={`SNS 주소 ${i + 1}`} onChange={(e) => setSns(i, e.target.value)} placeholder="https://x.com/… 인스타, 유튜브 등" />
                    {f.sns.length > 1 && (
                      <button type="button" onClick={() => removeSns(i)} style={S.snsDel} className="chip" aria-label="삭제"><X size={13} /></button>
                    )}
                  </div>
                ))}
                <button type="button" onClick={addSns} style={S.snsAdd} className="chip">+ SNS 추가</button>
              </Field>
              <Field label="기술 스택" as="div">
                <div style={S.tagRow}>{STACKS.map((s) => (
                  <button key={s} type="button" onClick={() => toggleIn("stacks", s)} className="chip" aria-pressed={f.stacks.includes(s)} style={{ ...S.formChip, ...(f.stacks.includes(s) ? S.catChipActive : {}) }}>{s}</button>
                ))}</div>
              </Field>
            </div>
          </details>
        </section>

        <div style={S.submitBar}>
          <div style={S.progRow}>
            <span style={S.progTrack}><span style={{ ...S.progFill, width: `${(reqDone / reqs.length) * 100}%` }} /></span>
            <span>필수 {reqDone}/{reqs.length}</span>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {editing && <button type="button" onClick={onCancel} style={{ ...S.delCancel, padding: "12px 16px", fontSize: 15 }} className="chip">취소</button>}
            <button disabled={!valid || thumbBusy || busy} onClick={submit}
              style={{ ...S.cta, flex: 1, padding: "12px 16px", fontSize: 15, ...((valid && !thumbBusy && !busy) ? {} : S.ctaOff) }} className="cta">
              {busy ? "저장 중…" : editing ? "저장하기" : "무대에 올리기"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, hint, children, as }) {
  const Tag = as || "label";
  return (
    <Tag style={S.field}>
      <span style={S.fieldLabel}>{label}{hint && <em style={S.fieldHint}>{hint}</em>}</span>
      {children}
    </Tag>
  );
}

// ── API 키: Claude Code 같은 도구가 내 계정으로 작품과 글을 올리게 한다 ──────────
const API_DOCS = "https://vibestage-rho.vercel.app/api-docs.md";
const API_ASK = `${API_DOCS} 문서를 읽고, 방금 만든 작품을 바이브스테이지에 올려줘. API 키는 환경변수 VIBESTAGE_API_KEY에 있어.`;

const MCP_ASK = "방금 만든 작품을 바이브스테이지에 올려줘.";
const mcpCommand = (key) => `claude mcp add --scope user --transport http vibestage https://vibestage-rho.vercel.app/api/mcp --header "Authorization: Bearer ${key}"`;

function ApiKeys({ flash }) {
  const [keys, setKeys] = useState(undefined); // undefined 불러오는 중, null 준비 안 됨(쿼리12 전)
  const [name, setName] = useState("Claude Code");
  const [fresh, setFresh] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  const [confirmId, setConfirmId] = useState(null);
  const reload = () => db.listApiKeys().then(setKeys);
  useEffect(() => { reload(); }, []);
  if (keys === undefined || keys === null) return null;
  const live = keys.filter((k) => !k.revoked_at);
  const create = async () => {
    if (busy) return;
    setBusy(true);
    try { setFresh(await db.createApiKey(name.trim() || "Claude Code")); await reload(); }
    catch (e) { flash((e && e.message) || "키를 만들지 못했습니다.", "error"); }
    setBusy(false);
  };
  const revoke = async (id) => {
    try { await db.revokeApiKey(id); setConfirmId(null); await reload(); flash("키를 끊었습니다. 이 키로는 더 이상 올릴 수 없어요."); }
    catch { flash("키를 끊지 못했습니다. 다시 시도해 주세요.", "error"); }
  };
  const when = (iso) => (iso ? timeAgo(iso) : "아직 안 씀");
  return (
    <section style={{ ...S.formWrap, paddingTop: 0 }} aria-labelledby="api-h">
      <div style={S.formSec}>
        <h2 id="api-h" style={S.formSecH}>Claude에서 바로 올리기</h2>
        <p style={{ ...S.note, fontSize: 14, margin: "0 0 14px", lineHeight: 1.65 }}>
          API 키를 만들어 Claude Code에 연결하면, 만든 작품을 대화 한 번으로 올리고 고칠 수 있어요.
          키는 비밀번호처럼 다뤄 주세요. 키가 있으면 누구나 내 이름으로 글을 올릴 수 있습니다.
        </p>

        {fresh ? (
          <div style={S.keyFresh} role="status">
            <b style={{ fontSize: 14, color: C.ink }}>새 키가 만들어졌어요. 이 화면을 벗어나면 다시 볼 수 없습니다.</b>
            <div style={{ ...S.cmdRow, marginTop: 10 }}>
              <code style={S.cmdText}>{fresh}</code>
              <button style={S.cmdCopy} onClick={() => copyText(fresh, setCopied, "key")}>{copied === "key" ? "복사됨" : "키 복사"}</button>
            </div>
            <ol style={S.keySteps}>
              <li>터미널에 이 명령을 붙여 넣어 Claude Code와 연결합니다. Windows와 Mac이 같아요.
                <div style={{ ...S.cmdRow, marginTop: 6 }}>
                  <code style={S.cmdText}>{mcpCommand(fresh)}</code>
                  <button style={S.cmdCopy} onClick={() => copyText(mcpCommand(fresh), setCopied, "mcp")}>{copied === "mcp" ? "복사됨" : "명령 복사"}</button>
                </div>
              </li>
              <li>Claude Code를 새로 열고 이렇게 말하세요.
                <div style={{ ...S.cmdRow, marginTop: 6 }}>
                  <code style={S.cmdText}>{MCP_ASK}</code>
                  <button style={S.cmdCopy} onClick={() => copyText(MCP_ASK, setCopied, "say")}>{copied === "say" ? "복사됨" : "복사"}</button>
                </div>
              </li>
            </ol>
            <details style={{ marginTop: 14, fontSize: 13.5, color: C.sub, lineHeight: 1.6 }}>
              <summary style={{ cursor: "pointer", padding: "6px 0" }}>claude 명령이 없거나 다른 AI 도구를 쓴다면</summary>
              <p style={{ margin: "4px 0 6px" }}>키를 환경변수로 저장한 뒤, 도구를 새로 열고 아래 문장을 말하세요.</p>
              <div style={S.cmdRow}>
                <code style={S.cmdText}>setx VIBESTAGE_API_KEY "{fresh}"</code>
                <button style={S.cmdCopy} onClick={() => copyText(`setx VIBESTAGE_API_KEY "${fresh}"`, setCopied, "win")}>{copied === "win" ? "복사됨" : "Windows"}</button>
                <button style={S.cmdCopy} onClick={() => copyText(`echo 'export VIBESTAGE_API_KEY="${fresh}"' >> ~/.zshrc`, setCopied, "mac")}>{copied === "mac" ? "복사됨" : "Mac"}</button>
              </div>
              <div style={{ ...S.cmdRow, marginTop: 6 }}>
                <code style={S.cmdText}>{API_ASK}</code>
                <button style={S.cmdCopy} onClick={() => copyText(API_ASK, setCopied, "ask")}>{copied === "ask" ? "복사됨" : "복사"}</button>
              </div>
            </details>
            <button className="chip" style={{ ...S.ghostBtn, marginTop: 12 }} onClick={() => { setFresh(""); setCopied(""); }}>저장했어요, 닫기</button>
          </div>
        ) : live.length < 5 ? (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input style={{ ...S.in, flex: "1 1 200px", width: "auto" }} value={name} maxLength={40}
              onChange={(e) => setName(e.target.value)} aria-label="키 이름" placeholder="키 이름, 예: 회사 노트북 Claude Code" />
            <button className="cta" style={{ ...S.cta, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={create}>{busy ? "만드는 중" : "API 키 만들기"}</button>
          </div>
        ) : (
          <p style={{ ...S.note, fontSize: 13.5 }}>키는 5개까지 만들 수 있어요. 안 쓰는 키를 끊으면 새로 만들 수 있습니다.</p>
        )}

        {keys.length > 0 && (
          <ul style={S.keyList} aria-label="내 API 키">
            {keys.map((k) => (
              <li key={k.id} style={{ ...S.keyRow, opacity: k.revoked_at ? 0.55 : 1 }}>
                <span style={{ minWidth: 0 }}>
                  <b style={{ fontSize: 14, color: C.ink }}>{k.name}</b>
                  <span style={S.keyMeta}><code style={S.code}>{k.prefix}…</code> 만든 날 {ymd(k.created_at)} · 마지막 사용 {when(k.last_used_at)}</span>
                </span>
                {k.revoked_at ? <span style={S.keyMeta}>끊김</span>
                  : confirmId === k.id ? (
                    <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <button className="cta" style={{ ...S.cta, background: C.danger, borderColor: C.danger, padding: "7px 12px", fontSize: 13 }} onClick={() => revoke(k.id)}>끊기</button>
                      <button className="chip" style={S.delCancel} onClick={() => setConfirmId(null)}>취소</button>
                    </span>
                  ) : <button className="chip" style={S.delCancel} onClick={() => setConfirmId(k.id)}>끊기</button>}
              </li>
            ))}
          </ul>
        )}
        <p style={{ ...S.takeNote, marginTop: 12 }}>
          개발자용 설명서: <a href={API_DOCS} target="_blank" rel="noopener noreferrer" style={S.postLink}>api-docs.md</a>.
          작품 하루 10개, 글 하루 10편까지 올릴 수 있어요.
        </p>
      </div>
    </section>
  );
}

function Mine({ items, username, onShare, onEdit, onOpen, loggedIn, onLogin, onDelete }) {
  const [confirmId, setConfirmId] = useState(null);
  const mine = items.filter((p) => p.builder === username);
  return (
    <div style={S.formWrap} className="rise">
      <h1 style={S.formH1} className="rise-1">내 작품</h1>
      <p style={S.formSub} className="rise-2">
        다른 회원들이 내 작품을 얼마나 써봤는지 확인하세요. 만든 방법과 제작기를 채우면 후기가 더 많이 달려요.
      </p>
      {!loggedIn ? (
        <div style={S.empty}>
          로그인하면 내가 올린 작품과 후기, 데모 체험 수를 여기서 볼 수 있어요.
          <div style={{ marginTop: 14 }}>
            <button className="chip" style={S.catChip} onClick={onLogin}>로그인하기</button>
          </div>
        </div>
      ) : mine.length === 0 ? (
        <div style={S.empty}>
          아직 무대에 올린 작품이 없습니다.
          <div style={{ marginTop: 14 }}>
            <button className="chip" style={S.catChip} onClick={onShare}>+ 작품 자랑하기</button>
          </div>
        </div>
      )
        : mine.map((p) => (
          <div key={p.id} style={S.msgCard}>
            <div style={S.msgHead}>
              <button className="link" style={S.mineTitle} onClick={() => onOpen(p)}>{p.title}</button>
              {p.github
                ? <span style={S.statusChip}>코드 공개</span>
                : <span style={S.statusChipPend}>데모만 공개</span>}
            </div>
            {!arr(p.ai_tools).length && (
              <p style={S.mineHint}>아직 만든 방법이 비어 있어요. 어떤 AI로 만들었는지만 적어도 카드에 표시됩니다.</p>
            )}
            <div style={S.mineStats}>
              <span style={S.mineStat}><Play size={12} /> 데모 체험 <b>{(p.demo_clicks || 0).toLocaleString("ko-KR")}</b>회</span>
              <span style={S.mineStat}><GithubLogo size={12} /> 소스 방문 <b>{(p.github_clicks || 0).toLocaleString("ko-KR")}</b>회</span>
              <span style={S.mineStat}><GitFork size={12} /> 가져감 <b>{(p.clone_clicks || 0).toLocaleString("ko-KR")}</b>회</span>
              <span style={S.mineStat}><Heart size={12} /> 공감 <b>{p.likes}</b></span>
              <span style={S.mineStat}><ChatCircle size={12} /> 후기 <b>{p.comments}</b></span>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
              <button className="chip" style={S.catChip} onClick={() => onEdit(p)}>
                <PencilSimple size={13} style={{ verticalAlign: "-2px" }} /> 정보 보완하기
              </button>
              {confirmId !== p.id && (
                <button className="chip" style={{ ...S.catChip, color: C.danger }} onClick={() => setConfirmId(p.id)}>작품 내리기</button>
              )}
            </div>
            {confirmId === p.id && (
              <div style={S.confirmBox} role="alertdialog" aria-label="작품 내리기 확인">
                <p style={{ margin: "0 0 10px", fontSize: 14, color: C.ink }}>
                  <b>{p.title}</b>을(를) 무대에서 내릴까요? 공감, 후기, 클릭 기록도 함께 지워지고 되돌릴 수 없어요.
                </p>
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="cta" style={{ ...S.cta, background: C.danger }} onClick={() => { onDelete(p.id); setConfirmId(null); }}>내리기</button>
                  <button className="chip" style={S.delCancel} onClick={() => setConfirmId(null)}>취소</button>
                </div>
              </div>
            )}
          </div>
        ))}
    </div>
  );
}

// 관리자: 카톡 채널, 스레드, 커뮤니티에 붙여넣을 주간 소식 문구를 데이터로 만든다
function buildDigest({ items, stages, challenges, origin, now = Date.now() }) {
  const week = 7 * 86400000;
  const d = new Date(now);
  const nth = Math.ceil(d.getDate() / 7);
  const lines = [`[바이브스테이지 이번 주 소식] ${d.getMonth() + 1}월 ${nth}주차`, ""];
  const link = (p) => `${origin}/p/${p.id}`;
  const pick = [...stages].sort((a, b) => b.week_no - a.week_no)[0];
  const pickP = pick && items.find((p) => p.id === pick.project_id);
  if (pick && pickP && now - new Date(pick.picked_at) < week) {
    lines.push(`■ 제${pick.week_no}회 이번 주의 무대`, `${pickP.title} (@${pickP.builder})`);
    if (pick.note) lines.push(`운영자 한마디: ${pick.note}`);
    lines.push(link(pickP), "");
  }
  const fresh = items.filter((p) => p.created_at && now - new Date(p.created_at) < week);
  if (fresh.length) {
    lines.push(`■ 새로 올라온 작품 ${fresh.length}개`);
    fresh.slice(0, 8).forEach((p, i) => {
      lines.push(`${i + 1}. ${p.title} (@${p.builder})`, `   ${p.story}`);
      const how = [arr(p.ai_tools).join(", "), p.build_time].filter(Boolean).join(", ");
      if (how) lines.push(`   만든 방법: ${how}`);
      lines.push(`   ${link(p)}`);
    });
    lines.push("");
  }
  const waiting = items.filter((p) => p.ask && !p.comments).slice(0, 3);
  if (waiting.length) {
    lines.push("■ 첫 후기를 기다리는 작품");
    waiting.forEach((p) => lines.push(`${p.title}: "${p.ask}"`, `   ${link(p)}`));
    lines.push("");
  }
  const live = challenges.find((c) => now >= new Date(c.starts_at) && now <= new Date(c.ends_at));
  if (live) {
    const n = items.filter((p) => p.challenge_id === live.id).length;
    lines.push(`■ ${live.label}: ${live.title}`, `${dday(live.ends_at)}, 지금까지 참가작 ${n}개`, `${origin}/?challenge=${live.slug}`, "");
  }
  if (lines.length <= 2) lines.push("이번 주는 조용했어요. 주말에 만든 작은 도구를 올려주세요.", "");
  lines.push("AI로 만든 작품, 어떻게 만들었는지까지 자랑해 주세요.", origin);
  return lines.join("\n");
}

function Digest({ items, stages, challenges }) {
  const [copied, setCopied] = useState("");
  const text = useMemo(() => buildDigest({ items, stages, challenges, origin: window.location.origin }), [items, stages, challenges]);
  return (
    <div style={{ marginBottom: 12 }}>
      <textarea readOnly value={text} style={{ ...S.in, minHeight: 220, fontSize: 13.5, lineHeight: 1.6 }} aria-label="이번 주 소식 문구" />
      <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
        <button className="cta" style={S.cta} onClick={() => copyText(text, setCopied, "digest")}>{copied === "digest" ? "복사됨" : "문구 복사"}</button>
        <span style={S.note}>지난 7일 데이터로 만든 초안이에요. 카톡 채널이나 커뮤니티에 붙여넣기 전에 다듬어 주세요.</span>
      </div>
    </div>
  );
}

// 관리자: 새 챌린지 만들기. 기본값은 이번 달 1일~말일, 말머리 "N월 챌린지"
function ChallengeForm({ onAdd }) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const first = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const last = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(lastDay)}`;
  const [c, setC] = useState({ title: "", theme: "", start: first, end: last });
  const label = `${Number(c.start.slice(5, 7))}월 챌린지`;
  const slug = c.start.slice(0, 7);
  const ok = c.title.trim() && c.start && c.end && c.end >= c.start;
  const submit = async () => {
    if (!ok) return;
    const done = await onAdd({
      slug, label, title: c.title.trim(), theme: c.theme.trim() || null,
      starts_at: new Date(`${c.start}T00:00:00+09:00`).toISOString(),
      ends_at: new Date(`${c.end}T23:59:59+09:00`).toISOString(),
    });
    if (done) setC((s) => ({ ...s, title: "", theme: "" }));
  };
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={S.catAddRow}>
        <input style={{ ...S.in, flex: 1 }} value={c.title} maxLength={60} onChange={(e) => setC({ ...c, title: e.target.value })}
          placeholder="주제 (예: 연말 정리 도우미 만들기)" aria-label="챌린지 주제" />
      </div>
      <div style={S.catAddRow}>
        <input style={{ ...S.in, flex: 1 }} value={c.theme} maxLength={500} onChange={(e) => setC({ ...c, theme: e.target.value })}
          placeholder="설명 (선택): 어떤 작품이면 좋을지 한두 문장" aria-label="챌린지 설명" />
      </div>
      <div style={{ ...S.catAddRow, flexWrap: "wrap" }}>
        <input type="date" style={{ ...S.in, flex: "1 1 140px" }} value={c.start} onChange={(e) => setC({ ...c, start: e.target.value })} aria-label="시작일" />
        <input type="date" style={{ ...S.in, flex: "1 1 140px" }} value={c.end} onChange={(e) => setC({ ...c, end: e.target.value })} aria-label="마감일" />
        <button className="cta" style={{ ...S.cta, ...(ok ? {} : S.ctaOff) }} disabled={!ok} onClick={submit}>만들기</button>
      </div>
      <p style={S.note}>말머리는 "{label}", 주소는 /?challenge={slug} 로 만들어집니다. 같은 달 챌린지는 하나만 만들 수 있어요.</p>
    </div>
  );
}

// ── 관리자 콘솔 ─────────────────────────────────────────────
// 더 이상 하드코딩 비밀번호가 없습니다. 권한은 서버의 profiles.role 로만 결정됩니다.
// 실제 삭제 보호는 반드시 Supabase RLS 정책으로 서버에서 한 번 더 막아야 합니다(문서 참고).
function Admin({ isAdmin, user, onGoLogin, items, allComments, onDeleteItem, onDeleteComment, stats, users, onDeleteUser, cats, onAddCat, onDeleteCat, onPickFeatured, challenges = [], onAddChallenge, onDeleteChallenge, stages = [], reports, onCloseReport, onOpenItem }) {
  const [confirmId, setConfirmId] = useState(null);
  const [newCat, setNewCat] = useState("");
  const [featSel, setFeatSel] = useState("");
  const [featNote, setFeatNote] = useState("");
  const currentFeat = [...items].filter((p) => p.featured_at)
    .sort((a, b) => new Date(b.featured_at) - new Date(a.featured_at))[0];

  // 1) 비로그인
  if (!user) {
    return (
      <div style={S.adminLoginWrap} className="rise">
        <div style={S.adminLockBig} className="lock-pop"><LockKey size={44} color={C.sub} /></div>
        <h1 style={S.formH1}>관리자 전용</h1>
        <p style={S.formSub}>이 페이지는 관리자 계정만 접근할 수 있습니다. 먼저 로그인해주세요.</p>
        <button onClick={onGoLogin} style={{ ...S.cta, width: "100%", marginTop: 8 }} className="cta">로그인하러 가기</button>
      </div>
    );
  }

  // 2) 로그인했지만 관리자 권한 없음
  if (!isAdmin) {
    return (
      <div style={S.adminLoginWrap} className="rise">
        <div style={S.adminLockBig} className="lock-pop"><Prohibit size={44} color={C.sub} /></div>
        <h1 style={S.formH1}>접근 권한 없음</h1>
        <p style={S.formSub}>
          이 계정에는 관리자 권한이 없습니다. 관리자 권한은 Supabase에서 해당 계정의
          <code style={S.code}> profiles.role </code>을 <code style={S.code}>'admin'</code>으로 설정해야 부여됩니다.
        </p>
      </div>
    );
  }

  // 3) 관리자 콘솔 (전체 댓글은 서버에서 통째로 받아온 allComments 사용)
  return (
    <div style={S.formWrap} className="rise">
      <div style={S.adminHead}>
        <h1 style={S.formH1}>관리자 콘솔</h1>
      </div>
      <p style={S.formSub}>서비스 현황을 보고, 부적절한 작품·댓글·사용자를 삭제할 수 있습니다. 삭제는 되돌릴 수 없습니다.</p>

      {/* ── 신고 ── */}
      <h2 style={S.secTitle}>확인할 신고{reports ? ` (${reports.length})` : ""}</h2>
      {reports === undefined ? <p style={S.empty}>신고를 불러오는 중…</p>
        : reports === null ? <p style={S.empty} role="alert">신고를 불러오지 못했습니다. 새로고침해 주세요.</p>
        : reports.length === 0 ? <p style={S.empty}>확인할 신고가 없습니다.</p>
        : reports.map((r) => (
          <div key={r.id} style={S.msgCard}>
            <b style={{ fontSize: 15 }}>{REPORT_LABEL[r.reason] || r.reason}</b>
            <div style={{ ...S.adminRowMeta, marginTop: 4 }}>
              {r.project_title} · @{r.project_builder || "알 수 없음"} · 신고한 사람 {r.reporter ? `@${r.reporter}` : "탈퇴한 회원"} · {timeAgo(r.created_at)}
            </div>
            {r.detail && <p style={S.reportDetail}>{r.detail}</p>}
            {!r.project_id && <p style={S.note}>이미 내려간 작품입니다.</p>}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
              {r.project_id && <button className="chip" style={S.ghostBtn} onClick={() => onOpenItem(r.project_id)}>작품 보기</button>}
              <button className="chip" style={S.ghostBtn} onClick={() => onCloseReport(r, false)}>{r.project_id ? "문제 없음" : "확인 끝"}</button>
              {r.project_id && confirmId !== `rep-${r.id}` && (
                <button className="chip" style={{ ...S.ghostBtn, color: C.danger }} onClick={() => setConfirmId(`rep-${r.id}`)}>작품 내리기</button>
              )}
            </div>
            {confirmId === `rep-${r.id}` && (
              <div style={S.confirmBox} role="alertdialog" aria-label="작품 내리기 확인">
                <p style={{ margin: "0 0 10px", fontSize: 13.5, color: C.ink }}>작품과 후기가 지워지고 되돌릴 수 없어요.</p>
                <div style={S.confirmRow}>
                  <button className="cta" style={S.delConfirm} onClick={() => { setConfirmId(null); onCloseReport(r, true); }}>작품 내리기</button>
                  <button className="chip" style={S.delCancel} onClick={() => setConfirmId(null)}>취소</button>
                </div>
              </div>
            )}
          </div>
        ))}

      {/* ── 통계 대시보드 ── */}
      <h2 style={S.secTitle}>통계</h2>
      {!stats ? <p style={S.empty}>통계를 불러오는 중…</p> : (
        <div style={S.statGrid}>
          <StatCard label="가입 인원" value={stats.mock ? "-" : stats.users} icon={<Users size={15} />} hint={stats.mock ? "미리보기 모드" : "전체 회원"} />
          <StatCard label="등록 제품" value={stats.projects} icon={<Package size={15} />} hint="공개된 작품" />
          <StatCard label="댓글" value={stats.comments} icon={<ChatCircle size={15} />} />
          <StatCard label="좋아요" value={stats.likes} icon={<Heart size={15} />} />
          <StatCard label="데모 체험" value={stats.demoClicks || 0} icon={<Play size={15} />} hint="누적 클릭" />
          <StatCard label="소스 방문" value={stats.githubClicks || 0} icon={<GithubLogo size={15} />} hint="GitHub 이동" />
        </div>
      )}

      {/* ── 이번 주의 무대 ── */}
      <h2 style={S.secTitle}>이번 주의 무대 (Weekly Pick)</h2>
      {currentFeat && (
        <p style={S.note}>현재 픽: <b>{currentFeat.title}</b>{currentFeat.featured_note ? ` · “${currentFeat.featured_note}”` : ""}</p>
      )}
      <div style={S.catAddRow}>
        <select style={{ ...S.in, flex: 1 }} value={featSel} onChange={(e) => setFeatSel(e.target.value)}>
          <option value="">작품 선택…</option>
          {items.map((p) => <option key={p.id} value={p.id}>{p.title} (@{p.builder})</option>)}
        </select>
      </div>
      <div style={S.catAddRow}>
        <input style={{ ...S.in, flex: 1 }} value={featNote} onChange={(e) => setFeatNote(e.target.value)}
          placeholder="선정 사유 코멘트 (홈 상단에 함께 표시돼요)" />
        <button className="cta" style={{ ...S.cta, opacity: featSel ? 1 : 0.45 }} disabled={!featSel}
          onClick={() => { onPickFeatured(Number(featSel), featNote.trim()); setFeatNote(""); setFeatSel(""); }}>
          지정
        </button>
      </div>
      <p style={S.note}>매주 월요일에 한 작품을 골라 지정하세요. 홈 최상단 히어로로 노출되고, 지정할 때마다 "제N회"로 무대 기록에 남습니다(쿼리08 필요).</p>

      {/* ── 이번 주 소식 ── */}
      <h2 style={S.secTitle}>이번 주 소식 만들기</h2>
      <Digest items={items} stages={stages} challenges={challenges} />

      {/* ── 월간 챌린지 ── */}
      <h2 style={S.secTitle}>월간 챌린지 ({challenges.length})</h2>
      <ChallengeForm onAdd={onAddChallenge} />
      {challenges.map((c) => (
        <div key={c.id} style={{ ...S.msgCard, display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
          <div style={{ minWidth: 0 }}>
            <b>{c.label}: {c.title}</b>
            <div style={S.note}>{ymd(c.starts_at)} ~ {ymd(c.ends_at)} · 참가작 {items.filter((p) => p.challenge_id === c.id).length}개 · /?challenge={c.slug}</div>
          </div>
          <button className="chip" style={S.delCancel} onClick={() => onDeleteChallenge(c.id)}>삭제</button>
        </div>
      ))}

      {/* ── 카테고리 관리 ── */}
      <h2 style={S.secTitle}>카테고리 관리 ({cats.length})</h2>
      <div style={S.catAdminRow}>
        {cats.map((c) => (
          <span key={c} style={S.catAdminChip}>
            {c}
            <button onClick={() => onDeleteCat(c)} style={S.catDel} title="삭제" aria-label={`${c} 카테고리 삭제`}><X size={11} /></button>
          </span>
        ))}
      </div>
      <div style={S.catAddRow}>
        <input style={{ ...S.in, flex: 1 }} value={newCat} placeholder="새 카테고리 이름 (예: 게임)"
          onChange={(e) => setNewCat(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && newCat.trim()) { onAddCat(newCat); setNewCat(""); } }} />
        <button onClick={() => { if (newCat.trim()) { onAddCat(newCat); setNewCat(""); } }} disabled={!newCat.trim()}
          style={{ ...S.cta, opacity: newCat.trim() ? 1 : 0.45 }} className="cta">추가</button>
      </div>
      <p style={S.note}>추가·삭제한 카테고리는 즉시 쇼케이스 필터와 작품 등록 화면에 반영됩니다.</p>

      <h2 style={S.secTitle}>작품 관리 ({items.length})</h2>
      {items.length === 0 ? <p style={S.empty}>등록된 작품이 없습니다.</p>
        : items.map((p) => (
          <div key={p.id} style={S.adminRow}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={S.adminRowTitle}>{p.title}</div>
              <div style={S.adminRowMeta}>
                <span>@{p.builder} · {p.cat}</span>
                <span style={S.metaItem}><Heart size={11} /> {p.likes}</span>
                <span style={S.metaItem}><ChatCircle size={11} /> {p.comments}</span>
              </div>
            </div>
            {confirmId === `item-${p.id}` ? (
              <div style={S.confirmRow}>
                <button onClick={() => { onDeleteItem(p.id); setConfirmId(null); }} style={S.delConfirm} className="cta">삭제 확인</button>
                <button onClick={() => setConfirmId(null)} style={S.delCancel} className="chip">취소</button>
              </div>
            ) : (
              <button onClick={() => setConfirmId(`item-${p.id}`)} style={S.delBtn} className="chip">삭제</button>
            )}
          </div>
        ))}

      <h2 style={S.secTitle}>댓글 관리 ({allComments.length})</h2>
      {allComments.length === 0 ? <p style={S.empty}>삭제 가능한 사용자 댓글이 없습니다.</p>
        : allComments.map((c) => (
          <div key={c.id} style={S.adminRow}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={S.adminRowTitle}>@{c.who}: {c.text}</div>
              <div style={S.adminRowMeta}>작품: {c.itemTitle}</div>
            </div>
            {confirmId === `cmt-${c.id}` ? (
              <div style={S.confirmRow}>
                <button onClick={() => { onDeleteComment(c.itemId, c.id); setConfirmId(null); }} style={S.delConfirm} className="cta">삭제 확인</button>
                <button onClick={() => setConfirmId(null)} style={S.delCancel} className="chip">취소</button>
              </div>
            ) : (
              <button onClick={() => setConfirmId(`cmt-${c.id}`)} style={S.delBtn} className="chip">삭제</button>
            )}
          </div>
        ))}

      {/* ── 사용자 관리 ── */}
      <h2 style={S.secTitle}>사용자 관리 ({users.length})</h2>
      {users.length === 0 ? (
        <p style={S.empty}>표시할 사용자가 없습니다. (미리보기 모드에선 사용자 목록이 제공되지 않아요)</p>
      ) : users.map((u) => (
        <div key={u.id} style={S.adminRow}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={S.adminRowTitle}>
              @{u.username}
              {u.role === "admin" && <span style={S.adminTag}>관리자</span>}
              {u.id === user.id && <span style={S.meTag}>나</span>}
            </div>
            <div style={S.adminRowMeta}>
              작품 {u.projectCount}개
              {u.created_at && ` · 가입 ${new Date(u.created_at).toLocaleDateString("ko-KR")}`}
            </div>
          </div>
          {u.id === user.id ? (
            <span style={S.selfNote}>본인</span>
          ) : confirmId === `user-${u.id}` ? (
            <div style={S.confirmRow}>
              <button onClick={() => { onDeleteUser(u.id); setConfirmId(null); }} style={S.delConfirm} className="cta">삭제 확인</button>
              <button onClick={() => setConfirmId(null)} style={S.delCancel} className="chip">취소</button>
            </div>
          ) : (
            <button onClick={() => setConfirmId(`user-${u.id}`)} style={S.delBtn} className="chip">삭제</button>
          )}
        </div>
      ))}
      <p style={S.note}>
        사용자 삭제는 계정과 그 사용자의 댓글·좋아요·라이선스를 함께 지웁니다(작품은 남고 작성자 표시만 비워짐).
        되돌릴 수 없습니다.
      </p>
    </div>
  );
}

function StatCard({ label, value, icon, hint, wide }) {
  return (
    <div style={{ ...S.statCard, ...(wide ? S.statCardWide : {}) }}>
      <div style={S.statTop}><span style={S.statIcon}>{icon}</span><span style={S.statLabel}>{label}</span></div>
      <div style={S.statValue}>{value}</div>
      {hint && <div style={S.statHint}>{hint}</div>}
    </div>
  );
}

// 썸네일 플레이스홀더 — 작품별 hue를 저채도 웜 틴트로 (전부 똑같은 크림색 방지, 채도 ≤22%로 웜 무드 유지)
const thumbGrad = (hue = 40) => `linear-gradient(165deg, hsl(${hue} 22% 96%) 0%, hsl(${hue} 18% 90%) 100%)`;
// 썸네일 없는 작품의 제목 포스터 — 위에서 떨어지는 무대 조명 + 작품별 색. 웜 무드 안에서 서로 구분될 만큼만 채도를 올린다.
const coverGrad = (hue = 40) =>
  `radial-gradient(110% 85% at 50% -15%, hsl(${hue} 45% 97% / .95) 0%, transparent 62%), linear-gradient(170deg, hsl(${hue} 34% 89%) 0%, hsl(${hue} 30% 80%) 100%)`;
const coverInk = (hue = 40) => `hsl(${hue} 34% 24%)`;

// ============================================================
//  스타일 — Warm & Intentional (Attio/Linear 무드 + 온기)
//  웜 화이트 배경 + 웜 잉크 + 웜 헤어라인. 슬레이트 블루는 포인트에만.
// ============================================================
const C = {
  bg: "#FDFCFA", paper: "#FDFCFA", paperAlt: "#F7F4EF",
  ink: "#1C1917", sub: "#57534E", muted: "#78716C", // muted는 WCAG 4.5:1 충족(#FDFCFA 위 ≈4.8:1)
  line: "#E7E2DB", lineStrong: "#D9D2C7",
  accent: "#647E93",        // 포커스 링·틴트 등 장식 전용 슬레이트 블루 (텍스트엔 accentDark — AA)
  accentDark: "#56728A",    // 버튼 배경·링크 텍스트 (흰 글씨 대비 AA 확보)
  accentTint: "#DBE0E5",
  accentDeep: "#47617A",    // 연한 블루 면(#EEF1F4) 위 작은 글씨용 (AA 5.7:1)    // 히어로 하이라이트 밑줄
  danger: "#B3402E",        // 오류 전용 웜 테라코타 (#FDFCFA 위 AA) — 포커스 색과 구분
  chip: "#F2EFE9",
};
// 거의 플랫 — 깊이는 웜 헤어라인이 만든다. 섀도는 hover에만 아주 옅게(웜 틴트).
const SH = {
  rest: "none",
  hover: "0 1px 2px rgba(28,25,23,.06)",
  float: "0 1px 3px rgba(28,25,23,.07)",
  modal: "0 12px 40px rgba(28,25,23,.14)",
};

const CSS = `
/* Pretendard 폰트는 index.html에서 preconnect+link로 로드 (렌더 전 시작) */
* { box-sizing: border-box; } body { margin: 0; -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; word-break: keep-all; overflow-wrap: break-word; }
html { -webkit-tap-highlight-color: transparent; }
button, a, input, select, textarea, [role="button"] { touch-action: manipulation; }

@keyframes skel { 0%,100% { opacity: 1; } 50% { opacity: .55; } }
.skel { display: block; animation: skel 1.4s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .skel { animation: none; } }
@keyframes rise { from {opacity:0; transform: translateY(10px);} to {opacity:1; transform:none;} }
.rise, .rise-1, .rise-2, .rise-3 { opacity:0; animation: rise .5s cubic-bezier(.2,.7,.2,1) forwards; }
.rise-1 { animation-delay: .04s; } .rise-2 { animation-delay: .1s; } .rise-3 { animation-delay: .16s; }
.card-rise { opacity:0; animation: rise .5s cubic-bezier(.2,.7,.2,1) forwards; }

.card { transition: border-color .18s ease, box-shadow .18s ease, transform .18s ease; }

/* 21st.dev 스타일 마우스 추적 글로우 — 커서 위치(--mx,--my)에 슬레이트 블루 광원 */
.card-glow { position:absolute; inset:0; opacity:0; transition:opacity .3s ease; pointer-events:none; z-index:3;
  background: radial-gradient(360px circle at var(--mx,50%) var(--my,50%), rgba(100,126,147,.13), transparent 65%); }
/* hover 효과는 호버 가능한 기기에서만 — 터치 기기에서 탭 후 hover가 눌러붙는 것 방지 */
@media (hover: hover) {
  .card:hover { border-color: ${C.lineStrong}; box-shadow: ${SH.hover}; transform: perspective(900px) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg)) translateY(-2px); }
  .card:hover .card-glow { opacity:1; }
  .card-dark:hover { border-color: #4A453F; transform: translateY(-2px); }
}
/* 다크 무대 카드 — 라이트 카드의 hover(밝은 헤어라인·틸트)를 상속받지 않는 전용 클래스 */
.card-dark { cursor:pointer; transition: border-color .18s ease, transform .18s ease; }

.cta { transition: transform .15s ease, background .15s ease, border-color .15s ease, opacity .15s ease; }
.cta:hover { transform: translateY(-1px); }
.cta:active { transform: translateY(0); }
.cta:disabled { cursor: default; }
.cta:disabled:hover, .cta:disabled:active { transform: none; }

.chip { transition: background .15s ease, border-color .15s ease, color .15s ease; }
.reactBtn, .reactBtnLg { transition: color .15s ease, background .15s ease, border-color .15s ease; }
.reactBtn:hover { color: ${C.ink}; }
.reactBtnLg:hover { border-color: ${C.lineStrong}; background: ${C.paperAlt}; }
@keyframes burst { 0%{opacity:1; transform:translate(-50%,-50%) scale(.4);} 100%{opacity:0; transform:translate(-50%,-160%) scale(1.6);} }
.burst { animation: burst .5s ease-out forwards; }

.tab { transition: color .15s ease, background .15s ease; } .tab:hover { color: ${C.ink}; }
.link { transition: color .15s ease; }
.link:hover { text-decoration: underline; }
.header-blur { backdrop-filter: blur(10px); }
.tabscroll::-webkit-scrollbar { display: none; }
.tabscroll { scrollbar-width: none; }

.backdrop-in { animation: bg .2s ease forwards; }
@keyframes bg { from{opacity:0;} to{opacity:1;} }
@keyframes sheetUp { from{opacity:0; transform: translateY(12px);} to{opacity:1; transform:none;} }
.modal-spring { animation: sheetUp .28s cubic-bezier(.2,.8,.2,1) forwards; }
@keyframes lockPop { from{opacity:0; transform: scale(.9);} to{opacity:1; transform:none;} }
.lock-pop { animation: lockPop .3s ease-out both; }
.toast-in { animation: toastUp .28s cubic-bezier(.2,.8,.2,1); }
@keyframes toastUp { from{opacity:0; transform: translate(-50%,16px);} to{opacity:1; transform: translate(-50%,0);} }

/* 히어로 하이라이트 마커 스윕 — 형광펜을 왼→오로 긋는 등장 모션
   (모션 비허용 사용자는 애니메이션 없이 완성된 하이라이트를 바로 본다) */
.hl-sweep { background-size: 100% 100%; background-repeat: no-repeat; background-position: left bottom; }
@media (prefers-reduced-motion: no-preference) {
  .hl-sweep { background-size: 0% 100%; animation: hlSweep .8s cubic-bezier(.2,.7,.2,1) .55s forwards; }
}
@keyframes hlSweep { to { background-size: 100% 100%; } }

/* 21st.dev Aceternity Spotlight 등장 모션 — 무대 조명이 스윽 켜진다 */
@keyframes vsSpotlight {
  0%   { opacity: 0; transform: translate(-72%, -62%) scale(.5); }
  100% { opacity: 1; transform: translate(-50%, -40%) scale(1); }
}
.spotlight { animation: vsSpotlight 2s ease .75s 1 forwards; }

@media (prefers-reduced-motion: reduce) {
  * { animation: none !important; transition: none !important; }
  /* 진입 애니메이션이 사라져도 콘텐츠는 보여야 한다 (기본 opacity:0 해제) */
  .rise, .rise-1, .rise-2, .rise-3, .card-rise { opacity: 1 !important; }
}

/* 키보드 사용자용 본문 건너뛰기 링크 — 포커스될 때만 보인다 */
.skip-link { position: absolute; left: -9999px; z-index: 200; }
.skip-link:focus {
  left: 12px; top: 12px; position: fixed;
  background: ${C.ink}; color: #fff; padding: 10px 16px; border-radius: 8px;
  font-size: 13px; text-decoration: none;
}

svg { vertical-align: -0.125em; }
button,input,textarea,select { font-family:'Pretendard', -apple-system, 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif; }
input:focus,textarea:focus,select:focus { outline:2px solid ${C.accent}; outline-offset:1px; }
/* 브라우저 기본 placeholder 회색(#757575)은 웜 화이트 위에서 4.49:1 — 팔레트의 muted로 AA 확보 */
input::placeholder, textarea::placeholder { color: ${C.muted}; opacity: 1; }
::selection { background: ${C.accentTint}; color: ${C.ink}; }

/* 키보드 사용자용 포커스 표시 — 마우스 클릭엔 안 뜨고 Tab 이동에만 뜬다 */
button:focus-visible, a:focus-visible, [role="button"]:focus-visible {
  outline: 2px solid ${C.accent}; outline-offset: 2px; border-radius: 4px;
}
input[type="checkbox"]:focus-visible, input[type="file"]:focus-visible {
  outline: 2px solid ${C.accent}; outline-offset: 2px;
}

/* 모바일 여백·터치 보정 */
@media (max-width: 640px) {
  main { padding-left: 18px !important; padding-right: 18px !important; }
  header { padding-left: 16px !important; padding-right: 16px !important; }
  .brand-sub { display: none; }
  /* iOS Safari는 16px 미만 입력 포커스 시 화면을 강제 확대한다 */
  input, textarea, select { font-size: 16px !important; }
}

/* 검색 입력의 브라우저 기본 X 버튼 숨김 (자체 지우기 버튼 사용) */
input[type="search"]::-webkit-search-cancel-button, input[type="search"]::-webkit-search-decoration { -webkit-appearance: none; appearance: none; }

/* 스크린리더 전용 텍스트 */
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
`;

const S = {
  keyFresh: { border: `1px solid ${C.line}`, borderRadius: 12, padding: 16, background: C.paperAlt },
  keySteps: { margin: "14px 0 0", paddingLeft: 20, fontSize: 13.5, color: C.sub, lineHeight: 1.6, display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 },
  keyList: { listStyle: "none", padding: 0, margin: "18px 0 0", borderTop: `1px solid ${C.line}` },
  keyRow: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "12px 0", borderBottom: `1px solid ${C.line}` },
  keyMeta: { display: "block", fontSize: 12.5, color: C.muted, marginTop: 3 },
  confirmBox: { marginTop: 12, padding: "12px 14px", borderRadius: 10, border: "1px solid #E8C9C0", background: "#FBF1EE" },
  headChal: { background: "#EEF1F4", borderColor: C.accentTint, color: C.accentDeep },
  featLabelRow: { display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, marginBottom: 10 },
  featArchive: { background: "none", border: "none", padding: "6px 0", fontSize: 13, color: C.accentDark, fontWeight: 500, cursor: "pointer" },
  chalBanner: { border: `1px solid ${C.accentTint}`, background: "#EEF1F4", borderRadius: 16, padding: "18px 20px", margin: "0 0 28px" },
  chalTop: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" },
  chalLabel: { display: "inline-flex", alignItems: "center", gap: 5, fontSize: 13, fontWeight: 600, color: C.accentDeep },
  chalDday: { fontSize: 12.5, color: C.sub, fontVariantNumeric: "tabular-nums" },
  chalTitle: { fontSize: 21, fontWeight: 600, letterSpacing: "-.02em", margin: "8px 0 0", color: C.ink },
  chalTheme: { fontSize: 14, color: C.sub, lineHeight: 1.6, margin: "6px 0 0", maxWidth: "62ch" },
  chalSub: { flexBasis: "100%", fontSize: 14, color: C.sub, margin: 0, lineHeight: 1.6 },
  chalJoin: { display: "flex", gap: 12, alignItems: "flex-start", border: `1px solid ${C.line}`, borderRadius: 12, padding: "14px 16px", marginBottom: 18, cursor: "pointer", background: C.paper },
  chalJoinOn: { borderColor: C.accentTint, background: "#EEF1F4" },
  archH: { fontSize: 18, fontWeight: 600, letterSpacing: "-.02em", margin: "32px 0 12px", color: C.ink },
  archRow: { display: "flex", gap: 14, alignItems: "center", padding: "14px 0", borderBottom: `1px solid ${C.line}` },
  archMeta: { fontSize: 12.5, color: C.muted, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" },
  archStatus: { fontSize: 11.5, fontWeight: 600, padding: "1px 7px", borderRadius: 5, background: C.chip, color: C.sub },
  archLive: { background: C.accentDark, color: "#fff" },
  archTitle: { display: "block", fontSize: 15.5, fontWeight: 600, color: C.ink, marginTop: 3 },
  archLink: { background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left" },
  archNote: { display: "block", fontSize: 13, color: C.sub, marginTop: 3 },
  postRow: { display: "block", padding: "16px 0", borderBottom: `1px solid ${C.line}`, color: "inherit", textDecoration: "none" },
  postExcerpt: { display: "block", fontSize: 13.5, color: C.sub, marginTop: 4, lineHeight: 1.55, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  postProj: { color: C.accentDeep, fontWeight: 600, maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  postBody: { fontSize: 16, lineHeight: 1.8, color: C.ink, whiteSpace: "pre-wrap", overflowWrap: "anywhere", marginTop: 22 },
  postLink: { color: C.accentDeep, textDecoration: "underline", textUnderlineOffset: 3 },
  postProjCard: { display: "flex", alignItems: "center", gap: 12, padding: 10, marginTop: 6, width: "100%", maxWidth: 360, border: `1px solid ${C.line}`, borderRadius: 12, background: C.paper, cursor: "pointer", color: "inherit" },
  weekNo: { flex: "none", width: 56, height: 56, borderRadius: 12, background: C.ink, color: "#F7F4EF", display: "grid", placeItems: "center", fontSize: 13.5, fontWeight: 700, fontVariantNumeric: "tabular-nums" },
  inviteCard: { position: "relative", overflow: "hidden", textAlign: "left", cursor: "pointer", minHeight: 220, display: "flex", flexDirection: "column", justifyContent: "flex-end", gap: 8, padding: "22px 20px", borderRadius: 14, border: `1px dashed ${C.lineStrong}`, background: C.paperAlt, color: C.ink, font: "inherit" },
  inviteSpot: { position: "absolute", left: "50%", top: -80, width: 280, height: 260, transform: "translateX(-50%)", background: "radial-gradient(ellipse 40% 60% at 50% 20%, rgba(86,114,138,.16), transparent 70%)", pointerEvents: "none" },
  inviteTitle: { fontSize: 19, fontWeight: 600, letterSpacing: "-.02em", position: "relative" },
  inviteText: { fontSize: 13.5, color: C.sub, lineHeight: 1.55, position: "relative", maxWidth: "34ch" },
  inviteCta: { marginTop: 8, alignSelf: "flex-start", background: C.accentDark, color: "#fff", borderRadius: 9, padding: "8px 14px", fontSize: 13.5, fontWeight: 600, position: "relative" },
  relWrap: { marginTop: 48, paddingTop: 28, borderTop: `1px solid ${C.line}` },
  relH: { fontSize: 19, fontWeight: 600, letterSpacing: "-.02em", margin: "0 0 14px", color: C.ink },
  relGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 12 },
  relCard: { display: "flex", alignItems: "center", gap: 12, padding: 12, border: `1px solid ${C.line}`, borderRadius: 12, background: C.paper, color: "inherit", textDecoration: "none", minWidth: 0 },
  relSwatch: { flex: "none", width: 56, height: 56, borderRadius: 10, border: `1px solid ${C.line}`, overflow: "hidden" },
  relImg: { width: "100%", height: "100%", objectFit: "cover", display: "block" },
  relTitle: { display: "block", fontSize: 14.5, fontWeight: 600, color: C.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  relDesc: { display: "block", fontSize: 12.5, color: C.sub, marginTop: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  relInvite: { display: "flex", flexDirection: "column", justifyContent: "center", gap: 2, padding: "12px 14px", border: `1px dashed ${C.lineStrong}`, borderRadius: 12, background: C.paperAlt, textAlign: "left", cursor: "pointer", font: "inherit", minWidth: 0 },
  skelLine: { display: "block", height: 14, borderRadius: 6, background: C.chip, marginTop: 8 },
  skelBlock: { display: "block", width: "100%", borderRadius: 12, background: C.chip },
  cmtTime: { fontSize: 12, color: C.muted, fontWeight: 400 },
  // ── 첫 묶음: 분류, 만든 방법, 제작기, 후기 종류 ──
  heads: { position: "absolute", top: 12, right: 12, display: "flex", gap: 5, zIndex: 2 },
  head: { display: "inline-block", background: "rgba(253,252,250,.94)", border: `1px solid ${C.line}`, color: C.ink, padding: "2px 8px", borderRadius: 6, fontSize: 11.5, fontWeight: 600, whiteSpace: "nowrap" },
  headFirst: { background: C.ink, color: "#fff", borderColor: C.ink },
  howRow: { display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 500, color: C.ink },
  firstNudge: { fontSize: 12.5, color: C.accentDark, fontWeight: 500 },
  toolSel: { display: "inline-flex", alignItems: "center", gap: 8, marginTop: 14, fontSize: 13, color: C.sub },
  toolSelect: { padding: "7px 10px", border: `1px solid ${C.line}`, borderRadius: 8, background: C.paper, fontSize: 13.5, color: C.ink, minHeight: 36 },
  toolHead: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", margin: "8px 0 20px" },
  toolH2: { fontSize: 20, fontWeight: 600, letterSpacing: "-.02em", margin: 0, display: "inline-flex", alignItems: "center", gap: 8, color: C.ink },
  howPanel: { background: C.paperAlt, border: `1px solid ${C.line}`, borderRadius: 14, padding: "16px 16px 14px", margin: "4px 0 8px" },
  panelH: { fontSize: 15, fontWeight: 600, margin: "0 0 12px", display: "flex", alignItems: "center", gap: 6, color: C.ink },
  toolRow: { display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 },
  toolChip: { display: "inline-flex", alignItems: "center", gap: 6, background: C.paper, border: `1px solid ${C.lineStrong}`, borderRadius: 999, padding: "5px 11px 5px 5px", fontSize: 13, fontWeight: 600, color: C.ink, cursor: "pointer", minHeight: 32 },
  toolDot: { width: 20, height: 20, borderRadius: "50%", display: "inline-grid", placeItems: "center", color: "#fff", fontSize: 10.5, fontWeight: 700 },
  facts: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(88px, 1fr))", gap: 8, marginBottom: 12 },
  fact: { background: C.paper, border: `1px solid ${C.line}`, borderRadius: 10, padding: "8px 10px" },
  factK: { display: "block", fontSize: 11.5, color: C.muted },
  factV: { fontSize: 14, fontWeight: 600, color: C.ink },
  promptBox: { background: C.paper, border: `1px solid ${C.line}`, borderRadius: 10, padding: "10px 12px" },
  promptHead: { display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12.5, color: C.muted, gap: 8 },
  promptText: { margin: "6px 0 0", fontSize: 14, lineHeight: 1.6, color: C.ink, whiteSpace: "pre-line" },
  miniBtn: { background: "none", border: "none", color: C.accentDark, fontSize: 12.5, fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4, padding: "6px 4px", margin: "-6px -4px" },
  stackLine: { fontSize: 12.5, color: C.sub, margin: "10px 0 0" },
  makingWrap: { margin: "28px 0 8px" },
  makingH: { fontSize: 19, fontWeight: 600, letterSpacing: "-.02em", margin: "0 0 4px", color: C.ink },
  qText: { fontSize: 13.5, fontWeight: 600, color: C.accentDark, margin: "16px 0 4px" },
  aText: { fontSize: 15.5, lineHeight: 1.7, color: C.ink, margin: 0, whiteSpace: "pre-line", maxWidth: "68ch" },
  askBox: { background: "#EEF1F4", border: `1px solid ${C.accentTint}`, borderRadius: 14, padding: "14px 16px", margin: "28px 0 0" },
  askLabel: { fontSize: 12, fontWeight: 600, color: C.accentDeep },
  askText: { margin: "4px 0 0", fontSize: 16, fontWeight: 600, letterSpacing: "-.01em", color: C.ink, lineHeight: 1.5 },
  kindRow: { display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 },
  kindChip: { background: C.paper, borderWidth: 1, borderStyle: "solid", borderColor: C.line, padding: "6px 11px", borderRadius: 8, fontSize: 13, cursor: "pointer", color: C.sub, minHeight: 34 },
  cmtWho: { display: "flex", alignItems: "center", gap: 6, marginBottom: 4, fontSize: 13 },
  kindTag: { fontSize: 11, fontWeight: 600, padding: "1px 6px", borderRadius: 5, background: C.chip, color: C.sub },
  tryPanel: { border: `1px solid ${C.line}`, borderRadius: 14, padding: "16px 16px 14px", margin: "16px 0 16px", background: C.paper },
  tryList: { margin: 0 },
  tryRow: { display: "flex", flexWrap: "wrap", gap: "2px 14px", padding: "9px 0", borderTop: `1px solid ${C.line}` },
  tryK: { flex: "0 0 104px", fontSize: 13.5, color: C.sub, lineHeight: 1.6 },
  tryV: { flex: "1 1 200px", minWidth: 0, margin: 0, fontSize: 15, color: C.ink, lineHeight: 1.6, overflowWrap: "anywhere" },
  tryNote: { fontSize: 12.5, color: C.muted, margin: "10px 0 0", lineHeight: 1.5 },
  takePanel: { border: `1px solid ${C.line}`, borderRadius: 14, padding: "16px 16px 14px", margin: "24px 0 8px", background: C.paper },
  takeCnt: { fontSize: 12.5, color: C.muted, margin: "-6px 0 10px" },
  cmdRow: { display: "flex", alignItems: "center", gap: 8, background: C.ink, borderRadius: 10, padding: "6px 6px 6px 12px" },
  cmdText: { flex: 1, minWidth: 0, color: "#F7F4EF", fontSize: 12.5, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  cmdCopy: { flex: "none", background: "rgba(255,255,255,.12)", border: "none", color: "#fff", fontSize: 12.5, fontWeight: 600, borderRadius: 7, padding: "7px 11px", cursor: "pointer" },
  envLine: { fontSize: 12.5, color: C.sub, margin: "10px 0 0", lineHeight: 2 },
  envCode: { background: C.chip, borderRadius: 5, padding: "2px 6px", fontSize: 12, color: C.ink, marginLeft: 4 },
  takeNote: { fontSize: 12, color: C.muted, margin: "8px 0 0", lineHeight: 1.5 },
  formSec: { borderTop: `1px solid ${C.line}`, paddingTop: 22, marginTop: 8, marginBottom: 8 },
  formSecH: { fontSize: 17, fontWeight: 600, margin: "0 0 14px", display: "flex", justifyContent: "space-between", alignItems: "baseline", color: C.ink, letterSpacing: "-.015em" },
  formSecSmall: { fontSize: 12.5, fontWeight: 500, color: C.muted },
  formHint: { fontSize: 13, color: C.muted, margin: "-8px 0 14px" },
  fieldHint: { fontStyle: "normal", fontWeight: 500, color: C.accentDark, fontSize: 12, marginLeft: 6 },
  formChip: { background: C.paper, borderWidth: 1, borderStyle: "solid", borderColor: C.line, padding: "7px 12px", borderRadius: 8, fontSize: 13.5, cursor: "pointer", color: C.sub, minHeight: 36 },
  fold: { border: `1px solid ${C.line}`, borderRadius: 10, padding: "11px 14px", marginBottom: 8, background: C.paper },
  foldSum: { cursor: "pointer", fontSize: 14.5, color: C.ink, fontWeight: 500 },
  checkRow: { display: "flex", alignItems: "center", gap: 10, fontSize: 14.5, color: C.ink, marginBottom: 18, cursor: "pointer", minHeight: 36 },
  checkbox: { width: 18, height: 18, accentColor: C.accentDark, margin: 0 },
  warnText: { color: C.muted, fontSize: 12, marginTop: 5, display: "block" },
  schemaNote: { background: C.paperAlt, border: `1px solid ${C.line}`, borderRadius: 10, padding: "10px 14px", fontSize: 13, color: C.sub, margin: "-12px 0 20px", lineHeight: 1.5 },
  submitBar: { position: "sticky", bottom: 0, background: C.bg, borderTop: `1px solid ${C.line}`, padding: "12px 0 calc(12px + env(safe-area-inset-bottom))", marginTop: 16, zIndex: 5 },
  progRow: { display: "flex", alignItems: "center", gap: 10, fontSize: 12.5, color: C.sub, marginBottom: 10 },
  progTrack: { flex: 1, height: 6, background: C.chip, borderRadius: 6, overflow: "hidden", display: "block" },
  progFill: { display: "block", height: "100%", background: C.accentDark, borderRadius: 6, transition: "width .25s cubic-bezier(.2,.7,.2,1)" },
  ctaOff: { background: "#B9C4CE", cursor: "not-allowed" },
  mineTitle: { background: "none", border: "none", padding: 0, fontSize: 16, fontWeight: 600, color: C.ink, cursor: "pointer", textAlign: "left" },
  mineHint: { fontSize: 13, color: C.accentDark, margin: "0 0 10px" },
  app: { minHeight: "100vh", background: C.bg, color: C.ink, fontFamily: "'Pretendard', -apple-system, 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif", position: "relative" },
  mockBanner: { position: "relative", zIndex: 30, background: C.paperAlt, borderBottom: `1px solid ${C.line}`, color: C.sub, fontSize: 12.5, lineHeight: 1.5, padding: "9px 18px", textAlign: "center" },
  mockCode: { background: C.paper, border: `1px solid ${C.line}`, padding: "1px 6px", borderRadius: 5, fontFamily: "ui-monospace, monospace", fontSize: 12 },
  header: { display: "flex", flexDirection: "column", gap: 12, padding: "14px 24px", borderBottom: `1px solid ${C.line}`, background: "rgba(253,252,250,.88)", position: "sticky", top: 0, zIndex: 20 },
  headerTop: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", minWidth: 0 },
  headerRight: { display: "flex", alignItems: "center", gap: 8, flexShrink: 0 },
  userChip: { fontSize: 13, color: C.ink, fontWeight: 500, display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" },
  userName: { maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  adminTag: { background: C.paperAlt, border: `1px solid ${C.line}`, color: C.sub, borderRadius: 6, fontSize: 10.5, fontWeight: 500, padding: "1px 7px", letterSpacing: ".02em" },
  ghostBtn: { background: C.paper, border: `1px solid ${C.lineStrong}`, borderRadius: 8, padding: "8px 13px", fontSize: 13, color: C.ink, cursor: "pointer", whiteSpace: "nowrap" },
  brand: { fontWeight: 600, fontSize: 19, letterSpacing: "-.02em", cursor: "pointer", display: "flex", gap: 7, alignItems: "baseline", whiteSpace: "nowrap", flexShrink: 0, color: C.ink, textDecoration: "none" },
  brandMark: { color: C.ink, fontSize: 20, alignSelf: "center" },
  brandName: { whiteSpace: "nowrap" },
  brandSub: { fontWeight: 400, fontSize: 12, color: C.muted, whiteSpace: "nowrap" },
  nav: { display: "flex", alignItems: "center", gap: 4, overflowX: "auto", WebkitOverflowScrolling: "touch" },
  tab: { background: "none", border: "none", padding: "8px 12px", fontSize: 14, color: C.sub, cursor: "pointer", borderRadius: 8, whiteSpace: "nowrap", flexShrink: 0 },
  tabActive: { color: C.ink, fontWeight: 500, background: C.paperAlt },
  badge: { background: C.ink, color: "#fff", borderRadius: 10, fontSize: 11, fontWeight: 500, padding: "1px 6px", marginLeft: 6 },
  cta: { background: C.accentDark, color: "#fff", border: "1px solid transparent", padding: "9px 16px", borderRadius: 10, fontSize: 14, fontWeight: 500, cursor: "pointer", textDecoration: "none", display: "inline-block", textAlign: "center", whiteSpace: "nowrap", flexShrink: 0 },
  main: { maxWidth: 1200, margin: "0 auto", padding: "40px 32px 96px", position: "relative", zIndex: 2 },

  hero: { padding: "56px 0 44px", position: "relative" },
  h1: { fontWeight: 600, fontSize: "clamp(30px, 7vw, 48px)", lineHeight: 1.12, margin: 0, letterSpacing: "-.03em", position: "relative", color: C.ink },
  em: { fontStyle: "normal", color: C.ink, backgroundImage: `linear-gradient(to top, ${C.accentTint} 40%, transparent 40%)`, borderRadius: 6, padding: "0 4px", boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" },
  heroP: { color: C.sub, fontSize: 16, maxWidth: 620, marginTop: 20, lineHeight: 1.6 },
  searchWrap: { position: "relative", maxWidth: 520, marginTop: 28 },
  searchIcon: { position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" },
  search: { width: "100%", padding: "12px 44px 12px 40px", fontSize: 15, border: `1px solid ${C.line}`, borderRadius: 10, background: C.paper, display: "block" },
  searchClear: { position: "absolute", right: 7, top: "50%", transform: "translateY(-50%)", width: 30, height: 30, display: "inline-flex", alignItems: "center", justifyContent: "center", background: C.paperAlt, border: `1px solid ${C.line}`, borderRadius: 8, color: C.sub, cursor: "pointer", padding: 0 },
  cats: { display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" },
  catChip: { background: C.paper, borderWidth: 1, borderStyle: "solid", borderColor: C.line, padding: "8px 14px", borderRadius: 8, fontSize: 13, cursor: "pointer", color: C.sub, minHeight: 36 },
  catChipActive: { background: C.accentDark, color: "#fff", borderColor: C.accentDark },

  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(300px,100%),1fr))", gap: 24, marginTop: 20 },
  card: { background: C.paper, border: `1px solid ${C.line}`, borderRadius: 14, overflow: "hidden", display: "flex", flexDirection: "column" },
  cardLink: { color: "inherit", textDecoration: "none", display: "flex", flexDirection: "column", flex: 1 },
  cardThumb: { height: 150, position: "relative", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", borderBottom: `1px solid ${C.line}` },
  thumbCat: { position: "absolute", top: 12, left: 12, background: "rgba(255,255,255,.92)", border: `1px solid ${C.line}`, padding: "2px 9px", borderRadius: 6, fontSize: 11, fontWeight: 500, color: C.sub, backdropFilter: "blur(4px)" },
  commBadge: { position: "absolute", bottom: 12, right: 12, background: C.ink, color: "#fff", padding: "2px 9px", borderRadius: 6, fontSize: 11, fontWeight: 500 },
  freeBadge: { position: "absolute", top: 12, right: 12, background: C.ink, color: "#fff", padding: "2px 9px", borderRadius: 6, fontSize: 11, fontWeight: 500 },
  coverTitle: { position: "absolute", left: 18, right: 18, bottom: 16, fontSize: 23, fontWeight: 600, letterSpacing: "-.025em", lineHeight: 1.18, textWrap: "balance", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" },
  cardBody: { padding: "16px 18px", flex: 1 },
  builderRow: { fontSize: 12.5, color: C.sub, fontWeight: 500, marginBottom: 6 },
  cardTitle: { fontWeight: 500, fontSize: 18, letterSpacing: "-.01em", margin: "0 0 8px", color: C.ink },
  cardDesc: { fontSize: 13.5, color: C.sub, lineHeight: 1.55, margin: "0 0 12px", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" },
  tagRow: { display: "flex", gap: 6, flexWrap: "wrap" },
  tag: { background: C.paperAlt, border: `1px solid ${C.line}`, padding: "2px 8px", borderRadius: 6, fontSize: 11.5, color: C.sub },
  cardFoot: { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "11px 18px", borderTop: `1px solid ${C.line}` },
  footLeft: { display: "flex", alignItems: "center", gap: 12 },
  reactBtn: { background: "none", border: "none", cursor: "pointer", fontSize: 14, color: C.sub, fontWeight: 500, display: "inline-flex", alignItems: "center", gap: 5, padding: "10px 6px", margin: "-10px -6px" },
  heartBurst: { position: "absolute", left: "50%", top: "50%", color: C.ink, fontSize: 18, pointerEvents: "none" },
  meta: { fontSize: 13, color: C.muted, display: "inline-flex", alignItems: "center", gap: 10 },
  metaItem: { display: "inline-flex", alignItems: "center", gap: 4 },
  empty: { color: C.muted, padding: "40px 0", textAlign: "center" },

  detailWrap: { paddingTop: 4 },
  back: { background: "none", border: "none", color: C.sub, cursor: "pointer", fontSize: 14, padding: "4px 0", marginBottom: 18 },
  detailGrid: { display: "grid", gridTemplateColumns: "1fr 340px", gridTemplateRows: "auto 1fr", columnGap: 48, rowGap: 0, alignItems: "start" },
  detailStack: { display: "flex", flexDirection: "column", gap: 24 },
  // 폰 하단 고정 바 — 엄지 닿는 곳에 주요 행동 하나
  bottomBar: { position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 25, display: "flex", gap: 8, padding: "10px 16px calc(10px + env(safe-area-inset-bottom))", background: "rgba(253,252,250,.94)", borderTop: `1px solid ${C.line}`, backdropFilter: "blur(10px)" },
  bottomCta: { flex: 1, background: C.accentDark, color: "#fff", border: "1px solid transparent", minHeight: 48, borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: "pointer", textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center", gap: 7 },
  bottomGh: { width: 48, minHeight: 48, flexShrink: 0, background: C.paper, color: C.ink, border: `1px solid ${C.lineStrong}`, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" },
  detailHero: { height: 260, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 20, position: "relative", overflow: "hidden", border: `1px solid ${C.line}` },
  detailTitle: { fontWeight: 600, fontSize: "clamp(26px, 6vw, 34px)", margin: "8px 0", letterSpacing: "-.025em", color: C.ink },
  detailDesc: { color: C.sub, fontSize: 16, lineHeight: 1.7, whiteSpace: "pre-line", maxWidth: "68ch" },
  reactBar: { display: "flex", flexWrap: "wrap", gap: 10, rowGap: 8, alignItems: "center", marginTop: 24, paddingTop: 20, borderTop: `1px solid ${C.line}` },
  reactBtnLg: { background: C.paper, border: `1px solid ${C.line}`, cursor: "pointer", fontSize: 14, color: C.ink, fontWeight: 500, padding: "9px 16px", borderRadius: 8, display: "inline-flex", alignItems: "center", gap: 6 },
  secTitle: { fontSize: 12, fontWeight: 500, color: C.muted, letterSpacing: ".01em", marginTop: 32, marginBottom: 12 },
  comment: { background: C.paper, border: `1px solid ${C.line}`, borderRadius: 10, padding: "11px 15px", fontSize: 14, color: C.sub, marginBottom: 8, lineHeight: 1.5 },
  cmtInputRow: { display: "flex", gap: 8, alignItems: "center", marginBottom: 14 },

  buyBox: { background: C.paper, border: `1px solid ${C.line}`, borderRadius: 14, padding: 24, height: "fit-content", position: "sticky", top: 124, boxShadow: SH.float },
  demoBtn: { background: C.accentDark, color: "#fff", border: "1px solid transparent", padding: "13px", borderRadius: 10, fontSize: 14, fontWeight: 500, cursor: "pointer", textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 },
  ghBtn: { background: C.paper, color: C.ink, border: `1px solid ${C.lineStrong}`, padding: "12px", borderRadius: 10, fontSize: 14, fontWeight: 500, cursor: "pointer", textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 10 },
  osPill: { background: C.paperAlt, border: `1px solid ${C.line}`, color: C.sub, fontSize: 11, padding: "1px 7px", borderRadius: 5 },
  noGh: { background: C.paperAlt, border: `1px solid ${C.line}`, color: C.sub, fontSize: 12.5, padding: "11px 14px", borderRadius: 8, textAlign: "center", marginTop: 10, lineHeight: 1.5 },
  clickRow: { display: "flex", justifyContent: "space-between", gap: 8, marginTop: 16, paddingTop: 16, borderTop: `1px solid ${C.line}` },
  clickStat: { fontSize: 12.5, color: C.muted, display: "inline-flex", alignItems: "center", gap: 5 },
  viewBadge: { position: "absolute", top: 12, right: 12, background: C.paper, border: `1px solid ${C.line}`, color: C.sub, padding: "2px 9px", borderRadius: 6, fontSize: 11, fontWeight: 500 },
  mineStats: { display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13, color: C.sub },
  mineStat: { whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: 5 },
  freePill: { background: "transparent", border: "1px solid rgba(255,255,255,.4)", color: "#fff", fontSize: 11, padding: "0 7px", borderRadius: 5 },
  gateBox: { marginTop: 20, paddingTop: 20, borderTop: `1px solid ${C.line}` },
  gateLabel: { fontSize: 12, fontWeight: 500, color: C.muted, letterSpacing: ".01em", marginBottom: 12 },
  gatePrice: { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 0", fontSize: 14, borderBottom: `1px solid ${C.line}` },
  ownedBox: { background: C.paperAlt, border: `1px solid ${C.line}`, color: C.ink, padding: 14, borderRadius: 8, fontSize: 14, fontWeight: 500, textAlign: "center" },
  reportLink: { display: "inline-flex", alignItems: "center", gap: 6, background: "none", border: "none", padding: "10px 0", marginTop: 8, minHeight: 40, fontSize: 13, color: C.sub, cursor: "pointer" },
  reportBox: { marginTop: 14, padding: 14, border: `1px solid ${C.lineStrong}`, borderRadius: 10, background: C.paper, outline: "none" },
  reportH: { display: "block", fontSize: 14.5, color: C.ink, marginBottom: 6 },
  reportOpt: { display: "flex", alignItems: "center", gap: 10, minHeight: 38, fontSize: 14, color: C.ink, cursor: "pointer", lineHeight: 1.4 },
  reportNote: { fontSize: 12.5, color: C.sub, lineHeight: 1.55, margin: "10px 0 12px" },
  reportDetail: { margin: "10px 0 0", fontSize: 14, lineHeight: 1.6, color: C.ink, whiteSpace: "pre-line", overflowWrap: "anywhere" },
  noComm: { background: C.paperAlt, border: `1px solid ${C.line}`, padding: 14, borderRadius: 8, fontSize: 13.5, color: C.sub, lineHeight: 1.5 },
  note: { fontSize: 12, color: C.muted, marginTop: 10, lineHeight: 1.5 },

  formWrap: { maxWidth: 640, margin: "0 auto" },
  // 사인인 카드 — 도트 백드롭 위에 살짝 떠 있는 카드 (21st 모던 사인인 패턴의 웜 라이트 버전)
  authOuter: { position: "relative", padding: "20px 0 8px" },
  authDots: {
    position: "absolute", inset: "-24px 0 auto 0", height: 420, pointerEvents: "none",
    backgroundImage: `radial-gradient(${C.lineStrong} 1.1px, transparent 1.1px)`,
    backgroundSize: "20px 20px",
    WebkitMaskImage: "radial-gradient(ellipse 70% 60% at 50% 18%, black 25%, transparent 72%)",
    maskImage: "radial-gradient(ellipse 70% 60% at 50% 18%, black 25%, transparent 72%)",
  },
  authWrap: { maxWidth: 440, margin: "0 auto", position: "relative", background: C.paper, border: `1px solid ${C.line}`, borderRadius: 18, padding: "28px 28px 24px", boxShadow: SH.float },
  authTabs: { display: "flex", gap: 4, background: C.paperAlt, border: `1px solid ${C.line}`, borderRadius: 10, padding: 4, marginBottom: 24 },
  authTab: { flex: 1, padding: "9px 0", border: "1px solid transparent", background: "none", borderRadius: 7, fontSize: 14, fontWeight: 500, color: C.sub, cursor: "pointer", transition: "background .15s ease, color .15s ease, border-color .15s ease" },
  authTabOn: { background: C.paper, color: C.ink, border: `1px solid ${C.line}` },
  formH1: { fontWeight: 600, fontSize: "clamp(26px, 6vw, 34px)", letterSpacing: "-.025em", margin: "8px 0", color: C.ink },
  formSub: { color: C.sub, fontSize: 15, marginBottom: 28, lineHeight: 1.6 },
  field: { display: "block", marginBottom: 18 },
  fieldLabel: { display: "block", fontSize: 13, fontWeight: 500, marginBottom: 7, color: C.ink },
  in: { width: "100%", padding: "11px 14px", border: `1px solid ${C.line}`, borderRadius: 10, fontSize: 15, background: C.paper, color: C.ink },
  pwWrap: { position: "relative" },
  pwToggle: { position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: C.accentDark, fontSize: 13, fontWeight: 500, cursor: "pointer", padding: "12px 8px" },
  pwMeterRow: { display: "flex", alignItems: "center", gap: 5, marginTop: 9 },
  pwMeterSeg: { height: 4, flex: 1, borderRadius: 2, transition: "background .2s" },
  pwMeterLabel: { fontSize: 12, fontWeight: 500, marginLeft: 4, minWidth: 28, color: C.sub },
  row2: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 },
  errText: { color: C.danger, fontSize: 12, marginTop: 4, display: "block" },
  consentWrap: { background: C.paper, border: `1px solid ${C.line}`, borderRadius: 10, padding: "4px 14px", margin: "4px 0 14px" },
  consentRow: { display: "flex", gap: 10, alignItems: "flex-start", padding: "12px 0", cursor: "pointer" },
  consentDiv: { borderTop: `1px solid ${C.line}` },
  ageCheck: { width: 18, height: 18, marginTop: 1, flexShrink: 0, accentColor: C.ink, cursor: "pointer" },
  ageText: { fontSize: 13.5, color: C.ink, lineHeight: 1.5 },
  ageSub: { display: "block", fontSize: 12, color: C.sub, marginTop: 3 },
  footerLinks: { display: "flex", alignItems: "center", justifyContent: "center", gap: 4, flexWrap: "wrap", marginTop: 8 },
  footerLink: { background: "none", border: "none", color: C.sub, fontSize: 12.5, cursor: "pointer", textDecoration: "underline", padding: "8px 4px" },
  authError: { background: C.paperAlt, border: `1px solid ${C.lineStrong}`, color: C.ink, borderRadius: 8, padding: "11px 14px", fontSize: 13, marginBottom: 12, lineHeight: 1.5 },
  authInfo: { background: C.paperAlt, border: `1px solid ${C.line}`, color: C.ink, borderRadius: 8, padding: "11px 14px", fontSize: 13, marginBottom: 12, lineHeight: 1.5 },
  authSwitch: { marginTop: 16, fontSize: 13.5, color: C.sub, textAlign: "center", lineHeight: 1.6 },
  linkBtn: { background: "none", border: "none", color: C.accentDark, fontWeight: 500, cursor: "pointer", fontSize: 13.5, padding: 0 },
  code: { background: C.paperAlt, border: `1px solid ${C.line}`, padding: "1px 6px", borderRadius: 5, fontSize: 12.5, fontFamily: "ui-monospace, monospace" },
  snsRow: { display: "flex", gap: 8, alignItems: "center", marginBottom: 8 },
  snsDel: { background: C.paper, border: `1px solid ${C.line}`, borderRadius: 8, width: 42, height: 42, fontSize: 14, color: C.sub, cursor: "pointer", flexShrink: 0 },
  snsAdd: { background: C.paper, border: `1px dashed ${C.lineStrong}`, borderRadius: 8, padding: "9px 14px", fontSize: 13, color: C.sub, fontWeight: 500, cursor: "pointer", marginTop: 2 },
  commToggleBox: { background: C.paper, border: `1px solid ${C.line}`, borderRadius: 10, padding: 18, marginBottom: 18 },
  commToggle: { display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, lineHeight: 1.5, cursor: "pointer" },

  msgCard: { background: C.paper, border: `1px solid ${C.line}`, borderRadius: 12, padding: 18, marginBottom: 14 },
  msgHead: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  msgText: { color: C.sub, fontSize: 14, lineHeight: 1.6, margin: "0 0 12px" },
  statusChip: { background: C.ink, color: "#fff", padding: "2px 9px", borderRadius: 6, fontSize: 12, fontWeight: 500 },
  statusChipPend: { background: C.paper, border: `1px solid ${C.line}`, color: C.sub, padding: "2px 9px", borderRadius: 6, fontSize: 12, fontWeight: 500 },
  commChip: { background: C.paperAlt, border: `1px solid ${C.line}`, color: C.sub, padding: "2px 9px", borderRadius: 6, fontSize: 12, fontWeight: 500 },
  unlockChip: { background: C.paperAlt, border: `1px solid ${C.line}`, color: C.sub, padding: "2px 9px", borderRadius: 6, fontSize: 12, fontWeight: 500 },
  lineItem: { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 0", borderBottom: `1px solid ${C.line}` },

  toast: { position: "fixed", bottom: "calc(28px + env(safe-area-inset-bottom))", left: "50%", transform: "translateX(-50%)", background: C.ink, color: "#fff", padding: "13px 22px", borderRadius: 8, fontSize: 14, boxShadow: SH.modal, zIndex: 50, maxWidth: "90%" },
  toastError: { background: "#7A2E22", border: "1px solid #C96F5A" },
  footer: { textAlign: "center", padding: "40px 24px", fontSize: 12.5, color: C.muted, borderTop: `1px solid ${C.line}`, position: "relative", zIndex: 2 },
  footerSep: { margin: "0 8px", color: C.line },
  footerAdmin: { background: "none", border: "none", color: C.muted, fontSize: 12.5, cursor: "pointer", textDecoration: "underline", padding: "8px 4px" },

  // ── 알림 ──
  bellBtn: { position: "relative", background: C.paper, border: `1px solid ${C.lineStrong}`, borderRadius: 8, padding: "11px 12px", fontSize: 14, cursor: "pointer", flexShrink: 0, display: "inline-flex", alignItems: "center", color: C.ink },
  bellBadge: { position: "absolute", top: -6, right: -6, background: C.accentDark, color: "#fff", borderRadius: 20, fontSize: 10, fontWeight: 600, padding: "1px 5px", minWidth: 16, textAlign: "center" },
  notiRow: { display: "flex", gap: 12, alignItems: "flex-start", background: C.paper, border: `1px solid ${C.line}`, borderRadius: 12, padding: "13px 16px", marginBottom: 8, cursor: "pointer" },
  notiUnread: { borderColor: C.accent, background: "#F6F8FA" },
  notiIcon: { fontSize: 16, marginTop: 2, flexShrink: 0, color: C.accentDark },
  notiText: { fontSize: 14, color: C.ink, lineHeight: 1.5 },
  notiComment: { fontSize: 13, color: C.sub, marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  notiTime: { fontSize: 11.5, color: C.muted, marginTop: 4 },
  unreadDot: { display: "inline-block", width: 6, height: 6, borderRadius: 3, background: C.accentDark, marginRight: 6, verticalAlign: "middle" },
  // ── 이번 주의 무대 ──
  featWrap: { marginBottom: 8 },
  featLabel: { fontSize: 12, fontWeight: 600, color: C.accentDark, letterSpacing: ".01em", marginBottom: 10 },
  // 무대 컨셉 다크 카드 — 팔레트의 ink를 배경으로 뒤집고, 그 위에 Spotlight가 켜진다
  featCard: { display: "flex", gap: 0, background: C.ink, border: "1px solid #33302C", borderRadius: 16, overflow: "hidden", cursor: "pointer", flexWrap: "wrap", position: "relative" },
  featThumb: { flex: "1 1 300px", minHeight: 200, position: "relative", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  featBody: { flex: "1 1 320px", padding: "24px 28px", display: "flex", flexDirection: "column", gap: 6 },
  featBodyFull: { flex: "1 1 100%", padding: "clamp(28px, 6vw, 48px) clamp(22px, 5vw, 44px)", minHeight: 220, gap: 10 },
  featTitleFull: { fontSize: "clamp(26px, 6vw, 38px)", letterSpacing: "-.03em", lineHeight: 1.15, maxWidth: "22ch", textWrap: "balance" },
  featTitle: { fontWeight: 600, fontSize: "clamp(20px, 5vw, 24px)", letterSpacing: "-.02em", margin: 0, color: C.ink },
  featDesc: { fontSize: 14, color: C.sub, lineHeight: 1.6, margin: 0, maxWidth: "68ch", display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" },
  featNote: { fontSize: 13.5, color: C.accentDark, margin: "6px 0 0", lineHeight: 1.55 },
  featNoteBy: { color: C.muted, fontSize: 12 },
  featMeta: { fontSize: 12.5, color: C.muted, marginTop: "auto", paddingTop: 8, display: "inline-flex", alignItems: "center", gap: 12 },
  // 다크 무대 위 텍스트 오버라이드
  featBuilderStage: { color: "#A8A29E" },
  featTitleStage: { color: "#FAFAF9" },
  featDescStage: { color: "#D6D3D1" },
  featNoteStage: { color: "#BFCBD6" },
  featNoteByStage: { color: "#8A857F" },
  featMetaStage: { color: "#A8A29E" },
  // ── 썸네일 ──
  thumbImg: { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" },
  thumbPreviewWrap: { display: "flex", alignItems: "flex-end", gap: 10, marginTop: 10 },
  thumbPreview: { width: 180, height: 95, objectFit: "cover", borderRadius: 8, border: `1px solid ${C.line}` },
  // ── GitHub 배지 ──
  badgeBox: { background: C.paperAlt, border: `1px solid ${C.line}`, borderRadius: 10, padding: 14, display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" },
  badgeHint: { fontSize: 12, color: C.sub, margin: 0, lineHeight: 1.5 },
  badgeCopy: { background: C.paper, border: `1px solid ${C.lineStrong}`, borderRadius: 8, padding: "7px 12px", fontSize: 12.5, fontWeight: 500, color: C.ink, cursor: "pointer" },

  adminLoginWrap: { maxWidth: 420, margin: "40px auto 0", textAlign: "center" },
  adminLockBig: { fontSize: 44, marginBottom: 8 },
  adminHead: { display: "flex", justifyContent: "space-between", alignItems: "center" },
  catAdminRow: { display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  catAdminChip: { display: "inline-flex", alignItems: "center", gap: 6, background: C.paper, border: `1px solid ${C.line}`, borderRadius: 8, padding: "6px 8px 6px 12px", fontSize: 13, fontWeight: 500, color: C.ink },
  catDel: { background: C.paperAlt, border: `1px solid ${C.line}`, borderRadius: "50%", width: 26, height: 26, fontSize: 11, color: C.sub, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  catAddRow: { display: "flex", gap: 8, alignItems: "center", marginBottom: 4 },
  statGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, marginBottom: 8 },
  statCard: { background: C.paper, border: `1px solid ${C.line}`, borderRadius: 12, padding: "16px 18px" },
  statCardWide: { gridColumn: "1 / -1", background: C.paperAlt, borderColor: C.lineStrong },
  statTop: { display: "flex", alignItems: "center", gap: 7, marginBottom: 10 },
  statIcon: { fontSize: 15, color: C.muted, display: "inline-flex", alignItems: "center" },
  statLabel: { fontSize: 12.5, color: C.sub, fontWeight: 500 },
  statValue: { fontWeight: 600, fontSize: 28, letterSpacing: "-.02em", color: C.ink, lineHeight: 1.1, fontVariantNumeric: "tabular-nums" },
  statHint: { fontSize: 11.5, color: C.muted, marginTop: 4 },
  meTag: { background: C.paperAlt, border: `1px solid ${C.line}`, color: C.sub, borderRadius: 6, fontSize: 10.5, fontWeight: 500, padding: "1px 7px", marginLeft: 6 },
  selfNote: { fontSize: 12, color: C.muted, flexShrink: 0, padding: "8px 4px" },
  adminRow: { display: "flex", alignItems: "center", gap: 12, background: C.paper, border: `1px solid ${C.line}`, borderRadius: 10, padding: "12px 14px", marginBottom: 8 },
  adminRowTitle: { fontSize: 14, fontWeight: 500, color: C.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  adminRowMeta: { fontSize: 12, color: C.muted, marginTop: 3, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" },
  delBtn: { background: C.paper, border: `1px solid ${C.lineStrong}`, borderRadius: 8, padding: "8px 14px", fontSize: 13, color: C.ink, fontWeight: 500, cursor: "pointer", flexShrink: 0 },
  confirmRow: { display: "flex", gap: 6, flexShrink: 0 },
  delConfirm: { background: C.ink, color: "#fff", border: "none", borderRadius: 8, padding: "8px 12px", fontSize: 13, fontWeight: 500, cursor: "pointer" },
  delCancel: { background: C.paper, border: `1px solid ${C.line}`, borderRadius: 8, padding: "8px 12px", fontSize: 13, color: C.sub, cursor: "pointer" },
};
