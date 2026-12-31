-- ============================================================
--  쿼리12: 개인 API 키와 외부 등록 API
--  Claude Code 같은 도구가 사용자 대신 작품과 글을 올릴 수 있게 한다.
--
--  설계 요점
--  1) 키 원문은 저장하지 않는다. 발급할 때 한 번만 보여 주고, DB에는 SHA-256 해시만 둔다.
--  2) 서비스 비밀 키(service_role)를 쓰지 않는다. 외부 요청은 공개 키로 아래 api_* 함수만
--     부를 수 있고, 함수가 API 키를 확인한 뒤 그 사용자 자격으로만 쓴다.
--  3) 함수 안에서 요청자를 그 사용자로 바꿔 두므로, 화면에서 올릴 때와 같은 횟수 제한
--     (작품 하루 10개, 글 1분 2편/하루 10편)과 글자 수 제한이 그대로 걸린다.
--  4) 작품의 작성자 표시 이름(builder)을 프로필 닉네임으로 강제한다(사칭 방지, 화면 등록에도 적용).
--  여러 번 실행해도 안전하다. 단, 다시 실행했다면 쿼리13(schema_tryinfo.sql)도 이어서 실행한다(등록 함수가 거기서 새로 정의된다).
-- ============================================================

create extension if not exists pgcrypto with schema extensions;

-- ① 작품이 어디서 올라왔는지 (web/api)
alter table public.projects add column if not exists source text not null default 'web';
alter table public.projects drop constraint if exists projects_source_check;
alter table public.projects add constraint projects_source_check check (source in ('web', 'api'));

-- ② 작성자 표시 이름 사칭 방지: 일반 사용자는 builder 를 자기 닉네임으로만 쓸 수 있다
create or replace function public.projects_set_builder() returns trigger
language plpgsql security definer set search_path = public as $$
declare uname text;
begin
  -- 회원 탈퇴로 builder_id 가 비는 경우, 시스템 작업(auth.uid() 없음), 관리자는 건드리지 않는다
  if new.builder_id is null or auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'UPDATE' then
    new.builder := old.builder;
    new.builder_id := old.builder_id;
    new.source := old.source;
    return new;
  end if;
  select username into uname from public.profiles where id = new.builder_id;
  if uname is not null then new.builder := uname; end if;
  return new;
end; $$;
revoke execute on function public.projects_set_builder() from public, anon, authenticated;
drop trigger if exists projects_set_builder on public.projects;
create trigger projects_set_builder before insert or update on public.projects
  for each row execute function public.projects_set_builder();

-- ③ API 키 표
create table if not exists public.api_keys (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 40),
  prefix       text not null,
  key_hash     text not null unique,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
create index if not exists api_keys_user on public.api_keys (user_id);
alter table public.api_keys enable row level security;
drop policy if exists api_keys_select_own on public.api_keys;
create policy api_keys_select_own on public.api_keys for select to authenticated using (user_id = auth.uid());
-- 해시 열은 본인에게도 내주지 않는다. 쓰기는 아래 함수로만.
revoke all on public.api_keys from anon, authenticated;
grant select (id, name, prefix, created_at, last_used_at, revoked_at) on public.api_keys to authenticated;

-- ④ 키 발급 (로그인한 본인만, 살아 있는 키 5개까지). 원문은 이때 한 번만 돌려준다.
create or replace function public.create_api_key(p_name text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := auth.uid(); k text; n int;
begin
  if uid is null then raise exception '로그인이 필요합니다.' using errcode = 'PT401'; end if;
  select count(*) into n from public.api_keys where user_id = uid and revoked_at is null;
  if n >= 5 then raise exception 'API 키는 5개까지 만들 수 있어요. 안 쓰는 키를 먼저 끊어 주세요.' using errcode = 'PT400'; end if;
  k := 'vs_' || encode(gen_random_bytes(24), 'hex');
  insert into public.api_keys (user_id, name, prefix, key_hash)
    values (uid, left(coalesce(nullif(trim(p_name), ''), 'Claude'), 40), left(k, 10), encode(digest(k, 'sha256'), 'hex'));
  return k;
end; $$;
revoke execute on function public.create_api_key(text) from public, anon;
grant execute on function public.create_api_key(text) to authenticated;

create or replace function public.revoke_api_key(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.api_keys set revoked_at = now()
   where id = p_id and user_id = auth.uid() and revoked_at is null;
end; $$;
revoke execute on function public.revoke_api_key(bigint) from public, anon;
grant execute on function public.revoke_api_key(bigint) to authenticated;

-- ⑤ 내부용: 키 확인 후 이번 요청을 그 사용자 자격으로 바꾼다 (외부에서 직접 못 부름)
create or replace function public.api_auth(p_key text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid;
begin
  if p_key is null or p_key !~ '^vs_[0-9a-f]{48}$' then
    raise exception 'API 키가 올바르지 않습니다.' using errcode = 'PT401';
  end if;
  update public.api_keys set last_used_at = now()
   where key_hash = encode(digest(p_key, 'sha256'), 'hex') and revoked_at is null
   returning user_id into uid;
  if uid is null then raise exception 'API 키가 올바르지 않거나 끊긴 키입니다.' using errcode = 'PT401'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', uid::text, true);
  return uid;
end; $$;
revoke execute on function public.api_auth(text) from public, anon, authenticated;

-- 문자열 배열 꺼내기 도우미
create or replace function public.api_text_array(j jsonb) returns text[]
language sql immutable set search_path = public as $$
  select case when jsonb_typeof(j) = 'array'
    then coalesce((select array_agg(left(trim(x), 60)) from jsonb_array_elements_text(j) x where trim(x) <> ''), '{}')
    else '{}'::text[] end;
$$;
revoke execute on function public.api_text_array(jsonb) from public, anon, authenticated;

-- ⑥ 내 정보: 키가 살아 있는지 확인용
create or replace function public.api_me(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := public.api_auth(p_key);
begin
  return jsonb_build_object(
    'username', (select username from public.profiles where id = uid),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'demo', demo, 'created_at', created_at) order by id desc)
                            from public.projects where builder_id = uid), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(name order by sort, name) from public.categories), '[]'::jsonb),
    'forms', '["웹","모바일 앱","크롬 확장","봇과 자동화","기타"]'::jsonb
  );
