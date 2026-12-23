# 🎱 Snooker Scoreboard Web Overlay (Real-time)

ระบบนับคะแนนสนุกเกอร์แบบ Real-time ประกอบด้วย 3 ส่วน:

| ไฟล์ | ใช้กับ | ต้อง Login? |
|---|---|---|
| `controller.html` | กรรมการกดบนมือถือ (ภาษาไทย) | ✅ ต้อง Login (ชื่อผู้ใช้ + รหัสผ่าน) |
| `overlay.html` | Browser Source ใน OBS / vMix / PRISM (ภาษาอังกฤษ, พื้นหลังโปร่งใส) | ❌ ไม่ต้อง (อ่านผ่าน Edge Function เฉพาะแมตช์) |
| `index.html` | หน้าแรกของเว็บ — เปิดมาแล้ว**ไปที่หน้า Controller (ล็อกอิน) ทันที** | — |
| `adminpanel/index.html` | หน้าแอดมินที่ `/adminpanel` — สร้าง/ดูรายชื่อ/รีเซ็ตรหัสผ่าน/ลบบัญชีผู้ใช้ | ✅ ต้อง Login + เป็นแอดมินเท่านั้น |
| `tailwind-controller.css` / `tailwind-overlay.css` / `adminpanel/tailwind.css` | Tailwind CSS เวอร์ชัน production (build ล่วงหน้า) — **ต้องอัปโหลดคู่กับไฟล์ HTML** | — |
| `build/build.sh` + `build/tailwind-input.css` | สคริปต์ build CSS ใหม่เมื่อแก้ class ใน HTML | — |
| `supabase-setup.sql` | ตั้งค่า Table + RLS + Realtime + ระบบ Admin ใน Supabase | — |
| `supabase/functions/create-user/index.ts` | Edge Function สำหรับจัดการบัญชีผู้ใช้ (สร้าง/รายชื่อ/รีเซ็ตรหัสผ่าน/ลบ) — deploy ใน Dashboard | — |
| `supabase/functions/public-api/index.ts` | Edge Function สำหรับล็อกอินด้วย username และอ่าน Overlay เฉพาะแมตช์ | — |

> 💡 **ไม่มีปุ่ม Register/Sign Up บนหน้าเว็บ** — บัญชีกรรมการทั้งหมดสร้างโดยแอดมิน
> ผ่านหน้า `/adminpanel` เท่านั้น

---

## ขั้นตอนที่ 1: สร้างโปรเจกต์ Supabase

