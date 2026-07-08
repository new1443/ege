-- ============================================================
-- تحصينات وتوصيات التقرير الفني (القسم 2.4 والمرحلة صفر)
-- ============================================================

-- ------------------------------------------------------------
-- 1) جدول الأدوار (profiles) + دالة/Trigger لإنشائه تلقائياً
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT,
  role TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('admin','editor','viewer')),
  notify_due BOOLEAN DEFAULT true,
  notify_notes BOOLEAN DEFAULT true,
  theme TEXT DEFAULT 'light' CHECK (theme IN ('light','dark')),
  font_scale NUMERIC DEFAULT 1.0,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, role)
  VALUES (NEW.id, NEW.raw_user_meta_data->>'full_name', 'viewer')
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- دالة مساعدة لمعرفة دور المستخدم الحالي (تُستخدم داخل سياسات RLS)
CREATE OR REPLACE FUNCTION current_role_name()
RETURNS TEXT AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- ------------------------------------------------------------
-- 2) عمود updated_at + Trigger تلقائي على كل الجداول الرئيسية
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

ALTER TABLE main_data ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE areas      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE violations ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE documents  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE rents      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE payments   ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

DROP TRIGGER IF EXISTS trg_updated_at ON main_data;
CREATE TRIGGER trg_updated_at BEFORE UPDATE ON main_data FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_updated_at ON areas;
CREATE TRIGGER trg_updated_at BEFORE UPDATE ON areas FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_updated_at ON violations;
CREATE TRIGGER trg_updated_at BEFORE UPDATE ON violations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_updated_at ON documents;
CREATE TRIGGER trg_updated_at BEFORE UPDATE ON documents FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_updated_at ON rents;
CREATE TRIGGER trg_updated_at BEFORE UPDATE ON rents FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_updated_at ON payments;
CREATE TRIGGER trg_updated_at BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------
-- 3) حذف ناعم (Soft Delete) بدلاً من CASCADE الفعلي للجداول المالية/القانونية
-- ------------------------------------------------------------
ALTER TABLE main_data ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE rents     ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE payments  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
-- ملاحظة: الحذف الفعلي (DELETE) يبقى متاحاً فقط لدور admin عبر سياسة صريحة أدناه؛
-- الواجهة (تبويب الإدارة) تستخدم UPDATE ... SET deleted_at = now() بدلاً من DELETE
-- في كل مكان تظهر فيه كلمة "أرشفة" بدل "حذف نهائي".

