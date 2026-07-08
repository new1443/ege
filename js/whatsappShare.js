// ============================================================
// مشاركة عبر واتساب: ملخص نصي سريع، أو رابط تقرير كامل (PDF/HTML).
// ملاحظة أمنية: لا تُدرج بيانات حساسة كاملة (كأرقام الجريدة أو
// أرقام الهوية) في نص الرسالة — اكتفِ بملخص عام، والرابط الموقّت
// (إن وُجد) يحمل التفاصيل الكاملة خلف مصادقة/انتهاء صلاحية.
// ============================================================

/**
 * مشاركة ملخص مالي سريع لمستأجر (بدون رابط، نص فقط).
 * @param {object} main صف main_data
 * @param {Array} remaining صفوف rent_remaining
 * @param {Set} arrearsByRent مجموعة rent_id المتأخرة
 * @param {string} [phone] رقم هاتف المستأجر إن وُجد (بصيغة دولية بدون +)
 */
export function shareSummary(main, remaining, arrearsByRent, phone) {
  const latest = remaining[0];
  let msg = `بيانات المستأجر: ${main.name}\n`;
  if (latest) {
    const isArrear = arrearsByRent.has(latest.rent_id);
    msg += `سنة ${latest.rent_year} — المتبقي: ${latest.remaining_rent} ج.م`;
    msg += isArrear ? " (متأخر" + (latest.due_date ? " منذ استحقاق " + latest.due_date : "") + ")" : "";
  } else {
    msg += "لا توجد سجلات إيجار حالياً.";
  }
  openWhatsapp(msg, phone);
}

/**
 * مشاركة رابط تقرير مولَّد (HTML/طباعة) كامل عبر واتساب.
 * @param {string} label اسم المستأجر أو عنوان التقرير
 * @param {string} url الرابط الموقّت (صالح لمدة محدودة)
 * @param {string} [phone]
 */
export function shareReportLink(label, url, phone) {
  const msg = `تقرير: ${label}\n${url}\n\n(⚠️ الرابط موقّت وصالح لمدة محدودة فقط)`;
  openWhatsapp(msg, phone);
}

function openWhatsapp(message, phone) {
  const base = phone ? `https://wa.me/${phone.replace(/\D/g, "")}` : "https://wa.me/";
  const url = `${base}?text=${encodeURIComponent(message)}`;
  window.open(url, "_blank", "noopener");
}
