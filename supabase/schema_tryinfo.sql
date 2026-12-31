-- ============================================================
--  쿼리13: "써보기 전에" 칸과 작품 검색
--  쿼리12 다음에 실행. 여러 번 실행해도 안전하다. 기존 작품 내용은 바꾸지 않는다.
--
--  ① projects.try_info : 받게 되는 결과, 넣을 것, 안 되는 것, 입력한 내용의 저장과 AI 전송 여부.
--     메이커가 스스로 적는 내용이고 사이트가 검증한 정보가 아니다(화면에도 그렇게 적는다).
--  ② API 등록과 수정이 try_info 를 받는다. 수정은 no_signup 도 받는다.
--     글자 수 안내를 표의 실제 상한(prompt 2000, ask 200)에 맞춘다.
--  ③ 작품 검색과 상세 조회 함수. 키 없이 부를 수 있지만, 이미 누구나 볼 수 있는
--     작품 표를 읽기만 한다(security invoker 라 행 보안 정책도 그대로 적용된다).
-- ============================================================

-- ① 새 칸. 브라우저에서 직접 넣는 경우에도 모양과 길이를 표가 강제한다.
alter table public.projects add column if not exists try_info jsonb not null default '{}'::jsonb;
alter table public.projects drop constraint if exists projects_try_info_shape;
alter table public.projects add constraint projects_try_info_shape check (
  case when jsonb_typeof(try_info) <> 'object' then false else
    (try_info - array['result', 'input', 'limits', 'storage', 'ai']) = '{}'::jsonb
    and coalesce(jsonb_typeof(try_info->'result'), 'string') = 'string' and char_length(coalesce(try_info->>'result', '')) <= 300
    and coalesce(jsonb_typeof(try_info->'input'), 'string') = 'string' and char_length(coalesce(try_info->>'input', '')) <= 300
    and coalesce(jsonb_typeof(try_info->'limits'), 'string') = 'string' and char_length(coalesce(try_info->>'limits', '')) <= 300
    and coalesce(try_info->'storage', '"저장 안 함"') in ('"저장 안 함"', '"내 기기에만 저장"', '"서버에 저장"')
    and coalesce(try_info->'ai', '"보냄"') in ('"보냄"', '"보내지 않음"')
  end
);

-- 빈 칸을 빼고 앞뒤 공백을 정리하는 내부 도우미
create or replace function public.api_try_info(j jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_object_agg(k, trim(v)), '{}'::jsonb)
    from jsonb_each_text(case when jsonb_typeof(j) = 'object' then j else '{}'::jsonb end) x(k, v)
   where k in ('result', 'input', 'limits', 'storage', 'ai') and trim(v) <> '';
$$;
revoke execute on function public.api_try_info(jsonb) from public, anon, authenticated;

