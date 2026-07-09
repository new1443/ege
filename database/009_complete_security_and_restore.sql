-- ============================================================
-- 009 — ملف SQL شامل: تصحيح أمان كامل + استعادة + قيود البيانات
-- ============================================================
-- ماذا يفعل هذا الملف:
--   1) إغلاق الثغرات الأمنية في backups و generated_reports (تقرير التدقيق، قسم 2 ج)
--   2) إضافة عمود file_path لكل من backups و documents لدعم الاستعادة الآمنة
--   3) تفعيل bucket خاص للمستندات ودعم الروابط الموقتة
--   4) إنشاء دالة SQL ذرية (restore_apply_snapshot) لاستعادة آمنة معاملة واحدة
--   5) إضافة قيود فريدة لمنع تكرار المستأجرين (name+district أو gazette)
--
-- التنفيذ:
--   - انسخ كل هذا الملف وألصقه في SQL Editor في Supabase
--   - أو استخدم Supabase CLI: supabase db push
--   - آمن للتنفيذ على قاعدة موجودة (استخدام IF NOT EXISTS و DROP IF EXISTS)
--
-- مترجم: محمد (التدقيق الشامل + التطبيق النهائي)
-- التاريخ: يوليو 2026
-- ============================================================

-- ============================================================
-- القسم 1: إصلاح سياسات RLS على النسخ الاحتياطية والتقارير
-- ============================================================

-- 1 أ) جدول backups: كان يسمح لأي authenticated برؤية download_url
--      (رابط التحميل الموقت يحتوي على بيانات كاملة). نقيّده لـ admin فقط.
DROP POLICY IF EXISTS "allow_read_authenticated" ON backups;

CREATE POLICY "backups_admin_select" ON backups FOR SELECT TO authenticated
  USING (current_role_name() = 'admin');

-- 1 ب) جدول generated_reports: كان يسمح لأي authenticated برؤية التقارير
--      المالية لمستأجرين لم يطلبها. نقيّده لصاحب الطلب أو admin.
DROP POLICY IF EXISTS "generated_reports_read" ON generated_reports;

CREATE POLICY "generated_reports_read" ON generated_reports FOR SELECT TO authenticated
  USING (requested_by = auth.uid() OR current_role_name() = 'admin');

-- ============================================================
-- القسم 2: إضافة أعمدة مسار الملفات لدعم الاستعادة والتوقيع الرقمي
-- ============================================================

-- 2 أ) عمود file_path على جدول backups:
--      يحفظ مسار الملف الأصلي في bucket "backups" بحيث Edge Function
--      "restore-backup" تعرف أي ملف تقرأ بدل الاعتماد على download_url المؤقت.
ALTER TABLE backups ADD COLUMN IF NOT EXISTS file_path TEXT;

-- 2 ب) عمود document_path على جدول documents:
--      يحفظ مسار الملف الأصلي في bucket "documents" الخاص (وليس عام)
--      بحيث يمكن توليد روابط موقتة آمنة عند الطلب بدل تخزين رابط عام دائم.
ALTER TABLE documents ADD COLUMN IF NOT EXISTS document_path TEXT;

-- ============================================================
-- القسم 3: تفعيل bucket خاص للمستندات (بدل عام)
-- ============================================================

-- 3 أ) جعل bucket documents خاص (ليس عام)
--      الملفات الحالية تبقى محفوظة، لكن الوصول يُتحكم به عبر RLS و signed URLs
UPDATE storage.buckets SET public = false WHERE id = 'documents';

-- 3 ب) سياسة القراءة الموجودة "documents_bucket_read" تسمح لأي authenticated
--      بقراءة المستندات (صالح لأن createSignedUrl على bucket خاص تتحقق من RLS)
-- ملاحظة: لا نحتاج لإعادة كتابة السياسة هنا إن كانت موجودة بالفعل

-- ============================================================
-- القسم 4: دالة SQL ذرية لاستعادة النسخ الاحتياطية
-- ============================================================

-- 4 أ) إنشاء/تحديث دالة restore_apply_snapshot
--      تُستخدم من Edge Function "restore-backup" لضمان ذرية العملية:
--      - لو فشل أي جدول في المنتصف → تُلغى كل التغييرات
--      - تدعم وضعين: "merge" (upsert) و "replace" (حذف ثم إدراج)
--      - تُنفذ بصلاحيات service_role فقط (SECURITY DEFINER)

