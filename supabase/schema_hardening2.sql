-- ============================================================
--  바이브스테이지 — 도배와 악용 막기 (쿼리 10)
--  쿼리 09 다음에 실행. 여러 번 실행해도 안전합니다.
--
--  ① 글자 수 상한: 작품 제목/소개, 후기, 닉네임 (DB에서도 강제)
--  ② 계정당 횟수 제한: 후기 1분 10개·하루 200개, 작품 하루 10개, 썸네일 하루 30장
--     관리자는 제외. 넘으면 이유를 알려주는 오류가 납니다.
--  ③ 클릭 기록 표(clicks)는 관리자만 조회 (누가 무엇을 눌렀는지 공개되지 않게)
--     작품 카드의 클릭 수는 projects 표의 숫자를 쓰므로 화면은 그대로입니다.
--  ④ 쓰지 않는 licenses 표에 사용자가 직접 행을 넣는 정책 제거
-- ============================================================

-- ① 글자 수 상한 (not valid: 기존 데이터는 그대로 두고 새로 쓰거나 고칠 때부터 적용)
alter table public.projects drop constraint if exists projects_core_lengths;
alter table public.projects add constraint projects_core_lengths check (
  char_length(coalesce(title, '')) <= 80 and char_length(coalesce(story, '')) <= 3000
) not valid;

alter table public.comments drop constraint if exists comments_text_length;
alter table public.comments add constraint comments_text_length check (
  char_length(coalesce(text, '')) between 1 and 2000
) not valid;

alter table public.profiles drop constraint if exists profiles_username_length;
alter table public.profiles add constraint profiles_username_length check (
  username is null or char_length(username) between 1 and 30
) not valid;

-- ② 계정당 횟수 제한
create or replace function public.limit_user_rate() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); n int;
begin
  if uid is null or public.is_admin() then return new; end if;

  if tg_table_name = 'comments' then
    select count(*) into n from public.comments
      where user_id = uid and created_at > now() - interval '1 minute';
    if n >= 10 then raise exception '후기는 1분에 10개까지 남길 수 있어요. 잠시 뒤 다시 시도해 주세요.'; end if;
    select count(*) into n from public.comments
      where user_id = uid and created_at > now() - interval '1 day';
    if n >= 200 then raise exception '후기는 하루 200개까지 남길 수 있어요.'; end if;

  elsif tg_table_name = 'projects' then
    select count(*) into n from public.projects
      where builder_id = uid and created_at > now() - interval '1 day';
    if n >= 10 then raise exception '작품은 하루 10개까지 올릴 수 있어요.'; end if;
  end if;
  return new;
end; $$;
revoke execute on function public.limit_user_rate() from public, anon, authenticated;

drop trigger if exists comments_rate_limit on public.comments;
create trigger comments_rate_limit before insert on public.comments
  for each row execute function public.limit_user_rate();

drop trigger if exists projects_rate_limit on public.projects;
create trigger projects_rate_limit before insert on public.projects
  for each row execute function public.limit_user_rate();

-- 썸네일: 로그인 사용자만, 하루 30장까지
-- (파일 목록 조회 정책을 없앴기 때문에, 개수 세기는 별도 함수가 대신합니다)
create or replace function public.my_thumb_uploads_today() returns int
language sql stable security definer set search_path = public, storage as $$
  select count(*)::int from storage.objects
   where bucket_id = 'thumbnails' and owner = auth.uid()
     and created_at > now() - interval '1 day';
$$;
revoke execute on function public.my_thumb_uploads_today() from public, anon;
grant execute on function public.my_thumb_uploads_today() to authenticated;

drop policy if exists "thumb_upload_auth" on storage.objects;
create policy "thumb_upload_auth" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'thumbnails' and public.my_thumb_uploads_today() < 30);

-- ③ 클릭 기록은 관리자만 조회
drop policy if exists "clicks_select_all" on public.clicks;
drop policy if exists "clicks_select_admin" on public.clicks;
create policy "clicks_select_admin" on public.clicks
  for select to authenticated using (public.is_admin());

-- ④ licenses: 화면에서 쓰지 않는 예전 표. 사용자가 직접 넣는 경로만 닫습니다(조회 정책은 유지).
drop policy if exists "licenses_insert_own" on public.licenses;

notify pgrst, 'reload schema';
