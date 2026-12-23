-- ============================================================
--  Snooker Scoreboard — Supabase Setup (SQL)
-- ------------------------------------------------------------
--  วิธีใช้: Supabase Dashboard > SQL Editor > New query
--  วางโค้ดนี้ทั้งหมดแล้วกด RUN (รันซ้ำได้ ไม่มีปัญหา)
--
--  1) สร้างตาราง match_state (เก็บสถานะแมตช์เดียวแค่ 1 แถว)
--  2) เปิด Row Level Security
--     - อ่าน/แก้ไขได้เฉพาะเจ้าของแมตช์ที่ Login แล้ว
--     - Overlay อ่านผ่าน Edge Function โดยใช้รหัสแมตช์
--  3) เปิดใช้งาน Realtime ให้ตารางนี้
-- ============================================================

-- 1) สร้างตารางสถานะแมตช์ (บังคับให้มีแค่แถวเดียว id = 1)
create table if not exists public.match_state (
  id            integer     primary key default 1 check (id = 1),  -- บังคับ single row
  player1_name  text        not null default 'Player 1',
  player2_name  text        not null default 'Player 2',
  player1_score integer     not null default 0 check (player1_score >= 0),
  player2_score integer     not null default 0 check (player2_score >= 0),
  player1_frames integer    not null default 0 check (player1_frames >= 0),
  player2_frames integer    not null default 0 check (player2_frames >= 0),
  current_turn  integer     not null default 1 check (current_turn in (1, 2)), -- 1 หรือ 2
  current_break integer     not null default 0 check (current_break >= 0),
  updated_at    timestamptz not null default now()
);

-- 2) ใส่ข้อมูลเริ่มต้น 1 แถว (รันซ้ำแล้วไม่ทับ)
insert into public.match_state (id)
values (1)
on conflict (id) do nothing;

-- 3) เปิด Row Level Security
alter table public.match_state enable row level security;

-- ลบนโยบายอ่านสาธารณะเดิม หากเคยติดตั้งเวอร์ชันก่อนหน้า
drop policy if exists "match_state public read" on public.match_state;
drop policy if exists "match_state owner read" on public.match_state;
drop policy if exists "match_state authenticated update" on public.match_state;

-- 4) เปิด Realtime ให้ตารางนี้ (รันซ้ำแล้วไม่ error)
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename  = 'match_state'
  ) then
    alter publication supabase_realtime add table public.match_state;
  end if;
end $$;

-- ============================================================
--  ตรวจสอบ: SELECT * FROM public.match_state;
--  ควรเห็น 1 แถว (Player 1 / Player 2 คะแนน 0 เฟรม 0)
-- ============================================================


-- ################################################################
--  ส่วนที่ 2: ระบบ ADMIN (/admin) — สร้างบัญชีผู้ใช้ให้กรรมการ
-- ################################################################
--  (รันซ้ำได้ ไม่มีปัญหา — ถ้ารัน SQL เดิมไปแล้ว รันไฟล์นี้ทั้งไฟล์อีกครั้งได้เลย)
--
--  หลักการ:
--  - ตาราง profiles เก็บบทบาท (admin / referee) ของแต่ละบัญชี
--  - มี trigger สร้าง profile ให้อัตโนมัติเมื่อมีผู้ใช้ใหม่
--  - หน้า /admin ตรวจว่า user ที่ Login เป็น admin หรือไม่
--  - การสร้างผู้ใช้จริงทำผ่าน Edge Function (service role) ที่หน้า /admin เรียก
-- ################################################################

-- 1) ตาราง profiles (บทบาทผู้ใช้)
create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  role       text        not null default 'referee' check (role in ('admin', 'referee')),
  created_at timestamptz not null default now()
);

-- เปิด Row Level Security
--  - ผู้ใช้ทุกคน อ่าน profile ของตัวเองได้ (หน้า /admin ใช้ตรวจสิทธิ์)
--  - ไม่มีนโยบายแก้ไข -> ผู้ใช้แก้บทบาทตัวเองไม่ได้ (ตั้ง admin ได้จาก SQL เท่านั้น)
alter table public.profiles enable row level security;

drop policy if exists "profiles read own" on public.profiles;
create policy "profiles read own"
  on public.profiles
  for select
  using (auth.uid() = id);