1. เข้า [supabase.com](https://supabase.com) → **New project**
2. ตั้งชื่อโปรเจกต์ + ตั้ง Database Password (เก็บไว้ให้ดี) → **Create new project**
3. รอจนโปรเจกต์พร้อม (ประมาณ 1-2 นาที)

## ขั้นตอนที่ 2: รัน SQL Setup

1. ไปที่ **SQL Editor → New query**
2. คัดลอกเนื้อหาทั้งหมดจากไฟล์ `supabase-setup.sql` วางลงไป
3. กด **RUN** (รันซ้ำได้ ไม่มีปัญหา)

> ⚠️ **ถ้ารัน SQL เวอร์ชันเก่าไปแล้ว ต้องรันไฟล์ใหม่อีกครั้ง** เพราะมีส่วนเพิ่มเติมสำหรับล็อกอินด้วยชื่อผู้ใช้ + ระบบหลายผู้ใช้
> ถ้าเว็บเดิมใช้งานอยู่ ให้ Deploy `public-api` และอัปโหลดไฟล์เว็บเวอร์ชันใหม่ก่อน แล้วจึงรัน SQL เพื่อไม่ให้หน้าเดิมเรียก RPC ล็อกอินที่ SQL เวอร์ชันนี้ลบออก

จะได้:
- ตาราง `match_state` — **หลายแถว แยกตามเจ้าของ** (แต่ละผู้ใช้ = 1 แมตช์) + RLS + Realtime
- ตาราง `profiles` เก็บบทบาทผู้ใช้ (admin / referee) + **ชื่อผู้ใช้ (username)** + trigger สร้าง profile อัตโนมัติ
- Edge Function `public-api` ตรวจข้อมูลล็อกอินโดยไม่เปิดเผยอีเมลผ่าน RPC สาธารณะ
- **ชื่อผู้ใช้ของผู้ใช้เดิมถูกตั้งให้อัตโนมัติ = ส่วนหน้าของอีเมล** (เช่น admin@x.com → username: `admin`)

> ตรวจสอบ: รัน `SELECT id, owner_id, match_code, player1_name FROM public.match_state;`
> หลังรันครั้งแรกจะว่าง (ไม่มีแถว) — แถวจะถูกสร้างอัตโนมัติเมื่อแต่ละคนล็อกอิน Controller ครั้งแรก
> เมื่อติดตั้ง SQL เวอร์ชันนี้ รหัส Overlay เก่าที่สั้นจะถูกเปลี่ยนเป็นรหัสสุ่ม 16 ตัวเมื่อเจ้าของล็อกอิน Controller ครั้งถัดไป ให้นำลิงก์ใหม่ไปแทนใน OBS

## ขั้นตอนที่ 3: สร้างบัญชีแอดมิน

1. ไปที่ **Authentication → Users → Add user**
2. ใส่ Email และ Password ของแอดมิน → **Create user**
3. รันคำสั่งนี้ใน **SQL Editor** เพื่อตั้งบทบาทแอดมิน (**แก้ `admin@example.com` เป็นอีเมลแอดมินจริง**):

```sql
update public.profiles p
set role = 'admin'
from auth.users u
where p.id = u.id
  and u.email = 'admin@example.com';
```

> ต้องการเพิ่มแอดมินอีกคน? สร้างบัญชีที่ Users แล้วรันคำสั่งเดิมโดยเปลี่ยนอีเมล
> ตรวจสอบสิทธิ์: `SELECT u.email, pr.username, pr.role FROM auth.users u JOIN public.profiles pr ON pr.id = u.id;`
>
> 💡 **ล็อกอินตอนนี้ใช้ชื่อผู้ใช้แทนอีเมล** — หลังรัน SQL ใหม่ ชื่อผู้ใช้แอดมิน = ส่วนหน้าของอีเมล
> (เช่น admin@example.com → ล็อกอินด้วย `admin`) เปลี่ยนชื่อผู้ใช้ได้ที่หน้า `/adminpanel` → รายชื่อผู้ใช้ → ปุ่ม "ชื่อผู้ใช้"

## ขั้นตอนที่ 4: Deploy Edge Functions

ฟังก์ชัน `create-user` รองรับการสร้างบัญชี / ดูรายชื่อ / ตั้งชื่อผู้ใช้ / รีเซ็ตรหัสผ่าน / ลบบัญชี

1. ไปที่ **Edge Functions → Deploy a new function → Via Editor**
2. ตั้งชื่อ function ว่า `create-user`
3. วางโค้ดทั้งหมดจากไฟล์ `supabase/functions/create-user/index.ts` ทับ template เดิม
4. กด **Deploy function** (รอ 10-30 วินาที)

> **อัปเดต function:** ถ้า deploy ไปแล้ว เปิด function ใน Dashboard → วางโค้ดใหม่ทับ → กด **Deploy updates**
>
> ไม่ต้องตั้งค่า env ใดๆ — `SUPABASE_URL` และ `SUPABASE_SERVICE_ROLE_KEY` มีให้อัตโนมัติ
> Service Role Key อยู่บน server เท่านั้น ไม่เคยหลุดลงเบราว์เซอร์

จากนั้น deploy `public-api` เพิ่มอีกตัว:

1. ไปที่ **Edge Functions → Deploy a new function → Via Editor**
2. ตั้งชื่อ `public-api` แล้ววางโค้ดจาก `supabase/functions/public-api/index.ts`
3. Deploy แล้วปิด **Verify JWT** สำหรับ `public-api` เท่านั้น เพราะผู้ชม Overlay ยังไม่ Login
   ฟังก์ชันนี้เปิดเฉพาะการล็อกอินและอ่านแมตช์ด้วยรหัสสุ่ม ส่วน `create-user` ให้คง **Verify JWT** ไว้และต้อง Login เป็นแอดมิน

## ขั้นตอนที่ 5: ใส่ค่า Supabase URL และ Anon Key

1. ไปที่ **Project Settings → API**
2. คัดลอก `Project URL` และ `anon public` key
3. ตรวจค่า Supabase ใน 3 ไฟล์นี้ให้ตรงกับโปรเจกต์ของคุณ:
   - `controller.html`
   - `overlay.html`
   - `adminpanel/index.html`

```js
const SUPABASE_URL = 'https://xxxx.supabase.co';      // Project URL
const SUPABASE_ANON_KEY = 'eyJhbGciOi...';            // anon public key
```

## ขั้นตอนที่ 6: เปิดใช้งาน

เปิดไฟล์ HTML ได้ 2 แบบ (ทั้งคู่ใช้ได้กับ Supabase):

- **เปิดตรงๆ บนเครื่อง:** ดับเบิลคลิกไฟล์ (ใช้งานผ่าน `file://` ได้เลย)
- **Host บนเว็บ (แนะนำ):** อัปโหลดไฟล์เว็บ 7 ไฟล์ โดยคงโฟลเดอร์ `adminpanel` ไว้ ขึ้น Netlify Drop / GitHub Pages / Vercel:
  - `index.html` (หน้าแรก — เปิดเว็บแล้วไป Controller อัตโนมัติ)
  - `controller.html` + `tailwind-controller.css`
  - `overlay.html` + `tailwind-overlay.css`
  - `adminpanel/index.html` + `adminpanel/tailwind.css`
  - หน้าแอดมินจะอยู่ที่ `https://xxxx.netlify.app/adminpanel` (โฟลเดอร์ `adminpanel/index.html` = เส้นทาง `/adminpanel`)
  - เปิดเว็บ (root) → ไปหน้า Controller เลย / หน้าแอดมิน = `/adminpanel`
  - ⚠️ ถ้าย้ายไฟล์ CSS ไปโฟลเดอร์อื่น ต้องแก้ `<link rel="stylesheet">` ใน HTML ให้ชี้ตำแหน่งใหม่

> ⚠️ ต้องมีอินเทอร์เน็ตตลอดเวลา เพราะ Supabase ทำงานผ่าน CDN และ Edge Function (Tailwind เป็นไฟล์ local แล้ว)

## ขั้นตอนที่ 7: ใช้งานหน้า /adminpanel (จัดการบัญชีกรรมการ)

1. เปิด `https://xxxx.netlify.app/adminpanel` (หรือ `adminpanel/index.html` บนเครื่อง)
2. ล็อกอินด้วยบัญชีแอดมิน — ผู้ที่ไม่ใช่แอดมินจะเห็นหน้า **"ไม่มีสิทธิ์ใช้งาน"**
3. แท็บ **➕ สร้างบัญชี** — ใส่ **ชื่อผู้ใช้ (ใช้ล็อกอิน) + อีเมล + รหัสผ่าน** ของกรรมการ → กด **สร้างบัญชีผู้ใช้**
   ระบบแสดงการ์ดข้อมูลบัญชี (ชื่อผู้ใช้/อีเมล/รหัสผ่าน มีปุ่มคัดลอก) — ส่งข้อมูลนี้ให้กรรมการ
4. แท็บ **👥 รายชื่อผู้ใช้** — เห็นผู้ใช้ทั้งหมด (ชื่อผู้ใช้ + บทบาท + อีเมล + วันที่สมัคร) พร้อม:
   - **ชื่อผู้ใช้** — ตั้ง/เปลี่ยนชื่อผู้ใช้ (เช่น กรณีผู้ใช้เดิมที่ยังไม่มี)
   - **รีเซ็ตพาส** — ตั้งรหัสผ่านใหม่ให้กรรมการ (เช่น กรรมการลืมรหัสผ่าน)
   - **ลบ** — ลบบัญชีกรรมการถาวร (ลบตัวเองไม่ได้)
5. กรรมการนำ **ชื่อผู้ใช้ + รหัสผ่าน** ไปล็อกอินที่ `controller.html` ได้ทันที (ไม่ต้องใช้อีเมล)

## ขั้นตอนที่ 8: ใช้งานใน OBS / vMix / PRISM

1. **OBS:** เพิ่ม source → **Browser** → ใส่ URL ของ `overlay.html`
   - ตั้ง Width `1920` Height `1080`
   - พื้นหลังโปร่งใสอัตโนมัติ (CSS `background: transparent`)
2. **vMix:** Add Input → **Browser** → ใส่ URL เดียวกัน
3. **PRISM Live Studio:** เพิ่ม Browser Source → ใส่ URL

---

## การ Build Tailwind CSS ใหม่ (เมื่อแก้ class ใน HTML)

ระบบใช้ **Tailwind CSS เวอร์ชัน production** (ไฟล์ CSS build ล่วงหน้า แทน CDN ที่ compile ในเบราว์เซอร์)
ไฟล์ CSS ถูก build ไว้ให้แล้ว — **ไม่ต้อง build เพื่อใช้งาน** แต่ถ้าแก้ `class="..."` ใน HTML แล้วอยากได้ CSS ใหม่:

```bash
bash build/build.sh
```

- ต้องมี Node.js (ใช้ `npx` โหลด Tailwind CLI v3 ชั่วคราว ไม่ต้องติดตั้งอะไรถาวรในโปรเจกต์)
- สคริปต์จะสแกน class ในไฟล์ HTML แล้วสร้าง CSS เฉพาะ class ที่ใช้ (minified) — class ที่สร้างแบบ dynamic
  ใน JS (เช่น ปุ่มโหมด/แท็บ/ป้ายบทบาท) ถูกจับได้เพราะเป็น string ลิเทอรัลเต็มในไฟล์อยู่แล้ว
- ผลลัพธ์: `tailwind-controller.css`, `tailwind-overlay.css`, `adminpanel/tailwind.css`
- หลัง build: อัปโหลดไฟล์ CSS ใหม่ขึ้นเว็บแทนไฟล์เก่า + รีเฟรช OBS Browser Source

---

## วิธีใช้งาน Controller (กรรมการ)

| ปุ่ม | ผลลัพธ์ |
|---|---|
| 🏆/⚡ โหมดนับแต้ม | **การแข่งขัน** = แต้มมาตรฐาน (แดง 1 … ดำ 7) / **ไฟฟ้า** = แทงลง +แต้ม, พลาดเสียแต้ม |
| แต้มลูกสี | เพิ่มคะแนนให้ผู้เล่นที่กำลังแทง (ตา) + เพิ่มเบรก (ค่าแต้มปรับได้ที่ ⚙️ ตั้งค่าแต้ม) |
| พลาด (โหมดไฟฟ้า) | คนที่กำลังแทง**เสียแต้ม** (ค่าเริ่มต้น 2) + รีเซ็ตเบรก + สลับตา |
| ลูกสุดท้าย (โหมดไฟฟ้า) | ใส่แต้มที่ตกลงกัน → เพิ่มให้คนที่กำลังแทง (ไม่ชนเบรก) |
| ฟาวล์ (4/5/6/7) | แต้มไปให้ **อีกฝั่ง** + รีเซ็ตเบรก + สลับตา (กฎมาตรฐาน) |
| สลับไม้ | เปลี่ยนตาไปอีกฝั่ง (ไม่รีเซ็ตเบรก) |
| รีเซ็ตไม้ | เบรกกลับเป็น 0 |
| จบเฟรม | เลือกผู้ชนะ → เพิ่มเฟรมให้ผู้ชนะ + คะแนนเฟรมกลับเป็น 0 + ผู้ชนะแทงเปิดเฟรมถัดไป |
| แก้ไขคะแนน/เฟรม | แก้ไขคะแนนและเฟรมของทั้งสองฝ่ายโดยตรง (กรณีกดพลาด หรือใช้คิดแต้มลูกสุดท้ายที่ตกลงกัน) |
| รหัสแมตช์ (แถบเขียว) | แต่ละผู้ใช้มีแมตช์ของตัวเอง — กด **📋 คัดลอกลิงก์ Overlay** แล้วเอา URL ไปใส่ใน OBS (ลิงก์มี `?match=รหัส` ต่อท้าย) |
| ตั้งค่าแต้ม | กำหนดแต้มของลูกแต่ละสีเอง + ค่าปรับพลาด (โหมดไฟฟ้า ค่าเริ่มต้นลูกละ +1) |
| ธีมสกอร์ | เปิดหน้าต่างปรับธีมป้ายคะแนน: ตำแหน่งแถบ (บน/ล่าง) + ธีมสำเร็จรูป + ปรับสีเอง (มีตัวอย่าง) — Overlay อัปเดตทันที |
| แมตช์ใหม่ | รีเซ็ตคะแนน เฟรม เบรก ทั้งหมดเป็น 0 (ชื่อผู้เล่นคงเดิม) |
| เปลี่ยนชื่อ | แตะช่องชื่อผู้เล่น พิมพ์ชื่อ แล้วกด Enter / แตะที่อื่น เพื่อบันทึก |

**ล็อกอิน:** ใช้ **ชื่อผู้ใช้ + รหัสผ่าน** (ไม่ใช้อีเมล) — ชื่อผู้ใช้ถูกตั้งโดยแอดมินที่หน้า `/adminpanel`

> **เปิดเว็บมาแล้วเจอหน้า Controller เลย** — `index.html` (หน้าแรก) นำทางไป `controller.html` อัตโนมัติ

**Overlay** จะอัปเดตอัตโนมัติประมาณทุก 1 วินาที และอ่านได้เฉพาะแมตช์ที่ระบุในลิงก์
มุมขวาบนของ Overlay มีสัญลักษณ์ **LIVE** (เขียว = เชื่อมต่อ Supabase, แดง = หลุด)

### ใช้หลายคนพร้อมกัน (หลายแมตช์)

- **แต่ละบัญชี (ผู้ใช้) มีแมตช์ของตัวเอง 1 แมตช์** — กรรมการแต่ละคนล็อกอิน Controller
  แล้วจะได้แมตช์ + รหัสของตัวเอง (แถบเขียวด้านบนของ Controller)
- ข้อมูลของแต่ละคนแยกกันสนิท: RLS อนุญาตให้**แก้ไขได้เฉพาะแมตช์ของตัวเอง**
  (กรรมการคนอื่นแก้แมตช์เราไม่ได้ แม้จะรู้รหัส)
- **Overlay ต้องระบุรหัสแมตช์** ผ่าน URL ที่คัดลอกจาก Controller
  (รหัสสุ่ม 16 ตัว ใช้เฉพาะอ่านแมตช์นั้น)
- ถ้าเปิด Overlay โดยไม่มีรหัส จะขึ้นข้อความเตือนให้ใส่ `?match=รหัส`

---

## ข้อมูลทางเทคนิค

- **Stack:** HTML5 + CSS3 (TailwindCSS — build ล่วงหน้าเป็นไฟล์ static ผ่าน `build/build.sh`) + Vanilla JavaScript + Supabase JS Client v2 (CDN) + Edge Function (Deno)
- **ตาราง `match_state`:** หลายแถว แยกตามเจ้าของ — เก็บชื่อ/คะแนน/เฟรม/ตา/เบรก + **`owner_id`** (เจ้าของแมตช์) + **`match_code`** (รหัสสุ่ม 16 ตัว ใช้กับ Overlay) + **`theme`** (สี/ตำแหน่งแถบ) + **`settings`** (โหมดนับแต้ม/แต้มลูก) ปรับได้จากหน้า Controller
- **ตาราง `profiles`:** บทบาทผู้ใช้ (`admin` / `referee`) + **username** (unique) — สร้างอัตโนมัติด้วย trigger
- **ล็อกอินด้วย username:** Edge Function ตรวจชื่อผู้ใช้และรหัสผ่าน แล้วส่งเฉพาะ session กลับให้เบราว์เซอร์
- **สิทธิ์อ่าน:** RLS จำกัด Controller ให้เห็นเฉพาะแมตช์ของบัญชีตัวเอง; Overlay เรียก Edge Function เพื่ออ่านเฉพาะรหัสแมตช์ที่ระบุ
- **Realtime:** Controller ใช้ `postgres_changes` สำหรับแมตช์ตัวเอง; Overlay ตรวจอัปเดตผ่าน Edge Function ทุก 1 วินาที
- **ความปลอดภัย (RLS):**
  - `match_state.SELECT` — เฉพาะเจ้าของแมตช์ที่ Login แล้ว
  - `match_state.UPDATE` — เฉพาะเจ้าของแมตช์เท่านั้น (`owner_id = auth.uid()`)
  - `match_state.INSERT` — เฉพาะผู้ใช้ที่ Login และสร้างแมตช์ของตัวเองได้ (`owner_id = auth.uid()`)
  - `profiles.SELECT` — อ่าน profile ของตัวเองเท่านั้น (หน้า /adminpanel ตรวจสิทธิ์)
  - ไม่มีนโยบายแก้ไข `profiles` — ผู้ใช้เปลี่ยนบทบาทตัวเองไม่ได้ (ตั้ง admin ได้จาก SQL เท่านั้น)
- **จัดการบัญชีผู้ใช้:** Edge Function `create-user` ตรวจ JWT → ตรวจบทบาท admin → แล้วจึงทำงาน
  (สร้าง `createUser` / ดูรายชื่อ `listUsers` / รีเซ็ตรหัสผ่าน `updateUserById` / ลบ `deleteUser`)
  ด้วย Service Role บน server เท่านั้น

### หมายเหตุ / ข้อจำกัด

- รองรับ **หลายผู้ใช้พร้อมกัน** — แต่ละบัญชีมีแมตช์ของตัวเอง 1 แมตช์ (ถ้าต้องการหลายแมตช์ต่อคน
  ต้องขยาย Schema เพิ่มเติม) ถ้าผู้ใช้เดียวกันล็อกอิน 2 เครื่อง จะแชร์แมตช์เดียวกัน
- ระบบไม่ตัดสินจบแมตช์ (Best of N) — กรรมการกดจบเฟรมไปเรื่อยๆ ตามข้อกำหนด
- กรรมการกดฟาวล์แล้วระบบสลับตาให้อัตโนมัติ ถ้าไม่ต้องการให้สลับ ใช้ปุ่ม **สลับไม้** สลับกลับได้
- ผู้ใช้ที่ Login แล้วกดปุ่มพร้อมกันหลายเครื่อง อาจเขียนทับกันได้ (เหมาะกับกรรมการคนเดียวต่อแมตช์)
- Edge Function ที่ deploy ผ่าน Dashboard ไม่มี version control — ก่อนแก้โค้ดควรกด Download เก็บไว้
