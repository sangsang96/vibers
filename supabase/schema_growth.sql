-- ============================================================
--  바이브스테이지 — 성장 기능 스키마 (쿼리 06)
--  ① 인앱 알림(좋아요/댓글)  ② 이번 주의 무대(Weekly Pick)  ③ 썸네일 저장소
--  01~05 실행 후에 돌리세요. 여러 번 실행해도 안전합니다.
-- ============================================================

-- 1) 작품에 썸네일·Weekly Pick 컬럼 추가 ──────────────────────
alter table public.projects add column if not exists thumb text;
alter table public.projects add column if not exists featured_at timestamptz;
alter table public.projects add column if not exists featured_note text;

-- 관리자만 작품을 수정(Weekly Pick 지정 등)할 수 있게
drop policy if exists "projects_update_admin" on public.projects;
create policy "projects_update_admin" on public.projects
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- 2) 알림 테이블 ─────────────────────────────────────────────
create table if not exists public.notifications (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade, -- 받는 사람(작품 주인)
  actor_username text not null,          -- 반응한 사람 닉네임
  type          text not null check (type in ('like','comment')),
  project_id    bigint references public.projects(id) on delete cascade,
  project_title text not null default '',
  comment_text  text,                    -- 댓글 알림일 때 내용 미리보기
  is_read       boolean not null default false,
  created_at    timestamptz not null default now()
);

alter table public.notifications enable row level security;

-- 본인 알림만 보고, 본인 것만 읽음 처리 가능. insert 는 트리거(security definer)가 전담.
drop policy if exists "noti_select_own" on public.notifications;
create policy "noti_select_own" on public.notifications
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists "noti_update_own" on public.notifications;
create policy "noti_update_own" on public.notifications
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 3) 좋아요/댓글이 달리면 작품 주인에게 알림 자동 생성 ─────────
create or replace function public.notify_on_like() returns trigger
language plpgsql security definer set search_path = public as $$
declare b uuid; t text; a text;
begin
  select builder_id, title into b, t from public.projects where id = new.project_id;
  if b is not null and b <> new.user_id then  -- 내 작품에 내가 누른 건 알림 X
    select username into a from public.profiles where id = new.user_id;
    insert into public.notifications (user_id, actor_username, type, project_id, project_title)
    values (b, coalesce(a, '누군가'), 'like', new.project_id, coalesce(t, ''));
  end if;
  return new;
end $$;
drop trigger if exists notify_like on public.likes;
create trigger notify_like after insert on public.likes
  for each row execute function public.notify_on_like();

create or replace function public.notify_on_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare b uuid; t text;
begin
  select builder_id, title into b, t from public.projects where id = new.project_id;
  if b is not null and b <> new.user_id then
    insert into public.notifications (user_id, actor_username, type, project_id, project_title, comment_text)
    values (b, new.username, 'comment', new.project_id, coalesce(t, ''), left(new.text, 80));
  end if;
  return new;
end $$;
drop trigger if exists notify_comment on public.comments;
create trigger notify_comment after insert on public.comments
  for each row execute function public.notify_on_comment();

-- 4) 썸네일 이미지 저장소 (공개 버킷, 2MB, 이미지 형식만) ──────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('thumbnails', 'thumbnails', true, 2097152, array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do update
  set public = true, file_size_limit = 2097152,
      allowed_mime_types = array['image/png','image/jpeg','image/webp','image/gif'];

drop policy if exists "thumb_upload_auth" on storage.objects;
create policy "thumb_upload_auth" on storage.objects
  for insert to authenticated with check (bucket_id = 'thumbnails');
drop policy if exists "thumb_read_all" on storage.objects;
create policy "thumb_read_all" on storage.objects
  for select using (bucket_id = 'thumbnails');
