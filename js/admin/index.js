// ============================================================
// نقطة الدخول لتبويب "الإدارة": يجمّع كل الأقسام الفرعية (كانت
// جميعها سابقاً في ملف admin.js واحد بحجم 831 سطراً) ويربط
// التنقل بينها بـ Router (History API) لروابط قابلة للمشاركة،
// مثل /#/admin/violations بدل أن يبدأ كل رابط من قسم "المستأجرون".
// ============================================================
import { loadDashboard } from "./dashboard.js";
import { renderTenantsSection } from "./tenants.js";
import { renderAreasSection } from "./areas.js";
import { renderViolationsSection } from "./violations.js";
import { renderDocumentsSection } from "./documents.js";
import { renderRentsSection } from "./rents.js";
import { renderPaymentsSection } from "./payments.js";
import { renderUsersSection } from "./users.js";
import { renderBackupsSection } from "./backups.js";
import { getRoute, navigateTo, onRouteChange } from "../router.js";
import { openReportModal } from "../reportModal.js";

const SECTION_RENDERERS = {
  tenants: renderTenantsSection,
  areas: renderAreasSection,
  violations: renderViolationsSection,
  documents: renderDocumentsSection,
  rents: renderRentsSection,
  payments: renderPaymentsSection,
  users: renderUsersSection,
  backups: renderBackupsSection,
};

export async function renderAdminTab(container) {
  container.innerHTML = `
    <div class="admin-heading-row">
      <h2>⚙️ الإدارة</h2>
      <button id="admin-report-btn" class="mini-btn">📄 تقرير عام</button>
    </div>
    <div id="admin-dashboard" class="dashboard-grid"></div>
    <div class="subtabs" id="admin-subtabs">
      <button class="subtab" data-sec="tenants">المستأجرون</button>
      <button class="subtab" data-sec="areas">المساحات</button>
      <button class="subtab" data-sec="violations">التعديات</button>
      <button class="subtab" data-sec="documents">الوثائق</button>
      <button class="subtab" data-sec="rents">الإيجارات</button>
      <button class="subtab" data-sec="payments">السداد</button>
      <button class="subtab" data-sec="users">المستخدمون</button>
      <button class="subtab" data-sec="backups">النسخ الاحتياطية</button>
    </div>
    <div id="admin-section"></div>
  `;

  loadDashboard(container.querySelector("#admin-dashboard"));
  container.querySelector("#admin-report-btn").addEventListener("click", () => openReportModal({ scope: "all" }));

  const sectionBox = container.querySelector("#admin-section");
  const subtabButtons = container.querySelectorAll(".subtab");

  // القسم الابتدائي: من الرابط الحالي (/#/admin/<section>) إن كان صالحاً، وإلا "tenants"
  const routeSection = getRoute()?.section;
  let activeSection = SECTION_RENDERERS[routeSection] ? routeSection : "tenants";

  function activate(section, updateHistory) {
    activeSection = section;
    subtabButtons.forEach((b) => b.classList.toggle("active", b.dataset.sec === section));
    SECTION_RENDERERS[section](sectionBox);
    if (updateHistory) navigateTo("admin", section);
  }

  subtabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.sec === activeSection) return;
      activate(btn.dataset.sec, true);
    });
  });

  // دعم زر الرجوع/التقدم بالمتصفح للتنقل بين الأقسام الفرعية
  onRouteChange((route) => {
    if (route?.tab !== "admin") return;
    const nextSection = SECTION_RENDERERS[route.section] ? route.section : "tenants";
    if (nextSection === activeSection) return;
    activate(nextSection, false);
  });

  activate(activeSection, true);
}
