-- ============================================================
--  바이브스테이지 — 보안 점검 후속 조치 (쿼리 09)
--  2026-12-13 Supabase Security Advisor 경고 19건 중 고칠 수 있는 것을 정리합니다.
--  여러 번 실행해도 안전합니다.
--
--  ① 쿼리07/08에서 만든 함수 2개에 search_path 고정
--  ② 트리거 전용 함수를 외부(API)에서 직접 호출하지 못하게 막기
--     (트리거로 자동 실행되는 것은 그대로 동작합니다)
--  ③ 썸네일 저장소 파일 목록 조회 막기 (이미지 주소로 보는 것은 그대로 됩니다)
--  ④ 클릭 기록: 남의 user_id로 기록 금지 + 같은 작품에 1분 60회 넘는 기록은 조용히 버림
--  ⑤ 작품 링크(데모, GitHub, 썸네일)는 http(s) 주소만 저장
--
--  손대지 않는 것
--  - is_admin(): 행 보안 정책이 쓰는 함수라 로그인 여부와 상관없이 호출 가능해야 합니다.
--    본인이 관리자인지 참/거짓만 돌려주므로 노출되어도 문제가 없습니다.
--  - 유출 비밀번호 차단: Supabase 유료(Pro) 요금제 기능이라 켜지 않습니다.
-- ============================================================

-- ① search_path 고정 (함수 안에서 다른 스키마의 같은 이름 객체를 잘못 집지 않도록)
alter function public.lock_project_counters() set search_path = public;
alter function public.check_challenge_open() set search_path = public;

-- ② 트리거 전용 함수는 API로 직접 부를 이유가 없습니다
do $$
declare f text;
begin
  foreach f in array array[
    'public.bump_clicks()', 'public.bump_comments()', 'public.bump_likes()',
    'public.handle_new_user()', 'public.notify_on_comment()', 'public.notify_on_like()',
    'public.lock_project_counters()', 'public.check_challenge_open()'
  ] loop
    if to_regprocedure(f) is not null then
      execute format('revoke execute on function %s from public, anon, authenticated', f);
    end if;
  end loop;
end $$;

-- ③ 공개 버킷은 이미지 주소만 있으면 정책 없이도 보입니다. 목록 조회용 정책만 없앱니다.
drop policy if exists "thumb_read_all" on storage.objects;

-- ④ 클릭 기록
drop policy if exists "clicks_insert_any" on public.clicks;
create policy "clicks_insert_any" on public.clicks
  for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());

create or replace function public.limit_click_burst() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.clicks
        where project_id = new.project_id
          and created_at > now() - interval '1 minute') >= 60 then
    return null;  -- 오류 없이 버림: 화면은 그대로, 숫자 부풀리기와 DB 채우기만 막음
  end if;
  return new;
end; $$;
revoke execute on function public.limit_click_burst() from public, anon, authenticated;

drop trigger if exists clicks_burst_limit on public.clicks;
create trigger clicks_burst_limit before insert on public.clicks
  for each row execute function public.limit_click_burst();

create index if not exists clicks_project_recent on public.clicks (project_id, created_at desc);

-- ⑤ 작품 링크는 http(s)만 저장 (javascript: 링크로 방문자 로그인을 훔치는 공격 차단)
--    not valid: 기존 작품은 검사하지 않고, 새로 저장하거나 고칠 때부터 적용
alter table public.projects drop constraint if exists projects_links_http;
alter table public.projects add constraint projects_links_http check (
  (demo   is null or demo   = '' or demo   ~* '^https?://[^[:space:]]+$') and
  (github is null or github = '' or github ~* '^https?://[^[:space:]]+$') and
  (thumb  is null or thumb  = '' or thumb  ~* '^https?://[^[:space:]]+$')
) not valid;

notify pgrst, 'reload schema';
