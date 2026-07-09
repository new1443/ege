# نظام الإدارة العقارية والزراعية

تطبيق ويب تقدّمي (PWA) بواجهة عربية كاملة RTL، مبني على **Supabase** (قاعدة بيانات + مصادقة +
تخزين ملفات)، ومُستضاف على **Cloudflare Pages**. لا توجد خطوة بناء (build) — HTML/CSS/JS
مباشرة (Vanilla JS ES Modules)، **كل ملفات هذا المجلد هي جذر الموقع نفسه** وجاهزة للرفع
المباشر كما هي.

التبويبات الخمسة: 🔍 البحث · 🧮 العمليات الحسابية · 📝 المذكرة · 👤 حسابي · ⚙️ الإدارة (للمسؤول فقط).

> هذه النسخة تشمل **المرحلتين 1 و2** كاملتين من تقرير التحليل، بالإضافة إلى **كل إصلاحات
> تقرير التدقيق الشامل** (راجع القسم 13 أدناه): إغلاق ثغرة كشف روابط النسخ الاحتياطية/التقارير،
> استعادة (Restore) فعلية للنسخ الاحتياطية، إشعارات Web Push حقيقية لتذكيرات الاستحقاق،
> منع تكرار المستأجرين على مستوى القاعدة والواجهة، إلغاء تداخل طلبات البحث (AbortController)،
> تخزين مؤقت للعمل دون اتصال، وتحويل bucket الوثائق إلى خاص مع فحص نوع الملف.

---

## 1) هيكل المشروع

```
├── index.html                 ← نقطة الدخول (17 سطراً فقط، يستدعي js/app.js)
├── manifest.json               ← PWA
├── sw.js                       ← Service Worker (عمل بلا اتصال)
├── icons/                      ← أيقونات التطبيق
├── css/style.css
├── js/
│   ├── config.js               ← ★ ضع هنا بيانات Supabase (DEV_CONFIG / PROD_CONFIG)
│   ├── supabaseClient.js
│   ├── auth.js
│   ├── theme.js
│   ├── router.js               ← History API: روابط قابلة للمشاركة بين التبويبات/الأقسام
│   ├── errorHandler.js         ← معالجة أخطاء موحدة + Toast عربية
│   ├── pagination.js           ← مكوّن Pagination حقيقي قابل لإعادة الاستخدام
│   ├── rentPricesRepo.js       ← أسعار إيجار الفدان + Fallback محلي عند انقطاع الاتصال
│   ├── notifications.js        ← ★ جديد: اشتراك/إلغاء Web Push لتذكيرات الاستحقاق
│   ├── search.js               (تبويب البحث: AbortController + تخزين مؤقت IndexedDB لآخر 50 مستأجراً)
│   ├── tenant.js               (صفحة ملف المستأجر الموحدة: مساحات/تعديات/وثائق/مالي)
│   ├── calculator.js           (نواة حسابات رياضية بحتة: فدان/قيراط/سهم + الإيجار)
│   ├── calculatorTab.js        (واجهة تبويب الحاسبة)
│   ├── notes.js                (تبويب المذكرة)
│   ├── account.js              (تبويب حسابي — يشمل تفعيل/تعطيل تذكير الاستحقاقات فعلياً)
│   ├── utils/
│   │   ├── debounce.js         ← دالة debounce مركزية واحدة (بدل التكرار في كل ملف)
│   │   └── uiState.js          ← مكوّنات موحّدة لحالات تحميل/فارغ/خطأ
│   └── admin/                  ← تبويب الإدارة، مُقسَّم إلى وحدات (كان admin.js واحداً بـ831 سطراً)
│       ├── index.js            (نقطة الدخول: يجمّع الأقسام + Router للأقسام الفرعية)
│       ├── shared.js           (أدوات مشتركة: بحث مستأجر بالاقتراحات، إلخ)
│       ├── dashboard.js        (لوحة المؤشرات KPI)
│       ├── tenants.js          (يشمل التحقق المسبق من تكرار المستأجرين)
│       ├── documents.js        (رفع خاص + فحص MIME + روابط موقّتة createSignedUrl)
│       ├── areas.js / violations.js
│       ├── rents.js / payments.js / users.js
│       ├── backups.js          (سجل + تصدير CSV + ★ استعادة (Restore) فعلية)
├── database/
│   ├── 001_base_schema.sql     ← المخطط الأساسي — نفّذه أولاً
│   ├── 002_enhancements.sql    ← أدوار، RLS كاملة، فهارس، حذف ناعم، بحث موحّد، جدول rent_prices — ثانياً
│   ├── 003_storage_setup.sql   ← bucket الوثائق + bucket النسخ الاحتياطية — ثالثاً
│   ├── 004_reports_setup.sql   ← bucket ونظام التقارير — رابعاً
│   ├── 006_fix_rls_backups_reports.sql  ← ★ إصلاح أمني حرج + دالة الاستعادة الذرّية — خامساً
│   ├── 007_push_subscriptions.sql       ← ★ جدول اشتراكات Web Push — سادساً
│   └── 008_add_unique_constraints.sql   ← ★ منع تكرار المستأجرين على مستوى القاعدة — سابعاً
├── supabase/functions/
│   ├── backup/index.ts           ← النسخ الاحتياطي الدوري
│   ├── restore-backup/index.ts   ← ★ جديد: استعادة نسخة احتياطية (دمج/استبدال)
│   ├── send-notifications/index.ts ← ★ جديد: إرسال تذكيرات الاستحقاق عبر Web Push
│   └── generate-report/index.ts  ← توليد التقارير
├── package.json
└── README.md
```