end; $$;

-- ⑦ 작품 검사 (등록과 수정이 같이 쓴다)
create or replace function public.api_check_project(p jsonb, partial boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if not partial or p ? 'title' then
    v := trim(coalesce(p->>'title', ''));
    if char_length(v) < 1 or char_length(v) > 80 then raise exception 'title(작품 이름)은 1~80자여야 합니다.' using errcode = 'PT400'; end if;
  end if;
  if not partial or p ? 'story' then
    v := trim(coalesce(p->>'story', ''));
    if char_length(v) < 1 or char_length(v) > 3000 then raise exception 'story(소개)는 1~3000자여야 합니다.' using errcode = 'PT400'; end if;
  end if;
  if not partial or p ? 'demo' then
    if coalesce(p->>'demo', '') !~* '^https?://[^\s]+\.[^\s]+$' then raise exception 'demo(데모 주소)는 http:// 또는 https:// 로 시작하는 주소여야 합니다.' using errcode = 'PT400'; end if;
  end if;
  if not partial or p ? 'cat' then
    if not exists (select 1 from public.categories where name = p->>'cat') then
      raise exception 'cat(용도)은 다음 중 하나여야 합니다: %', (select string_agg(name, ', ' order by sort, name) from public.categories) using errcode = 'PT400';
    end if;
  end if;
  if p ? 'form' and coalesce(p->>'form', '') not in ('웹', '모바일 앱', '크롬 확장', '봇과 자동화', '기타') then
    raise exception 'form(형태)은 웹, 모바일 앱, 크롬 확장, 봇과 자동화, 기타 중 하나여야 합니다.' using errcode = 'PT400';
  end if;
  foreach v in array array['github', 'thumb'] loop
    if nullif(p->>v, '') is not null and p->>v !~* '^https?://[^\s]+$' then
      raise exception '%은(는) http(s) 주소여야 합니다.', v using errcode = 'PT400';
    end if;
  end loop;
  if exists (select 1 from unnest(public.api_text_array(p->'env_vars')) e where e !~ '^[A-Z][A-Z0-9_]*$') then
    raise exception 'env_vars 에는 환경변수 이름(대문자, 숫자, 밑줄)만 넣어 주세요. 값은 절대 넣지 마세요.' using errcode = 'PT400';
  end if;
  if char_length(coalesce(p->>'prompt', '')) > 3000 or char_length(coalesce(p->>'ask', '')) > 500 then
    raise exception 'prompt 는 3000자, ask 는 500자까지입니다.' using errcode = 'PT400';
  end if;
end; $$;
revoke execute on function public.api_check_project(jsonb, boolean) from public, anon, authenticated;

-- ⑧ 작품 올리기
create or replace function public.api_publish_project(p_key text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := public.api_auth(p_key); uname text; new_id bigint; t text;
begin
  select username into uname from public.profiles where id = uid;
  if uname is null then raise exception '사이트에서 닉네임을 먼저 정해 주세요.' using errcode = 'PT400'; end if;
  perform public.api_check_project(p, false);
  t := trim(p->>'title');
  insert into public.projects (title, story, demo, cat, form, github, thumb, sns, stacks, ai_tools,
                               experience, build_time, stage, prompt, making, ask, no_signup, env_vars,
                               builder, builder_id, hue, source)
  values (t, trim(p->>'story'), trim(p->>'demo'), p->>'cat', coalesce(nullif(p->>'form', ''), '웹'),
          nullif(trim(coalesce(p->>'github', '')), ''), nullif(trim(coalesce(p->>'thumb', '')), ''),
          public.api_text_array(p->'sns'), public.api_text_array(p->'stacks'),
          coalesce(nullif(public.api_text_array(p->'ai_tools'), '{}'), array['Claude Code']),
          nullif(p->>'experience', ''), nullif(p->>'build_time', ''), nullif(p->>'stage', ''),
          nullif(trim(coalesce(p->>'prompt', '')), ''),
          case when jsonb_typeof(p->'making') = 'object' then
            (select coalesce(jsonb_object_agg(k, left(v, 2000)), '{}'::jsonb) from jsonb_each_text(p->'making') x(k, v)
              where k in ('why', 'stuck', 'learned', 'next') and trim(v) <> '')
          else '{}'::jsonb end,
          nullif(trim(coalesce(p->>'ask', '')), ''),
          coalesce((p->>'no_signup')::boolean, false),
          case when nullif(p->>'github', '') is not null then public.api_text_array(p->'env_vars') else '{}' end,
          uname, uid, (char_length(t) * 37) % 360, 'api')
  returning id into new_id;
  return jsonb_build_object('id', new_id);
end; $$;

-- ⑨ 내 작품 고치기 (보낸 항목만 바뀜)
create or replace function public.api_update_project(p_key text, p_id bigint, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := public.api_auth(p_key);
begin
  if not exists (select 1 from public.projects where id = p_id and builder_id = uid) then
    raise exception '내 작품이 아니거나 없는 작품입니다.' using errcode = 'PT404';
  end if;
  perform public.api_check_project(p, true);
  update public.projects set
    title      = case when p ? 'title' then trim(p->>'title') else title end,
    story      = case when p ? 'story' then trim(p->>'story') else story end,
    demo       = case when p ? 'demo' then trim(p->>'demo') else demo end,
    cat        = case when p ? 'cat' then p->>'cat' else cat end,
    form       = case when p ? 'form' then p->>'form' else form end,
    github     = case when p ? 'github' then nullif(trim(coalesce(p->>'github', '')), '') else github end,
    thumb      = case when p ? 'thumb' then nullif(trim(coalesce(p->>'thumb', '')), '') else thumb end,
    stacks     = case when p ? 'stacks' then public.api_text_array(p->'stacks') else stacks end,
    ai_tools   = case when p ? 'ai_tools' then public.api_text_array(p->'ai_tools') else ai_tools end,
    prompt     = case when p ? 'prompt' then nullif(trim(coalesce(p->>'prompt', '')), '') else prompt end,
    ask        = case when p ? 'ask' then nullif(trim(coalesce(p->>'ask', '')), '') else ask end,
    stage      = case when p ? 'stage' then nullif(p->>'stage', '') else stage end,
    env_vars   = case when p ? 'env_vars' then public.api_text_array(p->'env_vars') else env_vars end
  where id = p_id and builder_id = uid;
  return jsonb_build_object('id', p_id);
end; $$;

-- ⑩ 글 올리기
create or replace function public.api_publish_post(p_key text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := public.api_auth(p_key); new_id bigint; pid bigint;
begin
  if coalesce(p->>'kind', 'story') not in ('story', 'tip', 'question', 'free') then
    raise exception 'kind 는 story, tip, question, free 중 하나여야 합니다.' using errcode = 'PT400';
  end if;
  if char_length(trim(coalesce(p->>'title', ''))) not between 2 and 80 then
    raise exception 'title 은 2~80자여야 합니다.' using errcode = 'PT400';
  end if;
  if char_length(trim(coalesce(p->>'body', ''))) not between 10 and 10000 then
    raise exception 'body 는 10~10000자여야 합니다.' using errcode = 'PT400';
  end if;
  pid := nullif(p->>'project_id', '')::bigint;
  if pid is not null and not exists (select 1 from public.projects where id = pid) then
    raise exception 'project_id 에 해당하는 작품이 없습니다.' using errcode = 'PT400';
  end if;
  insert into public.posts (user_id, kind, title, body, project_id, source)
    values (uid, coalesce(p->>'kind', 'story'), trim(p->>'title'), trim(p->>'body'), pid, 'api')
  returning id into new_id;
  return jsonb_build_object('id', new_id);
end; $$;

-- 외부 공개 함수: 키가 있어야만 쓸 수 있다
revoke execute on function public.api_me(text) from public;
revoke execute on function public.api_publish_project(text, jsonb) from public;
revoke execute on function public.api_update_project(text, bigint, jsonb) from public;
revoke execute on function public.api_publish_post(text, jsonb) from public;
grant execute on function public.api_me(text) to anon, authenticated;
grant execute on function public.api_publish_project(text, jsonb) to anon, authenticated;
grant execute on function public.api_update_project(text, bigint, jsonb) to anon, authenticated;
grant execute on function public.api_publish_post(text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
