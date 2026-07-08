// ============================================================
// نظام الوحدات الزراعية المصري (نواة الحسابات)
// 1 فدان = 24 قيراط | 1 قيراط = 24 سهم | 1 فدان = 576 سهم
// ============================================================

/** تطبيع الوحدات: يحوّل فدان/قيراط/سهم (قد تكون كسرية) إلى صيغة طبيعية موحدة */
export function normalize(faddan, qirat, sahm) {
  let totalSahm = (faddan * 576) + (qirat * 24) + sahm;
  if (totalSahm < 0) totalSahm = 0;

  const f = Math.floor(totalSahm / 576);
  const remainder = totalSahm % 576;
  const q = Math.floor(remainder / 24);
  const s = Math.round((remainder % 24) * 100) / 100;

  if (s >= 24) {
    const extraQ = Math.floor(s / 24);
    const remainingS = s % 24;
    return normalize(f, q + extraQ, remainingS);
  }
  return { faddan: f, qirat: q, sahm: s };
}

/** جمع قائمة مدخلات (مصفوفة كائنات {faddan, qirat, sahm}) */
export function entriesTotal(entries) {
  let tf = 0, tq = 0, ts = 0;
  entries.forEach((e) => {
    tf += parseFloat(e.faddan) || 0;
    tq += parseFloat(e.qirat) || 0;
    ts += parseFloat(e.sahm) || 0;
  });
  return normalize(tf, tq, ts);
}

/** طرح مجموعين (إجمالي الجمع - إجمالي الطرح)، لا يقل الناتج عن صفر */
export function subtractTotals(addTotal, subTotal) {
  const addSahm = addTotal.faddan * 576 + addTotal.qirat * 24 + addTotal.sahm;
  const subSahm = subTotal.faddan * 576 + subTotal.qirat * 24 + subTotal.sahm;
  const resultSahm = Math.max(0, addSahm - subSahm);
  const f = Math.floor(resultSahm / 576);
  const rem = resultSahm % 576;
  const q = Math.floor(rem / 24);
  const s = Math.round((rem % 24) * 100) / 100;
  return { faddan: f, qirat: q, sahm: s };
}

/** تحويل المساحة (فدان:قيراط:سهم) إلى قيمة عشرية بالفدان (لحساب الإيجار) */
export function areaToFaddanDecimal(f, q, s) {
  return f + q / 24 + s / 576;
}

/** حساب الإيجار لأي مساحة عشرية بالفدان */
export function calcRent(faddanDecimal, rentPricePerFeddan) {
  return faddanDecimal * rentPricePerFeddan;
}

/** تنسيق كائن {faddan, qirat, sahm} كنص عربي "س فدان : ق قيراط : هـ سهم" */
export function formatUnits({ faddan, qirat, sahm }) {
  return `${faddan} فدان : ${qirat} قيراط : ${sahm} سهم`;
}

/** تنسيق قيمة مالية بالجنيه المصري */
export function formatMoney(value) {
  return new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(value) + " ج.م";
}

// ============================================================
// ملاحظة: أسعار الإيجار السنوية لم تعد تُخزَّن هنا محلياً عبر
// IndexedDB — انتقلت إلى جدول rent_prices في Supabase حتى يراها كل
// المستخدمين. الدوال getRentPrice/saveRentPrice/getAllRentPrices
// أصبحت في ملف مستقل: js/rentPricesRepo.js (طبقة وصول بيانات،
// بينما يبقى هذا الملف حسابات رياضية بحتة بلا اتصال بالشبكة).
// ============================================================
// حاسبات إضافية (تبويب العمليات الحسابية) — مبنية على حقول rents/payments
// ============================================================

/** حاسبة الإيجار مقابل السداد: النسبة المئوية المسددة والمتبقي (تطابق rent_remaining) */
export function calcRentVsPayment(rentValue, amountPaid) {
  const remaining = Math.max(0, rentValue - amountPaid);
  const percentPaid = rentValue > 0 ? Math.min(100, (amountPaid / rentValue) * 100) : 0;
  return {
    remaining,
    percentPaid: Math.round(percentPaid * 100) / 100,
    status: remaining <= 0 ? "مسدد بالكامل" : amountPaid > 0 ? "مسدد جزئياً" : "غير مسدد",
  };
}

/** حاسبة الأيام المتأخرة والغرامة الاختيارية (تطابق tenant_arrears) */
export function calcOverdue(dueDateStr, remainingAmount, penaltyPercentPerMonth = 0) {
  if (!dueDateStr) {
    return { daysOverdue: 0, penalty: 0, note: "لا يوجد تاريخ استحقاق — يُحسب مستحقاً فوراً عند وجود متبقٍّ" };
  }
  const due = new Date(dueDateStr);
  const today = new Date();
  const msPerDay = 1000 * 60 * 60 * 24;
  const daysOverdue = Math.max(0, Math.floor((today - due) / msPerDay));
  const monthsOverdue = daysOverdue / 30;
  const penalty = penaltyPercentPerMonth > 0
    ? Math.round(remainingAmount * (penaltyPercentPerMonth / 100) * monthsOverdue * 100) / 100
    : 0;
  return { daysOverdue, penalty, note: null };
}

/** حاسبة توزيع الإيجار على المساحة: القيمة الكلية ÷ إجمالي الأفدنة */
export function calcRentDistribution(totalRentValue, totalFeddanDecimal) {
  if (totalFeddanDecimal <= 0) return 0;
  return Math.round((totalRentValue / totalFeddanDecimal) * 100) / 100;
}
