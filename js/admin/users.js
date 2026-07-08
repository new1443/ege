// ============================================================
// قسم إدارة المستخدمين: عرض المستخدمين وتغيير أدوارهم
// (admin / editor / viewer).
// ============================================================
import { supabase, logAction, escapeHtml, handleError, showToast } from "./shared.js";
import { loadingHTML, errorHTML } from "../utils/uiState.js";

export async function renderUsersSection(box) {
  box.innerHTML = loadingHTML();
  const { data, error } = await supabase.from("profiles").select("id, full_name, role, created_at");
  if (error) {
    handleError(error, "تحميل قائمة المستخدمين");
    box.innerHTML = errorHTML("تعذّر تحميل قائمة المستخدمين");
    return;
  }
  box.innerHTML = `<div class="admin-table">${data
    .map(
      (u) => `<div class="list-row" data-id="${u.id}">
      <b>${escapeHtml(u.full_name ?? "بلا اسم")}</b>
      <span>${u.id}</span>
      <select class="role-select">
        <option value="admin" ${u.role === "admin" ? "selected" : ""}>مسؤول</option>
        <option value="editor" ${u.role === "editor" ? "selected" : ""}>محرر بيانات</option>
        <option value="viewer" ${u.role === "viewer" ? "selected" : ""}>مشاهد فقط</option>
      </select>
    </div>`
    )
    .join("")}</div>`;

  box.querySelectorAll(".role-select").forEach((sel) => {
    sel.addEventListener("change", async (e) => {
      const id = e.target.closest(".list-row").dataset.id;
      const { error: updErr } = await supabase.from("profiles").update({ role: sel.value }).eq("id", id);
      if (updErr) return handleError(updErr, "تغيير دور مستخدم");
      await logAction("WARNING", "UPDATE", `تغيير دور المستخدم ${id} إلى ${sel.value}`, "profiles");
      showToast("تم تحديث الدور", "success");
    });
  });
}
