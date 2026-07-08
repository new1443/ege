-- ============================================================
-- 004 — نظام التقارير الديناميكية (المرحلة 3)
-- نفّذ هذا الملف من SQL Editor في Supabase (بعد 001 و002 و003)
-- ============================================================

-- 1) Bucket التقارير — خاص (غير عام) لأن التقارير قد تحوي بيانات
--    مالية وشخصية لمستأجرين. يُصل إليها فقط عبر روابط موقّتة (Signed URL)
--    تُنشئها Edge Function "generate-report"، تماماً كما هو الحال مع bucket "backups".
insert into storage.buckets (id, name, public, file_size_limit)
values ('reports', 'reports', false, 20971520) -- 20MB
on conflict (id) do nothing;

-- لا سياسات SELECT/INSERT مباشرة لأي دور غير service_role عمداً؛
-- Edge Function تستخدم مفتاح service_role الذي يتجاوز RLS، وتُصدر
-- روابط موقّتة صالحة لمدة محدودة (انظر SIGNED_URL_TTL_SECONDS في الدالة).

-- ------------------------------------------------------------
-- 2) جدول تسجيل التقارير المولّدة (للتدقيق ولعرضها لاحقاً في لوحة الإدارة)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS generated_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  scope TEXT NOT NULL CHECK (scope IN ('tenant', 'all')),
  tenant_id UUID REFERENCES main_data(id) ON DELETE SET NULL,
  report_type TEXT NOT NULL CHECK (report_type IN ('summary', 'detailed')),
  sections JSONB NOT NULL DEFAULT '{}'::jsonb,
  file_path TEXT NOT NULL,
  download_url TEXT,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE generated_reports ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_generated_reports_tenant_id ON generated_reports(tenant_id);
CREATE INDEX IF NOT EXISTS idx_generated_reports_created_at ON generated_reports(created_at DESC);

-- كل مستخدم مسجّل دخول يرى سجل التقارير (للتدقيق)؛ الإدراج يتم فقط عبر
-- service_role من داخل الـ Edge Function، لذا لا حاجة لسياسة INSERT هنا.
CREATE POLICY "generated_reports_read" ON generated_reports FOR SELECT TO authenticated USING (true);
