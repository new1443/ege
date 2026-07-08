// ============================================================
// أدوات مشتركة بين كل أقسام لوحة الإدارة الفرعية (tenants/areas/...)
// كان admin.js قبل التقسيم (831 سطراً) يحتوي هذا كله في ملف واحد.
// ============================================================
import { supabase, logAction } from "../supabaseClient.js";
import { escapeHtml } from "../search.js";
import { formatMoney } from "../calculator.js";
import { handleError, showToast } from "../errorHandler.js";
import { createPaginatedTable } from "../pagination.js";
import { debounce } from "../utils/debounce.js";

export const PAGE_SIZE = 20;
export const DOCUMENTS_BUCKET = "documents";

export { supabase, logAction, escapeHtml, formatMoney, handleError, showToast, createPaginatedTable };

/**
 * مساعد مشترك: بحث عن مستأجر مع اقتراحات (يُستخدم في أقسام tenants/areas/
 * violations/documents/rents/payments). يعتمد على debounce المركزي بدل
 * أن يعرّف كل قسم مؤقّته الخاص كما كان الحال في admin.js القديم.
 */
export function attachTenantAutocomplete(searchInput, suggestionsBox, onSelect) {
  const runSearch = debounce(async (term) => {
    const { data, error } = await supabase.from("main_data").select("id, name").ilike("name", `%${term}%`).limit(6);
    if (error) {
      handleError(error, "البحث عن مستأجر");
      return;
    }
    suggestionsBox.innerHTML = (data || [])
      .map((t) => `<button class="chip" data-id="${t.id}">${escapeHtml(t.name)}</button>`)
      .join("");
    suggestionsBox.querySelectorAll(".chip").forEach((c) =>
      c.addEventListener("click", () => {
        searchInput.value = c.textContent;
        suggestionsBox.innerHTML = "";
        onSelect(c.dataset.id, c.textContent);
      })
    );
  }, 250);

  searchInput.addEventListener("input", () => {
    const term = searchInput.value.trim();
    if (term.length < 2) {
      suggestionsBox.innerHTML = "";
      return;
    }
    runSearch(term);
  });
}
