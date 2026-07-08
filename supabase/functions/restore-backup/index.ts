// ============================================================
// Edge Function: استعادة نسخة احتياطية من Storage إلى قاعدة البيانات
// ============================================================
// ماذا تفعل:
//   1) تتحقق من أن المستخدم الطالب هو "admin" فعلاً (وإلا ترفض الطلب).
//   2) تُحمّل ملف JSON من bucket "backups" (نفس الصيغة التي تُنتجها
//      supabase/functions/backup/index.ts: { generated_at, tables: {...} }).
//   3) تُعيد إدراج بيانات كل جدول عبر upsert بـ onConflict: "id"، بحيث:
//      - السجلات الموجودة بنفس id تُحدَّث (استبدال القيم القديمة بالمخزَّنة في النسخة)
//      - السجلات غير الموجودة تُدرَج من جديد
//      - لا يحدث أي تكرار أو خطأ duplicate key
//   4) تُسجّل العملية في system_logs (نجاحاً أو فشلاً) وتُعيد ملخصاً بعدد
//      الصفوف المُستعادة لكل جدول لعرضه في الواجهة.
//
// ترتيب استعادة الجداول مهم بسبب المفاتيح الأجنبية (FK): main_data أولاً،
// ثم الجداول المرتبطة بها (areas/violations/documents/rents)، ثم payments
// التي ترتبط بـ rents. profiles وrent_prices لا يعتمدان على main_data.
//
// المدخلات (POST JSON): { "path": "auto/backup-2026-07-01T03-00-00-000Z.json" }
// (القيمة تُؤخذ من عمود file_path في جدول backups، وليس من download_url)
//
// المصادقة: Authorization: Bearer <access_token> لمستخدم بدوره admin فقط.
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BACKUP_BUCKET = "backups";

// نفس ترتيب/قائمة الجداول المستخدمة في backup/index.ts، بترتيب آمن للـ FK
const RESTORE_ORDER = ["profiles", "rent_prices", "main_data", "areas", "violations", "documents", "rents", "payments"];

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });

  try {
    if (req.method !== "POST") return jsonResponse({ success: false, error: "method_not_allowed" }, 405);

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return jsonResponse({ success: false, error: "missing_authorization" }, 401);

    const body = await req.json().catch(() => ({}));
    const path: string | undefined = body.path;
    if (!path || typeof path !== "string") {
      return jsonResponse({ success: false, error: "path_required" }, 400);
    }

    // عميل يعمل بصلاحيات المستخدم نفسه، فقط للتحقق من هويته ودوره
    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser();
    if (userError || !user) return jsonResponse({ success: false, error: "invalid_session" }, 401);

    // عميل service_role: يتجاوز RLS، مطلوب لقراءة الملف وكتابة كل الجداول
    const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    // التحقق من الدور عبر service_role (وليس عبر توكن المستخدم) لتفادي أي
    // احتمال لتأثر النتيجة بسياسات RLS غير متوقعة على جدول profiles
    const { data: profile, error: profileError } = await adminClient
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    if (profileError || profile?.role !== "admin") {
      return jsonResponse({ success: false, error: "forbidden_admin_only" }, 403);
    }

    // 1) تحميل ملف النسخة الاحتياطية من Storage
    const { data: fileBlob, error: downloadError } = await adminClient.storage.from(BACKUP_BUCKET).download(path);
    if (downloadError || !fileBlob) {
      return jsonResponse({ success: false, error: `تعذّر تحميل ملف النسخة: ${downloadError?.message ?? "غير موجود"}` }, 404);
    }

    let snapshot: { generated_at?: string; tables?: Record<string, unknown[]> };
    try {
      const text = await fileBlob.text();
      snapshot = JSON.parse(text);
    } catch (parseErr) {
      return jsonResponse({ success: false, error: "الملف تالف أو ليس بصيغة JSON صحيحة" }, 400);
    }

    const tables = snapshot.tables ?? {};
    const summary: Record<string, { restored: number; error?: string }> = {};
    let totalRestored = 0;
    let hadError = false;

    // 2) استعادة كل جدول بالترتيب الآمن، صف واحد تلو الآخر بدفعات (upsert)
    for (const tableName of RESTORE_ORDER) {
      const rows = tables[tableName];
      if (!Array.isArray(rows) || rows.length === 0) {
        summary[tableName] = { restored: 0 };
        continue;
      }
      // ندرج على دفعات (500 صف كحد أقصى للدفعة) تفادياً لتجاوز حدود الطلب الواحد
      const BATCH_SIZE = 500;
      let restoredCount = 0;
      let tableError: string | undefined;
      for (let i = 0; i < rows.length; i += BATCH_SIZE) {
        const batch = rows.slice(i, i + BATCH_SIZE);
        const { error, count } = await adminClient
          .from(tableName)
          .upsert(batch, { onConflict: "id", ignoreDuplicates: false, count: "exact" });
        if (error) {
          tableError = error.message;
          hadError = true;
          break;
        }
        restoredCount += count ?? batch.length;
      }
      summary[tableName] = tableError ? { restored: restoredCount, error: tableError } : { restored: restoredCount };
      totalRestored += restoredCount;
    }

    // 3) تسجيل العملية في system_logs (نجاح جزئي أو كامل)
    await adminClient.from("system_logs").insert({
      log_type: hadError ? "WARNING" : "INFO",
      operation: "RESTORE",
      user_id: user.id,
      details: `استعادة نسخة احتياطية (${path}) — ${totalRestored} سجل مستعاد${hadError ? " مع بعض الأخطاء" : ""}`,
      context: "backups",
    });

    return jsonResponse({
      success: !hadError,
      partial: hadError,
      path,
      generated_at: snapshot.generated_at ?? null,
      total_restored: totalRestored,
      summary,
    });
  } catch (err) {
    console.error("خطأ في استعادة النسخة الاحتياطية:", err);
    return jsonResponse({ success: false, error: (err as Error).message }, 500);
  }
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS },
  });
}
