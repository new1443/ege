// ============================================================
// Edge Function: نسخ احتياطي دوري لجميع جداول النظام
// ============================================================
// ماذا تفعل:
//   1) تُصدّر جميع الجداول الرئيسية كملف JSON واحد.
//   2) ترفعه إلى Supabase Storage (bucket خاص باسم "backups").
//   3) تُنشئ رابط تحميل موقّع (صالح لمدة أسبوع) وتُسجّله في جدول backups
//      ليظهر تلقائياً في تبويب "النسخ الاحتياطية" داخل لوحة الإدارة.
//
// التشغيل:
//   - يدوياً: POST إلى رابط الدالة (مع الترويسة x-backup-secret إن ضبطت BACKUP_SECRET).
//   - مجدولاً أسبوعياً عبر Supabase Cron (Database → Cron Jobs) باستخدام:
//       select cron.schedule(
//         'weekly-backup',
//         '0 3 * * 0', -- كل أحد الساعة 3 فجراً (UTC)
//         $$ select net.http_post(
//              url := 'https://<PROJECT-REF>.functions.supabase.co/backup',
//              headers := jsonb_build_object('x-backup-secret', '<BACKUP_SECRET>')
//            ) $$
//       );
//     (يتطلب تفعيل إضافتي pg_cron و pg_net من Database → Extensions)
//
// متغيرات البيئة المطلوبة (Project Settings → Edge Functions → Secrets):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  (متوفرتان تلقائياً غالباً)
//   BACKUP_SECRET  (اختياري لكن يُنصح به بشدة لمنع استدعاء الدالة من أي جهة)
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BACKUP_SECRET = Deno.env.get("BACKUP_SECRET") ?? "";
const BACKUP_BUCKET = "backups";
const SIGNED_URL_TTL_SECONDS = 60 * 60 * 24 * 7; // أسبوع واحد

// الجداول التي تُصدَّر في كل نسخة احتياطية
const TABLES = ["main_data", "areas", "violations", "documents", "rents", "payments", "profiles", "rent_prices"];

Deno.serve(async (req) => {
  try {
    if (BACKUP_SECRET) {
      const provided = req.headers.get("x-backup-secret") ?? new URL(req.url).searchParams.get("secret");
      if (provided !== BACKUP_SECRET) {
        return jsonResponse({ success: false, error: "unauthorized" }, 401);
      }
    }

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    // 1) تصدير كل جدول (باستخدام service role الذي يتجاوز RLS للحصول على نسخة كاملة)
    const snapshot: Record<string, unknown[]> = {};
    for (const table of TABLES) {
      const { data, error } = await supabase.from(table).select("*");
      if (error) throw new Error(`فشل تصدير جدول ${table}: ${error.message}`);
      snapshot[table] = data ?? [];
    }

    const now = new Date();
    const stamp = now.toISOString().replace(/[:.]/g, "-");
    const path = `auto/backup-${stamp}.json`;
    const fileContent = JSON.stringify({ generated_at: now.toISOString(), tables: snapshot }, null, 2);
    const rowCount = Object.values(snapshot).reduce((sum, rows) => sum + rows.length, 0);

    // 2) رفع الملف إلى Storage (bucket يُفضّل أن يكون خاصاً/غير عام لحساسية البيانات)
    const { error: uploadError } = await supabase.storage.from(BACKUP_BUCKET).upload(path, new Blob([fileContent], { type: "application/json" }), {
      upsert: false,
      contentType: "application/json",
    });
    if (uploadError) throw new Error(`فشل رفع النسخة الاحتياطية: ${uploadError.message}`);

    // 3) رابط تحميل موقّت وآمن (وليس عاماً) لأن الملف يحتوي بيانات المستأجرين كاملة
    const { data: signedData, error: signError } = await supabase.storage
      .from(BACKUP_BUCKET)
      .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
    if (signError) throw new Error(`فشل إنشاء رابط تحميل موقّت: ${signError.message}`);

    // 4) تسجيل العملية في جدول backups ليظهر في لوحة الإدارة
    //    نسجّل file_path (المسار الدائم في Storage) وليس فقط download_url
    //    (الرابط الموقّت الذي تنتهي صلاحيته خلال أسبوع)، حتى تتمكن Edge
    //    Function الأخرى "restore-backup" من الوصول للملف لاحقاً بأمان.
    const { error: logError } = await supabase.from("backups").insert({
      backup_type: "تلقائي (كامل)",
      download_url: signedData?.signedUrl ?? null,
      file_path: path,
      notes: `نسخة مجدولة تلقائياً — ${TABLES.length} جدول، ${rowCount} سجل. الرابط صالح لمدة 7 أيام (لكن يمكن استعادتها دائماً من لوحة الإدارة).`,
      user_id: null,
    });
    if (logError) {
      // لا نفشل العملية كلها إن تعذّر فقط تسجيل السطر في الجدول؛ الملف بالفعل محفوظ في Storage
      console.error("تعذّر تسجيل النسخة في جدول backups:", logError.message);
    }

    return jsonResponse({
      success: true,
      file: path,
      signed_url: signedData?.signedUrl ?? null,
      tables_backed_up: Object.keys(snapshot),
      total_rows: rowCount,
    });
  } catch (err) {
    console.error("خطأ في تشغيل النسخ الاحتياطي:", err);
    return jsonResponse({ success: false, error: (err as Error).message }, 500);
  }
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
