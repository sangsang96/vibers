-- ============================================================
--  바이브스테이지 — 이야기(글) 공간 (쿼리 11)
--  쿼리 10 다음에 실행. 여러 번 실행해도 안전합니다.
--
--  posts: 제작기, 팁과 프롬프트, 질문, 자유 글. 작품 하나와 연결할 수 있음.
--  - 누구나 읽기, 로그인한 본인만 쓰기/고치기, 본인 또는 관리자만 지우기
--  - 작성자 이름은 DB가 프로필에서 채움(다른 사람 이름으로 쓰기 불가)
--  - 한 계정 하루 10편, 1분 2편까지 (관리자 제외)
--  - source: 'web'(사이트에서 씀) / 'api'(나중에 Claude 등에서 자동 등록할 때)
-- ============================================================

create table if not exists public.posts (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  username    text,
  kind        text not null default 'story',
  title       text not null,
  body        text not null,
  project_id  bigint references public.projects(id) on delete set null,
  source      text not null default 'web',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint posts_kind_check   check (kind in ('story', 'tip', 'question', 'free')),
  constraint posts_source_check check (source in ('web', 'api')),
  constraint posts_lengths      check (char_length(title) between 2 and 80 and char_length(body) between 10 and 10000)
);
create index if not exists posts_recent  on public.posts (created_at desc);
create index if not exists posts_project on public.posts (project_id) where project_id is not null;
create index if not exists posts_user    on public.posts (user_id, created_at desc);

alter table public.posts enable row level security;

drop policy if exists "posts_select_all" on public.posts;
create policy "posts_select_all" on public.posts for select using (true);

drop policy if exists "posts_insert_own" on public.posts;
create policy "posts_insert_own" on public.posts
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "posts_update_own" on public.posts;
create policy "posts_update_own" on public.posts
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "posts_delete_own_or_admin" on public.posts;
create policy "posts_delete_own_or_admin" on public.posts
  for delete to authenticated using (auth.uid() = user_id or public.is_admin());

-- 작성자 이름 채우기, 작성자/작성일 바꾸기 금지, 수정 시각 기록, 횟수 제한
create or replace function public.posts_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    new.source := old.source;
    new.updated_at := now();
  elsif auth.uid() is not null and not public.is_admin() then
    select count(*) into n from public.posts
      where user_id = new.user_id and created_at > now() - interval '1 minute';
    if n >= 2 then raise exception '글은 1분에 2편까지 올릴 수 있어요. 잠시 뒤 다시 시도해 주세요.'; end if;
    select count(*) into n from public.posts
      where user_id = new.user_id and created_at > now() - interval '1 day';
    if n >= 10 then raise exception '글은 하루 10편까지 올릴 수 있어요.'; end if;
  end if;
  select username into new.username from public.profiles where id = new.user_id;
  return new;
end; $$;
revoke execute on function public.posts_guard() from public, anon, authenticated;

drop trigger if exists posts_guard on public.posts;
create trigger posts_guard before insert or update on public.posts
  for each row execute function public.posts_guard();

notify pgrst, 'reload schema';
