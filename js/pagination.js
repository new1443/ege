// ============================================================
// مكوّن Pagination حقيقي وقابل لإعادة الاستخدام
// يعتمد على .range(from, to) مع Supabase، ويعرض شريط "التالي/السابق"
// ورقم الصفحة الحالية، بحيث لا يختفي أي سجل خلف الكواليس بصمت.
// ============================================================
import { handleError } from "./errorHandler.js";

/**
 * ينشئ جدولاً مُقسّماً على صفحات داخل عنصر حاوٍ.
 *
 * @param {Object} opts
 * @param {HTMLElement} opts.container - العنصر الذي سيُبنى بداخله الجدول وشريط الترقيم
 * @param {(from: number, to: number) => Promise<{data: any[], error: any, count: number|null}>} opts.fetchPage
 *        دالة تستدعي supabase مع .range(from, to, { count: "exact" }) وتُعيد { data, error, count }
 * @param {(row: any) => string} opts.renderRow - يحوّل صفاً إلى HTML
 * @param {(rowsContainer: HTMLElement, data: any[]) => void} [opts.onMount] - لربط أحداث الأزرار بعد الرسم
 * @param {number} [opts.pageSize=20]
 * @param {string} [opts.emptyMessage]
 * @returns {{ reload: () => void, refresh: () => void }}
 */
export function createPaginatedTable({
  container,
  fetchPage,
  renderRow,
  onMount,
  pageSize = 20,
  emptyMessage = "لا توجد سجلات",
}) {
  let page = 0; // 0-indexed
  let totalCount = 0;
  let loading = false;

  container.innerHTML = `
    <div class="paginated-rows" aria-live="polite"></div>
    <div class="pagination-bar">
      <button type="button" class="page-prev">‹ السابق</button>
      <span class="page-info"></span>
      <button type="button" class="page-next">التالي ›</button>
    </div>
  `;
  const rowsBox = container.querySelector(".paginated-rows");
  const prevBtn = container.querySelector(".page-prev");
  const nextBtn = container.querySelector(".page-next");
  const infoLabel = container.querySelector(".page-info");

  function totalPages() {
    return Math.max(1, Math.ceil(totalCount / pageSize));
  }

  function updateControls() {
    infoLabel.textContent = `صفحة ${page + 1} من ${totalPages()} — (${totalCount} سجل إجمالاً)`;
    prevBtn.disabled = loading || page === 0;
    nextBtn.disabled = loading || page + 1 >= totalPages();
  }

  async function load() {
    if (loading) return;
    loading = true;
    updateControls();
    rowsBox.innerHTML = `<div class="muted">جارٍ التحميل...</div>`;

    const from = page * pageSize;
    const to = from + pageSize - 1;

    try {
      const { data, error, count } = await fetchPage(from, to);
      if (error) {
        handleError(error, "تحميل قائمة مُقسّمة");
        rowsBox.innerHTML = `<div class="muted">تعذّر تحميل البيانات. حاول مرة أخرى.</div>`;
        totalCount = 0;
        return;
      }
      totalCount = count ?? (data ? data.length : 0);

      if (!data || !data.length) {
        // إن كانت الصفحة الحالية فارغة بعد حذف عناصر، ارجع للصفحة السابقة تلقائياً
        if (page > 0 && totalCount > 0) {
          page = Math.max(0, totalPages() - 1);
          loading = false;
          return load();
        }
        rowsBox.innerHTML = `<div class="muted">${emptyMessage}</div>`;
      } else {
        rowsBox.innerHTML = data.map(renderRow).join("");
        onMount?.(rowsBox, data);
      }
    } finally {
      loading = false;
      updateControls();
    }
  }

  prevBtn.addEventListener("click", () => {
    if (page > 0) {
      page--;
      load();
    }
  });
  nextBtn.addEventListener("click", () => {
    if (page + 1 < totalPages()) {
      page++;
      load();
    }
  });

  load();

  return {
    /** يعيد الجدول إلى الصفحة الأولى ويحمّل من جديد (بعد إضافة/حذف عنصر) */
    reload: () => {
      page = 0;
      load();
    },
    /** يعيد تحميل نفس الصفحة الحالية */
    refresh: load,
  };
}
