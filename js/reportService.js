// ============================================================
// استدعاء Edge Function "generate-report" وإرجاع رابط التقرير
// الموقّت (HTML جاهز للطباعة/التحويل إلى PDF من المتصفح).
// ============================================================
import { supabase } from "./supabaseClient.js";
import { SUPABASE_URL } from "./config.js";
import { handleError } from "./errorHandler.js";

const FUNCTION_URL = `${SUPABASE_URL}/functions/v1/generate-report`;

/**
 * @param {object} options
 * @param {"tenant"|"all"} options.scope
 * @param {string} [options.tenantId] مطلوب إذا scope = "tenant"
 * @param {"summary"|"detailed"} options.reportType
 * @param {{basic:boolean, areas:boolean, violations:boolean, documents:boolean, financial:boolean, notes:boolean}} options.sections
 * @param {number|"all"} [options.yearFilter]
 * @returns {Promise<{url:string, expires_at:string}|null>}
 */
export async function generateReport(options) {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    handleError({ message: "no session" }, "توليد التقرير");
    return null;
  }

  try {
    const res = await fetch(FUNCTION_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify(options),
    });

    const json = await res.json();
    if (!res.ok || !json.success) {
      handleError({ message: json.error || `HTTP ${res.status}` }, "توليد التقرير");
      return null;
    }
    return { url: json.url, expires_at: json.expires_at };
  } catch (err) {
    handleError(err, "توليد التقرير (اتصال)");
    return null;
  }
}
