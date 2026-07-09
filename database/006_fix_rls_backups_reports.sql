-- ============================================================
-- 006 — إصلاح الثغرة الأمنية الحرجة (تقرير التدقيق، قسم 2 ج)
-- نفّذ هذا الملف من SQL Editor في Supabase بعد 001 و002 و003 و004.
-- آمن للتنفيذ على قاعدة تعمل بالفعل (DROP POLICY IF EXISTS في كل مكان).
-- ============================================================

-- ------------------------------------------------------------
-- 1) جدول backups: كان "allow_read_authenticated ... USING (true)"
--    (من 001) يسمح لأي مستخدم مسجّل دخول — حتى viewer — بقراءة
--    download_url (رابط تحميل موقّت صالح لأسبوع لتفريغ كامل بيانات
--    كل المستأجرين). هذا حرج ويجب إغلاقه فوراً.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "allow_read_authenticated" ON backups;

CREATE POLICY "backups_admin_select" ON backups FOR SELECT TO authenticated
  USING (current_role_name() = 'admin');

-- ------------------------------------------------------------
-- 2) جدول generated_reports: نفس النمط (USING (true) من 004)،
--    يكشف download_url لتقارير قد تحوي بيانات مالية لمستأجرين
--    لم يطلبها viewer. نقيّدها بصاحب الطلب أو admin.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "generated_reports_read" ON generated_reports;

CREATE POLICY "generated_reports_read" ON generated_reports FOR SELECT TO authenticated
  USING (requested_by = auth.uid() OR current_role_name() = 'admin');

-- ------------------------------------------------------------
-- 3) عمود file_path على backups: يلزم لميزة الاستعادة (Restore)
--    الجديدة كي تعرف Edge Function "restore-backup" أي ملف تقرأ من
--    bucket "backups" دون الاعتماد على تحليل download_url الموقّت
--    (الذي تنتهي صلاحيته أصلاً بعد أسبوع).
-- ------------------------------------------------------------
ALTER TABLE backups ADD COLUMN IF NOT EXISTS file_path TEXT;

-- ------------------------------------------------------------
-- 4) تحصين إضافي مقترح من التقرير: bucket "documents" كان عاماً
--    (public) رغم احتوائه غالباً على وثائق تحمل أرقاماً قومية/عقوداً.
--    نجعله خاصاً هنا؛ الواجهة (js/admin/documents.js) عُدّلت لاستخدام
--    createSignedUrl() بدل getPublicUrl() (راجع الملف المعدَّل المرفق).
--    ملاحظة: "insert ... on conflict do nothing" في 003 لا يُحدّث صفاً
--    موجوداً بالفعل، لذا نستخدم UPDATE صريحاً هنا.
-- ------------------------------------------------------------
UPDATE storage.buckets SET public = false WHERE id = 'documents';

-- عمود جديد لتخزين المسار الداخلي في bucket (بدل الاعتماد فقط على
-- رابط عام قديم صالح للأبد). الواجهة تستخدمه لتوليد رابط موقّت
-- (createSignedUrl) عند الطلب فقط بدل تخزين رابط دائم مكشوف.
ALTER TABLE documents ADD COLUMN IF NOT EXISTS document_path TEXT;

-- سياسة القراءة الحالية "documents_bucket_read" (من 003) تسمح بالفعل
-- لأي authenticated بالقراءة (bucket_id = 'documents')، وهذا يكفي لأن
-- createSignedUrl() على bucket خاص تتحقق من نفس سياسة SELECT على
-- storage.objects — لذا لا حاجة لإعادة كتابتها هنا.

-- ------------------------------------------------------------
-- 5) دالة الاستعادة الذرّية (Atomicity) المستخدمة من Edge Function
--    "restore-backup" — تُنفَّذ كل عمليات الحذف/الإدراج لكل الجداول
--    ضمن معاملة واحدة (استدعاء دالة SQL واحد)، بحيث لو فشل جدول واحد
--    في المنتصف تُلغى كل التغييرات معاً بدل ترك القاعدة "نصف مُستعادة".
--    الدالة SECURITY DEFINER ومحصورة التنفيذ على service_role فقط
--    (انظر REVOKE/GRANT في نهاية هذا القسم).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION restore_apply_snapshot(p_mode TEXT, p_tables TEXT[], p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  forward_order TEXT[] := ARRAY['main_data','areas','violations','documents','rents','payments'];
  reverse_order TEXT[] := ARRAY['payments','rents','documents','violations','areas','main_data'];
  tbl TEXT;
  rows_json JSONB;
  update_clause TEXT;
  affected INT;
  counts JSONB := '{}'::jsonb;
BEGIN
  IF p_mode NOT IN ('merge', 'replace') THEN
    RAISE EXCEPTION 'وضع استعادة غير صالح: %', p_mode;
  END IF;

  IF p_mode = 'replace' THEN
    FOREACH tbl IN ARRAY reverse_order LOOP
      IF tbl = ANY(p_tables) THEN
        EXECUTE format('DELETE FROM %I', tbl);
      END IF;
    END LOOP;
  END IF;

  FOREACH tbl IN ARRAY forward_order LOOP
    IF tbl = ANY(p_tables) THEN
      rows_json := p_payload -> tbl;
      IF rows_json IS NOT NULL AND jsonb_typeof(rows_json) = 'array' AND jsonb_array_length(rows_json) > 0 THEN
        SELECT string_agg(format('%I = EXCLUDED.%I', column_name, column_name), ', ')
          INTO update_clause
          FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = tbl AND column_name <> 'id';

        EXECUTE format(
          'INSERT INTO %I SELECT * FROM jsonb_populate_recordset(NULL::%I, $1) ON CONFLICT (id) DO UPDATE SET %s',
          tbl, tbl, update_clause
        ) USING rows_json;
        GET DIAGNOSTICS affected = ROW_COUNT;
        counts := counts || jsonb_build_object(tbl, affected);
      ELSE
        counts := counts || jsonb_build_object(tbl, 0);
      END IF;
    END IF;
  END LOOP;

  RETURN counts;
END;
$$;

REVOKE ALL ON FUNCTION restore_apply_snapshot(TEXT, TEXT[], JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION restore_apply_snapshot(TEXT, TEXT[], JSONB) TO service_role;
