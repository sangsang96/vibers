-- ============================================================
--  바이브스테이지 — 운영 리듬: 주간 무대 기록 + 월간 챌린지 (쿼리 08)
--  쿼리 07(schema_bundle1.sql) 다음에 Supabase SQL 편집기에서 통째로 한 번 실행하세요.
--  여러 번 실행해도 안전합니다.
--
--  ① stage_weeks: "제N회 이번 주의 무대" 기록 (관리자가 지정할 때마다 한 줄)
--  ② challenges: 월간 미니 챌린지 (주제 + 기간 + 짧은 말머리)
--  ③ projects.challenge_id: 어느 챌린지 참가작인지
-- ============================================================

-- ① 주간 무대 기록 ──────────────────────────────────────────
create table if not exists public.stage_weeks (
  id          bigint generated always as identity primary key,
  week_no     int    not null unique,                          -- 제N회
  project_id  bigint references public.projects(id) on delete set null,
  title       text   not null,                                 -- 작품이 지워져도 기록이 남도록 제목 복사
  builder     text,
  note        text,                                            -- 운영자 코멘트
  picked_at   timestamptz not null default now()
);
alter table public.stage_weeks enable row level security;
drop policy if exists "stage_weeks_select_all" on public.stage_weeks;
create policy "stage_weeks_select_all" on public.stage_weeks for select using (true);
drop policy if exists "stage_weeks_admin_write" on public.stage_weeks;
create policy "stage_weeks_admin_write" on public.stage_weeks
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- 지금 무대에 올라 있는 작품이 있으면 제1회로 기록 (처음 한 번만)
insert into public.stage_weeks (week_no, project_id, title, builder, note, picked_at)
select 1, p.id, p.title, p.builder, p.featured_note, p.featured_at
from public.projects p
where p.featured_at is not null
  and not exists (select 1 from public.stage_weeks)
order by p.featured_at desc
limit 1;

-- ② 월간 챌린지 ─────────────────────────────────────────────
create table if not exists public.challenges (
  id          bigint generated always as identity primary key,
  slug        text not null unique,                            -- 주소용: /?challenge=2026-12
  label       text not null,                                   -- 카드 말머리: "12월 챌린지"
  title       text not null,                                   -- "연말 정리 도우미 만들기"
  theme       text,                                            -- 설명
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  created_at  timestamptz not null default now(),
  constraint challenges_period check (ends_at > starts_at),
  constraint challenges_lengths check (length(label) <= 20 and length(title) <= 60 and coalesce(length(theme), 0) <= 500)
);
alter table public.challenges enable row level security;
drop policy if exists "challenges_select_all" on public.challenges;
create policy "challenges_select_all" on public.challenges for select using (true);
drop policy if exists "challenges_admin_write" on public.challenges;
create policy "challenges_admin_write" on public.challenges
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ③ 참가작 표시 ─────────────────────────────────────────────
alter table public.projects add column if not exists challenge_id bigint references public.challenges(id) on delete set null;

-- 참가는 챌린지 기간 안에만 새로 붙일 수 있게 (이미 붙은 건 수정해도 유지)
create or replace function public.check_challenge_open() returns trigger
language plpgsql as $$
begin
  if new.challenge_id is not null
     and (tg_op = 'INSERT' or new.challenge_id is distinct from old.challenge_id)
     and not exists (select 1 from public.challenges c
                     where c.id = new.challenge_id and now() between c.starts_at and c.ends_at)
     and not public.is_admin() then
    raise exception '참가 기간이 아닌 챌린지입니다';
  end if;
  return new;
end; $$;
drop trigger if exists projects_challenge_open on public.projects;
create trigger projects_challenge_open before insert or update of challenge_id on public.projects
  for each row execute function public.check_challenge_open();

notify pgrst, 'reload schema';