-- ------------------------------------------------------------
-- 4) فهارس للبحث السريع (pg_trgm) وفهارس المفاتيح الأجنبية
-- ------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_main_data_name_trgm ON main_data USING GIN (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_main_data_district_trgm ON main_data USING GIN (district gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_main_data_occupant_trgm ON main_data USING GIN (occupant gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_main_data_gazette_trgm ON main_data USING GIN (gazette gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_areas_tenant_id ON areas(tenant_id);
CREATE INDEX IF NOT EXISTS idx_areas_basin_trgm ON areas USING GIN (basin gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_violations_tenant_id ON violations(tenant_id);
CREATE INDEX IF NOT EXISTS idx_documents_tenant_id ON documents(tenant_id);
CREATE INDEX IF NOT EXISTS idx_documents_number_trgm ON documents USING GIN (document_number gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_rents_tenant_id ON rents(tenant_id);
CREATE INDEX IF NOT EXISTS idx_payments_rent_id ON payments(rent_id);

-- ------------------------------------------------------------
-- 5) عمود tenant_id مُكرَّر على payments لتسريع البحث الموحد
-- ------------------------------------------------------------
ALTER TABLE payments ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES main_data(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_payments_tenant_id ON payments(tenant_id);

CREATE OR REPLACE FUNCTION sync_payment_tenant_id()
RETURNS TRIGGER AS $$
BEGIN
  SELECT tenant_id INTO NEW.tenant_id FROM rents WHERE id = NEW.rent_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_payment_tenant ON payments;
CREATE TRIGGER trg_sync_payment_tenant BEFORE INSERT OR UPDATE OF rent_id ON payments
  FOR EACH ROW EXECUTE FUNCTION sync_payment_tenant_id();

UPDATE payments p SET tenant_id = r.tenant_id FROM rents r WHERE p.rent_id = r.id AND p.tenant_id IS NULL;

-- ------------------------------------------------------------
-- 6) violations_count كعمود محسوب تلقائياً عبر Trigger (بدل الإدخال اليدوي)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION sync_violations_count()
RETURNS TRIGGER AS $$
DECLARE
  affected_tenant UUID;
BEGIN
  affected_tenant := COALESCE(NEW.tenant_id, OLD.tenant_id);
  UPDATE main_data
     SET violations_count = (SELECT COUNT(*) FROM violations WHERE tenant_id = affected_tenant)
   WHERE id = affected_tenant;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_violations_count ON violations;
CREATE TRIGGER trg_violations_count
  AFTER INSERT OR UPDATE OR DELETE ON violations
  FOR EACH ROW EXECUTE FUNCTION sync_violations_count();

-- ------------------------------------------------------------
-- 7) جدول المذكرة (notes) - تبويب "المذكرة"
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tenant_id UUID REFERENCES main_data(id) ON DELETE SET NULL,
  content TEXT NOT NULL,
  is_pinned BOOLEAN DEFAULT false,
  reminder_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE notes ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_notes_user_id ON notes(user_id);
CREATE INDEX IF NOT EXISTS idx_notes_tenant_id ON notes(tenant_id);

DROP TRIGGER IF EXISTS trg_updated_at ON notes;
CREATE TRIGGER trg_updated_at BEFORE UPDATE ON notes FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- كل مستخدم يرى ويدير ملاحظاته الخاصة فقط
CREATE POLICY "notes_owner_all" ON notes FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ------------------------------------------------------------
-- 8) دالة البحث الموحد (RPC) لتبويب "البحث"
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION search_all(search_term TEXT)
RETURNS TABLE (
  source TEXT,
  tenant_id UUID,
  title TEXT,
  subtitle TEXT,
  rank REAL
) AS $$
  SELECT 'main_data' AS source, id AS tenant_id, name AS title,
         COALESCE(district,'') || ' • ' || COALESCE(gazette,'') AS subtitle,
         GREATEST(similarity(name, search_term), similarity(COALESCE(district,''), search_term),
                  similarity(COALESCE(occupant,''), search_term), similarity(COALESCE(gazette,''), search_term)) AS rank
  FROM main_data
  WHERE deleted_at IS NULL AND (
    name ILIKE '%'||search_term||'%' OR district ILIKE '%'||search_term||'%'
    OR occupant ILIKE '%'||search_term||'%' OR gazette ILIKE '%'||search_term||'%'
  )
  UNION ALL
  SELECT 'areas', a.tenant_id, md.name, 'الحوض: ' || COALESCE(a.basin,''),
         similarity(COALESCE(a.basin,''), search_term)
  FROM areas a JOIN main_data md ON md.id = a.tenant_id
  WHERE a.basin ILIKE '%'||search_term||'%'
  UNION ALL
  SELECT 'documents', d.tenant_id, md.name, 'وثيقة رقم: ' || COALESCE(d.document_number,''),
         similarity(COALESCE(d.document_number,''), search_term)
  FROM documents d JOIN main_data md ON md.id = d.tenant_id
  WHERE d.document_number ILIKE '%'||search_term||'%'
  ORDER BY rank DESC
  LIMIT 30;
$$ LANGUAGE sql STABLE;

-- ------------------------------------------------------------
-- 9) سياسات RLS الكاملة حسب الدور (تستبدل السماح المطلق السابق)
-- ------------------------------------------------------------
-- ملاحظة: سياسات SELECT الأصلية (allow_read_authenticated) تبقى سارية.
-- نضيف هنا فقط سياسات INSERT/UPDATE/DELETE المفقودة.

-- profiles: كل مستخدم يقرأ/يعدّل ملفه فقط، admin يرى الجميع ويُغيّر الأدوار
CREATE POLICY "profiles_self_select" ON profiles FOR SELECT TO authenticated
  USING (id = auth.uid() OR current_role_name() = 'admin');
CREATE POLICY "profiles_self_update" ON profiles FOR UPDATE TO authenticated
  USING (id = auth.uid() OR current_role_name() = 'admin')
  WITH CHECK (id = auth.uid() OR current_role_name() = 'admin');

-- main_data: admin/editor يضيفون ويعدّلون، admin فقط يحذف نهائياً
CREATE POLICY "main_data_write" ON main_data FOR INSERT TO authenticated
  WITH CHECK (current_role_name() IN ('admin','editor'));
CREATE POLICY "main_data_update" ON main_data FOR UPDATE TO authenticated
  USING (current_role_name() IN ('admin','editor')) WITH CHECK (current_role_name() IN ('admin','editor'));
CREATE POLICY "main_data_delete" ON main_data FOR DELETE TO authenticated
  USING (current_role_name() = 'admin');

-- نفس النمط لبقية الجداول التابعة
CREATE POLICY "areas_write" ON areas FOR INSERT TO authenticated WITH CHECK (current_role_name() IN ('admin','editor'));
CREATE POLICY "areas_update" ON areas FOR UPDATE TO authenticated USING (current_role_name() IN ('admin','editor')) WITH CHECK (current_role_name() IN ('admin','editor'));
CREATE POLICY "areas_delete" ON areas FOR DELETE TO authenticated USING (current_role_name() = 'admin');

CREATE POLICY "violations_write" ON violations FOR INSERT TO authenticated WITH CHECK (current_role_name() IN ('admin','editor'));
CREATE POLICY "violations_update" ON violations FOR UPDATE TO authenticated USING (current_role_name() IN ('admin','editor')) WITH CHECK (current_role_name() IN ('admin','editor'));
CREATE POLICY "violations_delete" ON violations FOR DELETE TO authenticated USING (current_role_name() = 'admin');

CREATE POLICY "documents_write" ON documents FOR INSERT TO authenticated WITH CHECK (current_role_name() IN ('admin','editor'));
CREATE POLICY "documents_update" ON documents FOR UPDATE TO authenticated USING (current_role_name() IN ('admin','editor')) WITH CHECK (current_role_name() IN ('admin','editor'));
CREATE POLICY "documents_delete" ON documents FOR DELETE TO authenticated USING (current_role_name() = 'admin');

CREATE POLICY "rents_write" ON rents FOR INSERT TO authenticated WITH CHECK (current_role_name() IN ('admin','editor'));
CREATE POLICY "rents_update" ON rents FOR UPDATE TO authenticated USING (current_role_name() IN ('admin','editor')) WITH CHECK (current_role_name() IN ('admin','editor'));
CREATE POLICY "rents_delete" ON rents FOR DELETE TO authenticated USING (current_role_name() = 'admin');

CREATE POLICY "payments_write" ON payments FOR INSERT TO authenticated WITH CHECK (current_role_name() IN ('admin','editor'));
CREATE POLICY "payments_update" ON payments FOR UPDATE TO authenticated USING (current_role_name() IN ('admin','editor')) WITH CHECK (current_role_name() IN ('admin','editor'));
CREATE POLICY "payments_delete" ON payments FOR DELETE TO authenticated USING (current_role_name() = 'admin');

CREATE POLICY "backups_write" ON backups FOR INSERT TO authenticated WITH CHECK (current_role_name() = 'admin');
CREATE POLICY "backups_delete" ON backups FOR DELETE TO authenticated USING (current_role_name() = 'admin');

CREATE POLICY "system_logs_write" ON system_logs FOR INSERT TO authenticated WITH CHECK (true);

-- ------------------------------------------------------------
-- 10) جدول أسعار الإيجار السنوي على مستوى القاعدة (اختياري، مرآة IndexedDB)
--     يسمح لأكثر من مستخدم برؤية نفس سعر الفدان للسنة بدل تخزينه محلياً فقط
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rent_prices (
  rent_year SMALLINT PRIMARY KEY,
  price NUMERIC(12,2) NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE rent_prices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rent_prices_read" ON rent_prices FOR SELECT TO authenticated USING (true);
CREATE POLICY "rent_prices_write" ON rent_prices FOR INSERT TO authenticated WITH CHECK (current_role_name() IN ('admin','editor'));
CREATE POLICY "rent_prices_update" ON rent_prices FOR UPDATE TO authenticated USING (current_role_name() IN ('admin','editor')) WITH CHECK (current_role_name() IN ('admin','editor'));