⚠️ **بدون الخطوة رقم 3 أدناه (تعديل `js/config.js`) سيظهر التطبيق شاشة "لم يتم إعداد الاتصال
بقاعدة البيانات" تلقائياً بدل شاشة فارغة أو معطوبة** — هذا سلوك متعمّد، وليس عطلاً.

---

## 2) إعداد قاعدة البيانات على Supabase

1. أنشئ **مشروعين** منفصلين على [supabase.com](https://supabase.com) — واحد للتطوير وآخر
   للإنتاج (الخطة المجانية كافية لكل منهما). يمكنك البدء بمشروع واحد فقط والاكتفاء به لو كان
   المشروع صغيراً، لكن يُنصح بالفصل قبل أي نشر فعلي.
2. على **كل مشروع** (تطوير وإنتاج)، من **SQL Editor**، نفّذ الملفات **بالترتيب** (كل
   ملف في استعلام منفصل ثم Run):
   - `database/001_base_schema.sql`
   - `database/002_enhancements.sql`
   - `database/003_storage_setup.sql` (ينشئ bucket `documents` وbucket `backups` مع سياسات RLS)
   - `database/004_reports_setup.sql` (bucket ونظام التقارير)
   - `database/006_fix_rls_backups_reports.sql` — ★ **إلزامي وحرج**: يغلق ثغرة كانت تسمح لأي
     مستخدم مسجّل دخول (حتى viewer) بقراءة روابط تحميل النسخ الاحتياطية والتقارير، ويحوّل
     bucket `documents` إلى خاص، وينشئ دالة الاستعادة الذرّية `restore_apply_snapshot`.
   - `database/007_push_subscriptions.sql` — جدول اشتراكات Web Push.
   - `database/008_add_unique_constraints.sql` — فهارس فريدة تمنع تكرار المستأجرين.
   
   (لا يوجد ملف `005` — الترقيم يتبع تسلسل تقرير التدقيق كما طُلب.)
3. من **Authentication → Providers**، تأكد أن Email مفعّل (الوضع الافتراضي).
4. أنشئ أول مستخدم (المسؤول) من **Authentication → Users → Add user**، ثم من
   **Table Editor → profiles** غيّر عمود `role` لهذا المستخدم إلى `admin` يدوياً (مرة واحدة
   فقط — بعدها يمكن للمسؤول ترقية بقية المستخدمين من تبويب "الإدارة → المستخدمون").
5. من **Project Settings → API** انسخ لكل مشروع: `Project URL` و`anon public` key.

---

## 3) ربط الواجهة بمشروعيك — تطوير/إنتاج (خطوة إلزامية)

افتح `js/config.js`. يختار الملف تلقائياً بين إعدادي التطوير والإنتاج حسب الـ **Hostname** الذي
يُفتح منه الموقع (لأن المشروع Vanilla JS بلا خطوة Build، فهذا أبسط حل عملي — بديل أقوى أمنياً
عبر Cloudflare Pages Functions موثّق كتعليق داخل الملف نفسه):

```js
const DEV_CONFIG = {
  SUPABASE_URL: "https://xxxxxxxx-dev.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOi....",
};
const PROD_CONFIG = {
  SUPABASE_URL: "https://xxxxxxxx-prod.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOi....",
};
const PRODUCTION_HOSTNAMES = ["your-production-domain.com", "www.your-production-domain.com"];
```

- `localhost`/`127.0.0.1` وأي نطاق معاينة آخر (مثل `*.pages.dev` لكل Pull Request) يُعامل
  تلقائياً كبيئة **تطوير**، حتى لا تُختبر تعديلات غير مكتملة على بيانات الإنتاج.
- عدّل `PRODUCTION_HOSTNAMES` إلى نطاق إنتاجك الحقيقي بعد ربط الدومين.

> هذان المفتاحان (URL + anon key) آمنان للنشر العلني في كود الواجهة الأمامية؛ الحماية الفعلية
> تتم عبر سياسات RLS في قاعدة البيانات (مفعّلة بالفعل في ملفات الترحيل).

---

## 4) التجربة المحلية (اختياري)

```bash
npx serve .
# أو
python3 -m http.server 8080
```
ثم افتح الرابط الذي يظهر في الطرفية (سيُستخدم تلقائياً `DEV_CONFIG` لأن Hostname سيكون
`localhost`).

> **لا تفتح `index.html` مباشرة بالنقر المزدوج (file://)** — المتصفح يمنع ES Modules على
> بروتوكول file. استخدم دائماً خادماً محلياً كما أعلاه.

---

## 5) نشر Edge Function النسخ الاحتياطي الدوري

يتطلب [Supabase CLI](https://supabase.com/docs/guides/cli) مُثبّتاً محلياً:

```bash
supabase functions deploy backup
supabase secrets set BACKUP_SECRET=ضع-قيمة-عشوائية-قوية-هنا
```

لتفعيل الجدولة الأسبوعية التلقائية:
1. فعّل إضافتي `pg_cron` و`pg_net` من **Database → Extensions** في لوحة Supabase.
2. نفّذ أمر `cron.schedule(...)` الموجود كتعليق في نهاية `database/003_storage_setup.sql`
   (بعد استبدال `<PROJECT-REF>` و`<BACKUP_SECRET>` بقيمهما الفعلية).
3. بديل بلا `pg_cron`: جدولة GitHub Action تستدعي رابط الدالة أسبوعياً عبر `curl`.

بعد كل تشغيل، تظهر النسخة تلقائياً في تبويب **الإدارة → النسخ الاحتياطية**.

✅ **تحديث أمني (تم تنفيذه)**: bucket `documents` أصبح **خاصاً** (وليس عام القراءة كما كان)
بعد تنفيذ `006_fix_rls_backups_reports.sql`. الواجهة (`js/admin/documents.js` و`js/tenant.js`)
تستخدم الآن `createSignedUrl()` لتوليد رابط صالح لخمس دقائق فقط عند فتح الملف فعلياً، بدل رابط
عام دائم. كما تُفحص أنواع الملفات (MIME) قبل الرفع (PDF/JPG/PNG/WEBP/DOC/DOCX فقط).

---

## 5ب) نشر Edge Function نظام التقارير (المرحلة 3)

أولاً نفّذ `database/004_reports_setup.sql` من SQL Editor (يُنشئ bucket خاص `reports`
وجدول `generated_reports` للتدقيق)، ثم انشر الدالة:

```bash
supabase functions deploy generate-report
```

لا حاجة لأسرار إضافية — الدالة تستخدم `SUPABASE_URL` و`SUPABASE_ANON_KEY` و
`SUPABASE_SERVICE_ROLE_KEY` المتوفرة تلقائياً لكل Edge Function.

**للتجربة محلياً قبل النشر:**
```bash
supabase functions serve generate-report --env-file supabase/.env.local
```

**لماذا تُخرج الدالة ملف HTML وليس PDF ثنائياً مباشرة؟** مكتبات PDF المتاحة في Deno (مثل
`pdf-lib`) لا تدعم تشكيل الحروف العربية (Arabic shaping) ولا اتجاه RTL تلقائياً، فاستخدامها
كان سينتج نصاً عربياً غير صحيح. البديل المعتمَد هنا: تُولَّد صفحة HTML كاملة التنسيق
(RTL + CSS طباعة احترافية `@page`/`@media print`)، تُرفع إلى Storage، ويحصل المستخدم على
رابط موقّت (صالح 24 ساعة) يفتحه المتصفح مباشرة، ثم يضغط "طباعة → حفظ كـ PDF" — وهو ما ينتج
عملياً ملف PDF بجودة طباعة كاملة ودعم عربي سليم 100%، بدون أي تبعيات خارجية معقّدة.
إن احتجت لاحقاً ملف PDF ثنائياً بدون أي تدخل من المستخدم (مثلاً لإرفاقه تلقائياً في بريد)،
الحل هو استدعاء خدمة تحويل HTML→PDF خارجية تعتمد متصفحاً حقيقياً (مثل Browserless أو
Gotenberg) من داخل هذه الدالة بدلاً من الرفع المباشر.

---

## 5ج) نشر Edge Function الاستعادة (Restore) — إصلاح قسم 2 د من تقرير التدقيق

بعد تنفيذ `006_fix_rls_backups_reports.sql` (ينشئ دالة `restore_apply_snapshot` المطلوبة):

```bash
supabase functions deploy restore-backup
```

لا حاجة لأسرار إضافية (تستخدم `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` التلقائيتين، وتتحقق
من صلاحية `admin` عبر التوكن المُرسَل من الواجهة). زر "♻️ استعادة" يظهر تلقائياً في تبويب
**الإدارة → النسخ الاحتياطية** أمام كل نسخة تلقائية (التي تملك `file_path`)، لمن دوره `admin`
فقط، مع نافذة تأكيد تتيح اختيار **دمج** (upsert فوق الموجود، موصى به) أو **استبدال كامل**
(حذف الجداول المستهدفة أولاً). العملية بأكملها ذرّية (Transaction واحدة) — فشل جدول واحد
يُلغي كل التغييرات.

⚠️ جرّب الاستعادة على مشروع **التطوير** أولاً قبل أي استخدام فعلي على الإنتاج.

---

## 5د) نشر Edge Function إشعارات الاستحقاق (Web Push) — إصلاح قسم 0 من تقرير التدقيق

هذه الميزة كانت موصوفة كمُنجزة (عمود `profiles.notify_due` موجود منذ البداية) لكن بلا أي كود
يستهلكها فعلياً. الخطوات:

1. **وَلِّد زوج مفاتيح VAPID** (مرة واحدة لكل مشروع):
   ```bash
   npx web-push generate-vapid-keys
   ```
2. ضع **المفتاح العام** في `js/config.js` (`VAPID_PUBLIC_KEY`).
3. ضع **المفتاح الخاص** كسرّ للدالة (لا تضعه أبداً في كود الواجهة):
   ```bash
   supabase functions deploy send-notifications
   supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com
   supabase secrets set NOTIFY_SECRET=قيمة-عشوائية-قوية   # اختياري لكن يُنصح به
   ```
4. لتفعيل التشغيل اليومي التلقائي، نفّذ أمر `cron.schedule(...)` الموجود كتعليق في نهاية
   `supabase/functions/send-notifications/index.ts` (بعد تفعيل `pg_cron`/`pg_net`).

كل مستخدم يفعّل التذكير بنفسه من تبويب **حسابي → الإعدادات → تذكير الاستحقاقات** (يطلب إذن
المتصفح ويسجّل اشتراك الجهاز في `push_subscriptions`). الدالة ترسل إشعاراً لكل استحقاق خلال
7 أيام قادمة لكل من فعّل التذكير، وتحذف تلقائياً أي اشتراك جهاز لم يعد صالحاً (410/404).

> ملاحظة توافق: بعض متصفحات iOS تدعم Web Push فقط للتطبيقات "المثبَّتة" على الشاشة الرئيسية
> (Add to Home Screen)، وليس داخل تبويب Safari العادي.

---

## 6) رفع الكود على GitHub

```bash
git init
git add .
git commit -m "النسخة الكاملة: المرحلتان 1 و2"
git branch -M main
git remote add origin https://github.com/USERNAME/REPO-NAME.git
git push -u origin main
```

---

## 7) النشر على Cloudflare Pages

### الطريقة أ — ربط GitHub (موصى بها، تحديث تلقائي مع كل push)
1. من [pages.cloudflare.com](https://pages.cloudflare.com/) اختر **Create a project → Connect to Git** واربط المستودع.
2. إعدادات البناء: **Framework preset:** None — **Build command:** فارغ — **Build output directory:** `/`
3. **Save and Deploy**.

### الطريقة ب — رفع مباشر (Direct Upload) بدون Git
1. من **Create a project → Upload assets**.
2. اسحب/ارفع **كل محتويات هذا المجلد كما هي** — `index.html` يجب أن يكون في الجذر مباشرة.
3. اضغط **Deploy site**.

---

## 8) نظام الأدوار

| الدور | البحث | الحاسبة | المذكرة | الإدارة |
|---|---|---|---|---|
| admin | ✔ | ✔ | ✔ | ✔ كامل (مستأجرون، مساحات، تعديات، وثائق، إيجارات، سداد، مستخدمون، نسخ احتياطية) |
| editor | ✔ | ✔ | ✔ (خاصة به) | ✔ إدخال/تعديل بيانات بلا حذف نهائي أو أرشفة |
| viewer | ✔ (قراءة فقط) | ✔ | ✔ (خاصة به) | ✘ |

الحذف من تبويب الإدارة للمستأجرين "أرشفة" (Soft Delete عبر عمود `deleted_at`) وليس حذفاً
نهائياً. عناصر المساحات/التعديات/الوثائق تُحذف نهائياً حالياً (متاح لـ admin فقط عبر RLS).

---

## 9) نواة الحاسبة (تبويب 🧮)

- `1 فدان = 24 قيراط`, `1 قيراط = 24 سهم`, `1 فدان = 576 سهم`.
- `normalize()`, `entriesTotal()`, `subtractTotals()`, `areaToFaddanDecimal()`, `calcRent()` —
  في `js/calculator.js` (حسابات رياضية بحتة، بلا اتصال شبكة).
- سعر إيجار الفدان لكل سنة مربوط بجدول **`rent_prices` في Supabase** (`js/rentPricesRepo.js`)
  بدل التخزين المحلي القديم عبر IndexedDB — بحيث يرى كل المستخدمين نفس السعر لنفس السنة.
- حاسبات إضافية: الإيجار مقابل السداد، الأيام المتأخرة وغرامة تجريبية اختيارية، توزيع الإيجار
  على المساحة.

---

## 10) روابط قابلة للمشاركة (Router)

بفضل `js/router.js` (History API)، يعكس عنوان الصفحة التبويب/القسم الحالي:
- `/#/admin` → تبويب الإدارة، قسم المستأجرون افتراضياً.
- `/#/admin/violations` → تبويب الإدارة، قسم التعديات مباشرة.

يعمل زرا الرجوع/التقدم في المتصفح بشكل طبيعي، ويمكن نسخ الرابط ومشاركته للوصول مباشرة لنفس
الشاشة (بعد تسجيل الدخول).

---

## 11) ملاحظات أمنية قبل الإطلاق الفعلي

- فعّل **Point-in-time Recovery** من إعدادات مشروع Supabase (إضافة للنسخ الاحتياطي الدوري
  عبر Edge Function المذكور أعلاه).
- لا توجد شاشة تسجيل حساب ذاتي (Sign-up) بتصميم متعمّد — المستخدمون يُضافون فقط من لوحة
  Supabase أو بمعرفة مسؤول موجود بالفعل.
- راجع سياسات RLS بعد أي تعديل مستقبلي في المخطط.
- استخدم دائماً مشروع Supabase منفصلاً للتطوير عن الإنتاج (راجع القسم 3).

---

## 12) خارطة الطريق المتبقية (اختيارية لمراحل قادمة)

بعد تنفيذ إصلاحات تقرير التدقيق الشامل (راجع القسم 13)، تبقّى فقط بنود اختيارية غير حرجة:
- عرض ملف تعريف مستأجر كامل دون اتصال (حالياً: قائمة "آخر ملفات تم فتحها" فقط تعمل دون اتصال
  في تبويب البحث؛ فتح ملف المستأجر الكامل بكل تبويباته الفرعية لا يزال يتطلب اتصالاً).
  التمديد الطبيعي: كتابة استجابات `tenant.js` نفسها في IndexedDB أيضاً.
- رسالة "تحديث متاح" اختيارية في Service Worker بدل التحديث الصامت عند إعادة فتح التطبيق.
- توليد تقارير PDF ثنائية مباشرة (بدل HTML→طباعة) عبر خدمة خارجية مثل Gotenberg (راجع القسم 5ب).

---

## 13) ملخص إصلاحات تقرير التدقيق الشامل (هذا التسليم)

| البند | الحالة | أين |
|---|---|---|
| 🔴 ثغرة كشف روابط backups/generated_reports لأي مستخدم مصادَق | ✅ أُغلقت | `006_fix_rls_backups_reports.sql` |
| 🔴 استعادة (Restore) فعلية للنسخ الاحتياطية | ✅ مُنفَّذة (دمج/استبدال، ذرّية بالكامل) | `restore-backup/index.ts` + `admin/backups.js` |
| 🟡 إشعارات Web Push لتذكير الاستحقاقات | ✅ مُنفَّذة | `notifications.js` + `send-notifications/index.ts` + `sw.js` + `007_push_subscriptions.sql` |
| 🟡 AbortController لمنع تداخل طلبات البحث | ✅ مُنفَّذ | `search.js` |
| 🟡 منع تكرار المستأجرين | ✅ مُنفَّذ (فحص مسبق بالواجهة + فهارس فريدة بالقاعدة) | `admin/tenants.js` + `008_add_unique_constraints.sql` |
| 🟡 تخزين مؤقت للعمل دون اتصال (آخر 50 مستأجراً) | ✅ مُنفَّذ جزئياً (قائمة "آخر الملفات" فقط) | `search.js` (IndexedDB) |
| 🟡 Fallback محلي لأسعار الإيجار | ✅ مُنفَّذ | `rentPricesRepo.js` (localStorage) |
| 🟢 bucket الوثائق خاص + فحص MIME | ✅ مُنفَّذ | `006_fix_rls_backups_reports.sql` + `admin/documents.js` |
