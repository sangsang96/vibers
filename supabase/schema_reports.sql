-- ============================================================
--  쿼리14: 작품 신고
--  쿼리13 다음에 실행. 여러 번 실행해도 안전하다. 기존 작품과 글은 바꾸지 않는다.
--
--  1) 로그인한 사용자가 남의 작품을 신고한다. 신고만으로 작품이 자동으로 내려가지 않는다(악용 방지).
--  2) 신고 내용과 신고한 사람은 관리자만 본다. 작품을 올린 사람에게는 알리지 않는다.
--  3) 같은 작품은 확인이 끝날 때까지 한 사람이 한 번, 하루 10건까지.
--  4) 신고가 들어오면 관리자 알림함에 알림이 생긴다.
-- ============================================================

create table if not exists public.reports (
  id             bigint generated always as identity primary key,
  project_id     bigint references public.projects(id) on delete set null, -- 작품을 내려도 처리 기록은 남긴다
  project_title  text not null default '',
  project_builder text,
  reporter_id    uuid default auth.uid() references public.profiles(id) on delete set null,
  reason         text not null,
  detail         text,
  status         text not null default 'open',
  created_at     timestamptz not null default now(),
  handled_at     timestamptz,
  constraint reports_reason_check check (reason in ('harmful', 'rights', 'privacy', 'offensive', 'spam', 'other')),
  constraint reports_status_check check (status in ('open', 'resolved', 'dismissed')),
  constraint reports_detail_check check (
    char_length(coalesce(detail, '')) <= 1000
    and (reason <> 'other' or char_length(trim(coalesce(detail, ''))) >= 5)
  )
);
create unique index if not exists reports_one_open on public.reports (project_id, reporter_id) where status = 'open';
create index if not exists reports_recent   on public.reports (status, created_at desc);
create index if not exists reports_reporter on public.reports (reporter_id, created_at desc);

alter table public.reports enable row level security;

drop policy if exists "reports_insert_own" on public.reports;
create policy "reports_insert_own" on public.reports
  for insert to authenticated with check (reporter_id = auth.uid());
drop policy if exists "reports_select_admin" on public.reports;
create policy "reports_select_admin" on public.reports
  for select to authenticated using (public.is_admin());
drop policy if exists "reports_update_admin" on public.reports;
create policy "reports_update_admin" on public.reports
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- 보낼 수 있는 칸은 작품, 이유, 설명뿐. 고칠 수 있는 칸은 처리 상태뿐(관리자).
revoke all on public.reports from anon, authenticated;
grant insert (project_id, reason, detail) on public.reports to authenticated;
grant select on public.reports to authenticated;
grant update (status) on public.reports to authenticated;

create or replace function public.reports_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; owner_id uuid;
begin
  if tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      new.handled_at := case when new.status = 'open' then null else now() end;
    end if;
    return new;
  end if;
  new.reporter_id := auth.uid();
  new.detail := nullif(trim(coalesce(new.detail, '')), '');
  select title, builder, builder_id into new.project_title, new.project_builder, owner_id
    from public.projects where id = new.project_id;
  if not found then raise exception '찾는 작품이 없거나 이미 내려갔어요.'; end if;
  if owner_id = new.reporter_id then raise exception '내 작품은 신고할 수 없어요. 내 작품 화면에서 직접 내릴 수 있어요.'; end if;
  select count(*) into n from public.reports
    where reporter_id = new.reporter_id and created_at > now() - interval '1 day';
  if n >= 10 then raise exception '신고는 하루 10건까지 할 수 있어요.'; end if;
  return new;
end; $$;
revoke execute on function public.reports_guard() from public, anon, authenticated;
drop trigger if exists reports_guard on public.reports;
create trigger reports_guard before insert or update on public.reports
  for each row execute function public.reports_guard();

-- 관리자 알림함에 알리기. 신고한 사람 이름은 넣지 않는다.
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in ('like', 'comment', 'report'));

create or replace function public.notify_on_report() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (user_id, actor_username, type, project_id, project_title)
    select id, '', 'report', new.project_id, new.project_title from public.profiles where role = 'admin';
  return new;
end; $$;
revoke execute on function public.notify_on_report() from public, anon, authenticated;
drop trigger if exists notify_report on public.reports;
create trigger notify_report after insert on public.reports
  for each row execute function public.notify_on_report();

notify pgrst, 'reload schema';