-- ② 등록과 수정 (쿼리12의 함수를 새 칸까지 받도록 바꾼다. 실행 권한은 그대로 유지된다)
create or replace function public.api_check_project(p jsonb, partial boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v text; t jsonb;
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
  -- 표의 실제 상한(projects_text_lengths)과 맞춘다
  if char_length(coalesce(p->>'prompt', '')) > 2000 or char_length(coalesce(p->>'ask', '')) > 200 then
    raise exception 'prompt 는 2000자, ask 는 200자까지입니다.' using errcode = 'PT400';
  end if;
  if p ? 'try_info' then
    t := p->'try_info';
    if jsonb_typeof(t) <> 'object' then
      raise exception 'try_info(써보기 전에)는 객체여야 합니다.' using errcode = 'PT400';
    end if;
    if (t - array['result', 'input', 'limits', 'storage', 'ai']) <> '{}'::jsonb then
      raise exception 'try_info 에는 result, input, limits, storage, ai 만 넣을 수 있습니다.' using errcode = 'PT400';
    end if;
    if exists (select 1 from jsonb_each(t) x(k, j) where jsonb_typeof(j) <> 'string' or char_length(j #>> '{}') > 300) then
      raise exception 'try_info 의 각 항목은 300자 이하의 글이어야 합니다.' using errcode = 'PT400';
    end if;
    if trim(coalesce(t->>'storage', '')) not in ('', '저장 안 함', '내 기기에만 저장', '서버에 저장') then
      raise exception 'try_info.storage 는 저장 안 함, 내 기기에만 저장, 서버에 저장 중 하나여야 합니다.' using errcode = 'PT400';
    end if;
    if trim(coalesce(t->>'ai', '')) not in ('', '보내지 않음', '보냄') then
      raise exception 'try_info.ai 는 보내지 않음, 보냄 중 하나여야 합니다.' using errcode = 'PT400';
    end if;
  end if;
end; $$;
revoke execute on function public.api_check_project(jsonb, boolean) from public, anon, authenticated;

create or replace function public.api_publish_project(p_key text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := public.api_auth(p_key); uname text; new_id bigint; t text;
begin
  select username into uname from public.profiles where id = uid;
  if uname is null then raise exception '사이트에서 닉네임을 먼저 정해 주세요.' using errcode = 'PT400'; end if;
  perform public.api_check_project(p, false);
  t := trim(p->>'title');
  insert into public.projects (title, story, demo, cat, form, github, thumb, sns, stacks, ai_tools,
                               experience, build_time, stage, prompt, making, ask, no_signup, env_vars, try_info,
                               builder, builder_id, hue, source)
  values (t, trim(p->>'story'), trim(p->>'demo'), p->>'cat', coalesce(nullif(p->>'form', ''), '웹'),
          nullif(trim(coalesce(p->>'github', '')), ''), nullif(trim(coalesce(p->>'thumb', '')), ''),
          public.api_text_array(p->'sns'), public.api_text_array(p->'stacks'),
          coalesce(nullif(public.api_text_array(p->'ai_tools'), '{}'), array['Claude Code']),
          nullif(p->>'experience', ''), nullif(p->>'build_time', ''), nullif(p->>'stage', ''),
          nullif(trim(coalesce(p->>'prompt', '')), ''),
          case when jsonb_typeof(p->'making') = 'object' then
            (select coalesce(jsonb_object_agg(k, left(v, 1500)), '{}'::jsonb) from jsonb_each_text(p->'making') x(k, v)
              where k in ('why', 'stuck', 'learned', 'next') and trim(v) <> '')
          else '{}'::jsonb end,
          nullif(trim(coalesce(p->>'ask', '')), ''),
          coalesce((p->>'no_signup')::boolean, false),
          case when nullif(p->>'github', '') is not null then public.api_text_array(p->'env_vars') else '{}' end,
          public.api_try_info(p->'try_info'),
          uname, uid, (char_length(t) * 37) % 360, 'api')
  returning id into new_id;
  return jsonb_build_object('id', new_id);
end; $$;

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
    env_vars   = case when p ? 'env_vars' then public.api_text_array(p->'env_vars') else env_vars end,
    no_signup  = case when p ? 'no_signup' then coalesce((p->>'no_signup')::boolean, false) else no_signup end,
    -- 보낸 칸만 덮어쓰고, 빈 글을 보낸 칸은 지운다
    try_info   = case when p ? 'try_info' then public.api_try_info(try_info || (p->'try_info')) else try_info end
  where id = p_id and builder_id = uid;
  return jsonb_build_object('id', p_id);
end; $$;

-- ③ 작품 검색: 낱말 중 하나라도 맞으면 찾고, 제목과 결과에 맞은 것을 위로 올린다
create or replace function public.api_search_projects(
  p_q text default null, p_cat text default null, p_form text default null, p_tool text default null, p_limit int default 10
) returns jsonb
language sql stable set search_path = public as $$
  with words as (
    select distinct w from regexp_split_to_table(lower(left(coalesce(p_q, ''), 100)), '\s+') w where w <> '' limit 8
  ), docs as (
    select p.id, lower(p.title) as t,
           lower(concat_ws(' ', p.story, p.try_info->>'result', p.try_info->>'input')) as s,
           lower(concat_ws(' ', p.cat, p.form, p.builder, p.ask, p.prompt,
             array_to_string(p.ai_tools, ' '), array_to_string(p.stacks, ' '),
             (select string_agg(v, ' ') from jsonb_each_text(case when jsonb_typeof(p.making) = 'object' then p.making else '{}'::jsonb end) m(k, v)))) as r
      from public.projects p
     where (nullif(p_cat, '') is null or p.cat = p_cat)
       and (nullif(p_form, '') is null or p.form = p_form)
       and (nullif(p_tool, '') is null or exists (select 1 from unnest(p.ai_tools) a where lower(a) = lower(p_tool)))
  ), hits as (
    select d.id, (select coalesce(sum(case when position(w in d.t) > 0 then 4 when position(w in d.s) > 0 then 2
                                           when position(w in d.r) > 0 then 1 else 0 end), 0) from words) as score
      from docs d
  ), kept as (
    select * from hits where score > 0 or not exists (select 1 from words)
  ), top as (
    select p.*, k.score from kept k join public.projects p on p.id = k.id
     order by k.score desc, p.id desc limit least(greatest(coalesce(p_limit, 10), 1), 20)
  )
  select jsonb_build_object(
    'total', (select count(*) from kept),
    'projects', coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'title', title, 'story', left(story, 300), 'result', try_info->>'result', 'cat', cat, 'form', form,
      'ai_tools', ai_tools, 'builder', builder, 'demo', demo, 'no_signup', no_signup, 'code_public', coalesce(github, '') <> '',
      'likes', likes, 'comments', comments) order by score desc, id desc) from top), '[]'::jsonb));
$$;

-- 작품 하나 자세히
create or replace function public.api_get_project(p_id bigint) returns jsonb
language plpgsql stable set search_path = public as $$
declare r jsonb;
begin
  select jsonb_build_object(
    'id', id, 'title', title, 'story', story, 'cat', cat, 'form', form, 'builder', builder, 'demo', demo, 'github', github,
    'no_signup', no_signup, 'try_info', try_info, 'ai_tools', ai_tools, 'stacks', stacks, 'experience', experience,
    'build_time', build_time, 'stage', stage, 'prompt', prompt, 'making', making, 'ask', ask, 'env_vars', env_vars,
    'likes', likes, 'comments', comments, 'created_at', created_at)
    into r from public.projects where id = p_id;
  if r is null then raise exception '없는 작품 번호입니다.' using errcode = 'PT404'; end if;
  return r;
end; $$;

revoke execute on function public.api_search_projects(text, text, text, text, int) from public;
revoke execute on function public.api_get_project(bigint) from public;
grant execute on function public.api_search_projects(text, text, text, text, int) to anon, authenticated;
grant execute on function public.api_get_project(bigint) to anon, authenticated;

notify pgrst, 'reload schema';
