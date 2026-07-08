// ============================================================
// قسم المساحات: إضافة مساحة جديدة لمستأجر + جدول مُقسّم على صفحات.
// ============================================================
import { supabase, logAction, escapeHtml, handleError, showToast, createPaginatedTable, PAGE_SIZE, attachTenantAutocomplete } from "./shared.js";

export async function renderAreasSection(box) {
  box.innerHTML = `
    <div class="calc-card">
      <h3>إضافة مساحة جديدة</h3>
      <div class="form-grid">
        <input id="a-tenant-search" placeholder="اسم المستأجر *" />
        <input id="a-basin" placeholder="الحوض" />
        <input id="a-district" placeholder="الناحية" />
        <input id="a-feddan" type="number" step="any" placeholder="فدان" />
        <input id="a-qirat" type="number" step="any" placeholder="قيراط" />
        <input id="a-share" type="number" step="any" placeholder="سهم" />
        <input id="a-location" placeholder="وصف الموقع" />
      </div>
      <div id="a-suggestions" class="tenant-suggestions"></div>
      <button id="a-add-btn" class="mini-btn">إضافة</button>
    </div>
    <div id="areas-table" class="admin-table"></div>
  `;
  let selectedTenantId = null;
  let selectedTenantName = null;
  attachTenantAutocomplete(box.querySelector("#a-tenant-search"), box.querySelector("#a-suggestions"), (id, name) => {
    selectedTenantId = id;
    selectedTenantName = name;
  });

  const paginator = createPaginatedTable({
    container: box.querySelector("#areas-table"),
    pageSize: PAGE_SIZE,
    emptyMessage: "لا توجد مساحات مسجّلة",
    fetchPage: (from, to) =>
      supabase
        .from("areas")
        .select("id, tenant_name, basin, district, feddan, qirat, share", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(from, to),
    renderRow: (a) => `<div class="list-row" data-id="${a.id}">
      <b>${escapeHtml(a.tenant_name ?? "—")}</b>
      <span>الحوض: ${escapeHtml(a.basin ?? "—")} — ${escapeHtml(a.district ?? "—")}</span>
      <span>${a.feddan ?? 0}ف : ${a.qirat ?? 0}ق : ${a.share ?? 0}س</span>
      <div class="row-actions"><button class="del-area-btn">🗑️ حذف</button></div>
    </div>`,
    onMount: (rowsBox) => {
      rowsBox.querySelectorAll(".del-area-btn").forEach((btn) =>
        btn.addEventListener("click", async (e) => {
          const id = e.target.closest(".list-row").dataset.id;
          if (!confirm("حذف هذه المساحة نهائياً؟")) return;
          const { error } = await supabase.from("areas").delete().eq("id", id);
          if (error) return handleError(error, "حذف مساحة");
          await logAction("WARNING", "DELETE", `حذف مساحة ${id}`, "areas");
          showToast("تم الحذف", "success");
          paginator.refresh();
        })
      );
    },
  });

  box.querySelector("#a-add-btn").addEventListener("click", async () => {
    if (!selectedTenantId) return showToast("اختر مستأجراً من نتائج البحث أولاً", "warning");
    const payload = {
      tenant_id: selectedTenantId,
      tenant_name: selectedTenantName,
      basin: box.querySelector("#a-basin").value || null,
      district: box.querySelector("#a-district").value || null,
      feddan: Number(box.querySelector("#a-feddan").value) || null,
      qirat: Number(box.querySelector("#a-qirat").value) || null,
      share: Number(box.querySelector("#a-share").value) || null,
      location: box.querySelector("#a-location").value || null,
    };
    const { error } = await supabase.from("areas").insert(payload);
    if (error) return handleError(error, "إضافة مساحة");
    await logAction("INFO", "INSERT", `إضافة مساحة لـ ${selectedTenantName}`, "areas");
    showToast("تمت إضافة المساحة", "success");
    box.querySelectorAll(".form-grid input").forEach((i) => (i.value = ""));
    selectedTenantId = null;
    paginator.reload();
  });
}
