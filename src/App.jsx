import React, { useState, useMemo, useEffect, useRef } from "react";
import { supabase, isMock } from "./lib/supabase";
import * as db from "./lib/db";
import { LegalModal } from "./legal.jsx";
import {
  Heart, ChatCircle, Play, BookmarkSimple, Bell, GithubLogo, LinkSimple,
  Check, LockKey, Prohibit, Users, Package, X, MagnifyingGlass, ArrowSquareOut,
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

// 카테고리는 이제 관리자가 편집 가능 → DB에서 불러옴. 이건 기본값(폴백).
const DEFAULT_CATS = ["웹앱", "모바일", "자동화/봇", "크롬확장", "AI도구", "기타"];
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
  const [sel, setSel] = useState(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("전체");
  const [toast, setToast] = useState("");
  const [liked, setLiked] = useState({});      // { [작품id]: true } — 내가 누른 작품
  const [saved, setSaved] = useState({});       // { [작품id]: true } — 내가 보관한 작품
  const [cats, setCats] = useState(DEFAULT_CATS); // 카테고리 목록(관리자 편집)
  const [comments, setComments] = useState({}); // { [작품id]: [{id, who, text}] }
  const [authNext, setAuthNext] = useState(null); // 로그인 후 돌아갈 view
  const [stats, setStats] = useState(null);   // 관리자 통계
  const [users, setUsers] = useState([]);     // 관리자: 사용자 목록
  const [adminComments, setAdminComments] = useState([]); // 관리자: 전체 댓글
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
  const ROUTE_VIEWS = ["feed", "saved", "mine", "noti", "admin", "share", "auth"];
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
    }
    const v = sp.get("v");
    setView(ROUTE_VIEWS.includes(v) ? v : "feed");
  };

  // 화면 상태 → URL
  useEffect(() => {
    if (!routeReady.current) return;
    if (popNav.current) { popNav.current = false; return; }
    const url = view === "detail" && sel ? `/?p=${sel.id}` : view === "feed" ? "/" : `/?v=${view}`;
    if (window.location.pathname + window.location.search !== url) window.history.pushState(null, "", url);
  }, [view, sel]);

  // 뒤로가기/앞으로가기 → URL을 다시 읽어 화면 복원
  useEffect(() => {
    const onPop = () => { popNav.current = true; applyLocation(itemsRef.current); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // 작품 목록은 처음 한 번 서버에서 불러온다. 로드 후 현재 URL에 맞는 화면을 연다.
  useEffect(() => {
    let active = true;
    db.fetchProjects()
      .then((rows) => {
        if (!active) return;
        setItems(rows);
        applyLocation(rows);
      })
      .catch(() => { if (active) flash("작품을 불러오지 못했습니다. (테이블이 생성됐는지 확인)", "error"); });
    db.fetchCategories().then((cs) => { if (active && cs.length) setCats(cs); }).catch(() => {});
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
      flash("이번 주의 무대를 지정했습니다 🎪");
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

  // 관리자 전용: 작품 삭제 (UI 게이트 + 서버 RLS 정책으로 이중 보호)
  const deleteItem = async (id) => {
    try { await db.deleteProject(id); }
    catch { flash("삭제에 실패했습니다 (권한 확인)", "error"); return; }
    setItems((it) => it.filter((p) => p.id !== id));
    setComments((cs) => { const n = { ...cs }; delete n[id]; return n; });
    flash("작품을 삭제했습니다");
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

  // 관리자 화면에 들어오고 권한이 있을 때만 통계·사용자 목록을 불러온다.
  const loadAdminData = () => {
    db.fetchStats().then(setStats).catch(() => {});
    db.fetchUsers().then(setUsers).catch(() => {});
    db.fetchAllComments().then(setAdminComments).catch(() => {});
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

  const filtered = useMemo(() =>
    items.filter((p) => {
      if (cat !== "전체" && p.cat !== cat) return false;
      if (q && !(p.title + p.story + p.stacks.join(" ")).toLowerCase().includes(q.toLowerCase())) return false;
      return true;
    }), [items, cat, q]);

  // 한 사람당 한 번: 이미 눌렀으면 취소(-1), 아니면 +1 (로그인 필요)
  // 화면을 먼저 바꾸고(낙관적), 서버 반영이 실패하면 되돌린다.
  const like = (id) => {
    if (!requireAuth("feed")) return;
    const on = !!liked[id];
    setItems((it) => it.map((p) => p.id === id ? { ...p, likes: p.likes + (on ? -1 : 1) } : p));
    setLiked((lk) => { const n = { ...lk }; if (on) delete n[id]; else n[id] = true; return n; });
    db.toggleLike(id, user.id, on).catch(() => {
      setItems((it) => it.map((p) => p.id === id ? { ...p, likes: p.likes + (on ? 1 : -1) } : p));
      setLiked((lk) => { const n = { ...lk }; if (on) n[id] = true; else delete n[id]; return n; });
      flash("좋아요 처리에 실패했습니다", "error");
    });
  };

  // 보관함 저장/해제 (로그인 필요) — 화면 먼저 바꾸고 서버 반영
  const toggleSave = (id) => {
    if (!requireAuth("feed")) return;
    const on = !!saved[id];
    setSaved((s) => { const n = { ...s }; if (on) delete n[id]; else n[id] = true; return n; });
    db.toggleBookmark(id, user.id, on).catch(() => {
      setSaved((s) => { const n = { ...s }; if (on) n[id] = true; else delete n[id]; return n; });
      flash("보관 처리에 실패했습니다", "error");
    });
    flash(on ? "보관함에서 뺐어요" : "보관함에 담았어요");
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

  const addComment = async (id, text) => {
    if (!requireAuth("detail")) return;
    try {
      const row = await db.addComment(id, user.id, username, text);
      setComments((cs) => ({ ...cs, [id]: [...(cs[id] || []), row] }));
      setItems((it) => it.map((p) => p.id === id ? { ...p, comments: p.comments + 1 } : p));
    } catch { flash("댓글 등록에 실패했습니다", "error"); }
  };

  // 데모/깃허브 버튼 클릭 측정 — 화면 카운트를 먼저 올리고 서버에 기록
  const trackClick = (p, kind) => {
    const key = kind === "demo" ? "demo_clicks" : "github_clicks";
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
        onBell={openNoti} unread={unread}
      />
      <main id="main" style={S.main}>
        {view === "feed" && (
          <Feed list={filtered} q={q} setQ={setQ} cat={cat} setCat={setCat} cats={cats}
            onOpen={openDetail} onLike={like} liked={liked} onSave={toggleSave} saved={saved} total={items.length}
            featured={
              // 관리자 픽 우선, 없으면 최신 작품이 자동으로 무대에 오른다 (무대는 비워두지 않는다)
              [...items].filter((p) => p.featured_at).sort((a, b) => new Date(b.featured_at) - new Date(a.featured_at))[0]
              || [...items].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))[0]
            } />
        )}
        {view === "noti" && <Noti list={notis} onBrowse={() => setView("feed")} onOpen={(pid) => { const p = items.find((x) => x.id === pid); if (p) openDetail(p); }} />}
        {view === "saved" && (
          <Bookmarks list={items.filter((p) => saved[p.id])} onOpen={openDetail} onBrowse={() => setView("feed")}
            onLike={like} liked={liked} onSave={toggleSave} saved={saved} />
        )}
        {view === "detail" && sel && (
          <Detail p={items.find((x) => x.id === sel.id) || sel} onBack={() => setView("feed")}
            onLike={like} liked={liked} comments={comments[sel.id] || []} onComment={addComment}
            onTrack={trackClick} isMobile={isMobile} canWrite={!!user}
            isOwner={!!user && (items.find((x) => x.id === sel.id) || sel).builder === username}
            onSave={toggleSave} isSaved={!!saved[sel.id]} />
        )}
        {view === "auth" && (
          <Auth onDone={() => { setView(authNext || "feed"); setAuthNext(null); flash("환영합니다 🎉"); }}
            onCancel={() => setView("feed")} onOpenLegal={setLegalDoc} />
        )}
        {view === "share" && (
          <Share builder={username} cats={cats} onSubmit={async (proj) => {
            try {
              const row = await db.insertProject({ ...proj, hue: (proj.title.length * 37) % 360 }, user.id);
              setItems((ps) => [row, ...ps]);
              flash("작품이 피드에 공개됐습니다 🎉"); setView("feed");
            } catch { flash("작품 공개에 실패했습니다", "error"); }
          }} />
        )}
        {view === "mine" && <Mine items={items} username={username} onShare={() => requireAuth("share") && setView("share")} />}
        {view === "admin" && (
          <Admin isAdmin={isAdmin} user={user} onGoLogin={() => { setAuthNext("admin"); setView("auth"); }}
            items={items} allComments={adminComments} onDeleteItem={deleteItem} onDeleteComment={deleteComment}
            stats={stats} users={users} onDeleteUser={deleteUser}
            cats={cats} onAddCat={addCat} onDeleteCat={deleteCat} onPickFeatured={pickFeatured} />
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
      {legalDoc && <LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} />}
      <footer style={S.footer}>
        공유, 데모, 오픈소스는 전부 무료. 상업적 이용은 빌더에게 수익이 돌아가는 방식으로 준비 중이에요.
        <div style={S.footerLinks}>
          <button onClick={() => setLegalDoc("terms")} style={S.footerLink} className="link">이용약관</button>
          <span style={S.footerSep}>·</span>
          <button onClick={() => setLegalDoc("privacy")} style={S.footerLink} className="link">개인정보처리방침</button>
          <span style={S.footerSep}>·</span>
          <button onClick={() => setView("admin")} style={S.footerAdmin} className="link">관리자</button>
        </div>
      </footer>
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

function Header({ view, setView, savedCount, user, username, isAdmin, onShare, onLogout, onLogin, onBell, unread }) {
  const compact = useIsMobile(560); // 좁은 화면에선 라벨을 줄여 헤더 넘침 방지
  const Tab = ({ id, label, badge }) => (
    <button onClick={() => setView(id)} className="tab" aria-current={view === id ? "page" : undefined}
      style={{ ...S.tab, ...(view === id ? S.tabActive : {}) }}>
      {label}{badge ? <span style={S.badge}>{badge}</span> : null}
    </button>
  );
  return (
    <header style={S.header} className="header-blur">
      <div style={S.headerTop}>
        <a href="/" style={S.brand} onClick={(e) => { e.preventDefault(); setView("feed"); }}>
          <span style={S.brandMark} aria-hidden="true">◧</span>
          <span style={S.brandName}>바이브스테이지</span>
          <span style={S.brandSub} className="brand-sub">/ stage</span>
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
        <Tab id="mine" label="내 작품" />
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

function Noti({ list, onOpen, onBrowse }) {
  return (
    <div style={S.formWrap} className="rise">
      <h1 style={S.formH1} className="rise-1">알림</h1>
      <p style={S.formSub} className="rise-2">내 작품에 달린 반응이 여기에 모여요.</p>
      {list.length === 0 ? (
        <div style={S.empty}>
          아직 알림이 없습니다. 작품을 무대에 올리면 반응이 도착해요.
          <div style={{ marginTop: 14 }}>
            <button className="chip" style={S.catChip} onClick={onBrowse}>쇼케이스 둘러보기</button>
          </div>
        </div>
      ) : list.map((n) => (
        <a key={n.id} href={n.project_id ? `/?p=${n.project_id}` : "/"}
          style={{ ...S.notiRow, color: "inherit", textDecoration: "none", ...(n.is_read ? {} : S.notiUnread) }}
          onClick={(e) => { e.preventDefault(); if (n.project_id) onOpen(n.project_id); }}>
          <span style={S.notiIcon} aria-hidden="true">{n.type === "like" ? <Heart size={16} weight="fill" /> : <ChatCircle size={16} weight="fill" />}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={S.notiText}>
              <b>@{n.actor_username}</b>님이 <b>{n.project_title}</b>에
              {n.type === "like" ? " 좋아요를 눌렀어요" : " 댓글을 남겼어요"}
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

function Feed({ list, q, setQ, cat, setCat, cats, onOpen, onLike, liked, onSave, saved, total, featured }) {
  const chips = ["전체", ...cats];
  return (
    <div>
      <section style={S.hero} className="rise" >
        <h1 style={S.h1} className="rise-1">내가 만든 거,<br /><em style={S.em} className="hl-sweep">일단 자랑부터.</em></h1>
        <p style={S.heroP} className="rise-2">
          바이브 코딩 작품을 무대에 올리고, 서로 데모를 써보고, 오픈소스로 가져가세요. 전부 무료예요.
        </p>
        <div className="rise-3">
          <div style={S.searchWrap}>
            <MagnifyingGlass size={16} color={C.muted} style={S.searchIcon} aria-hidden="true" />
            <input style={S.search} type="search" enterKeyHint="search" placeholder="검색: 자동화, 대시보드, n8n…" aria-label="작품 검색"
              value={q} onChange={(e) => setQ(e.target.value)} />
            {q && (
              <button onClick={() => setQ("")} style={S.searchClear} className="chip" aria-label="검색어 지우기"><X size={13} /></button>
            )}
          </div>
          <div style={S.cats}>
            {chips.map((c) => (
              <button key={c} onClick={() => setCat(c)} className="chip" aria-pressed={cat === c}
                style={{ ...S.catChip, ...(cat === c ? S.catChipActive : {}) }}>
                {c}{c === "전체" && total > 0 ? ` ${total}` : ""}
              </button>
            ))}
          </div>
        </div>
      </section>

      {featured && (
        <section style={S.featWrap} className="rise-2">
          <div style={S.featLabel}>이번 주의 무대</div>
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
              {featured.featured_note && (
                <p style={{ ...S.featNote, ...S.featNoteStage }}>“{featured.featured_note}” <span style={{ ...S.featNoteBy, ...S.featNoteByStage }}>- 운영자 코멘트</span></p>
              )}
              <span style={{ ...S.featMeta, ...S.featMetaStage }}>
                <span style={S.metaItem}><Heart size={13} weight="fill" /> {featured.likes}</span>
                <span style={S.metaItem}><ChatCircle size={13} weight="fill" /> {featured.comments}</span>
                <span style={S.metaItem}><Play size={13} weight="fill" /> {featured.demo_clicks || 0}</span>
              </span>
            </div>
          </a>
        </section>
      )}

      <section style={S.grid}>
        {/* 무대에 오른 작품은 그리드에서 제외 — 같은 작품이 연달아 두 번 보이는 것 방지 */}
        {list.filter((p) => !featured || p.id !== featured.id).map((p, i) => (
          <Card key={p.id} p={p} i={i} onOpen={onOpen} onLike={onLike} isLiked={!!liked[p.id]}
            onSave={onSave} isSaved={!!saved[p.id]} />
        ))}
        {list.length === 0 && (
          <div style={{ ...S.empty, gridColumn: "1 / -1" }}>
            조건에 맞는 작품이 없습니다.
            {(q || cat !== "전체") && (
              <div style={{ marginTop: 14 }}>
                <button className="chip" style={S.catChip} onClick={() => { setQ(""); setCat("전체"); }}>검색·필터 초기화</button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

// 마우스 추적 글로우+틸트 — 호버 가능한 기기 & 모션 허용 사용자에게만
const FANCY_HOVER = typeof window !== "undefined"
  && window.matchMedia("(hover: hover)").matches
  && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function Card({ p, i, onOpen, onLike, isLiked, onSave, isSaved }) {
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
  return (
    <article ref={cardRef} onMouseMove={onMove} onMouseLeave={onLeave}
      style={{ ...S.card, animationDelay: `${Math.min(i, 8) * 70}ms`, position: "relative" }} className="card card-rise">
      <div className="card-glow" />
      <a href={`/?p=${p.id}`} style={S.cardLink} onClick={(e) => { e.preventDefault(); onOpen(p); }}>
        <div style={{ ...S.cardThumb, background: p.thumb ? thumbGrad(p.hue) : coverGrad(p.hue) }}>
          {p.thumb && <img src={p.thumb} alt={p.title} style={S.thumbImg} loading="lazy" />}
          <span style={S.thumbCat}>{p.cat}</span>
          {/* 썸네일이 없으면 제목 포스터 — 작품마다 다른 색 무대 위에 제목이 조명을 받는다 */}
          {!p.thumb && <span style={{ ...S.coverTitle, color: coverInk(p.hue) }} aria-hidden="true">{p.title}</span>}
          {p.github
            ? <span style={S.freeBadge}>오픈소스</span>
            : <span style={S.viewBadge}>구경용 공개</span>}
        </div>
        <div style={S.cardBody}>
          <div style={S.builderRow}>@{p.builder}</div>
          <h3 style={S.cardTitle}>{p.title}</h3>
          <p style={S.cardDesc}>{p.story}</p>
          <div style={S.tagRow}>{p.stacks.map((s) => <span key={s} style={S.tag}>{s}</span>)}</div>
        </div>
      </a>
      <div style={S.cardFoot}>
        <div style={S.footLeft}>
          <button className="reactBtn" aria-pressed={isLiked} aria-label={isLiked ? `좋아요 취소 (현재 ${p.likes}개)` : `좋아요 (현재 ${p.likes}개)`}
            style={{ ...S.reactBtn, color: isLiked ? C.accentDark : C.sub, fontWeight: isLiked ? 700 : 600 }} onClick={doLike}>
            <span style={{ position: "relative", display: "inline-flex" }}>
              <Heart size={15} weight={isLiked ? "fill" : "regular"} />
              {burst && <span style={S.heartBurst} className="burst"><Heart size={15} weight="fill" /></span>}
            </span> {p.likes}
          </button>
          <button className="reactBtn" aria-pressed={isSaved} aria-label={isSaved ? "보관함에서 빼기" : "보관함에 담기"} title={isSaved ? "보관함에서 빼기" : "보관함에 담기"}
            style={{ ...S.reactBtn, color: isSaved ? C.accentDark : C.sub, fontWeight: isSaved ? 700 : 600 }} onClick={doSave}>
            <BookmarkSimple size={15} weight={isSaved ? "fill" : "regular"} /> 보관
          </button>
        </div>
        <span style={S.meta} aria-label={`댓글 ${p.comments}개, 데모 체험 ${p.demo_clicks || 0}회`}>
          <span style={S.metaItem} aria-hidden="true"><ChatCircle size={13} /> {p.comments}</span>
          <span style={S.metaItem} aria-hidden="true"><Play size={13} /> {p.demo_clicks || 0}</span>
        </span>
      </div>
    </article>
  );
}

function Bookmarks({ list, onOpen, onLike, liked, onSave, saved, onBrowse }) {
  return (
    <div className="rise">
      <h1 style={S.formH1} className="rise-1">보관함</h1>
      <p style={S.formSub} className="rise-2">나중에 써볼 작품을 담아두는 곳. 카드의 보관 버튼으로 추가할 수 있어요.</p>
      {list.length === 0 ? (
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
              onSave={onSave} isSaved={!!saved[p.id]} />
          ))}
        </section>
      )}
    </div>
  );
}

function Detail({ p, onBack, onLike, liked, comments, onComment, onTrack, isMobile, canWrite, onSave, isSaved, isOwner }) {
  const isLiked = !!liked[p.id];
  // 탭 제목·브라우저 기록에 작품 이름이 남도록
  useEffect(() => {
    const prev = document.title;
    document.title = `${p.title} · 바이브스테이지`;
    return () => { document.title = prev; };
  }, [p.title]);
  const [showCmt, setShowCmt] = useState(false);
  const [draft, setDraft] = useState("");
  const [copied, setCopied] = useState("");
  const cmtRef = useRef(null);

  const openComment = () => {
    setShowCmt(true);
    setTimeout(() => cmtRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
    setTimeout(() => cmtRef.current?.focus(), 200);
  };
  const submit = () => {
    if (!draft.trim()) return;
    onComment(p.id, draft.trim());
    setDraft("");
  };

  // 데스크톱: 본문(위·아래) | 사이드바 2단. 모바일: 소개 → 사이드바 정보 → 스택·댓글 순서로 한 줄.
  // (예전엔 모바일에서 사이드바가 맨 위로 올라가 제목이 750px 아래에 묻혔다)
  const gridStyle = isMobile ? S.detailStack : S.detailGrid;
  const asideStyle = isMobile
    ? { ...S.buyBox, position: "static", top: "auto", boxShadow: "none", order: 1, padding: 18 }
    : { ...S.buyBox, gridColumn: 2, gridRow: "1 / span 2" };

  const demoLink = (style, freePill) => (
    <a href={p.demo} target="_blank" rel="noreferrer" style={style} className="cta"
      onClick={() => onTrack(p, "demo")}>
      <Play size={15} weight="fill" /> 라이브 데모 체험 <ArrowSquareOut size={14} aria-hidden="true" />
      {freePill && <span style={S.freePill}>무료</span>}
      <span className="sr-only">(새 탭에서 열림)</span>
    </a>
  );
  const ghLink = (style, iconOnly) => (
    <a href={p.github} target="_blank" rel="noreferrer" style={style} className="cta"
      onClick={() => onTrack(p, "github")} aria-label={iconOnly ? "GitHub 소스 보기 (새 탭)" : undefined}>
      <GithubLogo size={iconOnly ? 18 : 15} />{!iconOnly && <> GitHub 소스 보기 <span style={S.osPill}>오픈소스</span></>}
    </a>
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
          <div style={S.builderRow} className="rise-2">@{p.builder} 의 작품 · {p.cat}</div>
          <h1 style={S.detailTitle} className="rise-2">{p.title}</h1>
          <p style={S.detailDesc} className="rise-3">{p.story}</p>
          <div style={S.reactBar} className="rise-3">
            <button className="reactBtnLg" aria-pressed={isLiked}
              style={{ ...S.reactBtnLg, background: isLiked ? C.accentDark : C.paper, color: isLiked ? "#fff" : C.ink, borderColor: isLiked ? C.accentDark : C.line }}
              onClick={() => onLike(p.id)}>
              <Heart size={15} weight={isLiked ? "fill" : "regular"} /> 좋아요 {p.likes}
            </button>
            <button className="reactBtnLg" style={S.reactBtnLg} onClick={openComment}><ChatCircle size={15} /> 댓글 {p.comments}</button>
            <button className="reactBtnLg" aria-pressed={isSaved}
              style={{ ...S.reactBtnLg, background: isSaved ? C.accentDark : C.paper, color: isSaved ? "#fff" : C.ink, borderColor: isSaved ? C.accentDark : C.line }}
              onClick={() => onSave(p.id)}>
              <BookmarkSimple size={15} weight={isSaved ? "fill" : "regular"} /> {isSaved ? "보관됨" : "보관하기"}
            </button>
            <button className="reactBtnLg" style={S.reactBtnLg}
              onClick={() => copyText(`${window.location.origin}/p/${p.id}`, setCopied, "link")}>
              {copied === "link" ? <><Check size={15} /> 복사됨</> : <><LinkSimple size={15} /> 링크 공유</>}
            </button>
          </div>
        </div>

        <div style={isMobile ? { order: 2 } : { gridColumn: 1, gridRow: 2 }}>
          <h2 style={S.secTitle}>기술 스택</h2>
          <div style={S.tagRow}>{p.stacks.map((s) => <span key={s} style={S.tag}>{s}</span>)}</div>

          <h2 style={S.secTitle}>댓글 {p.comments}</h2>
          <div style={S.cmtInputRow}>
            <input ref={cmtRef} style={{ ...S.in, flex: 1 }} value={draft} aria-label="댓글 입력"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && submit()}
              placeholder={canWrite ? "댓글을 남겨보세요" : "댓글을 쓰려면 로그인하세요"} />
            <button onClick={submit} disabled={!draft.trim()} style={{ ...S.cta, opacity: draft.trim() ? 1 : 0.45 }} className="cta">등록</button>
          </div>
          {comments.map((c) => (
            <div key={c.id} style={S.comment}><b>@{c.who}</b> {c.text}</div>
          ))}
          {comments.length === 0 && <p style={S.empty}>첫 댓글을 남겨보세요.</p>}
        </div>

        <aside style={asideStyle} className="rise-2">
          {/* 모바일에선 데모·소스 버튼이 하단 고정 바로 내려간다 (엄지 닿는 곳) */}
          {!isMobile && demoLink(S.demoBtn, true)}
          {!isMobile && (p.github ? ghLink(S.ghBtn) : (
            <div style={S.noGh}>빌더가 아직 GitHub 링크를 공개하지 않았어요.</div>
          ))}
          <div style={{ ...S.clickRow, ...(isMobile ? { marginTop: 0, paddingTop: 0, borderTop: "none" } : {}) }}>
            <span style={S.clickStat}><Play size={12} /> 데모 체험 <b>{(p.demo_clicks || 0).toLocaleString("ko-KR")}</b>회</span>
            <span style={S.clickStat}><GithubLogo size={12} /> 소스 방문 <b>{(p.github_clicks || 0).toLocaleString("ko-KR")}</b>회</span>
          </div>
          {isMobile && !p.github && <div style={S.noGh}>빌더가 아직 GitHub 링크를 공개하지 않았어요.</div>}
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
              구경·데모 체험·오픈소스 활용까지 전부 <b>무료</b>입니다.
              <b> 상업적 이용</b>은 빌더 @{p.builder} 에게 수익이 정산되는 방식으로 준비 중이에요.
            </div>
          </div>
        </aside>
      </div>
      {isMobile && (
        <div style={S.bottomBar}>
          {demoLink(S.bottomCta)}
          {p.github && ghLink(S.bottomGh, true)}
        </div>
      )}
    </div>
  );
}

function Share({ onSubmit, builder, cats }) {
  const [f, setF] = useState({ title: "", cat: cats[0] || "웹앱", story: "", demo: "", github: "", sns: [""], stacks: [], thumb: "" });
  const [thumbBusy, setThumbBusy] = useState(false);
  const [thumbErr, setThumbErr] = useState("");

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
  // 작성 중 새로고침·창 닫기 시 입력 유실 경고 (내용이 하나라도 있으면)
  const dirty = !!(f.title || f.story || f.demo || f.github || f.thumb || f.stacks.length || f.sns.some(Boolean));
  useEffect(() => {
    if (!dirty) return;
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const toggleStack = (s) => setF((st) => ({ ...st, stacks: st.stacks.includes(s) ? st.stacks.filter((x) => x !== s) : [...st.stacks, s] }));
  const setSns = (i, v) => setF((s) => ({ ...s, sns: s.sns.map((x, idx) => idx === i ? v : x) }));
  const addSns = () => setF((s) => ({ ...s, sns: [...s.sns, ""] }));
  const removeSns = (i) => setF((s) => ({ ...s, sns: s.sns.filter((_, idx) => idx !== i) }));
  const demoOk = /^https?:\/\/.+\..+/.test(f.demo.trim());
  const valid = f.title.trim() && f.story.trim() && demoOk && f.stacks.length;
  return (
    <div style={S.formWrap} className="rise">
      <h1 style={S.formH1} className="rise-1">작품 자랑하기</h1>
      <p style={S.formSub} className="rise-2">
        공유는 무료입니다. GitHub 링크를 남기면 <b>오픈소스</b> 배지가 붙고, 다른 회원이 소스를 가져가 쓸 수 있어요. (게시자: @{builder})
      </p>
      <div className="rise-3">
        <Field label="제목"><input style={S.in} value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="예: 구독 해지 방어 대시보드" /></Field>
        <Field label="카테고리"><select style={S.in} value={f.cat} onChange={(e) => set("cat", e.target.value)}>{cats.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="메이킹 스토리 (왜, 어떻게 만들었나)"><textarea style={{ ...S.in, minHeight: 90 }} value={f.story} onChange={(e) => set("story", e.target.value)} placeholder="자랑 포인트, 만든 계기, 핵심 기능을 자유롭게 적어주세요." /></Field>
        <Field label="라이브 데모 URL (필수)">
          <input style={{ ...S.in, borderColor: f.demo && !demoOk ? C.danger : undefined }} type="url" inputMode="url" spellCheck={false} value={f.demo}
            aria-invalid={f.demo && !demoOk ? true : undefined} aria-describedby={f.demo && !demoOk ? "demo-err" : undefined}
            onChange={(e) => set("demo", e.target.value)} placeholder="https://…" />
          {f.demo && !demoOk && <span id="demo-err" style={S.errText}>올바른 URL 형식이 아닙니다.</span>}
        </Field>
        <Field label="GitHub 링크 (선택) - 남기면 '오픈소스' 배지가 붙어요">
          <input style={S.in} type="url" inputMode="url" spellCheck={false} value={f.github} onChange={(e) => set("github", e.target.value)} placeholder="https://github.com/username/repo" />
        </Field>
        <Field label="썸네일 스크린샷 (권장 1200×630 · 2MB 이하 · 카톡/SNS 공유 미리보기에 사용)">
          <input type="file" accept="image/*" onChange={onThumbFile} style={S.in} disabled={thumbBusy} />
          {thumbBusy && <span style={S.note}>업로드 중…</span>}
          {thumbErr && <span style={S.errText}>{thumbErr}</span>}
          {f.thumb && (
            <div style={S.thumbPreviewWrap}>
              <img src={f.thumb} alt="썸네일 미리보기" style={S.thumbPreview} />
              <button className="chip" style={S.delCancel} onClick={() => set("thumb", "")}>제거</button>
            </div>
          )}
        </Field>
        <Field label="SNS">
          {f.sns.map((url, i) => (
            <div key={i} style={S.snsRow}>
              <input style={{ ...S.in, flex: 1 }} type="url" inputMode="url" spellCheck={false} value={url} onChange={(e) => setSns(i, e.target.value)} placeholder="https://x.com/… 인스타·유튜브 등" />
              {f.sns.length > 1 && (
                <button onClick={() => removeSns(i)} style={S.snsDel} className="chip" aria-label="삭제"><X size={13} /></button>
              )}
            </div>
          ))}
          <button onClick={addSns} style={S.snsAdd} className="chip">+ SNS 추가</button>
        </Field>
        <Field label="기술 스택">
          <div style={S.tagRow}>{STACKS.map((s) => (
            <button key={s} onClick={() => toggleStack(s)} className="chip" aria-pressed={f.stacks.includes(s)} style={{ ...S.catChip, ...(f.stacks.includes(s) ? S.catChipActive : {}) }}>{s}</button>
          ))}</div>
        </Field>
        <button disabled={!valid || thumbBusy} onClick={() => onSubmit({
          title: f.title.trim(), cat: f.cat, story: f.story.trim(), demo: f.demo.trim(),
          github: f.github.trim(), sns: f.sns.map((s) => s.trim()).filter(Boolean),
          stacks: f.stacks, builder: builder || "me",
          ...(f.thumb ? { thumb: f.thumb } : {}), // 쿼리06 실행 전에도 등록이 깨지지 않게 값 있을 때만 포함
        })} style={{ ...S.cta, width: "100%", marginTop: 8, opacity: (valid && !thumbBusy) ? 1 : 0.45 }} className="cta">무대에 올리기</button>
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return <label style={S.field}><span style={S.fieldLabel}>{label}</span>{children}</label>;
}

function Mine({ items, username, onShare }) {
  const mine = items.filter((p) => p.builder === username);
  return (
    <div style={S.formWrap} className="rise">
      <h1 style={S.formH1} className="rise-1">내 작품</h1>
      <p style={S.formSub} className="rise-2">
        다른 회원들이 내 작품을 얼마나 써봤는지 확인하세요. 데모 체험·소스 방문이 실시간으로 집계됩니다.
      </p>
      {mine.length === 0 ? (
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
              <b>{p.title}</b>
              {p.github
                ? <span style={S.statusChip}>오픈소스</span>
                : <span style={S.statusChipPend}>구경용 공개</span>}
            </div>
            <div style={S.mineStats}>
              <span style={S.mineStat}><Play size={12} /> 데모 체험 <b>{(p.demo_clicks || 0).toLocaleString("ko-KR")}</b>회</span>
              <span style={S.mineStat}><GithubLogo size={12} /> 소스 방문 <b>{(p.github_clicks || 0).toLocaleString("ko-KR")}</b>회</span>
              <span style={S.mineStat}><Heart size={12} /> 좋아요 <b>{p.likes}</b></span>
              <span style={S.mineStat}><ChatCircle size={12} /> 댓글 <b>{p.comments}</b></span>
            </div>
          </div>
        ))}
    </div>
  );
}

// ── 관리자 콘솔 ─────────────────────────────────────────────
// 더 이상 하드코딩 비밀번호가 없습니다. 권한은 서버의 profiles.role 로만 결정됩니다.
// 실제 삭제 보호는 반드시 Supabase RLS 정책으로 서버에서 한 번 더 막아야 합니다(문서 참고).
function Admin({ isAdmin, user, onGoLogin, items, allComments, onDeleteItem, onDeleteComment, stats, users, onDeleteUser, cats, onAddCat, onDeleteCat, onPickFeatured }) {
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
      <p style={S.note}>매주 월요일에 한 작품을 골라 지정하세요. 홈 최상단 히어로로 노출됩니다.</p>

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
  accentTint: "#DBE0E5",    // 히어로 하이라이트 밑줄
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
  catChip: { background: C.paper, border: `1px solid ${C.line}`, padding: "8px 14px", borderRadius: 8, fontSize: 13, cursor: "pointer", color: C.sub, minHeight: 36 },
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
  secTitle: { fontSize: 12, fontWeight: 500, color: C.muted, textTransform: "uppercase", letterSpacing: ".08em", marginTop: 32, marginBottom: 12 },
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
  gateLabel: { fontSize: 12, fontWeight: 500, color: C.muted, textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 12 },
  gatePrice: { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 0", fontSize: 14, borderBottom: `1px solid ${C.line}` },
  ownedBox: { background: C.paperAlt, border: `1px solid ${C.line}`, color: C.ink, padding: 14, borderRadius: 8, fontSize: 14, fontWeight: 500, textAlign: "center" },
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
  featLabel: { fontSize: 12, fontWeight: 600, color: C.accentDark, textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 10 },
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