-- 2) Trigger: สร้าง profile ให้อัตโนมัติเมื่อมีผู้ใช้ใหม่ (บทบาทเริ่มต้น = referee)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id)
  values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 3) สร้าง profile ให้ผู้ใช้ที่สร้างไว้ก่อนหน้านี้ (เช่น บัญชีกรรมการเก่า)
insert into public.profiles (id)
select id from auth.users
on conflict (id) do nothing;

-- ============================================================
--  ⚠️ ขั้นตอนตั้งค่าแอดมิน (ทำทีหลัง ดู README ด้วย):
--
--  1. สร้างบัญชีแอดมินที่: Authentication > Users > Add user
--  2. รันคำสั่งด้านล่าง โดยแก้ admin@example.com เป็นอีเมลแอดมินจริง
--     (หรือรันคำสั่งนี้ซ้ำเมื่อต้องการเพิ่มแอดมินคนอื่น)
--
--     update public.profiles p
--     set role = 'admin'
--     from auth.users u
--     where p.id = u.id
--       and u.email = 'admin@example.com';
--
--  ตรวจสอบ: SELECT p.email, pr.role FROM auth.users p JOIN public.profiles pr ON pr.id = p.id;
-- ============================================================


-- ################################################################
--  ส่วนที่ 3: ล็อกอินด้วยชื่อผู้ใช้ (Username) แทนอีเมล
-- ################################################################
--  (รันซ้ำได้ ไม่มีปัญหา — ถ้ารัน SQL เดิมไปแล้ว รันไฟล์นี้ทั้งไฟล์อีกครั้งได้เลย)
--
--  หลักการ:
--  - เพิ่มคอลัมน์ username ในตาราง profiles (ใช้ตอนล็อกอิน)
--  - ตั้ง username อัตโนมัติให้ผู้ใช้เดิม = ส่วนหน้าของอีเมล (เช่น admin@x.com -> admin)
--  - Edge Function public-api ตรวจ username/password โดยไม่ส่งอีเมลกลับไปยังเบราว์เซอร์
-- ################################################################

-- 1) เพิ่มคอลัมน์ username (ถ้ายังไม่มี)
alter table public.profiles add column if not exists username text;

-- 2) ตั้ง username ให้ผู้ใช้เดิม = ส่วนหน้าของอีเมล
--    (ถ้าชื่อซ้ำกัน จะเติมเลขท้ายรหัสผู้ใช้ 4 ตัว เพื่อไม่ให้ซ้ำ)
update public.profiles pr
set username = sub.new_username
from (
  select u.id,
         case
           when row_number() over (partition by lower(split_part(u.email, '@', 1)) order by u.created_at) = 1
           then lower(split_part(u.email, '@', 1))
           else lower(split_part(u.email, '@', 1)) || '_' || left(u.id::text, 4)
         end as new_username
  from auth.users u
) sub
where pr.id = sub.id
  and (pr.username is null or pr.username = '');

-- 2.1) แปลง username ที่เป็นตัวพิมพ์ใหญ่ให้เป็นตัวพิมพ์เล็ก (เผื่อรัน SQL เวอร์ชันเก่าไปแล้ว)
update public.profiles
set username = lower(username)
where username is not null
  and username <> lower(username);

-- 3) ห้าม username ซ้ำ (ไม่แยกตัวพิมพ์ใหญ่เล็ก)
create unique index if not exists profiles_username_lower_unique
  on public.profiles (lower(username))
  where username is not null;

-- 4) ลบ RPC รุ่นเก่าที่เปิดเผยอีเมลเมื่อค้นหาด้วย username
drop function if exists public.get_email_for_username(text);

-- ตรวจสอบ: SELECT username, role FROM public.profiles;
-- ============================================================


-- ################################################################
--  ส่วนที่ 4: ธีมป้ายคะแนน (Overlay Theme) — ปรับจากหน้า Controller
-- ################################################################
--  กรรมการปรับสี/ตำแหน่งของป้ายคะแนนได้จากหน้า Controller
--  (หน้าต่างธีมสกอร์) เก็บเป็น JSON ในคอลัมน์ theme ของ match_state
--  Overlay อ่านและแสดงผลแบบ real-time
-- ################################################################

