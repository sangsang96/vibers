-- ============================================================
--  바이브스테이지 — 첫 묶음: 분류 개편 + 만든 방법 + 제작기 + 후기 종류 (쿼리 07)
--  01~06 실행 후에 Supabase SQL 편집기에서 통째로 한 번 실행하세요.
--  여러 번 실행해도 안전합니다.
--
--  ① projects 에 만든 방법/제작기/피드백 질문/가져가기 열 추가
--  ② 작품 주인이 자기 작품을 수정할 수 있게 (집계 열은 못 바꾸게 잠금)
--  ③ comments 에 후기 종류(kind)
--  ④ clicks 에 'clone'(가져가기) 종류 + 가져감 카운트
--  ⑤ 카테고리를 용도 6개로 교체하고 기존 작품 옮기기
-- ============================================================

-- ① 새 열 ───────────────────────────────────────────────────
alter table public.projects add column if not exists form         text;            -- 형태: 웹/모바일 앱/크롬 확장/봇과 자동화/기타
alter table public.projects add column if not exists ai_tools     text[] not null default '{}';
alter table public.projects add column if not exists experience   text;            -- 처음/조금 해봄/개발자
alter table public.projects add column if not exists build_time   text;            -- 하루 안/주말/2주 안/한 달 이상
alter table public.projects add column if not exists stage        text;            -- 아이디어 검증/MVP/운영 중
alter table public.projects add column if not exists prompt       text;            -- 가장 효과 있었던 프롬프트
alter table public.projects add column if not exists making       jsonb not null default '{}'::jsonb; -- 제작기 {why, stuck, learned, next}
alter table public.projects add column if not exists ask          text;            -- 메이커의 질문
alter table public.projects add column if not exists no_signup    boolean not null default false;
alter table public.projects add column if not exists env_vars     text[] not null default '{}';
alter table public.projects add column if not exists remix_of     bigint references public.projects(id) on delete set null;
alter table public.projects add column if not exists clone_clicks int not null default 0;

-- 길이 제한 + 환경변수는 "이름만" (값이 섞여 들어오는 사고 방지)
alter table public.projects drop constraint if exists projects_env_vars_names_only;
alter table public.projects add constraint projects_env_vars_names_only
  check (array_to_string(env_vars, ',') ~ '^([A-Z][A-Z0-9_]{0,63}(,[A-Z][A-Z0-9_]{0,63})*)?$' and cardinality(env_vars) <= 20);
alter table public.projects drop constraint if exists projects_text_lengths;
alter table public.projects add constraint projects_text_lengths
  check (coalesce(length(prompt), 0) <= 2000 and coalesce(length(ask), 0) <= 200
     and length(making::text) <= 8000 and cardinality(ai_tools) <= 12);

-- ② 작품 주인 수정 권한 ──────────────────────────────────────
drop policy if exists "projects_update_own" on public.projects;
create policy "projects_update_own" on public.projects
  for update to authenticated
  using (auth.uid() = builder_id) with check (auth.uid() = builder_id);

-- 화면(브라우저)에서 직접 들어온 수정은 집계·소유·추천 열을 못 바꾸게 되돌림.
-- 좋아요/댓글/클릭 트리거(security definer)가 바꾸는 경우는 current_user 가 소유자 역할이라 통과.
create or replace function public.lock_project_counters() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') and not public.is_admin() then
    new.likes         := old.likes;
    new.comments      := old.comments;
    new.demo_clicks   := old.demo_clicks;
    new.github_clicks := old.github_clicks;
    new.clone_clicks  := old.clone_clicks;
    new.featured_at   := old.featured_at;
    new.featured_note := old.featured_note;
    new.builder       := old.builder;
    new.builder_id    := old.builder_id;
    new.created_at    := old.created_at;
  end if;
  return new;
end; $$;
drop trigger if exists projects_lock_counters on public.projects;
create trigger projects_lock_counters before update on public.projects
  for each row execute function public.lock_project_counters();

-- ③ 후기 종류 ───────────────────────────────────────────────
alter table public.comments add column if not exists kind text;
alter table public.comments drop constraint if exists comments_kind_check;
alter table public.comments add constraint comments_kind_check
  check (kind is null or kind in ('tried', 'bug', 'idea', 'question'));

-- ④ 가져가기 클릭 ────────────────────────────────────────────
alter table public.clicks drop constraint if exists clicks_kind_check;
alter table public.clicks add constraint clicks_kind_check check (kind in ('demo', 'github', 'clone'));

create or replace function public.bump_clicks() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'demo' then
    update public.projects set demo_clicks = demo_clicks + 1 where id = new.project_id;
  elsif new.kind = 'github' then
    update public.projects set github_clicks = github_clicks + 1 where id = new.project_id;
  elsif new.kind = 'clone' then
    update public.projects set clone_clicks = clone_clicks + 1 where id = new.project_id;
  end if;
  return new;
end; $$;

-- ⑤ 용도 6개로 교체 + 기존 작품 옮기기 ────────────────────────
update public.projects set form = case cat
    when '웹앱' then '웹' when '모바일' then '모바일 앱' when '크롬확장' then '크롬 확장'
    when '자동화/봇' then '봇과 자동화' else '기타' end
  where form is null;
update public.projects set cat = case
    when cat in ('자동화/봇', 'AI도구') then '일과 업무 자동화'
    else '생활 속 작은 도구' end
  where cat in ('웹앱', '모바일', '자동화/봇', '크롬확장', 'AI도구', '기타');

delete from public.categories
  where name not in ('일과 업무 자동화', '생활 속 작은 도구', '공부', '재미와 게임', '창작', '개발 도구');
insert into public.categories (name, sort) values
  ('일과 업무 자동화', 1), ('생활 속 작은 도구', 2), ('공부', 3),
  ('재미와 게임', 4), ('창작', 5), ('개발 도구', 6)
on conflict (name) do update set sort = excluded.sort;

-- 열 추가를 API가 바로 알도록 스키마 캐시 새로고침
notify pgrst, 'reload schema';
