// ============================================================
// Router بسيط مبني على History API (بدل الاعتماد فقط على متغيّر
// activeTab في الذاكرة) — يجعل حالة التبويب/القسم الحالي جزءاً من
// عنوان الصفحة، فيمكن مشاركة رابط مباشر أو استخدام زر الرجوع/التقدم
// في المتصفح للتنقل بين التبويبات، بدل أن يبدأ كل رابط من "البحث".
//
// صيغة المسار: /#/<tab>            مثال: /#/admin
//              /#/<tab>/<section>  مثال: /#/admin/violations
// ============================================================

const listeners = new Set();

/** يقرأ المسار الحالي من الـ hash ويُرجع {tab, section} أو null إن لم يوجد */
export function getRoute() {
  const hash = window.location.hash.replace(/^#\/?/, "");
  if (!hash) return null;
  const [tab, section] = hash.split("/").filter(Boolean);
  return tab ? { tab, section: section || null } : null;
}

/**
 * يحدّث عنوان الصفحة ليعكس التبويب/القسم الحالي دون إعادة تحميل الصفحة.
 * @param {string} tab
 * @param {string|null} [section]
 * @param {boolean} [replace=false] - استخدم true عند الإبدال بدل إضافة سجل تاريخ جديد
 */
export function navigateTo(tab, section = null, replace = false) {
  const path = section ? `#/${tab}/${section}` : `#/${tab}`;
  if (window.location.hash === path) return;
  const url = window.location.pathname + window.location.search + path;
  if (replace) {
    window.history.replaceState({ tab, section }, "", url);
  } else {
    window.history.pushState({ tab, section }, "", url);
  }
}

/** يُسجّل دالة تُستدعى عند تغيّر المسار (سواء بالأزرار أو بالرجوع/التقدم) */
export function onRouteChange(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

window.addEventListener("popstate", () => {
  const route = getRoute();
  listeners.forEach((cb) => cb(route));
});