alter table public.match_state add column if not exists theme jsonb not null default '{}'::jsonb;

-- ตรวจสอบ: SELECT theme FROM public.match_state;
-- ============================================================


-- ################################################################
--  ส่วนที่ 5: การตั้งค่านับแต้ม (Settings) — โหมดแข่งขัน/ไฟฟ้า + แต้มลูก
-- ################################################################
--  กรรมการเลือกโหมดนับแต้ม (การแข่งขัน / ไฟฟ้า), เลือกผู้เล่นที่กดแต้มให้,
--  และกำหนดแต้มของลูกแต่ละสีได้เอง (ค่าเริ่มต้น +1)
--  เก็บเป็น JSON ในคอลัมน์ settings ของ match_state
-- ################################################################

alter table public.match_state add column if not exists settings jsonb not null default '{}'::jsonb;

-- ตรวจสอบ: SELECT settings FROM public.match_state;
-- ============================================================


-- ################################################################
--  ส่วนที่ 6: แยกข้อมูลหลายผู้ใช้ (Multi-user) — แต่ละคนมีแมตช์ของตัวเอง
-- ################################################################
--  (รันซ้ำได้ ไม่มีปัญหา — ถ้ารัน SQL เดิมไปแล้ว รันไฟล์นี้ทั้งไฟล์อีกครั้งได้เลย)
--
--  หลักการ:
--  - match_state เปลี่ยนจาก "1 แถวกลาง" เป็น "หลายแถว แยกตามเจ้าของ"
--  - เพิ่มคอลัมน์ owner_id (uuid ของผู้ใช้) และ match_code (รหัส 16 ตัว สำหรับ Overlay)
--  - RLS: อ่าน/แก้ไขได้เฉพาะเจ้าของแมตช์ (owner_id = auth.uid())
--  - Overlay อ่านเฉพาะแมตช์ที่ระบุผ่าน Edge Function
-- ################################################################

-- 1) อนุญาตหลายแถว (ถอนบังคับ id = 1 เดิม) + ให้ id ใหม่ถูกสร้างอัตโนมัติ
--    (เปลี่ยนจากตาราง single-row เป็นตารางหลายแถวปกติ)
alter table public.match_state drop constraint if exists match_state_id_check;
alter table public.match_state alter column id drop default;
create sequence if not exists public.match_state_id_seq;
alter table public.match_state alter column id set default nextval('public.match_state_id_seq');
select setval('public.match_state_id_seq', (select coalesce(max(id), 1) from public.match_state));

-- 2) เพิ่มคอลัมน์: เจ้าของแมตช์ (ลบผู้ใช้ = ลบแมตช์ด้วย) + รหัสแมตช์ (ใช้กับ Overlay)
alter table public.match_state add column if not exists owner_id uuid references auth.users(id) on delete cascade;
alter table public.match_state add column if not exists match_code text;

-- 3) index: ค้นหาแมตช์ของตัวเองเร็ว + ห้ามรหัสแมตช์ซ้ำ
create index if not exists match_state_owner_id_idx on public.match_state (owner_id);
create unique index if not exists match_state_match_code_key on public.match_state (match_code);

-- 4) ลบแถวเก่า (id = 1) ที่ไม่มีเจ้าของ — ระบบใหม่ใช้แถวต่อผู้ใช้
--    (ผู้ใช้ทุกคนจะได้แมตช์ใหม่ของตัวเองอัตโนมัติเมื่อล็อกอิน Controller ครั้งถัดไป)
delete from public.match_state where owner_id is null;

-- 5) RLS: อ่าน/แก้ไข/สร้างได้เฉพาะแมตช์ของตัวเอง
drop policy if exists "match_state public read" on public.match_state;
drop policy if exists "match_state owner read" on public.match_state;
create policy "match_state owner read"
  on public.match_state
  for select
  to authenticated
  using (owner_id = auth.uid());

drop policy if exists "match_state authenticated update" on public.match_state;
create policy "match_state authenticated update"
  on public.match_state
  for update
  to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "match_state owner insert" on public.match_state;
create policy "match_state owner insert"
  on public.match_state
  for insert
  to authenticated
  with check (owner_id = auth.uid());

-- ตรวจสอบ: SELECT id, owner_id, match_code, player1_name FROM public.match_state;
-- ============================================================
