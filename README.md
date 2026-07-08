# نظام الإدارة العقارية والزراعية

تطبيق ويب تقدّمي (PWA) بواجهة عربية كاملة RTL، مبني على **Supabase** (قاعدة بيانات + مصادقة +
تخزين ملفات)، ومُستضاف على **Cloudflare Pages**. لا توجد خطوة بناء (build) — HTML/CSS/JS
مباشرة (Vanilla JS ES Modules)، **كل ملفات هذا المجلد هي جذر الموقع نفسه** وجاهزة للرفع
المباشر كما هي.

التبويبات الخمسة: 🔍 البحث · 🧮 العمليات الحسابية · 📝 المذكرة · 👤 حسابي · ⚙️ الإدارة (للمسؤول فقط).

> هذه النسخة تشمل **المرحلتين 1 و2** كاملتين من تقرير التحليل: Pagination حقيقي، معالجة أخطاء
> موحدة، رفع ملفات فعلي لـ Storage، فصل Dev/Prod، نسخ احتياطي دوري، مكوّنات UI موحّدة، روابط
> قابلة للمشاركة (Router)، ربط أسعار الإيجار بقاعدة البيانات، تقسيم `admin.js` إلى وحدات، و
> `debounce` مركزي.

---

## 1) هيكل المشروع

