// ============================================================
// إعدادات الاتصال بـ Supabase — فصل بيئتي التطوير والإنتاج
// ============================================================
// عبّئ القيم الأربع أدناه: مشروع Supabase منفصل للتطوير، وآخر للإنتاج
// (يُنصح دائماً بعدم اختبار تعديلات جديدة على قاعدة بيانات الإنتاج مباشرة).
// من: Supabase Dashboard → Project Settings → API

const DEV_CONFIG = {
  SUPABASE_URL: "https://nmlibdgiegjeamaeeqll.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5tbGliZGdpZWdqZWFtYWVlcWxsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODM0OTg3NDIsImV4cCI6MjA5OTA3NDc0Mn0.n1wXZAovwJGxse-D0GmxIq6FuqEo75IdczTUsL7rfcM",
};

const PROD_CONFIG = {
  SUPABASE_URL: "https://nmlibdgiegjeamaeeqll.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5tbGliZGdpZWdqZWFtYWVlcWxsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODM0OTg3NDIsImV4cCI6MjA5OTA3NDc0Mn0.n1wXZAovwJGxse-D0GmxIq6FuqEo75IdczTUsL7rfcM",
};

// ------------------------------------------------------------
// اختيار البيئة تلقائياً حسب الـ Hostname الذي يُفتح منه الموقع.
// هذا المشروع Vanilla JS بلا خطوة Build، لذا لا يمكن الاعتماد على
// متغيرات بيئة Cloudflare Pages وقت التشغيل داخل المتصفح مباشرة —
// الحل العملي هو التمييز حسب الـ Hostname كما هو مطبّق هنا.
// (انظر تعليمات النشر في نهاية هذا الملف لطريقة بديلة عبر Cloudflare Pages Functions)
// ------------------------------------------------------------
const PRODUCTION_HOSTNAMES = [
  "your-production-domain.com", // عدّل هذا إلى نطاق الإنتاج الفعلي بعد الربط
  "www.your-production-domain.com",
];

const host = typeof window !== "undefined" ? window.location.hostname : "";
const isLocalDev = host === "localhost" || host === "127.0.0.1" || host === "";
const isProductionHost = PRODUCTION_HOSTNAMES.includes(host);

// أي نطاق آخر (مثل معاينات Cloudflare Pages *.pages.dev لكل Pull Request)
// يُعامل تلقائياً كبيئة تطوير، حتى لا تُختبر تعديلات غير مكتملة على بيانات الإنتاج.
const useProd = isProductionHost && !isLocalDev;

const ACTIVE_CONFIG = useProd ? PROD_CONFIG : DEV_CONFIG;

export const SUPABASE_URL = ACTIVE_CONFIG.SUPABASE_URL;
export const SUPABASE_ANON_KEY = ACTIVE_CONFIG.SUPABASE_ANON_KEY;
export const IS_PRODUCTION = useProd;

// اسم التطبيق (يظهر في الشريط العلوي وشاشة التثبيت)
export const APP_NAME = "نظام الإدارة العقارية والزراعية";

// ------------------------------------------------------------
// مفتاح VAPID العام لإشعارات Web Push (js/notifications.js).
// أنشئ زوج المفاتيح (عام/خاص) بأمر واحد على جهازك:
//   npx web-push generate-vapid-keys
// ضع المفتاح العام هنا فقط (آمن ليكون عاماً بطبيعته)، وضع المفتاح
// الخاص كسرّ في Supabase Edge Functions (VAPID_PRIVATE_KEY) — لا
// تضعه أبداً في هذا الملف لأنه يُشحن للمتصفح مباشرة.
// ------------------------------------------------------------
export const VAPID_PUBLIC_KEY = "YOUR-VAPID-PUBLIC-KEY";

// ------------------------------------------------------------
// بديل اختياري (أقوى أمنياً): استخدام متغيرات بيئة Cloudflare Pages
// الحقيقية عبر Cloudflare Pages Functions بدل هذا الملف الثابت:
// 1) أنشئ ملف functions/config.js في جذر المشروع (Pages Functions).
// 2) اجعله يُعيد استجابة JS تقرأ env.SUPABASE_URL و env.SUPABASE_ANON_KEY
//    من Cloudflare Pages → Settings → Environment variables.
// 3) استبدل الاستيراد من "./config.js" إلى "/config.js" (المسار الديناميكي).
// هذا يتطلب تعديل بنية الاستيراد في باقي الملفات، لذا اعتمدنا هنا الحل
// الأبسط (Hostname) المناسب لمشروع Vanilla JS بلا خطوة بناء.
// ------------------------------------------------------------
