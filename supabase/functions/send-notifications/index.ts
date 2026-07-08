// ============================================================
// Edge Function: إشعارات Push للإيجارات المستحقة خلال 7 أيام
// ============================================================
// ماذا تفعل:
//   1) تستعلم عن كل سجلات rent_remaining التي due_date = اليوم + 7 أيام
//      ولم تُسدَّد بالكامل بعد (remaining_rent > 0).
//   2) إن وُجدت استحقاقات، تجلب كل اشتراكات push لمستخدمين دورهم admin
//      أو editor ومفعّلين تذكير الاستحقاقات (profiles.notify_due = true).
//   3) ترسل إشعار Web Push واحد لكل مشترك يلخّص عدد المستأجرين المستحقين
//      (أو تفاصيل المستأجر الوحيد إن كان هناك واحد فقط)، عبر مكتبة web-push
//      (مسؤولة عن توقيع VAPID وتشفير الحمولة حسب معيار Web Push).
//   4) تحذف تلقائياً أي اشتراك أصبح غير صالح (410 Gone / 404) من قاعدة
//      البيانات، حتى لا تتكرر محاولة الإرسال له كل يوم بلا فائدة.
//   5) تُسجّل ملخص التشغيل في system_logs.
//
// التشغيل: مجدولة يومياً عبر Supabase Cron (انظر تعليمات الجدولة في
// database/007_push_subscriptions.sql)، أو يدوياً عبر POST مع الترويسة
// x-notify-secret إن ضُبط المتغير NOTIFY_SECRET.
//
// متغيرات البيئة المطلوبة (Project Settings → Edge Functions → Secrets):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (متوفرتان تلقائياً غالباً)
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY  (نفس المفتاح العام المستخدم في
//     js/config.js لتفعيل الاشتراك من المتصفح — أنشئهما بأمر واحد:
//     npx web-push generate-vapid-keys)
//   VAPID_SUBJECT (اختياري، مثلاً mailto:admin@example.com — افتراضي أدناه)
//   NOTIFY_SECRET (اختياري لكن يُنصح به بشدة لمنع استدعاء الدالة من أي جهة)
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const NOTIFY_SECRET = Deno.env.get("NOTIFY_SECRET") ?? "";
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com";

const DAYS_BEFORE_DUE = 7;

Deno.serve(async (req) => {
  try {
    if (NOTIFY_SECRET) {
      const provided = req.headers.get("x-notify-secret") ?? new URL(req.url).searchParams.get("secret");
      if (provided !== NOTIFY_SECRET) {
        return jsonResponse({ success: false, error: "unauthorized" }, 401);
      }
    }
    if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
      return jsonResponse({ success: false, error: "vapid_keys_not_configured" }, 500);
    }

    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    // 1) الإيجارات المستحقة تماماً بعد DAYS_BEFORE_DUE أيام ولم تُسدَّد بالكامل
    const targetDate = new Date();
    targetDate.setUTCDate(targetDate.getUTCDate() + DAYS_BEFORE_DUE);
    const targetDateStr = targetDate.toISOString().slice(0, 10);

    const { data: dueRents, error: rentsError } = await supabase
      .from("rent_remaining")
      .select("tenant_id, tenant_name, rent_year, remaining_rent, due_date")
      .eq("due_date", targetDateStr)
      .gt("remaining_rent", 0);

    if (rentsError) throw new Error(`فشل الاستعلام عن الإيجارات المستحقة: ${rentsError.message}`);

    if (!dueRents || dueRents.length === 0) {
      await logRun(supabase, "INFO", "لا توجد إيجارات مستحقة خلال 7 أيام — لم تُرسَل إشعارات.");
      return jsonResponse({ success: true, due_count: 0, notified: 0 });
    }

    // 2) المشتركون المستهدفون: admin/editor + تفعيل notify_due + وجود اشتراك push
    const { data: subs, error: subsError } = await supabase
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth, user_id, profiles!inner(role, notify_due)")
      .in("profiles.role", ["admin", "editor"])
      .eq("profiles.notify_due", true);

    if (subsError) throw new Error(`فشل الاستعلام عن المشتركين: ${subsError.message}`);

    if (!subs || subs.length === 0) {
      await logRun(supabase, "INFO", `يوجد ${dueRents.length} إيجار مستحق خلال 7 أيام، لكن لا يوجد مشتركون بإشعارات push.`);
      return jsonResponse({ success: true, due_count: dueRents.length, notified: 0 });
    }

    // 3) بناء نص الإشعار: تفصيلي إن كان مستأجراً واحداً، ملخّص إن كانوا أكثر
    const payload =
      dueRents.length === 1
        ? {
            title: "📅 تذكير استحقاق إيجار",
            body: `يستحق إيجار "${dueRents[0].tenant_name}" (${dueRents[0].rent_year}) خلال 7 أيام — المتبقي: ${money(dueRents[0].remaining_rent)}`,
            tag: `rent-due-${dueRents[0].tenant_id}-${dueRents[0].rent_year}`,
          }
        : {
            title: "📅 تذكير استحقاقات إيجارات",
            body: `${dueRents.length} إيجارات مستحقة خلال 7 أيام (${dueRents.slice(0, 3).map((r: any) => r.tenant_name).join("، ")}${dueRents.length > 3 ? " وغيرهم" : ""})`,
            tag: "rent-due-batch",
          };
    const notificationPayload = JSON.stringify({ ...payload, url: "/#/admin/rents" });

    // 4) الإرسال لكل اشتراك، مع حذف أي اشتراك منتهي الصلاحية تلقائياً
    let sent = 0;
    let failed = 0;
    const staleIds: string[] = [];

    await Promise.all(
      subs.map(async (sub: any) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            notificationPayload
          );
          sent++;
        } catch (err: any) {
          failed++;
          const status = err?.statusCode ?? err?.status;
          if (status === 404 || status === 410) {
            staleIds.push(sub.id);
          } else {
            console.error(`فشل إرسال إشعار للاشتراك ${sub.id}:`, err?.message ?? err);
          }
        }
      })
    );

    if (staleIds.length) {
      await supabase.from("push_subscriptions").delete().in("id", staleIds);
    }

    await logRun(
      supabase,
      failed > 0 ? "WARNING" : "INFO",
      `تذكير استحقاقات: ${dueRents.length} إيجار مستحق، ${sent} إشعار أُرسل بنجاح، ${failed} فشل (${staleIds.length} اشتراك منتهي حُذف).`
    );

    return jsonResponse({
      success: true,
      due_count: dueRents.length,
      notified: sent,
      failed,
      stale_removed: staleIds.length,
    });
  } catch (err) {
    console.error("خطأ في إرسال إشعارات الاستحقاق:", err);
    return jsonResponse({ success: false, error: (err as Error).message }, 500);
  }
});

async function logRun(supabase: ReturnType<typeof createClient>, log_type: string, details: string) {
  try {
    await supabase.from("system_logs").insert({ log_type, operation: "PUSH_NOTIFY", user_id: null, details, context: "push_subscriptions" });
  } catch (err) {
    console.error("تعذّر تسجيل تشغيل الإشعارات:", err);
  }
}

function money(value: unknown): string {
  const n = Number(value) || 0;
  return new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(n) + " ج.م";
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
