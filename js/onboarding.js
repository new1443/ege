// ============================================================
// جولة تعريفية (Onboarding Tour) لأول تسجيل دخول لأي مستخدم.
// Vanilla JS بلا مكتبات خارجية (لا حاجة لـ shepherd.js): تعليمي
// خفيف يعرض Tooltip فوق كل تبويب من تبويبات الشريط السفلي/الجانبي
// (البحث، الحاسبة، المذكرة، حسابي، الإدارة)، مع دعم كامل للوضع
// الداكن عبر متغيرات CSS الموجودة أصلاً في style.css.
//
// حالة "تمت المشاهدة" تُخزَّن في localStorage تحت المفتاح "onboarding_seen"
// بحيث لا تظهر الجولة مرة أخرى لنفس المتصفح بعد إغلاقها أو إتمامها.
// ============================================================

const STORAGE_KEY = "onboarding_seen";

// وصف كل تبويب يظهر في الجولة (بالإضافة لعنوانه وأيقونته الموجودين في TABS بـ app.js)
const STEP_TEXT = {
  search: "من هنا تقدر تبحث عن أي مستأجر بالاسم، رقم الجريدة، الناحية، أو اسم واضع اليد.",
  calculator: "الحاسبة تساعدك تحسب المساحات (فدان/قيراط/سهم) والإيجارات والمتبقي تلقائياً.",
  notes: "دوّن ملاحظاتك الشخصية واحتفظ بتذكيراتك هنا، وتقدر تثبّت المهم منها.",
  account: "بيانات حسابك، تغيير كلمة المرور، وإعدادات الإشعارات والمظهر (فاتح/داكن).",
  admin: "لوحة الإدارة الكاملة: المستأجرون، المساحات، التعديات، الوثائق، الإيجارات، السداد، والنسخ الاحتياطية.",
};

let overlayEl = null;
let tooltipEl = null;
let spotlightTarget = null;
let resizeHandler = null;

function hasSeenOnboarding() {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch (_) {
    return true; // إن تعذّر الوصول لـ localStorage، لا نُزعج المستخدم بجولة تتكرر كل مرة
  }
}

function markOnboardingSeen() {
  try {
    localStorage.setItem(STORAGE_KEY, "1");
  } catch (_) {}
}

/**
 * يبدأ الجولة تلقائياً إن لم يسبق للمستخدم مشاهدتها.
 * @param {{id:string, label:string, icon:string}[]} visibleTabs - نفس التبويبات الظاهرة فعلياً (حسب صلاحية المستخدم)
 */
export function maybeStartOnboarding(visibleTabs) {
  if (hasSeenOnboarding()) return;
  // تأخير بسيط حتى يكتمل رسم الشريط في الـ DOM فعلياً قبل حساب مواضع التبويبات
  requestAnimationFrame(() => startOnboardingTour(visibleTabs));
}

/** يبدأ الجولة فوراً بغضّ النظر عن حالة المشاهدة السابقة (لزر "إعادة عرض الجولة" مثلاً) */
export function startOnboardingTour(visibleTabs) {
  const steps = visibleTabs
    .map((t) => ({ id: t.id, label: t.label, icon: t.icon, text: STEP_TEXT[t.id] }))
    .filter((s) => s.text);
  if (!steps.length) return;

  let index = 0;
  buildOverlay();
  renderStep(steps, index);

  function renderStep(allSteps, i) {
    index = i;
    const step = allSteps[i];
    const target = document.querySelector(`.tab-btn[data-tab="${step.id}"]`);
    if (!target) {
      // تخطَّ أي خطوة لتبويب غير موجود حالياً في الـ DOM (احتياط دفاعي)
      if (i + 1 < allSteps.length) return renderStep(allSteps, i + 1);
      return endTour();
    }
    highlightTarget(target);
    renderTooltip(target, step, i, allSteps.length, {
      onNext: () => (i + 1 < allSteps.length ? renderStep(allSteps, i + 1) : endTour()),
      onPrev: () => (i > 0 ? renderStep(allSteps, i - 1) : null),
      onSkip: () => endTour(),
    });
  }

  function endTour() {
    markOnboardingSeen();
    teardownOverlay();
  }
}

function buildOverlay() {
  teardownOverlay();

  overlayEl = document.createElement("div");
  overlayEl.className = "onboarding-overlay";
  document.body.appendChild(overlayEl);

  tooltipEl = document.createElement("div");
  tooltipEl.className = "onboarding-tooltip";
  document.body.appendChild(tooltipEl);

  // إعادة حساب الموضع عند تغيير حجم النافذة (مثلاً عند تدوير الجهاز)
  resizeHandler = () => {
    if (spotlightTarget) highlightTarget(spotlightTarget, true);
  };
  window.addEventListener("resize", resizeHandler);
}

function teardownOverlay() {
  if (overlayEl) overlayEl.remove();
  if (tooltipEl) tooltipEl.remove();
  if (resizeHandler) window.removeEventListener("resize", resizeHandler);
  overlayEl = null;
  tooltipEl = null;
  spotlightTarget = null;
  resizeHandler = null;
}

function highlightTarget(target, silent) {
  spotlightTarget = target;
  const rect = target.getBoundingClientRect();
  const pad = 6;
  overlayEl.style.setProperty("--spot-top", `${rect.top - pad}px`);
  overlayEl.style.setProperty("--spot-left", `${rect.left - pad}px`);
  overlayEl.style.setProperty("--spot-width", `${rect.width + pad * 2}px`);
  overlayEl.style.setProperty("--spot-height", `${rect.height + pad * 2}px`);
  if (!silent) target.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function renderTooltip(target, step, i, total, handlers) {
  const rect = target.getBoundingClientRect();
  const isLast = i === total - 1;

  tooltipEl.innerHTML = `
    <div class="onboarding-step-count">خطوة ${i + 1} من ${total}</div>
    <div class="onboarding-title">${step.icon} ${escapeHtml(step.label)}</div>
    <p class="onboarding-text">${escapeHtml(step.text)}</p>
    <div class="onboarding-actions">
      <button type="button" class="onboarding-skip">تخطّي</button>
      <div class="onboarding-nav">
        ${i > 0 ? `<button type="button" class="onboarding-prev">السابق</button>` : ""}
        <button type="button" class="onboarding-next">${isLast ? "إنهاء" : "التالي"}</button>
      </div>
    </div>
  `;

  // قياس الموضع بعد ملء المحتوى (الأبعاد الفعلية للتولتيب)
  const tw = tooltipEl.offsetWidth || 280;
  const th = tooltipEl.offsetHeight || 140;
  const margin = 14;
  const spaceAbove = rect.top;
  const spaceBelow = window.innerHeight - rect.bottom;

  let top;
  if (spaceAbove > th + margin || spaceAbove > spaceBelow) {
    top = Math.max(margin, rect.top - th - margin);
  } else {
    top = Math.min(window.innerHeight - th - margin, rect.bottom + margin);
  }

  let left = rect.left + rect.width / 2 - tw / 2;
  left = Math.max(margin, Math.min(left, window.innerWidth - tw - margin));

  tooltipEl.style.top = `${top}px`;
  tooltipEl.style.left = `${left}px`;

  tooltipEl.querySelector(".onboarding-skip").addEventListener("click", handlers.onSkip);
  tooltipEl.querySelector(".onboarding-next").addEventListener("click", handlers.onNext);
  const prevBtn = tooltipEl.querySelector(".onboarding-prev");
  if (prevBtn) prevBtn.addEventListener("click", handlers.onPrev);
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
