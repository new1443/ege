// ============================================================
// مكوّنات موحّدة لحالات العرض الشائعة: تحميل / فارغ / خطأ
// تُستخدم بدل تكرار نفس سطر <div class="muted">...</div> في
// كل ملف (admin.js، search.js، notes.js، tenant.js، account.js...)
// ============================================================

/** حالة التحميل (Loading) — تُعرض أثناء انتظار استجابة الشبكة */
export function loadingHTML(message = "جارٍ التحميل...") {
  return `<div class="ui-state ui-state-loading"><span class="ui-spinner" aria-hidden="true"></span>${escapeText(message)}</div>`;
}

/** حالة عدم وجود بيانات (Empty) — تُعرض عند نجاح الطلب لكن دون نتائج */
export function emptyHTML(message = "لا توجد بيانات لعرضها") {
  return `<div class="ui-state ui-state-empty">${escapeText(message)}</div>`;
}

/** حالة خطأ (Error) — تُعرض عند فشل الطلب، مع زر إعادة محاولة اختياري */
export function errorHTML(message = "حدث خطأ أثناء التحميل. حاول مرة أخرى.", { retryable = false } = {}) {
  return `<div class="ui-state ui-state-error">
    <span>${escapeText(message)}</span>
    ${retryable ? `<button type="button" class="mini-btn ui-retry-btn">إعادة المحاولة</button>` : ""}
  </div>`;
}

/**
 * يضبط innerHTML للحاوية على حالة "تحميل"، ثم عند اكتمال `loader`
 * يعرض إما النتيجة (عبر onSuccess) أو حالة خطأ/فارغة تلقائياً.
 * يقلّل التكرار في نقاط renderXSection المختلفة.
 *
 * @param {HTMLElement} container
 * @param {() => Promise<any>} loader - يُرجع {data, error} أو يرمي استثناءً
 * @param {(data: any) => void} onSuccess - يُستدعى عند النجاح لملء container
 * @param {Object} [opts]
 * @param {string} [opts.loadingMessage]
 * @param {string} [opts.emptyMessage]
 * @param {string} [opts.errorMessage]
 * @param {(data: any) => boolean} [opts.isEmpty] - يحدد متى تُعتبر النتيجة فارغة
 */
export async function withUiState(container, loader, onSuccess, opts = {}) {
  const { loadingMessage, emptyMessage = "لا توجد بيانات لعرضها", errorMessage, isEmpty = (d) => !d || (Array.isArray(d) && d.length === 0) } = opts;
  container.innerHTML = loadingHTML(loadingMessage);
  try {
    const result = await loader();
    const error = result?.error;
    const data = result?.data;
    if (error) {
      container.innerHTML = errorHTML(errorMessage);
      return;
    }
    if (isEmpty(data)) {
      container.innerHTML = emptyHTML(emptyMessage);
      return;
    }
    onSuccess(data);
  } catch (err) {
    container.innerHTML = errorHTML(errorMessage);
  }
}

function escapeText(str) {
  const div = document.createElement("div");
  div.textContent = String(str);
  return div.innerHTML;
}
