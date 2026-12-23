#!/usr/bin/env bash
# สร้าง Tailwind CSS เวอร์ชัน production (static) ให้ทั้ง 3 หน้า
# วิธีใช้: bash build/build.sh  (ต้องมี Node.js — ไม่ต้องติดตั้งอะไรถาวร)
set -e
cd "$(dirname "$0")/.."

# Tailwind CLI v3 (โหลดชั่วคราวผ่าน npx ไม่ต้องบันทึกในโปรเจกต์)
TAILWIND="npx --yes tailwindcss@3.4.17"

echo "==> controller.html"
$TAILWIND -i build/tailwind-input.css -o tailwind-controller.css --content controller.html --minify

echo "==> overlay.html"
$TAILWIND -i build/tailwind-input.css -o tailwind-overlay.css --content overlay.html --minify

echo "==> adminpanel/index.html"
$TAILWIND -i build/tailwind-input.css -o adminpanel/tailwind.css --content adminpanel/index.html --minify

echo "เสร็จเรียบร้อย — ไฟล์ CSS ถูกสร้างแล้ว:"
ls -lh tailwind-controller.css tailwind-overlay.css adminpanel/tailwind.css
