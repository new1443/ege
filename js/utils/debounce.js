// ============================================================
// دالة debounce مركزية واحدة (بديل التكرار السابق في admin.js
// وnotes.js وsearch.js — كل ملف كان يعرّف مؤقّته الخاص محلياً)
// ============================================================

/**
 * يُرجع نسخة "مؤجَّلة" من الدالة fn: لا تُنفَّذ إلا بعد مرور `wait`
 * مللي ثانية من آخر استدعاء (يُلغي أي استدعاء سابق لم يُنفَّذ بعد).
 * مناسبة لحقول البحث الفوري وحفظ المذكرة أثناء الكتابة.
 *
 * @template {(...args: any[]) => any} F
 * @param {F} fn
 * @param {number} [wait=300]
 * @returns {(...args: Parameters<F>) => void}
 */
export function debounce(fn, wait = 300) {
  let timer = null;
  return function debounced(...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), wait);
  };
}
