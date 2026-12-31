// ============================================================
//  /api/v1 공용 도우미 (밑줄로 시작하는 폴더라 그 자체는 주소가 되지 않는다)
//  서비스 비밀 키를 쓰지 않는다. 공개 키로 Supabase 의 api_* 함수만 부르고,
//  그 함수가 API 키를 확인해 그 사용자 자격으로만 쓴다 (supabase/schema_api.sql, 쿼리12).
// ============================================================
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "https://baxgxvdfifhdyorntgkh.supabase.co";
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || "sb_publishable_vWeRgyY4R2QECHXc4keZ7w__5LNb-ZE";

export const DOCS = "https://vibestage-rho.vercel.app/api-docs.md";

// Authorization: Bearer vs_... 또는 X-API-Key: vs_...
export function keyOf(req) {
  const h = req.headers.authorization || "";
  const m = h.match(/^Bearer\s+(\S+)$/i);
  return (m ? m[1] : req.headers["x-api-key"] || "").trim();
}

export function send(res, status, body) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.status(status).send(JSON.stringify(body));
}

export function fail(res, status, message) {
  send(res, status, { error: message, docs: DOCS });
}

// 본문: Vercel 이 JSON 을 풀어 주지만, 문자열로 오면 직접 푼다
export function bodyOf(req) {
  let b;
  try { b = req.body; } catch { return null; } // Vercel 은 잘못된 JSON 이면 req.body 를 읽는 순간 오류를 던진다
  if (b && typeof b === "object" && !Array.isArray(b)) return b;
  if (typeof b === "string" && b.trim()) {
    try { const j = JSON.parse(b); if (j && typeof j === "object" && !Array.isArray(j)) return j; } catch { /* 아래에서 처리 */ }
  }
  return null;
}

export async function rpc(fn, args) {
  let r;
  try {
    r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
  } catch {
    return { status: 503, error: "데이터베이스에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요." };
  }
  const text = await r.text();
  let j = null;
  try { j = text ? JSON.parse(text) : null; } catch { /* 그대로 둠 */ }
  if (r.ok) return { status: 200, data: j };
  const msg = (j && j.message) || "요청을 처리하지 못했습니다.";
  let status = r.status;
  if (status === 404 && j && j.code === "PGRST202") return { status: 503, error: "API가 아직 준비되지 않았습니다." };
  if (/까지 (올릴|남길) 수 있어요/.test(msg)) status = 429; // 횟수 제한 트리거
  if (status >= 500) return { status, error: "서버 오류가 났습니다. 잠시 뒤 다시 시도해 주세요." };
  return { status, error: msg };
}

export function guard(req, res, methods) {
  if (!methods.includes(req.method)) {
    res.setHeader("Allow", methods.join(", "));
    fail(res, 405, `${methods.join(", ")} 요청만 받습니다.`);
    return null;
  }
  const key = keyOf(req);
  if (!key) { fail(res, 401, "Authorization: Bearer <API 키> 헤더가 필요합니다. 키는 사이트의 내 작품 화면에서 만듭니다."); return null; }
  return key;
}

export const siteOf = (req) => `https://${req.headers.host || "vibestage-rho.vercel.app"}`;
