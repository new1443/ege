-- ============================================================
-- إنشاء الجداول الكاملة لنظام الإدارة العقارية/الزراعية
-- الإصدار الأساسي (كما ورد من العميل)
-- ============================================================

-- 1. جدول المستأجرين / البيانات الرئيسية
CREATE TABLE IF NOT EXISTS main_data (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gazette TEXT,
  name TEXT NOT NULL,
  district TEXT,
  share NUMERIC,
  qirat NUMERIC,
  feddan NUMERIC,
  violations_count INT DEFAULT 0,
  occupant TEXT,
  location_url TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. جدول تفاصيل المساحات
CREATE TABLE IF NOT EXISTS areas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES main_data(id) ON DELETE CASCADE,
  tenant_name TEXT,
  district TEXT,
  basin TEXT,
  share NUMERIC,
  qirat NUMERIC,
  feddan NUMERIC,
  location TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 3. جدول التعديات
CREATE TABLE IF NOT EXISTS violations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES main_data(id) ON DELETE CASCADE,
  tenant_name TEXT,
  violation_type TEXT,
  violator_name TEXT,
  area_sqm NUMERIC,
  description TEXT,
  action_taken TEXT,
  registration_date DATE DEFAULT CURRENT_DATE
);

-- 4. جدول الوثائق
CREATE TABLE IF NOT EXISTS documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES main_data(id) ON DELETE CASCADE,
  tenant_name TEXT,
  document_date DATE,
  document_number TEXT,
  authority TEXT,
  document_type TEXT,
  document_url TEXT,
  document_name TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 5. جدول الإيجارات السنوية (يشمل تاريخ الاستحقاق)
CREATE TABLE IF NOT EXISTS rents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES main_data(id) ON DELETE CASCADE,
  rent_year SMALLINT NOT NULL,
  rent_value NUMERIC(12,2) NOT NULL,
  due_date DATE,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(tenant_id, rent_year)
);

-- 6. جدول السداد (الدفعات)
CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rent_id UUID NOT NULL REFERENCES rents(id) ON DELETE CASCADE,
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  amount_paid NUMERIC(12,2) NOT NULL CHECK(amount_paid > 0),
  receipt_number TEXT,
  payer_name TEXT NOT NULL,
  relationship TEXT CHECK(relationship IN ('المستأجر نفسه','ابنه','الورثة','واضع يد','أخرى')),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 7. جدول النسخ الاحتياطية
CREATE TABLE IF NOT EXISTS backups (
  id SERIAL PRIMARY KEY,
  backup_date DATE DEFAULT CURRENT_DATE,
  backup_time TIME DEFAULT CURRENT_TIME,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  backup_type TEXT,
  size_kb NUMERIC,
  notes TEXT,
  download_url TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 8. جدول سجلات النظام
CREATE TABLE IF NOT EXISTS system_logs (
  id BIGSERIAL PRIMARY KEY,
  log_type TEXT,
  operation TEXT,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  details TEXT,
  context TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================================
-- العروض (Views) المحسوبة: المتبقي والمتأخرات
-- ============================================================

CREATE OR REPLACE VIEW rent_remaining AS
SELECT
  r.id AS rent_id,
  r.tenant_id,
  md.name AS tenant_name,
  r.rent_year,
  r.rent_value,
  r.due_date,
  COALESCE(SUM(p.amount_paid),0) AS total_paid,
  r.rent_value - COALESCE(SUM(p.amount_paid),0) AS remaining_rent
FROM rents r
JOIN main_data md ON md.id = r.tenant_id
LEFT JOIN payments p ON p.rent_id = r.id
GROUP BY r.id, md.name;

CREATE OR REPLACE VIEW tenant_arrears AS
SELECT
  rr.*,
  CURRENT_DATE - rr.due_date AS days_overdue
FROM rent_remaining rr
WHERE rr.remaining_rent > 0
  AND (rr.due_date IS NULL OR rr.due_date < CURRENT_DATE);

-- ============================================================
-- تفعيل أمان مستوى الصف (RLS) وسياسات القراءة الأساسية
-- ============================================================
ALTER TABLE main_data ENABLE ROW LEVEL SECURITY;
ALTER TABLE areas ENABLE ROW LEVEL SECURITY;
ALTER TABLE violations ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE rents ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE backups ENABLE ROW LEVEL SECURITY;
ALTER TABLE system_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "allow_read_authenticated" ON main_data FOR SELECT TO authenticated USING (true);
CREATE POLICY "allow_read_authenticated" ON areas FOR SELECT TO authenticated USING (true);
CREATE POLICY "allow_read_authenticated" ON violations FOR SELECT TO authenticated USING (true);
CREATE POLICY "allow_read_authenticated" ON documents FOR SELECT TO authenticated USING (true);
CREATE POLICY "allow_read_authenticated" ON rents FOR SELECT TO authenticated USING (true);
CREATE POLICY "allow_read_authenticated" ON payments FOR SELECT TO authenticated USING (true);
CREATE POLICY "allow_read_authenticated" ON backups FOR SELECT TO authenticated USING (true);
CREATE POLICY "allow_read_authenticated" ON system_logs FOR SELECT TO authenticated USING (true);
