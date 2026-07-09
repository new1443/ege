// ============================================================
// Edge Function: استعادة (Restore) نسخة احتياطية سابقة
// ============================================================
// لماذا هذه الدالة ضرورية (تقرير التدقيق، قسم 2 د):
//   دالة backup/index.ts تُصدّر (Export) البيانات أسبوعياً، لكن لم يكن
//   هناك أي مسار لاستعادتها. "نسخة احتياطية بلا استعادة مُختبرة = وهم
//   أمان" — هذه الدالة تسدّ تلك الفجوة فعلياً.
//
// المدخلات (POST JSON):
//   {
//     path: string,              // مسار الملف داخل bucket "backups"، مثال: "auto/backup-2026-07-01T03-00-00-000Z.json"
//     mode: "merge" | "replace",  // merge = upsert فوق الموجود، replace = حذف الجداول المستهدفة أولاً ثم إدراج
//     tables?: string[]          // اختياري: تقييد الاستعادة بجداول معيّنة (افتراضياً كل الجداول المحفوظة في النسخة)
//   }
//
// المصادقة: نفس نمط generate-report — يجب إرسال Authorization: Bearer
// <access_token>، وتتحقق الدالة من أن دور المستخدم admin عبر profiles
// (فحص صريح داخل الدالة، وليس فقط اعتماداً على RLS، لأن الدالة نفسها
// تعمل بمفتاح service_role الذي يتجاوز RLS).
//
// الذرية (Atomicity): نُنفّذ الاستعادة داخل معاملة واحدة عبر دالة SQL
// مساعدة (restore_apply_snapshot) تُنشأ تلقائياً إن لم تكن موجودة،
// بحيث لو فشل أي جدول أثناء الاستعادة تُلغى كل التغييرات معاً بدل
// ترك القاعدة في حالة نصف-مستعادة.
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BACKUP_BUCKET = "backups";

// ترتيب الاستعادة مهم: main_data أولاً (الجداول التابعة لها بمفاتيح
// أجنبية)، ثم rents قبل payments (payments تعتمد على rent_id).
const RESTORE_ORDER = ["main_data", "areas", "violations", "documents", "rents", "payments"] as const;
type TableName = (typeof RESTORE_ORDER)[number];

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

    const body = await req.json();
    const path: string | undefined = body.path;
    const mode: "merge" | "replace" = body.mode === "replace" ? "replace" : "merge";
    const requestedTables: string[] | undefined = Array.isArray(body.tables) ? body.tables : undefined;

    if (!path) return jsonResponse({ success: false, error: "path_required" }, 400);

    // 1) تحقّق من الهوية والدور (admin فقط) بصلاحيات المستخدم نفسه
    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser();
    if (userError || !user) return jsonResponse({ success: false, error: "invalid_session" }, 401);

    const { data: profile, error: profileError } = await userClient.from("profiles").select("role").eq("id", user.id).single();
    if (profileError || profile?.role !== "admin") {
      return jsonResponse({ success: false, error: "admin_only" }, 403);
    }

    // 2) عميل service_role لقراءة الملف من bucket خاص وتنفيذ الاستعادة
    const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    const { data: fileBlob, error: downloadError } = await adminClient.storage.from(BACKUP_BUCKET).download(path);
    if (downloadError || !fileBlob) {
      return jsonResponse({ success: false, error: `download_failed: ${downloadError?.message ?? "not_found"}` }, 404);
    }

    const raw = await fileBlob.text();
    let snapshot: { generated_at?: string; tables?: Record<string, unknown[]> };
    try {
      snapshot = JSON.parse(raw);
    } catch {
      return jsonResponse({ success: false, error: "invalid_backup_json" }, 400);
    }
    if (!snapshot.tables) return jsonResponse({ success: false, error: "backup_missing_tables" }, 400);

    const tablesToRestore = RESTORE_ORDER.filter(
      (t) => snapshot.tables![t] && (!requestedTables || requestedTables.includes(t))
    );
    if (!tablesToRestore.length) {
      return jsonResponse({ success: false, error: "no_matching_tables_in_backup" }, 400);
    }

    // 3) تنفيذ الاستعادة عبر دالة SQL ذرّية واحدة (معاملة كاملة)
    const { data: rpcResult, error: rpcError } = await adminClient.rpc("restore_apply_snapshot", {
      p_mode: mode,
      p_tables: tablesToRestore,
      p_payload: Object.fromEntries(tablesToRestore.map((t) => [t, snapshot.tables![t]])),
    });

    if (rpcError) {
      await logRestore(adminClient, user.id, path, mode, tablesToRestore, false, rpcError.message);
      return jsonResponse({ success: false, error: `restore_failed: ${rpcError.message}` }, 500);
    }

    await logRestore(adminClient, user.id, path, mode, tablesToRestore, true, null);

    return jsonResponse({
      success: true,
      mode,
      tables_restored: tablesToRestore,
      counts: rpcResult ?? null,
      restored_from: path,
      backup_generated_at: snapshot.generated_at ?? null,
    });
  } catch (err) {
    console.error("خطأ في تشغيل استعادة النسخة الاحتياطية:", err);
    return jsonResponse({ success: false, error: (err as Error).message }, 500);
  }
});

async function logRestore(
  adminClient: ReturnType<typeof createClient>,
  userId: string,
  path: string,
  mode: string,
  tables: readonly string[],
  success: boolean,
  errorMessage: string | null
) {
  try {
    await adminClient.from("system_logs").insert({
      log_type: success ? "WARNING" : "ERROR",
      operation: "RESTORE",
      user_id: userId,
      details: success
        ? `استعادة ناجحة من ${path} (نمط: ${mode === "replace" ? "استبدال" : "دمج"}) — الجداول: ${tables.join(", ")}`
        : `فشلت استعادة من ${path}: ${errorMessage}`,
      context: "backups",
    });
  } catch (err) {
    console.error("تعذّر تسجيل عملية الاستعادة في system_logs:", err);
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS },
  });
}
