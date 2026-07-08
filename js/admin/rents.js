// ============================================================
// قسم الإيجارات: تسجيل إيجار سنوي جديد + جدول مُقسّم على صفحات.
// ============================================================
import { supabase, logAction, escapeHtml, formatMoney, handleError, showToast, createPaginatedTable, PAGE_SIZE, attachTenantAutocomplete } from "./shared.js";

export async function renderRentsSection(box) {
  box.innerHTML = `
    <div class="calc-card">
      <h3>تسجيل إيجار سنوي جديد</h3>
      <div class="form-grid">
        <input id="r-tenant-search" placeholder="اسم المستأجر *" />
        <input id="r-year" type="number" placeholder="السنة *" value="${new Date().getFullYear()}" />
        <input id="r-value" type="number" step="any" placeholder="قيمة الإيجار *" />
        <input id="r-due" type="date" placeholder="تاريخ الاستحقاق" />
      </div>
      <div id="r-suggestions" class="tenant-suggestions"></div>
      <button id="r-add-btn" class="mini-btn">تسجيل</button>
    </div>
    <div id="rents-table" class="admin-table"></div>
  `;
  let selectedTenantId = null;
  attachTenantAutocomplete(box.querySelector("#r-tenant-search"), box.querySelector("#r-suggestions"), (id) => {
    selectedTenantId = id;
  });

  const paginator = createPaginatedTable({
    container: box.querySelector("#rents-table"),
    pageSize: PAGE_SIZE,
    emptyMessage: "لا توجد إيجارات مسجّلة",
    fetchPage: (from, to) =>
      supabase.from("rent_remaining").select("*", { count: "exact" }).order("rent_year", { ascending: false }).range(from, to),
    renderRow: (r) => `<div class="list-row">
      <b>${escapeHtml(r.tenant_name)}</b>
      <span>سنة ${r.rent_year} — القيمة ${formatMoney(r.rent_value)}</span>
      <span>المسدد ${formatMoney(r.total_paid)} — المتبقي ${formatMoney(r.remaining_rent)}</span>
    </div>`,
  });

  box.querySelector("#r-add-btn").addEventListener("click", async () => {
    if (!selectedTenantId) return showToast("اختر مستأجراً من نتائج البحث أولاً", "warning");
    const payload = {
      tenant_id: selectedTenantId,
      rent_year: Number(box.querySelector("#r-year").value),
      rent_value: Number(box.querySelector("#r-value").value),
      due_date: box.querySelector("#r-due").value || null,
    };
    const { error } = await supabase.from("rents").insert(payload);
    if (error) return handleError(error, "تسجيل إيجار");
    await logAction("INFO", "INSERT", `تسجيل إيجار سنة ${payload.rent_year}`, "rents");
    showToast("تم تسجيل الإيجار", "success");
    paginator.reload();
  });
}
