// ============================================================
// Edge Function: توليد تقرير ديناميكي (موجز/تفصيلي) لمستأجر واحد
// أو لكل المستأجرين، حسب الأقسام التي يختارها المستخدم.
// ============================================================
//
// لماذا HTML وليس PDF ثنائي (pdf-lib/pdfkit)؟
//   مكتبات PDF المتاحة في بيئة Deno (مثل pdf-lib) لا "تُشكّل" الحروف
//   العربية (Arabic shaping/ligatures) ولا تدعم اتجاه RTL تلقائياً؛
//   استخدامها هنا كان سينتج نصاً عربياً مبعثراً أو معكوساً. البديل
//   العملي: تُولّد الدالة صفحة HTML مكتملة التنسيق (RTL + CSS طباعة
//   احترافية)، وتُرفع إلى Storage كملف .html، ويحصل المستخدم على رابط
//   موقّت يفتحه المتصفح مباشرة ثم يستخدم "طباعة → حفظ كـ PDF" للحصول
//   على ملف PDF بجودة طباعة كاملة ودعم عربي صحيح 100%.
//   (إن احتجت لاحقاً ملف PDF ثنائي حقيقي بدون تدخل المستخدم، الحل هو
//   الاستعانة بخدمة خارجية لتحويل HTML→PDF عبر متصفح حقيقي، مثل
//   Browserless/Gotenberg، واستدعاؤها من هنا بدلاً من الرفع المباشر.)
//
// المدخلات (POST JSON):
//   {
//     scope: "tenant" | "all",
//     tenantId?: string,          // مطلوب إذا scope = "tenant"
//     reportType: "summary" | "detailed",
//     sections: { basic, areas, violations, documents, financial, notes },
//     yearFilter?: number | "all" // للقسم المالي، افتراضياً "all"
//   }
//
// المصادقة: يجب إرسال ترويسة Authorization: Bearer <access_token> الخاصة
// بالمستخدم المسجّل دخوله؛ الدالة تقرأ البيانات باستخدام هذا التوكن حتى
// تُطبَّق سياسات RLS بنفس صلاحيات المستخدم (وليس تجاوزها بـ service_role).
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const REPORTS_BUCKET = "reports";
const SIGNED_URL_TTL_SECONDS = 60 * 60 * 24; // 24 ساعة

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
    const scope: "tenant" | "all" = body.scope === "all" ? "all" : "tenant";
    const tenantId: string | undefined = body.tenantId;
    const reportType: "summary" | "detailed" = body.reportType === "detailed" ? "detailed" : "summary";
    const sections = {
      basic: body.sections?.basic !== false,
      areas: !!body.sections?.areas,
      violations: !!body.sections?.violations,
      documents: !!body.sections?.documents,
      financial: !!body.sections?.financial,
      notes: !!body.sections?.notes,
    };
    const yearFilter: number | "all" = body.yearFilter && body.yearFilter !== "all" ? Number(body.yearFilter) : "all";

    if (scope === "tenant" && !tenantId) {
      return jsonResponse({ success: false, error: "tenant_id_required" }, 400);
    }

    // عميل يعمل بصلاحيات المستخدم نفسه (تُطبَّق RLS بشكل طبيعي)
    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser();
    if (userError || !user) return jsonResponse({ success: false, error: "invalid_session" }, 401);

    const html =
      scope === "tenant"
        ? await buildTenantReport(userClient, tenantId!, reportType, sections, yearFilter)
        : await buildFleetReport(userClient, reportType, sections, yearFilter);

    if (html.error) return jsonResponse({ success: false, error: html.error }, html.status ?? 400);

    // الرفع والتسجيل يتمّان بصلاحيات service_role (bucket خاص، لا سياسات مباشرة للمستخدمين)
    const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const path = scope === "tenant" ? `tenant/${tenantId}/report-${stamp}.html` : `fleet/report-${stamp}.html`;

    const { error: uploadError } = await adminClient.storage.from(REPORTS_BUCKET).upload(path, new Blob([html.content!], { type: "text/html; charset=utf-8" }), {
      upsert: false,
      contentType: "text/html; charset=utf-8",
    });
    if (uploadError) return jsonResponse({ success: false, error: `upload_failed: ${uploadError.message}` }, 500);

    const { data: signedData, error: signError } = await adminClient.storage.from(REPORTS_BUCKET).createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
    if (signError) return jsonResponse({ success: false, error: `sign_failed: ${signError.message}` }, 500);

    const expiresAt = new Date(Date.now() + SIGNED_URL_TTL_SECONDS * 1000).toISOString();
    const { error: logError } = await adminClient.from("generated_reports").insert({
      requested_by: user.id,
      scope,
      tenant_id: scope === "tenant" ? tenantId : null,
      report_type: reportType,
      sections,
      file_path: path,
      download_url: signedData?.signedUrl ?? null,
      expires_at: expiresAt,
    });
    if (logError) console.error("تعذّر تسجيل التقرير في generated_reports:", logError.message);

    return jsonResponse({ success: true, url: signedData?.signedUrl, expires_at: expiresAt });
  } catch (err) {
    console.error("خطأ في توليد التقرير:", err);
    return jsonResponse({ success: false, error: (err as Error).message }, 500);
  }
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS },
  });
}