```
├── index.html                 ← نقطة الدخول (17 سطراً فقط، يستدعي js/app.js)
├── manifest.json               ← PWA
├── sw.js                       ← Service Worker (عمل بلا اتصال + استقبال إشعارات Push)
├── icons/                      ← أيقونات التطبيق
├── css/style.css
├── js/
│   ├── config.js               ← ★ بيانات Supabase (DEV_CONFIG/PROD_CONFIG) + VAPID_PUBLIC_KEY
│   ├── supabaseClient.js
│   ├── auth.js
│   ├── theme.js
│   ├── router.js               ← History API: روابط قابلة للمشاركة بين التبويبات/الأقسام
│   ├── errorHandler.js         ← معالجة أخطاء موحدة + Toast عربية
│   ├── onboarding.js           ← جولة تعريفية لأول تسجيل دخول (localStorage: onboarding_seen)
│   ├── notifications.js        ← تفعيل/إيقاف إشعارات Push (Web Push API)
│   ├── pagination.js           ← مكوّن Pagination حقيقي قابل لإعادة الاستخدام
│   ├── rentPricesRepo.js       ← أسعار إيجار الفدان (جدول rent_prices في Supabase)
│   ├── search.js               (تبويب البحث — بحث مع إلغاء الطلبات القديمة عبر AbortController)
│   ├── tenant.js               (صفحة ملف المستأجر الموحدة: مساحات/تعديات/وثائق/مالي)
│   ├── calculator.js           (نواة حسابات رياضية بحتة: فدان/قيراط/سهم + الإيجار)
│   ├── calculatorTab.js        (واجهة تبويب الحاسبة)
│   ├── notes.js                (تبويب المذكرة)
│   ├── account.js              (تبويب حسابي — يشمل تفعيل إشعارات Push)
│   ├── reportModal.js / reportService.js  (توليد التقارير — المرحلة 3)
│   ├── utils/
│   │   ├── debounce.js         ← دالة debounce مركزية واحدة (بدل التكرار في كل ملف)
│   │   └── uiState.js          ← مكوّنات موحّدة لحالات تحميل/فارغ/خطأ
│   └── admin/                  ← تبويب الإدارة، مُقسَّم إلى وحدات (كان admin.js واحداً بـ831 سطراً)
│       ├── index.js            (نقطة الدخول: يجمّع الأقسام + Router للأقسام الفرعية)
│       ├── shared.js           (أدوات مشتركة: بحث مستأجر بالاقتراحات، إلخ)
│       ├── dashboard.js        (لوحة المؤشرات KPI)
│       ├── tenants.js          (يشمل التحقق المسبق من تكرار الجريدة/الاسم+الناحية)
│       ├── areas.js / violations.js / documents.js
│       ├── rents.js / payments.js / users.js
│       └── backups.js          (يشمل زر "استعادة" لأي نسخة تحتوي file_path)
├── database/
│   ├── 001_base_schema.sql     ← المخطط الأساسي — نفّذه أولاً
│   ├── 002_enhancements.sql    ← أدوار، RLS كاملة، فهارس، حذف ناعم، بحث موحّد، جدول rent_prices
│   ├── 003_storage_setup.sql   ← bucket الوثائق العام + bucket النسخ الاحتياطية الخاص
│   ├── 004_reports_setup.sql   ← bucket التقارير + جدول generated_reports (المرحلة 3)
│   ├── 005_add_unique_constraints.sql  ← منع تكرار رقم الجريدة / الاسم+الناحية
│   ├── 006_backups_file_path.sql       ← عمود file_path لدعم استعادة النسخ الاحتياطية
│   └── 007_push_subscriptions.sql      ← جدول اشتراكات إشعارات Push
├── supabase/functions/
│   ├── backup/index.ts             ← Edge Function للنسخ الاحتياطي الدوري
│   ├── generate-report/index.ts    ← Edge Function توليد التقارير (المرحلة 3)
│   ├── send-notifications/index.ts ← Edge Function إشعارات Push لاستحقاقات الإيجار
│   └── restore-backup/index.ts     ← Edge Function استعادة نسخة احتياطية من Storage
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
2. على **كل مشروع** (تطوير وإنتاج)، من **SQL Editor**، نفّذ الملفات الثلاثة **بالترتيب** (كل
   ملف في استعلام منفصل ثم Run):
   - `database/001_base_schema.sql`
   - `database/002_enhancements.sql`
   - `database/003_storage_setup.sql` (ينشئ bucket `documents` عام القراءة، وbucket `backups`
     خاص، مع سياسات RLS لكل منهما)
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

⚠️ **ملاحظة أمنية**: bucket `documents` عام القراءة لسهولة حفظ الرابط العام مباشرة بعد الرفع.
إن كانت الوثائق تحتوي بيانات حسّاسة، يُفضّل جعله خاصاً واستخدام `createSignedUrl()` بدلاً من
`getPublicUrl()` — عدّل ذلك في `uploadDocumentFile()` بملف `js/admin/documents.js` وفي
`003_storage_setup.sql`.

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

## 5ج) نشر Edge Functions الجديدة: إشعارات الاستحقاق + استعادة النسخ الاحتياطية

### أولاً: نفّذ ملفات SQL الجديدة بالترتيب (من SQL Editor في Supabase)
```
database/005_add_unique_constraints.sql   -- منع تكرار رقم الجريدة / الاسم+الناحية
database/006_backups_file_path.sql        -- عمود file_path لدعم استعادة النسخ
database/007_push_subscriptions.sql       -- جدول اشتراكات إشعارات Push
```
⚠️ إن فشل `005_add_unique_constraints.sql` بخطأ "duplicate key"، يعني وجود بيانات مكررة
فعلياً حالياً في `main_data` — الملف نفسه يحتوي استعلامين في آخره لتحديدها؛ عالجها
(بالأرشفة أو التصحيح اليدوي) ثم أعد تنفيذ الملف.

### ثانياً: إشعارات Push للاستحقاقات — `send-notifications`

1. أنشئ زوج مفاتيح VAPID (مرة واحدة فقط لكل مشروع):
   ```bash
   npx web-push generate-vapid-keys
   ```
2. ضع **المفتاح العام** الناتج في `js/config.js` داخل `VAPID_PUBLIC_KEY`.
3. انشر الدالة وسجّل الأسرار (المفتاح **الخاص** لا يوضع أبداً في كود الواجهة):
   ```bash
   supabase functions deploy send-notifications
   supabase secrets set VAPID_PUBLIC_KEY=المفتاح-العام-نفسه-من-config.js
   supabase secrets set VAPID_PRIVATE_KEY=المفتاح-الخاص-الناتج-من-الأمر-أعلاه
   supabase secrets set VAPID_SUBJECT=mailto:admin@your-domain.com
   supabase secrets set NOTIFY_SECRET=ضع-قيمة-عشوائية-قوية-هنا
   ```
4. **التجربة اليدوية فوراً** (بدل انتظار الجدولة):
   ```bash
   curl -X POST "https://<PROJECT-REF>.functions.supabase.co/send-notifications" \
        -H "x-notify-secret: <NOTIFY_SECRET>"
   ```
5. **الجدولة اليومية التلقائية**: نفّذ أمر `cron.schedule(...)` الموجود كتعليق في نهاية
   `database/007_push_subscriptions.sql` (بعد تفعيل `pg_cron`/`pg_net` من
   **Database → Extensions**، واستبدال `<PROJECT-REF>` و`<NOTIFY_SECRET>`)، أو استخدم
   خدمة جدولة خارجية مثل [cron-job.org](https://cron-job.org) لاستدعاء نفس رابط الدالة
   يومياً مع نفس الترويسة.

المستخدم يفعّل الإشعارات من تبويب **👤 حسابي → 🔔 إشعارات المتصفح**؛ يصل الإشعار فقط
للمستخدمين الذين دورهم `admin`/`editor` **و** مفعّلين "تذكير الاستحقاقات" في نفس التبويب.

### ثالثاً: استعادة النسخ الاحتياطية — `restore-backup`

```bash
supabase functions deploy restore-backup
```
لا حاجة لأسرار إضافية (تستخدم `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` التلقائيتين،
وتتحقق من صلاحية `admin` بنفسها عبر جدول `profiles` قبل تنفيذ أي استعادة). الاستعادة تظهر
كزر "↩️ استعادة" بجانب أي نسخة تحتوي `file_path` في تبويب **الإدارة → النسخ الاحتياطية**
(النسخ الموثّقة يدوياً بدون رفع ملف فعلي لا تُظهر الزر لأنه لا يوجد ملف لاستعادته).

⚠️ **الاستعادة تستبدل بيانات حالية** (عبر `upsert` بمطابقة `id`) — يظهر تحذير صريح في
نافذة التأكيد قبل التنفيذ، ويُسجَّل كل تشغيل في `system_logs` وفي سجل نشاط الحساب.

---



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

تم تنفيذ كل بنود المرحلة 3 (🟢) الأساسية من تقرير التحليل في هذا التسليم:
- ✅ جولة تعريفية (Onboarding) لأول تسجيل دخول — `js/onboarding.js`.
- ✅ إشعارات Push فعلية لتذكيرات استحقاق الإيجار — `js/notifications.js` +
  `supabase/functions/send-notifications`.
- ✅ استعادة النسخ الاحتياطية من الواجهة — `supabase/functions/restore-backup`.
- ✅ إلغاء طلبات البحث القديمة تلقائياً عبر `AbortController` — `js/search.js`.
- ✅ منع تكرار رقم الجريدة/اسم المستأجر — `database/005_add_unique_constraints.sql` +
  تحقق مسبق في `js/admin/tenants.js`.

نقاط اختيارية لمراحل مستقبلية أبعد:
- تذكير Push مشابه للمذكرة الشخصية (الحقل `profiles.notify_notes` جاهز، لم يُربط بعد).
- ملف PDF ثنائي حقيقي للتقارير بدل HTML→طباعة (يتطلب خدمة تحويل خارجية، انظر القسم 5ب).
- شاشة "إعادة عرض الجولة التعريفية" يدوياً من تبويب حسابي (حالياً تظهر تلقائياً مرة واحدة
  فقط؛ يمكن استدعاء `startOnboardingTour()` من `js/onboarding.js` من أي زر مستقبلاً).
