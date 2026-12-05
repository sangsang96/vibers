// ============================================================
//  /p/:id 공유 링크 처리 (Vercel Serverless Function)
//  · 카카오톡/페북/X 크롤러: 작품별 OG 메타태그가 담긴 HTML을 읽어 미리보기 카드 생성
//  · 사람: 같은 HTML의 스크립트가 즉시 앱(/?p=id)으로 이동시켜 상세 페이지를 연다
//  vercel.json 의 rewrite 가 /p/:id → /api/og?id=:id 로 연결한다.
//  /tool/:slug (예: /tool/cursor) 는 "Cursor로 만든 작품" 모음 공유 링크 → /?tool=slug
// ============================================================

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "https://baxgxvdfifhdyorntgkh.supabase.co";
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || "sb_publishable_vWeRgyY4R2QECHXc4keZ7w__5LNb-ZE";

const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// 앱(App.jsx AI_TOOLS)과 같은 목록. 슬러그 → 표시 이름
const TOOLS = ["Claude Code", "Cursor", "Lovable", "v0", "Bolt", "Replit", "Codex", "ChatGPT", "Gemini", "n8n"];
const slugOf = (t) => t.toLowerCase().replace(/[^a-z0-9가-힣]+/g, "-").replace(/^-|-$/g, "");

async function toolPage(req, res, origin) {
  const slug = String(req.query.tool || "").toLowerCase().replace(/[^a-z0-9가-힣-]/g, "").slice(0, 40);
  const name = TOOLS.find((t) => slugOf(t) === slug) || slug;
  let count = null;
  try {
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/projects?select=id&ai_tools=cs.${encodeURIComponent(JSON.stringify([name]).replace("[", "{").replace("]", "}"))}`,
      { headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, Prefer: "count=exact", Range: "0-0" } }
    );
    const range = r.headers.get("content-range") || ""; // 예: 0-0/7
    if (r.ok && range.includes("/")) count = Number(range.split("/")[1]) || 0;
  } catch { /* 열이 없거나 조회 실패 → 개수 없이 */ }
  const title = `${esc(name)}로 만든 작품 모음 · 바이브스테이지`;
  const desc = count
    ? `${esc(name)}로 만든 작품 ${count}개. 어떤 프롬프트로, 얼마나 걸려서, 어디서 막혔는지까지 구경해보세요.`
    : `${esc(name)}로 만든 작품을 모았습니다. 어떤 프롬프트로, 얼마나 걸려서, 어디서 막혔는지까지 구경해보세요.`;
  const appUrl = `${origin}/?tool=${encodeURIComponent(slug)}`;
  return send(res, { title, desc, image: `${origin}/og-default.png`, url: `${origin}/tool/${slug}`, appUrl });
}

function send(res, { title, desc, image, url, appUrl }) {
  const html = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<meta property="og:type" content="website" />
<meta property="og:site_name" content="바이브스테이지" />
<meta property="og:title" content="${title}" />
<meta property="og:description" content="${desc}" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${image}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${title}" />
<meta name="twitter:description" content="${desc}" />
<meta http-equiv="refresh" content="0;url=${appUrl}" />
</head>
<body>
<script>window.location.replace(${JSON.stringify(appUrl)});</script>
<p style="font-family:sans-serif;padding:24px">이동 중… <a href="${appUrl}">바로 가기</a></p>
</body>
</html>`;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=60, s-maxage=300");
  res.status(200).send(html);
}

export default async function handler(req, res) {
  const origin = `https://${req.headers.host}`;
  if (req.query.tool) return toolPage(req, res, origin);
  const id = String(req.query.id || "").replace(/[^0-9]/g, "");

  let p = null;
  if (id) {
    try {
      const r = await fetch(
        `${SUPABASE_URL}/rest/v1/projects?id=eq.${id}&select=title,story,thumb,builder`,
        { headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` } }
      );
      const rows = await r.json();
      p = Array.isArray(rows) ? rows[0] : null;
    } catch { /* 조회 실패 시 기본 OG로 */ }
  }

  const title = p ? `${esc(p.title)} · 바이브스테이지` : "바이브스테이지: 만든 거, 일단 자랑부터";
  const desc = p
    ? esc((p.story || "").slice(0, 120)) + (p.builder ? ` (@${esc(p.builder)})` : "")
    : "AI로 만든 작품을 무대에 올리고, 어떤 도구로 어떻게 만들었는지까지 나누는 쇼케이스.";
  const image = p && p.thumb ? esc(p.thumb) : `${origin}/og-default.png`;
  const appUrl = id ? `${origin}/?p=${id}` : origin;
  return send(res, { title, desc, image, url: `${origin}/p/${id}`, appUrl });
}