// ------------------------------------------------------------
// بناء تقرير مستأجر واحد
// ------------------------------------------------------------
async function buildTenantReport(
  client: ReturnType<typeof createClient>,
  tenantId: string,
  reportType: "summary" | "detailed",
  sections: Record<string, boolean>,
  yearFilter: number | "all"
) {
  const { data: main, error: mainError } = await client.from("main_data").select("*").eq("id", tenantId).single();
  if (mainError || !main) return { error: "tenant_not_found", status: 404 };

  const [areasRes, violRes, docsRes, remainingRes, notesRes] = await Promise.all([
    sections.areas ? client.from("areas").select("*").eq("tenant_id", tenantId) : Promise.resolve({ data: [] }),
    sections.violations ? client.from("violations").select("*").eq("tenant_id", tenantId).order("registration_date", { ascending: false }) : Promise.resolve({ data: [] }),
    sections.documents ? client.from("documents").select("*").eq("tenant_id", tenantId).order("document_date", { ascending: false }) : Promise.resolve({ data: [] }),
    sections.financial
      ? (yearFilter === "all"
          ? client.from("rent_remaining").select("*").eq("tenant_id", tenantId).order("rent_year", { ascending: false })
          : client.from("rent_remaining").select("*").eq("tenant_id", tenantId).eq("rent_year", yearFilter))
      : Promise.resolve({ data: [] }),
    sections.notes ? client.from("notes").select("*").eq("tenant_id", tenantId).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
  ]);

  const areas = areasRes.data || [];
  const violations = violRes.data || [];
  const documents = docsRes.data || [];
  const remaining = remainingRes.data || [];
  const notes = notesRes.data || [];

  const body: string[] = [];

  if (sections.basic) {
    body.push(section(
      "البيانات الأساسية",
      table(
        ["الحقل", "القيمة"],
        [
          ["الاسم", main.name ?? "—"],
          ["الجريدة", main.gazette ?? "—"],
          ["الناحية", main.district ?? "—"],
          ["واضع اليد", main.occupant ?? "—"],
          ["الفدان : القيراط : السهم", `${main.feddan ?? 0} : ${main.qirat ?? 0} : ${main.share ?? 0}`],
        ]
      )
    ));
  }

  if (sections.areas) {
    const totalFeddan = areas.reduce((s: number, a: any) => s + (Number(a.feddan) || 0) + (Number(a.qirat) || 0) / 24 + (Number(a.share) || 0) / 576, 0);
    body.push(section(
      `تفاصيل المساحات (الإجمالي: ${totalFeddan.toFixed(2)} فدان)`,
      areas.length ? table(["الحوض", "فدان", "قيراط", "سهم"], areas.map((a: any) => [a.basin ?? "—", a.feddan ?? 0, a.qirat ?? 0, a.share ?? 0])) : emptyNote("لا توجد مساحات مسجّلة")
    ));
  }

  if (sections.violations) {
    body.push(section(
      "التعديات المسجّلة",
      violations.length
        ? table(["النوع", "المتعدي", "المساحة (م²)", "الإجراء", "التاريخ"], violations.map((v: any) => [v.violation_type ?? "—", v.violator_name ?? "—", v.area_sqm ?? 0, v.action_taken ?? "بلا إجراء", v.registration_date ?? "—"]))
        : emptyNote("لا توجد تعديات مسجّلة")
    ));
  }

  if (reportType === "detailed" && sections.documents) {
    body.push(section(
      "الوثائق",
      documents.length ? table(["النوع", "الرقم", "الجهة", "التاريخ"], documents.map((d: any) => [d.document_type ?? "—", d.document_number ?? "—", d.authority ?? "—", d.document_date ?? "—"])) : emptyNote("لا توجد وثائق مسجّلة")
    ));
  }

  if (sections.financial) {
    body.push(section(
      "التفاصيل المالية",
      remaining.length
        ? table(["السنة", "القيمة", "المسدد", "المتبقي"], remaining.map((r: any) => [r.rent_year, money(r.rent_value), money(r.total_paid), money(r.remaining_rent)]))
        : emptyNote("لا توجد سجلات إيجار")
    ));
  }

  if (reportType === "detailed" && sections.notes) {
    body.push(section(
      "الملاحظات",
      notes.length ? notes.map((n: any) => `<p class="note-line">• ${escapeHtml(n.content)} <small>(${n.created_at?.slice(0, 10) ?? ""})</small></p>`).join("") : emptyNote("لا توجد ملاحظات")
    ));
  }

  return { content: wrapDocument(`تقرير المستأجر: ${escapeHtml(main.name ?? "—")}`, body.join("")) };
}

