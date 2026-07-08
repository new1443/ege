-- ============================================================
-- منع تكرار البيانات: رقم الجريدة، واسم المستأجر ضمن نفس الناحية
-- ============================================================
-- ملاحظة: نستخدم فهرساً فريداً جزئياً (Partial Unique Index) بدل
-- قيد UNIQUE عادي، لسببين:
--   1) لا نريد رفض قيمة gazette الفارغة (NULL) أكثر من مرة، لأن NULL
--      أصلاً لا يعتبره PostgreSQL مكرراً في قيود UNIQUE العادية، لكن
--      هذا سلوك متوقع بالفعل ولسنا بحاجة لتغييره؛ الفهرس الجزئي هنا
--      يستثني بوضوح الصفوف المؤرشفة (deleted_at) من فحص التكرار حتى
--      يمكن إعادة استخدام نفس رقم الجريدة/الاسم بعد أرشفة السجل القديم.
--   2) عمود district قد يكون NULL، والمقارنة بـ NULL لا تُعتبر تكراراً
--      في فهارس UNIQUE (وهذا مقبول هنا: مستأجرون بلا ناحية محددة لا
--      يُمنع تكرار اسمهم فيما بينهم إلا إذا حُدّدت الناحية).

-- تأكد من وجود عمود deleted_at (الأرشفة الناعمة المستخدمة في tenants.js)
ALTER TABLE main_data ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- 1) منع تكرار رقم الجريدة بين السجلات غير المؤرشفة
CREATE UNIQUE INDEX IF NOT EXISTS main_data_gazette_unique
  ON main_data (gazette)
  WHERE deleted_at IS NULL AND gazette IS NOT NULL AND gazette <> '';

-- 2) منع تكرار (الاسم + الناحية) معاً بين السجلات غير المؤرشفة
--    (نفس الاسم في ناحية مختلفة، أو بلا ناحية محددة، مسموح به)
CREATE UNIQUE INDEX IF NOT EXISTS main_data_name_district_unique
  ON main_data (name, district)
  WHERE deleted_at IS NULL AND district IS NOT NULL AND district <> '';

-- ملاحظة تشغيلية: إذا فشل تنفيذ هذا الملف بخطأ "duplicate key value"، فهذا
-- يعني وجود بيانات مكررة فعلياً في main_data حالياً. نفّذ الاستعلامين
-- التاليين لتحديدها ثم عالِجها يدوياً (بالأرشفة أو التصحيح) قبل إعادة المحاولة:
--
--   SELECT gazette, COUNT(*) FROM main_data
--   WHERE deleted_at IS NULL AND gazette IS NOT NULL AND gazette <> ''
--   GROUP BY gazette HAVING COUNT(*) > 1;
--
--   SELECT name, district, COUNT(*) FROM main_data
--   WHERE deleted_at IS NULL AND district IS NOT NULL AND district <> ''
--   GROUP BY name, district HAVING COUNT(*) > 1;