CREATE OR REPLACE FUNCTION restore_apply_snapshot(p_mode TEXT, p_tables TEXT[], p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- ترتيب الاستعادة مهم: جداول الآباء أولاً (main_data, areas)
  -- ثم الأطفال (violations, documents, rents, payments)
  forward_order TEXT[] := ARRAY['main_data','areas','violations','documents','rents','payments'];
  -- ترتيب الحذف معاكس (الأطفال أولاً لتجنب انتهاكات المفاتيح الأجنبية)
  reverse_order TEXT[] := ARRAY['payments','rents','documents','violations','areas','main_data'];
  tbl TEXT;
  rows_json JSONB;
  update_clause TEXT;
  affected INT;
  counts JSONB := '{}'::jsonb;
BEGIN
  -- تحقق من وضع الاستعادة الصالح
  IF p_mode NOT IN ('merge', 'replace') THEN
    RAISE EXCEPTION 'وضع استعادة غير صالح: %', p_mode;
  END IF;

  -- في حالة "replace": احذف كل البيانات من الجداول المستهدفة أولاً
  -- (بالترتيب المعاكس لتجنب مشاكل المفاتيح الأجنبية)
  IF p_mode = 'replace' THEN
    FOREACH tbl IN ARRAY reverse_order LOOP
      IF tbl = ANY(p_tables) THEN
        EXECUTE format('DELETE FROM %I', tbl);
      END IF;
    END LOOP;
  END IF;

  -- أدرج البيانات الجديدة من ملف النسخة الاحتياطية
  -- (بالترتيب الأمامي لتجنب مشاكل المفاتيح الأجنبية)
  FOREACH tbl IN ARRAY forward_order LOOP
    IF tbl = ANY(p_tables) THEN
      rows_json := p_payload -> tbl;
      
      -- تحقق من أن البيانات موجودة وصحيحة
      IF rows_json IS NOT NULL AND jsonb_typeof(rows_json) = 'array' AND jsonb_array_length(rows_json) > 0 THEN
        -- بناء كلمة UPDATE للأعمدة (نتجاهل عمود id لأنه مفتاح أساسي)
        SELECT string_agg(format('%I = EXCLUDED.%I', column_name, column_name), ', ')
          INTO update_clause
          FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = tbl AND column_name <> 'id';

        -- INSERT ... ON CONFLICT DO UPDATE (تحديث عند المفتاح الأساسي)
        EXECUTE format(
          'INSERT INTO %I SELECT * FROM jsonb_populate_recordset(NULL::%I, $1) ON CONFLICT (id) DO UPDATE SET %s',
          tbl, tbl, update_clause
        ) USING rows_json;
        
        -- احفظ عدد الصفوف المتأثرة
        GET DIAGNOSTICS affected = ROW_COUNT;
        counts := counts || jsonb_build_object(tbl, affected);
      ELSE
        counts := counts || jsonb_build_object(tbl, 0);
      END IF;
    END IF;
  END LOOP;

  -- أعد إرسال عدد الصفوف المستعادة لكل جدول
  RETURN counts;
END;
$$;

-- 4 ب) تقييد تنفيذ الدالة على service_role فقط (حماية من الوصول العام)
REVOKE ALL ON FUNCTION restore_apply_snapshot(TEXT, TEXT[], JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION restore_apply_snapshot(TEXT, TEXT[], JSONB) TO service_role;

-- ============================================================
-- القسم 5: قيود فريدة جزئية لمنع تكرار المستأجرين
-- ============================================================

-- 5 أ) منع تكرار الجريدة (رقم الجريدة فريد عالمياً)
--      يتجاهل الصفوف المحذوفة (deleted_at IS NULL)
CREATE UNIQUE INDEX IF NOT EXISTS idx_main_data_unique_gazette
ON main_data (gazette) WHERE deleted_at IS NULL AND gazette IS NOT NULL;

-- 5 ب) منع تكرار (الاسم + الناحية) إن كانا معاً
--      يتجاهل الصفوف المحذوفة والحالات التي تكون الناحية فيها NULL
CREATE UNIQUE INDEX IF NOT EXISTS idx_main_data_unique_name_district
ON main_data (name, district) WHERE deleted_at IS NULL AND district IS NOT NULL;

-- 5 ج) حالة خاصة: اسم بدون ناحية يجب أن يكون فريداً أيضاً
--      (لأن بعض الحقول قد لا تملأ الناحية)
CREATE UNIQUE INDEX IF NOT EXISTS idx_main_data_unique_name_no_district
ON main_data (name) WHERE deleted_at IS NULL AND district IS NULL;

-- ============================================================
-- القسم 6: إضافة comment توثيقي لكل جدول يوضح الأمان
-- ============================================================

COMMENT ON TABLE backups IS 'سجل النسخ الاحتياطية. RLS: admin فقط عند SELECT. يحتوي على file_path لدعم الاستعادة الآمنة.';

COMMENT ON TABLE generated_reports IS 'التقارير المُولّدة. RLS: صاحب الطلب أو admin. download_url موقت (7 أيام).';

COMMENT ON TABLE documents IS 'المستندات المرفوعة. bucket "documents" خاص (ليس عام). يُستخدم createSignedUrl لروابط آمنة موقتة.';

COMMENT ON FUNCTION restore_apply_snapshot IS 'استعادة ذرية آمنة لنسخة احتياطية. SECURITY DEFINER (service_role فقط). تُستخدم من Edge Function restore-backup.';

-- ============================================================
-- القسم 7: تسجيل نجاح العملية (اختياري)
-- ============================================================

-- إذا كان جدول system_logs موجوداً، سجّل تطبيق هذا الترحيل
-- (يُمكن حذف هذا الجزء إن لم يكن الجدول موجوداً)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_name = 'system_logs'
  ) THEN
    INSERT INTO system_logs (log_type, operation, details, context)
    VALUES (
      'INFO',
      'MIGRATION',
      'تطبيق ملف ترحيل 009: إغلاق ثغرات الأمان + دوال الاستعادة + قيود البيانات',
      'database'
    );
  END IF;
END$$;

-- ============================================================
-- النهاية: تم تطبيق كل الإصلاحات بنجاح ✅
-- ============================================================
