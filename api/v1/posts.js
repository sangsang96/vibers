// POST /api/v1/posts  이야기(글) 올리기
import { guard, rpc, send, fail, bodyOf, siteOf } from "../_lib/vs.js";

export default async function handler(req, res) {
  const key = guard(req, res, ["POST"]);
  if (!key) return;
  const p = bodyOf(req);
  if (!p) return fail(res, 400, "본문은 JSON 객체여야 합니다. Content-Type: application/json 을 확인해 주세요.");
  const r = await rpc("api_publish_post", { p_key: key, p });
  if (r.error) return fail(res, r.status, r.error);
  const id = r.data && r.data.id;
  send(res, 201, { id, url: `${siteOf(req)}/?post=${id}` });
}
