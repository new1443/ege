// ============================================================
// طبقة معالجة أخطاء موحدة
// تصنّف أخطاء Supabase (شبكة / RLS / تحقق / غير متوقع) وتعرضها
// للمستخدم برسائل عربية مفهومة عبر Toast، بدل alert() المباشر.
// ============================================================

let toastContainer = null;

function ensureToastContainer() {
  if (toastContainer && document.body.contains(toastContainer)) return toastContainer;
  toastContainer = document.createElement("div");
  toastContainer.id = "toast-container";
  toastContainer.className = "toast-container";
  toastContainer.setAttribute("aria-live", "polite");
  document.body.appendChild(toastContainer);
  return toastContainer;
}

/**
 * يعرض إشعار Toast مؤقت للمستخدم.
 * @param {string} message
 * @param {"error"|"success"|"warning"|"info"} type
 * @param {number} duration بالمللي ثانية
 */
export function showToast(message, type = "info", duration = 4200) {
  const container = ensureToastContainer();
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  // إتاحة الإغلاق اليدوي بالنقر
  toast.addEventListener("click", () => dismiss());

  requestAnimationFrame(() => toast.classList.add("show"));

  let dismissed = false;
  function dismiss() {
    if (dismissed) return;
    dismissed = true;
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 250);
  }
  setTimeout(dismiss, duration);
}

const MESSAGES = {
  network: "تعذّر الاتصال بالخادم. تحقّق من اتصال الإنترنت وحاول مرة أخرى.",
  rls: "لا تملك صلاحية القيام بهذا الإجراء.",
  validation: "البيانات المُدخلة غير صحيحة، يرجى مراجعتها.",
  duplicate: "هذا السجل موجود بالفعل (قيمة مكررة غير مسموح بتكرارها).",
  foreignKey: "لا يمكن تنفيذ العملية لأن هذا السجل مرتبط بسجلات أخرى.",
  unknown: "حدث خطأ غير متوقع. حاول مرة أخرى أو راجع الدعم الفني.",
};

/**
 * يصنّف خطأ Supabase/الشبكة إلى نوع ورسالة عربية مناسبة.
 */
function classifyError(error) {
  if (!error) return { type: "unknown", message: MESSAGES.unknown };

  const msg = String(error.message || "").toLowerCase();
  const code = String(error.code || "");

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { type: "network", message: MESSAGES.network };
  }
  if (msg.includes("failed to fetch") || msg.includes("networkerror") || msg.includes("network request failed") || msg.includes("timeout")) {
    return { type: "network", message: MESSAGES.network };
  }
  if (code === "42501" || code === "PGRST301" || msg.includes("row-level security") || msg.includes("permission denied") || msg.includes("jwt")) {
    return { type: "rls", message: MESSAGES.rls };
  }
  if (code === "23505" || msg.includes("duplicate key")) {
    return { type: "duplicate", message: MESSAGES.duplicate };
  }
  if (code === "23503" || msg.includes("foreign key")) {
    return { type: "foreignKey", message: MESSAGES.foreignKey };
  }
  if (code.startsWith("22") || code.startsWith("23") || msg.includes("invalid input") || msg.includes("violates check constraint")) {
    return { type: "validation", message: MESSAGES.validation };
  }
  return { type: "unknown", message: error.message ? `${MESSAGES.unknown}` : MESSAGES.unknown };
}

/**
 * نقطة الدخول المركزية لمعالجة أي خطأ قادم من Supabase أو الشبكة.
 * تسجّل الخطأ الكامل في console للتشخيص، وتعرض للمستخدم رسالة مبسطة.
 * @param {Error|object} error - كائن الخطأ (من {error} = await supabase...)
 * @param {string} context - وصف قصير للعملية التي فشلت (لأغراض التسجيل فقط)
 */
export function handleError(error, context = "") {
  const { type, message } = classifyError(error);
  console.error(`[خطأ${context ? " - " + context : ""}]`, error);
  showToast(message, "error");
  return { type, message };
}

/**
 * غلاف مريح لاستدعاءات Supabase: يعالج الخطأ تلقائياً إن وُجد.
 * الاستخدام: const { data } = await withErrorHandling(supabase.from("x").select(), "تحميل البيانات");
 */
export async function withErrorHandling(supabaseQueryPromise, context = "") {
  const { data, error } = await supabaseQueryPromise;
  if (error) {
    handleError(error, context);
    return { data: null, error };
  }
  return { data, error: null };
}
