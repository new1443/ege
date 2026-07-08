// ============================================================
// قسم السداد: تسجيل دفعة سداد (بحث عن مستأجر ثم اختيار سنة إيجاره)
// + جدول مُقسّم على صفحات.
// ============================================================
import { supabase, logAction, escapeHtml, formatMoney, handleError, showToast, createPaginatedTable, PAGE_SIZE } from "./shared.js";
import { debounce } from "../utils/debounce.js";

export async function renderPaymentsSection(box) {
  box.innerHTML = `
    <div class="calc-card">
      <h3>تسجيل دفعة سداد</h3>
      <div class="form-grid">
        <input id="p-tenant-search" placeholder="اسم المستأجر *" />
        <select id="p-rent-select"><option value="">اختر سنة الإيجار *</option></select>
        <input id="p-amount" type="number" step="any" placeholder="المبلغ المسدد *" />
        <input id="p-payer" placeholder="اسم المسدد *" />
        <select id="p-relationship">
          <option value="المستأجر نفسه">المستأجر نفسه</option>
          <option value="ابنه">ابنه</option>
          <option value="الورثة">الورثة</option>
          <option value="واضع يد">واضع يد</option>
          <option value="أخرى">أخرى</option>
        </select>
        <input id="p-receipt" placeholder="رقم القسيمة/السند" />
      </div>
      <button id="p-add-btn" class="mini-btn">تسجيل الدفعة</button>
    </div>
    <div id="payments-table" class="admin-table"></div>
  `;
  const searchInput = box.querySelector("#p-tenant-search");
  const rentSelect = box.querySelector("#p-rent-select");

  const debouncedTenantRentLookup = debounce(async (term) => {
    const { data: tenants, error: tErr } = await supabase.from("main_data").select("id,name").ilike("name", `%${term}%`).limit(1);
    if (tErr) return handleError(tErr, "البحث عن مستأجر");
    if (!tenants?.length) return;
    const { data: rents, error: rErr } = await supabase
      .from("rents")
      .select("id, rent_year, rent_value")
      .eq("tenant_id", tenants[0].id)
      .order("rent_year", { ascending: false });
    if (rErr) return handleError(rErr, "تحميل سجلات الإيجار");
    rentSelect.innerHTML =
      `<option value="">اختر سنة الإيجار *</option>` +
      (rents || []).map((r) => `<option value="${r.id}">سنة ${r.rent_year} — ${r.rent_value} ج.م</option>`).join("");
  }, 300);

  searchInput.addEventListener("input", () => {
    rentSelect.innerHTML = `<option value="">اختر سنة الإيجار *</option>`;
    const term = searchInput.value.trim();
    if (term.length < 2) return;
    debouncedTenantRentLookup(term);
  });

  const paginator = createPaginatedTable({
    container: box.querySelector("#payments-table"),
    pageSize: PAGE_SIZE,
    emptyMessage: "لا توجد دفعات مسجّلة",
    fetchPage: (from, to) =>
      supabase
        .from("payments")
        .select("id, amount_paid, payer_name, relationship, payment_date, receipt_number, rents(rent_year, main_data(name))", { count: "exact" })
        .order("payment_date", { ascending: false })
        .range(from, to),
    renderRow: (p) => `<div class="list-row">
      <b>${escapeHtml(p.rents?.main_data?.name ?? "—")}</b>
      <span>سنة ${p.rents?.rent_year ?? "—"} — ${formatMoney(p.amount_paid)} — ${escapeHtml(p.payer_name)} (${escapeHtml(p.relationship ?? "")})</span>
      <small>${p.payment_date} ${p.receipt_number ? "— سند #" + escapeHtml(p.receipt_number) : ""}</small>
    </div>`,
  });

  box.querySelector("#p-add-btn").addEventListener("click", async () => {
    const rent_id = rentSelect.value;
    if (!rent_id) return showToast("اختر سجل إيجار أولاً", "warning");
    const payload = {
      rent_id,
      amount_paid: Number(box.querySelector("#p-amount").value),
      payer_name: box.querySelector("#p-payer").value.trim(),
      relationship: box.querySelector("#p-relationship").value,
      receipt_number: box.querySelector("#p-receipt").value || null,
    };
    if (!payload.payer_name || !payload.amount_paid) return showToast("المبلغ واسم المسدد مطلوبان", "warning");
    const { error } = await supabase.from("payments").insert(payload);
    if (error) return handleError(error, "تسجيل دفعة");
    await logAction("INFO", "INSERT", `تسجيل دفعة ${payload.amount_paid} ج.م`, "payments");
    showToast("تم تسجيل الدفعة", "success");
    paginator.reload();
  });
}