// ------------------------------------------------------------
// بناء تقرير إداري عام (كل المستأجرين) — دائماً موجز البيانات لكل صف
// ------------------------------------------------------------
async function buildFleetReport(client: ReturnType<typeof createClient>, reportType: "summary" | "detailed", sections: Record<string, boolean>, yearFilter: number | "all") {
  const { data: tenants, error } = await client.from("main_data").select("id, name, district, gazette").is("deleted_at", null).order("name");
  if (error) return { error: `fleet_fetch_failed: ${error.message}`, status: 500 };

  const rows: string[][] = [];
  if (sections.financial) {
    const { data: remaining } = yearFilter === "all"
      ? await client.from("rent_remaining").select("tenant_id, rent_year, remaining_rent")
      : await client.from("rent_remaining").select("tenant_id, rent_year, remaining_rent").eq("rent_year", yearFilter);
    const byTenant = new Map<string, number>();
    (remaining || []).forEach((r: any) => byTenant.set(r.tenant_id, (byTenant.get(r.tenant_id) || 0) + Number(r.remaining_rent || 0)));
    for (const t of tenants || []) {
      rows.push([t.name ?? "—", t.district ?? "—", t.gazette ?? "—", money(byTenant.get(t.id) || 0)]);
    }
  } else {
    for (const t of tenants || []) rows.push([t.name ?? "—", t.district ?? "—", t.gazette ?? "—"]);
  }

  const headers = sections.financial ? ["الاسم", "الناحية", "الجريدة", "إجمالي المتبقي"] : ["الاسم", "الناحية", "الجريدة"];
  const body = section(`تقرير عام (${(tenants || []).length} مستأجر)`, table(headers, rows));
  return { content: wrapDocument("تقرير إداري عام", body) };
}

// ------------------------------------------------------------
// أدوات بناء HTML
// ------------------------------------------------------------
function section(title: string, innerHtml: string): string {
  return `<section class="rep-section"><h2>${escapeHtml(title)}</h2>${innerHtml}</section>`;
}

function table(headers: string[], rows: (string | number)[][]): string {
  const thead = `<thead><tr>${headers.map((h) => `<th>${escapeHtml(String(h))}</th>`).join("")}</tr></thead>`;
  const tbody = `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(String(c))}</td>`).join("")}</tr>`).join("")}</tbody>`;
  return `<table class="rep-table">${thead}${tbody}</table>`;
}

function emptyNote(text: string): string {
  return `<p class="rep-empty">${escapeHtml(text)}</p>`;
}

function money(value: unknown): string {
  const n = Number(value) || 0;
  return new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(n) + " ج.م";
}

function escapeHtml(str: string): string {
  return str.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}

function wrapDocument(title: string, bodyHtml: string): string {
  const now = new Date().toLocaleString("ar-EG");
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 18mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: "Tahoma", "Segoe UI", sans-serif; color: #1a1f2b; margin: 0; padding: 24px; }
  .rep-header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #0f6b5c; padding-bottom: 10px; margin-bottom: 18px; }
  .rep-header h1 { font-size: 1.3em; margin: 0; color: #0f6b5c; }
  .rep-header span { font-size: .8em; color: #666; }
  .rep-section { margin-bottom: 20px; page-break-inside: avoid; }
  .rep-section h2 { font-size: 1.05em; background: #f0f4f2; padding: 6px 10px; border-right: 4px solid #c8a24a; margin: 0 0 8px; }
  .rep-table { width: 100%; border-collapse: collapse; font-size: .9em; }
  .rep-table th, .rep-table td { border: 1px solid #ddd; padding: 6px 8px; text-align: right; }
  .rep-table th { background: #0f6b5c; color: #fff; }
  .rep-table tr:nth-child(even) { background: #fafafa; }
  .rep-empty { color: #888; font-style: italic; padding: 6px 0; }
  .note-line { margin: 4px 0; }
  .rep-footer { margin-top: 30px; border-top: 1px solid #ddd; padding-top: 8px; font-size: .78em; color: #888; display: flex; justify-content: space-between; }
  @media print {
    body { padding: 0; }
    .print-hint { display: none; }
  }
</style>
</head>
<body>
  <div class="print-hint" style="background:#fffbe6;border:1px solid #e2c94b;padding:8px 12px;border-radius:8px;margin-bottom:16px;font-size:.85em;">
    💡 لحفظ هذا التقرير كملف PDF: اضغط Ctrl+P (أو ⌘+P) ثم اختر "حفظ كـ PDF".
  </div>
  <div class="rep-header">
    <h1>نظام الإدارة العقارية والزراعية</h1>
    <span>${escapeHtml(title)} — أُنشئ في ${escapeHtml(now)}</span>
  </div>
  ${bodyHtml}
  <div class="rep-footer">
    <span>تقرير مولّد آلياً</span>
    <span>صادر بتاريخ ${escapeHtml(now)}</span>
  </div>
</body>
</html>`;
}
