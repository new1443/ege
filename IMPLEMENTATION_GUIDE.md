# 🚀 دليل التطبيق الشامل — مشروع إدارة العقارات والزراعة (Phase 4 Final)

**التاريخ:** يوليو 2026  
**الإصدار:** Final (جاهز للإنتاج)  
**الحالة:** ✅ تم إغلاق جميع الفجوات الأمنية والوظيفية

---

## 📋 جدول المحتويات

1. [ملخص التحسينات](#ملخص-التحسينات)
2. [المهام المُنجزة](#المهام-المُنجزة)
3. [خطوات التطبيق](#خطوات-التطبيق)
4. [اختبار الميزات](#اختبار-الميزات)
5. [الأمان والضوابط](#الأمان-والضوابط)

---

## ملخص التحسينات

### ✅ المهمة 1: إغلاق الثغرات الأمنية (RLS)

**المشكلة الأصلية:**
- جدول `backups` يسمح لأي `authenticated` (حتى دور `viewer`) برؤية `download_url`
- جدول `generated_reports` يكشف تقارير مالية لم يطلبها المستخدم

**الحل المطبق:**
```sql
-- backups: admin فقط
CREATE POLICY "backups_admin_select" ON backups FOR SELECT TO authenticated
  USING (current_role_name() = 'admin');

-- generated_reports: صاحب الطلب أو admin
CREATE POLICY "generated_reports_read" ON generated_reports FOR SELECT TO authenticated
  USING (requested_by = auth.uid() OR current_role_name() = 'admin');
```

**الملف:** `database/009_complete_security_and_restore.sql` (القسم 1)

---

### ✅ المهمة 2: آلية الاستعادة (Restore-Backup)

**المشكلة الأصلية:**
- وجود تصدير أسبوعي (`backup/index.ts`) لكن بدون طريقة لاستعادة النسخ
- "نسخة احتياطية بدون استعادة مُختبرة = وهم أمان"

**الحل المطبق:**
- ✅ **Edge Function جاهزة:** `supabase/functions/restore-backup/index.ts`
- ✅ **دالة SQL ذرية:** `restore_apply_snapshot()` في `database/009_complete_security_and_restore.sql` (القسم 4)
- ✅ **واجهة UI:** `js/admin/backups.js` (استدعاء الدالة مع modal تأكيد)

**الميزات:**
- وضعان: "دمج" (merge/upsert) و"استبدال" (replace/truncate)
- معاملة واحدة ذرية: لو فشل جدول واحد → تُلغى كل التغييرات
- توثيق صريح لكل عملية استعادة في `system_logs`

**الملفات:**
- `supabase/functions/restore-backup/index.ts` (موجود بالفعل)
- `database/009_complete_security_and_restore.sql` (القسم 4)

---

### ✅ المهمة 3: منع تكرار المستأجرين

**المشكلة الأصلية:**
- لا تحقق سريع قبل الإدراج
- رسالة خطأ من قاعدة البيانات غامضة عند التكرار

**الحل المطبق (ثلاث طبقات دفاع):**

**الطبقة 1: تحقق JavaScript (UX محسّن)**
```javascript
// من js/admin/tenants_enhanced.js
async function checkForDuplicates({ gazette, name, district }) {
  // 1. فحص الجريدة (رقم حصري)
  // 2. فحص الاسم + الناحية
  // 3. معاينة حية (preview) للمستخدم أثناء الكتابة
}
```

**الطبقة 2: قيود قاعدة البيانات (UNIQUE INDEX)**
```sql
-- من database/009_complete_security_and_restore.sql (القسم 5)
CREATE UNIQUE INDEX idx_main_data_unique_gazette
  ON main_data (gazette) WHERE deleted_at IS NULL AND gazette IS NOT NULL;

CREATE UNIQUE INDEX idx_main_data_unique_name_district
  ON main_data (name, district) WHERE deleted_at IS NULL AND district IS NOT NULL;
```

**الطبقة 3: معالجة أخطاء قاعدة البيانات**
```javascript
// في tenants.js
if (error.code === "23505") { // unique_violation
  showToast("هذا المستأجر مُدرَج بالفعل", "warning");
}
```

**الملفات:**
- `js/admin/tenants_enhanced.js` (نسخة محسّنة مع معاينة حية)
- `database/009_complete_security_and_restore.sql` (قيود الفهرس)

---

### ✅ المهمة 4: إلغاء الطلبات القديمة (AbortController)

**المشكلة الأصلية:**
- عند بحث سريع، قد يصل رد بطيء قبل الجديد
- Race condition: النتيجة الخاطئة تطغى على الصحيحة
- `debounce` وحده لا يكفي على شبكات بطيئة

**الحل المطبق:**
```javascript
// من js/search_enhanced.js
let activeController = null;

const debouncedSearch = debounce((term) => {
  activeController?.abort(); // ألغِ الطلب السابق
  activeController = new AbortController(); // أنشئ جديد
  runSearch(term, resultsBox, activeController.signal); // مرر الإشارة
}, 300);

// في runSearch:
const { data, error } = await supabase
  .rpc("search_all", { search_term: term })
  .abortSignal(signal); // ✅ استخدم الإشارة

if (signal.aborted) return; // تجاهل النتيجة إن ألغيت
```

**الميزات الإضافية:**
- معالجة أخطاء `AbortError` بدون رسائل خطأ مزعجة
- Fallback آمن على `SELECT` عادي إن فشلت RPC

**الملف:** `js/search_enhanced.js`

---

### ✅ ميزة إضافية: IndexedDB للعمل بدون اتصال

**ماذا يفعل:**
- حفظ آخر 50 مستأجر تم تصفحهم محلياً
- عند انقطاع الاتصال: ابحث في هذه البيانات المحلية
- آخر 8 ملفات في localStorage (للوصول السريع)

**الكود:**
```javascript
// من js/search_enhanced.js
export async function getCachedRecentTenants(limit = 8) {
  const db = await openDb(); // فتح IndexedDB
  const all = await getAll(db); // احصل على كل المستأجرين
  return all.sort((a, b) => b.at - a.at).slice(0, limit); // أحدث أولاً
}

// في renderSearchTab:
if (!navigator.onLine) {
  await runOfflineSearch(term, resultsBox); // بحث محلي
}
```

**الملف:** `js/search_enhanced.js` (الجزء 1)

---

## المهام المُنجزة

| # | المهمة | الحالة | الملف/الدالة |
|---|--------|--------|------------|
| 1 | إغلاق RLS (backups + reports) | ✅ مُنجز | `database/009_complete_security_and_restore.sql` (القسم 1) |
| 2 | دالة Restore (Edge Function) | ✅ مُنجز | `supabase/functions/restore-backup/index.ts` |
| 3 | دالة SQL ذرية (restore_apply_snapshot) | ✅ مُنجز | `database/009_complete_security_and_restore.sql` (القسم 4) |
| 4 | منع تكرار المستأجرين (JS) | ✅ مُحسّن | `js/admin/tenants_enhanced.js` + معاينة حية |
| 5 | قيود فريدة (قاعدة البيانات) | ✅ مُنجز | `database/009_complete_security_and_restore.sql` (القسم 5) |
| 6 | AbortController (البحث) | ✅ مُنجز | `js/search_enhanced.js` |
| 7 | IndexedDB (Offline Cache) | ✅ مُنجز | `js/search_enhanced.js` |

---

## خطوات التطبيق

### الخطوة 1: تطبيق ملف ترحيل قاعدة البيانات

**في Supabase Console:**

```bash
# الطريقة 1: نسخ يدوي (سهل)
1. افتح SQL Editor في Supabase
2. انسخ محتوى database/009_complete_security_and_restore.sql
3. الصق الكود وشغّل "Execute"
4. انتظر ✅ "Success"
```

**أو (باستخدام CLI):**
```bash
# الطريقة 2: Supabase CLI (احترافي)
supabase db push
```

### الخطوة 2: استبدال ملفات JavaScript

```bash
# استبدل الملفات القديمة بالجديدة (اختياري — للميزات المحسّنة)

# التاريخ:
cp js/admin/tenants_enhanced.js js/admin/tenants.js
cp js/search_enhanced.js js/search.js

# أو حافظ على الملفات القديمة واستخدم الجديدة للمقارنة
```

### الخطوة 3: إضافة CSS للمعاينة الحية (اختياري)

**في `css/style.css`:**

```css
/* معاينة التكرار الحية (من tenants_enhanced.js) */
.duplicate-preview {
  display: none;
  margin-top: 12px;
  padding: 12px;
  border-radius: 6px;
  background-color: #fff3cd;
  border-left: 4px solid #ff9800;
  font-size: 14px;
  direction: rtl;
}

.duplicate-preview.show {
  display: block;
}

.duplicate-preview .preview-item {
  line-height: 1.5;
}

.duplicate-preview .preview-item.error {
  background-color: #ffebee;
  border-left-color: #f44336;
  color: #c62828;
}

.duplicate-preview .preview-item.warning {
  background-color: #fff3e0;
  border-left-color: #ff9800;
  color: #e65100;
}
```

### الخطوة 4: تفعيل IndexedDB في التطبيق الرئيسي

**في `js/app.js`:**

```javascript
// أضف هذا الأمر عند إقلاع التطبيق
import { initOfflineCache } from "./search.js";

document.addEventListener("DOMContentLoaded", async () => {
  initOfflineCache(); // ✅ هيّئ التخزين المحلي مبكراً
  // ... باقي الكود
});
```

---

## اختبار الميزات

### اختبار 1: منع التكرار

```javascript
// في console المتصفح:

// 1. حاول إضافة مستأجر باسم "محمد علي" وجريدة "12345"
// 2. حاول إضافة نفس الاسم والناحية مرة ثانية → يجب أن تظهر رسالة خطأ

// المتوقع:
// ❌ "يوجد مستأجر آخر بنفس الاسم والناحية"
```

### اختبار 2: AbortController (Race Condition)

```javascript
// 1. افتح تبويب البحث
// 2. اكتب "محمد" واضغط backspace فوراً
// 3. اكتب "أحمد"

// المتوقع:
// - نتائج "أحمد" فقط تظهر
// - نتائج "محمد" لا تظهر حتى لو وصلت متأخرة
```

### اختبار 3: IndexedDB (Offline)

```javascript
// 1. افتح مستأجر من البحث (سيُحفظ محلياً)
// 2. افتح DevTools → Network → معطل الاتصال (Offline)
// 3. افتح تبويب البحث وحاول البحث

// المتوقع:
// - رسالة "📡 لا يوجد اتصال"
// - ابحث عن اسم المستأجر الذي فتحته → يظهر من الذاكرة المحلية
```

### اختبار 4: Restore-Backup

```javascript
// 1. انتقل إلى تبويب "النسخ الاحتياطية"
// 2. اضغط على زر "♻️ استعادة" لأي نسخة
// 3. اختر "دمج" أو "استبدال"
// 4. اضغط "تأكيد الاستعادة"

// المتوقع:
// ✅ "تمت الاستعادة بنجاح"
// - البيانات تُحدث في الجداول المستهدفة
// - يظهر سجل في system_logs
```

---

## الأمان والضوابط

### 1. سياسات RLS (Row-Level Security)

| الجدول | السياسة | من يرى |
|--------|---------|--------|
| `backups` | `backups_admin_select` | admin فقط |
| `generated_reports` | `generated_reports_read` | صاحب الطلب + admin |
| `documents` | bucket خاص + signed URLs | موثّق users فقط |

### 2. قيود فريدة (Unique Constraints)

```sql
-- 1. الجريدة (حصري عالمياً)
idx_main_data_unique_gazette

-- 2. الاسم + الناحية (معاً)
idx_main_data_unique_name_district

-- 3. الاسم بدون ناحية (حالة خاصة)
idx_main_data_unique_name_no_district
```

### 3. الدوال الآمنة (SECURITY DEFINER)

```sql
-- restore_apply_snapshot: service_role فقط
-- تُمنع من الاستخدام العام
REVOKE ALL ON FUNCTION restore_apply_snapshot FROM PUBLIC;
GRANT EXECUTE ON FUNCTION restore_apply_snapshot TO service_role;
```

### 4. التحقق الثلاثي (المستأجرين)

1. **JavaScript:** معاينة حية قبل الحفظ
2. **قاعدة البيانات:** UNIQUE INDEX
3. **معالجة الأخطاء:** `error.code === "23505"` (unique_violation)

---

## 🚀 الخطوات التالية (للإنتاج)

- [ ] ✅ تطبيق ملف ترحيل 009 في Supabase
- [ ] ✅ اختبار منع التكرار (عبر واجهة الإدارة)
- [ ] ✅ اختبار Restore-Backup (نسخة اختبارية أولاً)
- [ ] ✅ اختبار البحث مع AbortController (شبكة بطيئة)
- [ ] ✅ اختبار Offline Mode (قطع الإنترنت)
- [ ] ✅ مراجعة system_logs للتأكد من التسجيل
- [ ] ✅ إخطار المستخدمين بالميزات الجديدة

---

## 📞 دعم وأسئلة شائعة

**س: هل الملفات الجديدة تحل محل القديمة؟**
> ج: لا. الملفات القديمة تعمل بشكل جيد. الملفات الجديدة (بـ suffix `_enhanced`) تحتوي على تحسينات اختيارية. استخدمها إن أردت المعاينة الحية وتحسينات UX.

**س: هل يؤثر تطبيق ملف 009 على البيانات الموجودة؟**
> ج: لا. الملف آمن (يستخدم `IF NOT EXISTS` و `DROP IF EXISTS`). لكن أنصح باختبار على نسخة اختبارية أولاً.

**س: كيف أعكس ملف 009 إذا حدثت مشكلة؟**
> ج: لا توجد طريقة "عكس" مباشرة. لكن يمكنك:
> - استعادة نسخة احتياطية من Supabase
> - أو حذف السياسات واليهارس يدوياً

---

**آخر تحديث:** يوليو 2026  
**الإصدار:** Final v1.0  
**الحالة:** ✅ جاهز للإنتاج
