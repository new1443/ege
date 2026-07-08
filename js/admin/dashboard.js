// ============================================================
// لوحة مؤشرات الإدارة (KPI): إجمالي المستأجرين، الأفدنة، المستحق/
// المسدد للسنة الحالية، المتأخرات النشطة، وعدد التعديات هذا الشهر
// مقارنة بالشهر الماضي.
// ============================================================
import { supabase, formatMoney, handleError } from "./shared.js";
import { loadingHTML } from "../utils/uiState.js";

export async function loadDashboard(box) {
  box.innerHTML = loadingHTML("جارٍ تحميل المؤشرات...");
  const thisYear = new Date().getFullYear();
  const firstOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
  const firstOfLastMonth = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1).toISOString();

  const [tenantsRes, areasRes, remainingRes, arrearsRes, violThisMonth, violLastMonth] = await Promise.all([
    supabase.from("main_data").select("id", { count: "exact", head: true }).is("deleted_at", null),
    supabase.from("areas").select("feddan, qirat, share"),
    supabase.from("rent_remaining").select("rent_value, total_paid").eq("rent_year", thisYear),
    supabase.from("tenant_arrears").select("remaining_rent"),
    supabase.from("violations").select("id", { count: "exact", head: true }).gte("registration_date", firstOfMonth),
    supabase.from("violations").select("id", { count: "exact", head: true }).gte("registration_date", firstOfLastMonth).lt("registration_date", firstOfMonth),
  ]);

  const failures = [tenantsRes, areasRes, remainingRes, arrearsRes, violThisMonth, violLastMonth].filter((r) => r.error);
  if (failures.length) {
    handleError(failures[0].error, "تحميل مؤشرات لوحة التحكم");
  }

  const totalTenants = tenantsRes.count ?? 0;
  const totalFeddan = (areasRes.data || []).reduce((s, a) => s + (Number(a.feddan) || 0) + (Number(a.qirat) || 0) / 24 + (Number(a.share) || 0) / 576, 0);
  const totalDue = (remainingRes.data || []).reduce((s, r) => s + Number(r.rent_value || 0), 0);
  const totalPaid = (remainingRes.data || []).reduce((s, r) => s + Number(r.total_paid || 0), 0);
  const arrearsCount = (arrearsRes.data || []).length;
  const arrearsTotal = (arrearsRes.data || []).reduce((s, a) => s + Number(a.remaining_rent || 0), 0);

  box.innerHTML = `
    <div class="kpi-card"><span>إجمالي المستأجرين</span><b>${totalTenants}</b></div>
    <div class="kpi-card"><span>إجمالي الأفدنة</span><b>${totalFeddan.toFixed(2)}</b></div>
    <div class="kpi-card"><span>مستحق ${thisYear}</span><b>${formatMoney(totalDue)}</b></div>
    <div class="kpi-card"><span>مسدد ${thisYear}</span><b>${formatMoney(totalPaid)}</b></div>
    <div class="kpi-card danger"><span>متأخرات نشطة</span><b>${arrearsCount} (${formatMoney(arrearsTotal)})</b></div>
    <div class="kpi-card"><span>تعديات هذا الشهر / الماضي</span><b>${violThisMonth.count ?? 0} / ${violLastMonth.count ?? 0}</b></div>
  `;
}
