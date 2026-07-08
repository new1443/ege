// ============================================================
// نافذة اختيار التقرير: تسمح للمستخدم بتخصيص الأقسام، نوع التقرير
// (موجز/تفصيلي)، والنطاق الزمني، قبل استدعاء generate-report.
// ============================================================
import { generateReport } from "./reportService.js";
import { showToast } from "./errorHandler.js";
import { shareReportLink } from "./whatsappShare.js";

let modalEl = null;

/**
 * @param {object} config
 * @param {"tenant"|"all"} config.scope
 * @param {string} [config.tenantId]
 * @param {string} [config.tenantName] لعرضه في العنوان ولمشاركة واتساب
 */
export function openReportModal(config) {
  closeReportModal();
  modalEl = document.createElement("div");
  modalEl.className = "tenant-overlay report-modal-overlay";
  modalEl.innerHTML = `
    <div class="tenant-sheet report-modal-sheet">
      <button class="close-btn" id="rep-close">✕</button>
      <h2>📄 تقرير ${config.scope === "all" ? "إداري عام" : "المستأجر: " + escapeHtmlLocal(config.tenantName || "")}</h2>

      <fieldset class="report-fieldset">
        <legend>البيانات المطلوبة</legend>
        <label><input type="checkbox" data-sec="basic" checked ${config.scope === "all" ? "disabled" : ""}/> بيانات أساسية</label>
        <label><input type="checkbox" data-sec="areas" ${config.scope === "all" ? "disabled" : "checked"}/> تفاصيل المساحات</label>
        <label><input type="checkbox" data-sec="violations" ${config.scope === "all" ? "disabled" : "checked"}/> التعديات المسجّلة</label>
        <label><input type="checkbox" data-sec="documents" ${config.scope === "all" ? "disabled" : "checked"}/> قائمة الوثائق</label>
        <label><input type="checkbox" data-sec="financial" checked/> التفاصيل المالية</label>
        <label><input type="checkbox" data-sec="notes" ${config.scope === "all" ? "disabled" : ""}/> الملاحظات الشخصية</label>
      </fieldset>

      <fieldset class="report-fieldset">
        <legend>نوع التقرير</legend>
        <label><input type="radio" name="rep-type" value="summary" checked/> موجز (صفحة واحدة تقريباً)</label>
        <label><input type="radio" name="rep-type" value="detailed"/> تفصيلي (كل البيانات المختارة)</label>
      </fieldset>

      <fieldset class="report-fieldset">
        <legend>النطاق الزمني (القسم المالي)</legend>
        <select id="rep-year">
          <option value="all">كل السنوات</option>
          ${yearOptions()}
        </select>
      </fieldset>

      <div class="report-modal-actions">
        <button id="rep-generate" class="mini-btn">توليد التقرير</button>
      </div>
      <div id="rep-result" class="report-result"></div>
    </div>
  `;
  document.body.appendChild(modalEl);
  modalEl.addEventListener("click", (e) => {
    if (e.target === modalEl) closeReportModal();
  });
  modalEl.querySelector("#rep-close").addEventListener("click", closeReportModal);

  modalEl.querySelector("#rep-generate").addEventListener("click", async () => {
    const genBtn = modalEl.querySelector("#rep-generate");
    genBtn.disabled = true;
    genBtn.textContent = "جارٍ التوليد...";

    const sections = {};
    modalEl.querySelectorAll("[data-sec]").forEach((cb) => {
      sections[cb.dataset.sec] = cb.disabled ? false : cb.checked;
    });
    const reportType = modalEl.querySelector('input[name="rep-type"]:checked').value;
    const yearFilter = modalEl.querySelector("#rep-year").value;

    const result = await generateReport({
      scope: config.scope,
      tenantId: config.tenantId,
      reportType,
      sections,
      yearFilter: yearFilter === "all" ? "all" : Number(yearFilter),
    });

    genBtn.disabled = false;
    genBtn.textContent = "توليد التقرير";

    if (!result) return; // handleError already showed a toast

    showToast("تم توليد التقرير بنجاح", "success");
    const resBox = modalEl.querySelector("#rep-result");
    resBox.innerHTML = `
      <p>الرابط صالح حتى ${new Date(result.expires_at).toLocaleString("ar-EG")}</p>
      <div class="report-result-actions">
        <a href="${result.url}" target="_blank" rel="noopener" class="mini-btn">فتح / طباعة</a>
        <button id="rep-whatsapp" class="mini-btn">📱 مشاركة عبر واتساب</button>
      </div>
    `;
    resBox.querySelector("#rep-whatsapp").addEventListener("click", () => {
      shareReportLink(config.tenantName || "تقرير إداري عام", result.url);
    });
  });
}

export function closeReportModal() {
  if (modalEl) {
    modalEl.remove();
    modalEl = null;
  }
}

function yearOptions() {
  const current = new Date().getFullYear();
  const years = [];
  for (let y = current; y >= current - 6; y--) years.push(`<option value="${y}">${y}</option>`);
  return years.join("");
}

function escapeHtmlLocal(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
