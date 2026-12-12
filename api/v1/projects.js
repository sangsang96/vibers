// POST  /api/v1/projects        작품 올리기
// PATCH /api/v1/projects?id=N   내 작품 고치기 (보낸 항목만 바뀜)
import { guard, rpc, send, fail, bodyOf, siteOf } from "../_lib/vs.js";

export default async function handler(req, res) {
  const key = guard(req, res, ["POST", "PATCH"]);
  if (!key) return;
  const p = bodyOf(req);
  if (!p) return fail(res, 400, "본문은 JSON 객체여야 합니다. Content-Type: application/json 을 확인해 주세요.");
  let r;
  if (req.method === "POST") {
    r = await rpc("api_publish_project", { p_key: key, p });
  } else {
    const id = Number((req.query && req.query.id) || p.id);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 400, "고칠 작품 번호를 ?id=N 으로 알려 주세요.");
    delete p.id;
    r = await rpc("api_update_project", { p_key: key, p_id: id, p });
  }
  if (r.error) return fail(res, r.status, r.error);
  const id = r.data && r.data.id;
  send(res, req.method === "POST" ? 201 : 200, { id, url: `${siteOf(req)}/p/${id}` });
}
