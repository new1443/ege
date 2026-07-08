-- ============================================================
-- 003 — إعداد Supabase Storage: bucket الوثائق وbucket النسخ الاحتياطية
-- نفّذ هذا الملف من SQL Editor في Supabase (بعد 001 و002)
-- ============================================================

-- 1) Bucket الوثائق (documents)
-- عام للقراءة (public) لأن admin.js يستخدم getPublicUrl() ويحفظ الرابط
-- العام مباشرة في عمود document_url. إن كانت الوثائق حسّاسة (أرقام قومية، عقود)
-- بدّل public إلى false واستخدم روابط موقّتة (createSignedUrl) بدلاً من ذلك.
insert into storage.buckets (id, name, public, file_size_limit)
values ('documents', 'documents', true, 15728640) -- 15MB
on conflict (id) do nothing;

-- 2) Bucket النسخ الاحتياطية (backups)
-- خاص (غير عام) لأنه يحتوي تصديراً كاملاً لكل بيانات المستأجرين؛
-- يُصل إليه فقط عبر روابط موقّتة تنشئها Edge Function بصلاحية service_role.
insert into storage.buckets (id, name, public, file_size_limit)
values ('backups', 'backups', false, 52428800) -- 50MB
on conflict (id) do nothing;

-- ------------------------------------------------------------
-- سياسات RLS على storage.objects لـ bucket "documents"
-- ------------------------------------------------------------
-- قراءة: أي مستخدم مسجّل دخول (authenticated) يمكنه القراءة
drop policy if exists "documents_bucket_read" on storage.objects;
create policy "documents_bucket_read"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'documents');

-- رفع: المسؤول والمحرر فقط (يعتمد على دالة current_role_name() المعرّفة في 002)
drop policy if exists "documents_bucket_insert" on storage.objects;
create policy "documents_bucket_insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'documents' and current_role_name() in ('admin', 'editor'));

-- حذف: المسؤول فقط
drop policy if exists "documents_bucket_delete" on storage.objects;
create policy "documents_bucket_delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'documents' and current_role_name() = 'admin');

-- ------------------------------------------------------------
-- سياسات RLS على storage.objects لـ bucket "backups"
-- ------------------------------------------------------------
-- لا سياسة قراءة/كتابة للمستخدمين العاديين إطلاقاً: الوصول فقط عبر
-- service_role (الذي تستخدمه Edge Function ويتجاوز RLS تلقائياً)،
-- أو عبر روابط موقّتة (Signed URL) تُنشئها تلك الدالة وتُخزَّن في جدول backups.
-- لذلك لا نُنشئ أي policy هنا عمداً — الغياب التام لسياسات SELECT/INSERT
-- على bucket خاص يعني رفض الوصول المباشر لأي دور غير service_role.

-- ------------------------------------------------------------
-- ملاحظة: لتفعيل الجدولة الأسبوعية التلقائية للنسخ الاحتياطي عبر SQL
-- (بديل لجدولة خارجية مثل GitHub Actions)، فعّل الإضافتين التاليتين
-- من Database → Extensions أولاً: pg_cron و pg_net، ثم نفّذ:
-- ------------------------------------------------------------
-- select cron.schedule(
--   'weekly-backup',
--   '0 3 * * 0', -- كل يوم أحد الساعة 3:00 صباحاً UTC
--   $$
--   select net.http_post(
--     url := 'https://<PROJECT-REF>.functions.supabase.co/backup',
--     headers := jsonb_build_object('x-backup-secret', '<ضع-BACKUP_SECRET-هنا>')
--   );
--   $$
-- );
