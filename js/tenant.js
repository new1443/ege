import { supabase } from "./supabaseClient.js";
import { escapeHtml } from "./search.js";
import { formatMoney } from "./calculator.js";
import { loadingHTML, emptyHTML, errorHTML } from "./utils/uiState.js";
import { openReportModal } from "./reportModal.js";
import { shareSummary } from "./whatsappShare.js";

let overlayEl = null;

export async function openTenantProfile(tenantId) {
  closeTenantProfile();
  overlayEl = document.createElement("div");
  overlayEl.className = "tenant-overlay";
  overlayEl.innerHTML = `<div class="tenant-sheet">${loadingHTML()}</div>`;
  document.body.appendChild(overlayEl);
  overlayEl.addEventListener("click", (e) => {
    if (e.target === overlayEl) closeTenantProfile();
  });

  const [mainRes, areasRes, violRes, docsRes, arrearsRes, remainingRes] = await Promise.all([
    supabase.from("main_data").select("*").eq("id", tenantId).single(),
    supabase.from("areas").select("*").eq("tenant_id", tenantId).order("created_at"),
    supabase.from("violations").select("*").eq("tenant_id", tenantId).order("registration_date", { ascending: false }),
    supabase.from("documents").select("*").eq("tenant_id", tenantId).order("document_date", { ascending: false }),
    supabase.from("tenant_arrears").select("*").eq("tenant_id", tenantId),
    supabase.from("rent_remaining").select("*").eq("tenant_id", tenantId).order("rent_year", { ascending: false }),
  ]);

  const main = mainRes.data;
  if (!main) {
    overlayEl.querySelector(".tenant-sheet").innerHTML = errorHTML("تعذّر العثور على المستأجر");
    return;
  }
  const areas = areasRes.data || [];
  const violations = violRes.data || [];
  const documents = docsRes.data || [];
  const arrears = arrearsRes.data || [];
  const remaining = remainingRes.data || [];

  const totalFeddan = areas.reduce((sum, a) => sum + (Number(a.feddan) || 0) + (Number(a.qirat) || 0) / 24 + (Number(a.share) || 0) / 576, 0);
  const arrearsByRent = new Set(arrears.map((a) => a.rent_id));

  overlayEl.querySelector(".tenant-sheet").innerHTML = `
    <button class="close-btn" id="close-tenant">✕</button>
    <div class="tenant-id-card">
      <h2>${escapeHtml(main.name)}</h2>
      <div class="id-grid">
        <div><span>الجريدة</span><b>${escapeHtml(main.gazette ?? "—")}</b></div>
        <div><span>الناحية</span><b>${escapeHtml(main.district ?? "—")}</b></div>
        <div><span>الفدان : القيراط : السهم</span><b>${main.feddan ?? 0} : ${main.qirat ?? 0} : ${main.share ?? 0}</b></div>
        <div><span>واضع اليد</span><b>${escapeHtml(main.occupant ?? "—")}</b></div>
      </div>
      ${violations.length ? `<span class="badge-danger">⚠️ ${violations.length} تعدٍ مسجّل</span>` : ""}
    </div>

    <div class="subtabs" id="tenant-subtabs">
      <button class="subtab active" data-sub="areas">المساحات</button>
      <button class="subtab" data-sub="violations">التعديات</button>
      <button class="subtab" data-sub="documents">الوثائق</button>
      <button class="subtab" data-sub="financial">مالي</button>
    </div>
    <div id="tenant-subcontent" class="tenant-subcontent"></div>

    <div class="tenant-actions">
      <button id="act-print">🖨️ طباعة</button>
      <button id="act-report">📄 تقرير</button>
      <button id="act-export">⬇️ تصدير CSV</button>
      <button id="act-whatsapp">📱 واتساب</button>
    </div>
  `;

  const subContent = overlayEl.querySelector("#tenant-subcontent");
  const renderSub = (name) => {
    if (name === "areas") {
      subContent.innerHTML = `
        <div class="row-strong">إجمالي المساحات: ${totalFeddan.toFixed(2)} فدان</div>
        ${
          areas.length
            ? areas
                .map(
                  (a) => `<div class="list-row">
              <b>${escapeHtml(a.basin ?? "—")}</b>
              <span>${a.feddan ?? 0}ف : ${a.qirat ?? 0}ق : ${a.share ?? 0}س</span>
            </div>`
                )
                .join("")
            : emptyHTML("لا توجد مساحات مسجّلة")
        }`;
    } else if (name === "violations") {
      subContent.innerHTML = violations.length
        ? violations
            .map(
              (v) => `<div class="list-row">
            <b>${escapeHtml(v.violation_type ?? "تعدٍ")}</b>
            <span>${escapeHtml(v.violator_name ?? "—")} • ${v.area_sqm ?? 0} م²</span>
            <small>${escapeHtml(v.action_taken ?? "بلا إجراء بعد")} — ${v.registration_date ?? ""}</small>
          </div>`
            )
            .join("")
        : emptyHTML("لا توجد تعديات مسجّلة");
    } else if (name === "documents") {
      subContent.innerHTML = documents.length
        ? documents
            .map(
              (d) => `<div class="list-row">
            <b>${escapeHtml(d.document_type ?? "وثيقة")} #${escapeHtml(d.document_number ?? "")}</b>
            <span>${escapeHtml(d.authority ?? "—")} — ${d.document_date ?? ""}</span>
            ${d.document_url ? `<a href="${d.document_url}" target="_blank" rel="noopener">فتح الملف ↗</a>` : ""}
          </div>`
            )
            .join("")
        : emptyHTML("لا توجد وثائق مسجّلة");
    } else if (name === "financial") {
      subContent.innerHTML = remaining.length
        ? remaining
            .map((r) => {
              const isArrear = arrearsByRent.has(r.rent_id);
              const paidFull = Number(r.remaining_rent) <= 0;
              const cls = paidFull ? "chip-green" : isArrear ? "chip-red" : "chip-yellow";
              const label = paidFull ? "مسدد بالكامل" : isArrear ? "متأخر" : "مسدد جزئياً";
              return `<div class="list-row">
                <b>سنة ${r.rent_year}</b>
                <span>القيمة: ${formatMoney(r.rent_value)} — المسدد: ${formatMoney(r.total_paid)}</span>
                <span>المتبقي: ${formatMoney(r.remaining_rent)}</span>
                <span class="${cls}">${label}${r.due_date ? " — استحقاق " + r.due_date : ""}</span>
              </div>`;
            })
            .join("")
        : emptyHTML("لا توجد سجلات إيجار");
    }
  };
  renderSub("areas");

  overlayEl.querySelectorAll(".subtab").forEach((btn) => {
    btn.addEventListener("click", () => {
      overlayEl.querySelectorAll(".subtab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      renderSub(btn.dataset.sub);
    });
  });

  overlayEl.querySelector("#close-tenant").addEventListener("click", closeTenantProfile);
  overlayEl.querySelector("#act-print").addEventListener("click", () => window.print());
  overlayEl.querySelector("#act-report").addEventListener("click", () => openReportModal({ scope: "tenant", tenantId, tenantName: main.name }));
  overlayEl.querySelector("#act-export").addEventListener("click", () => exportCsv(main, areas, violations, documents, remaining));
  overlayEl.querySelector("#act-whatsapp").addEventListener("click", () => shareSummary(main, remaining, arrearsByRent, main.phone));
}

export function closeTenantProfile() {
  if (overlayEl) {
    overlayEl.remove();
    overlayEl = null;
  }
}

function exportCsv(main, areas, violations, documents, remaining) {
  const lines = [["القسم", "الحقل1", "الحقل2", "الحقل3", "الحقل4"]];
  lines.push(["بيانات أساسية", main.name, main.district ?? "", main.gazette ?? "", main.occupant ?? ""]);
  areas.forEach((a) => lines.push(["مساحة", a.basin ?? "", a.feddan ?? 0, a.qirat ?? 0, a.share ?? 0]));
  violations.forEach((v) => lines.push(["تعدٍ", v.violation_type ?? "", v.violator_name ?? "", v.area_sqm ?? 0, v.registration_date ?? ""]));
  documents.forEach((d) => lines.push(["وثيقة", d.document_type ?? "", d.document_number ?? "", d.authority ?? "", d.document_date ?? ""]));
  remaining.forEach((r) => lines.push(["إيجار", r.rent_year, r.rent_value, r.total_paid, r.remaining_rent]));

  const csv = "\uFEFF" + lines.map((row) => row.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${main.name}-تقرير.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

