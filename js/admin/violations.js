// ============================================================
// قسم التعديات: تسجيل تعدٍ جديد على مساحة مستأجر + جدول مُقسّم.
// ============================================================
import { supabase, logAction, escapeHtml, handleError, showToast, createPaginatedTable, PAGE_SIZE, attachTenantAutocomplete } from "./shared.js";

export async function renderViolationsSection(box) {
  box.innerHTML = `
    <div class="calc-card">
      <h3>تسجيل تعدٍ جديد</h3>
      <div class="form-grid">
        <input id="v-tenant-search" placeholder="اسم المستأجر *" />
        <input id="v-type" placeholder="نوع التعدي" />
        <input id="v-violator" placeholder="اسم المتعدي" />
        <input id="v-area" type="number" step="any" placeholder="المساحة (م²)" />
        <input id="v-action" placeholder="الإجراء المتخذ" />
        <input id="v-date" type="date" placeholder="تاريخ التسجيل" />
      </div>
      <textarea id="v-desc" placeholder="وصف التعدي" rows="2"></textarea>
      <div id="v-suggestions" class="tenant-suggestions"></div>
      <button id="v-add-btn" class="mini-btn">تسجيل التعدي</button>
    </div>
    <div id="violations-table" class="admin-table"></div>
  `;
  let selectedTenantId = null;
  let selectedTenantName = null;
  attachTenantAutocomplete(box.querySelector("#v-tenant-search"), box.querySelector("#v-suggestions"), (id, name) => {
    selectedTenantId = id;
    selectedTenantName = name;
  });

  const paginator = createPaginatedTable({
    container: box.querySelector("#violations-table"),
    pageSize: PAGE_SIZE,
    emptyMessage: "لا توجد تعديات مسجّلة",
    fetchPage: (from, to) =>
      supabase
        .from("violations")
        .select("id, tenant_name, violation_type, violator_name, area_sqm, action_taken, registration_date", { count: "exact" })
        .order("registration_date", { ascending: false })
        .range(from, to),
    renderRow: (v) => `<div class="list-row" data-id="${v.id}">
      <b>${escapeHtml(v.tenant_name ?? "—")}</b>
      <span>${escapeHtml(v.violation_type ?? "تعدٍ")} — ${escapeHtml(v.violator_name ?? "—")} — ${v.area_sqm ?? 0} م²</span>
      <small>${escapeHtml(v.action_taken ?? "بلا إجراء بعد")} — ${v.registration_date ?? ""}</small>
      <div class="row-actions"><button class="del-viol-btn">🗑️ حذف</button></div>
    </div>`,
    onMount: (rowsBox) => {
      rowsBox.querySelectorAll(".del-viol-btn").forEach((btn) =>
        btn.addEventListener("click", async (e) => {
          const id = e.target.closest(".list-row").dataset.id;
          if (!confirm("حذف هذا التعدي نهائياً؟")) return;
          const { error } = await supabase.from("violations").delete().eq("id", id);
          if (error) return handleError(error, "حذف تعدٍ");
          await logAction("WARNING", "DELETE", `حذف تعدٍ ${id}`, "violations");
          showToast("تم الحذف", "success");
          paginator.refresh();
        })
      );
    },
  });

  box.querySelector("#v-add-btn").addEventListener("click", async () => {
    if (!selectedTenantId) return showToast("اختر مستأجراً من نتائج البحث أولاً", "warning");
    const payload = {
      tenant_id: selectedTenantId,
      tenant_name: selectedTenantName,
      violation_type: box.querySelector("#v-type").value || null,
      violator_name: box.querySelector("#v-violator").value || null,
      area_sqm: Number(box.querySelector("#v-area").value) || null,
      action_taken: box.querySelector("#v-action").value || null,
      description: box.querySelector("#v-desc").value || null,
      registration_date: box.querySelector("#v-date").value || null,
    };
    const { error } = await supabase.from("violations").insert(payload);
    if (error) return handleError(error, "تسجيل تعدٍ");
    await logAction("WARNING", "INSERT", `تسجيل تعدٍ على ${selectedTenantName}`, "violations");
    showToast("تم تسجيل التعدي", "success");
    box.querySelectorAll(".form-grid input, textarea").forEach((i) => (i.value = ""));
    selectedTenantId = null;
    paginator.reload();
  });
}
