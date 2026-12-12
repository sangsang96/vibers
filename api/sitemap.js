// ============================================================
//  /sitemap.xml (Vercel Serverless Function)
//  검색엔진이 작품 상세(/p/:id)와 AI 도구 모음(/tool/:slug)을 찾을 수 있게 목록을 만든다.
//  vercel.json 의 rewrite 가 /sitemap.xml → /api/sitemap 으로 연결한다.
//  vercel.json 의 cron 이 매일 한 번 ?keepalive=1 로 호출한다. 무료 Supabase 가
//  한동안 요청이 없으면 프로젝트를 일시 중지하기 때문에, 매일 DB를 한 번 읽어 깨워 둔다.
// ============================================================
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "https://baxgxvdfifhdyorntgkh.supabase.co";
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || "sb_publishable_vWeRgyY4R2QECHXc4keZ7w__5LNb-ZE";
const TOOLS = ["Claude Code", "Cursor", "Lovable", "v0", "Bolt", "Replit", "Codex", "ChatGPT", "Gemini", "n8n"];
const slugOf = (t) => t.toLowerCase().replace(/[^a-z0-9가-힣]+/g, "-").replace(/^-|-$/g, "");

export default async function handler(req, res) {
  const origin = `https://${req.headers.host}`;
  let rows = [];
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/projects?select=id,created_at&order=id.desc&limit=5000`,
      { headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` } });
    const j = await r.json();
    if (Array.isArray(j)) rows = j;
  } catch { /* 조회 실패 시 기본 주소만 */ }
  let posts = [];
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/posts?select=id,updated_at&order=id.desc&limit=5000`,
      { headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` } });
    const j = await r.json();
    if (Array.isArray(j)) posts = j; // 쿼리11 전에는 오류 객체가 와서 건너뜀
  } catch { /* 이야기 표가 아직 없으면 생략 */ }
  const url = (loc, lastmod) => `  <url><loc>${loc}</loc>${lastmod ? `<lastmod>${String(lastmod).slice(0, 10)}</lastmod>` : ""}</url>`;
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    url(`${origin}/`),
    ...rows.map((p) => url(`${origin}/p/${p.id}`, p.created_at)),
    ...posts.map((x) => url(`${origin}/?post=${x.id}`, x.updated_at)),
    ...TOOLS.map((t) => url(`${origin}/tool/${slugOf(t)}`)),
    "</urlset>",
  ].join("\n");
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", req.query && req.query.keepalive ? "no-store" : "public, max-age=300, s-maxage=3600");
  res.status(200).send(xml);
}
