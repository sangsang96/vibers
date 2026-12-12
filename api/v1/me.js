// GET /api/v1/me : 키 확인, 내 닉네임과 작품 목록, 고를 수 있는 용도(cat)와 형태(form)
import { guard, rpc, send, fail } from "../_lib/vs.js";

export default async function handler(req, res) {
  const key = guard(req, res, ["GET"]);
  if (!key) return;
  const r = await rpc("api_me", { p_key: key });
  if (r.error) return fail(res, r.status, r.error);
  send(res, 200, r.data);
}
