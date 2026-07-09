// ============================================================
// قسم النسخ الاحتياطية: سجل النسخ (تلقائية عبر Edge Function
// مجدولة + يدوية موثّقة) وتصدير CSV فوري لأهم الجداول، بالإضافة
// إلى استعادة (Restore) فعلية للنسخ التلقائية (JSON) عبر Edge
// Function "restore-backup" — كانت هذه الميزة غائبة تماماً رغم وجود
// تصدير أسبوعي (تقرير التدقيق، قسم 2 د): "نسخة بلا استعادة مُختبرة
// هي وهم أمان فقط".
// ============================================================
import { supabase, logAction, escapeHtml, handleError, showToast } from "./shared.js";
import { loadingHTML, emptyHTML, errorHTML } from "../utils/uiState.js";
import { isAdmin, getCurrentProfile } from "../auth.js";

export async function renderBackupsSection(box) {
  const profile = await getCurrentProfile();
  const canRestore = isAdmin(profile);

  box.innerHTML = `
    <div class="calc-card">
      <h3>تسجيل نسخة احتياطية</h3>
      <p class="muted">
        النسخ الاحتياطية التلقائية تعمل أسبوعياً عبر Edge Function مجدولة (راجع
        <code>supabase/functions/backup</code>)، وتظهر هنا تلقائياً بعد كل تشغيل، ويمكن
        ${canRestore ? "استعادتها مباشرة من هنا." : "استعادتها من قِبل مدير النظام فقط."}
        يمكنك أيضاً تصدير نسخة يدوية فورية بالأسفل، أو تسجيل نسخة وثّقتها بنفسك.
      </p>
      <div class="form-grid">
        <select id="b-type">
          <option value="كامل">نسخة كاملة</option>
          <option value="جزئي">نسخة جزئية</option>
        </select>
        <input id="b-url" placeholder="رابط التحميل (اختياري)" />
        <input id="b-notes" placeholder="ملاحظات" />
      </div>
      <button id="b-export-btn" class="mini-btn">⬇️ تصدير CSV الآن</button>
      <button id="b-add-btn" class="mini-btn">تسجيل كنسخة موثّقة</button>
    </div>
    <div id="backups-table" class="admin-table"></div>
  `;

  box.querySelector("#b-export-btn").addEventListener("click", () => exportFullBackupCsv());

  box.querySelector("#b-add-btn").addEventListener("click", async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const payload = {
      backup_type: box.querySelector("#b-type").value,
      download_url: box.querySelector("#b-url").value || null,
      notes: box.querySelector("#b-notes").value || null,
      user_id: user?.id ?? null,
    };
    const { error } = await supabase.from("backups").insert(payload);
    if (error) return handleError(error, "تسجيل نسخة احتياطية");
    await logAction("INFO", "INSERT", "تسجيل نسخة احتياطية", "backups");
    showToast("تم تسجيل النسخة", "success");
    box.querySelector("#b-url").value = "";
    box.querySelector("#b-notes").value = "";
    loadBackupsTable(box, canRestore);
  });

  loadBackupsTable(box, canRestore);
}

async function loadBackupsTable(box, canRestore) {
  const table = box.querySelector("#backups-table");
  table.innerHTML = loadingHTML();
  const { data, error } = await supabase
    .from("backups")
    .select("id, backup_date, backup_time, backup_type, notes, download_url, file_path")
    .order("backup_date", { ascending: false })
    .limit(50);
  if (error) {
    handleError(error, "تحميل سجل النسخ الاحتياطية");
    table.innerHTML = errorHTML("تعذّر تحميل السجل");
    return;
  }
  if (!data.length) {
    table.innerHTML = emptyHTML("لا توجد نسخ موثّقة بعد");
    return;
  }
  table.innerHTML = data
    .map(
      (b) => `<div class="list-row" data-path="${b.file_path ?? ""}">
      <b>${escapeHtml(b.backup_type ?? "نسخة")}</b>
      <span>${b.backup_date ?? ""} ${b.backup_time ?? ""}</span>
      ${b.notes ? `<span>${escapeHtml(b.notes)}</span>` : ""}
      <div class="row-actions">
        ${b.download_url ? `<a href="${b.download_url}" target="_blank" rel="noopener" class="mini-btn">تحميل ↗</a>` : ""}
        ${canRestore && b.file_path ? `<button class="mini-btn restore-btn danger">♻️ استعادة</button>` : ""}
      </div>
    </div>`
    )
    .join("");

  if (!canRestore) return;
  table.querySelectorAll(".restore-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      const path = e.target.closest(".list-row").dataset.path;
      openRestoreConfirmModal(path, () => loadBackupsTable(box, canRestore));
    });
  });
}

/**
 * نافذة تأكيد قبل الاستعادة: تحذّر صراحة من استبدال البيانات، وتتيح
 * اختيار "دمج" (upsert فوق الموجود) أو "استبدال" (حذف ثم إدراج).
 */
function openRestoreConfirmModal(path, onDone) {
  const overlay = document.createElement("div");
  overlay.className = "tenant-overlay";
  overlay.innerHTML = `
    <div class="tenant-sheet restore-modal-sheet" dir="rtl">
      <h3>⚠️ تأكيد استعادة نسخة احتياطية</h3>
      <p class="muted">
        سيتم استرجاع بيانات المستأجرين والمساحات والمخالفات والمستندات والإيجارات
        والدفعات من هذه النسخة. <b>هذا الإجراء قد يستبدل بيانات حالية ولا يمكن التراجع
        عنه</b> إلا باستعادة نسخة أخرى لاحقاً.
      </p>
      <div class="restore-options">
        <label class="restore-option">
          <input type="radio" name="restore-mode" value="merge" checked />
          <div>
            <b>دمج (موصى به)</b>
            <div class="muted">تحديث السجلات المطابقة بمعرّفها (id) وإضافة الناقص، دون حذف أي شيء آخر.</div>
          </div>
        </label>
        <label class="restore-option">
          <input type="radio" name="restore-mode" value="replace" />
          <div>
            <b>استبدال كامل</b>
            <div class="muted">حذف كل البيانات الحالية في الجداول المستعادة أولاً، ثم إدراج بيانات النسخة فقط.</div>
          </div>
        </label>
      </div>
      <div class="modal-actions">
        <button id="restore-cancel-btn" class="mini-btn">إلغاء</button>
        <button id="restore-confirm-btn" class="mini-btn danger">تأكيد الاستعادة</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  overlay.querySelector("#restore-cancel-btn").addEventListener("click", close);

  overlay.querySelector("#restore-confirm-btn").addEventListener("click", async () => {
    const mode = overlay.querySelector('input[name="restore-mode"]:checked')?.value || "merge";
    const confirmBtn = overlay.querySelector("#restore-confirm-btn");
    confirmBtn.disabled = true;
    confirmBtn.textContent = "جارٍ الاستعادة...";
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const { data, error } = await supabase.functions.invoke("restore-backup", {
        body: { path, mode },
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      if (error) throw error;
      if (data?.success === false) throw new Error(data.error || "فشلت الاستعادة");

      await logAction("WARNING", "RESTORE", `استعادة نسخة (${mode === "replace" ? "استبدال" : "دمج"}) من ${path}`, "backups");
      showToast("تمت الاستعادة بنجاح ✅", "success");
      close();
      onDone?.();
    } catch (err) {
      handleError(err, "استعادة نسخة احتياطية");
      confirmBtn.disabled = false;
      confirmBtn.textContent = "تأكيد الاستعادة";
    }
  });
}

/** تصدير سريع لأهم الجداول كملف CSV واحد (نسخة يدوية فورية) */
async function exportFullBackupCsv() {
  const [tenants, areas, violations, documents, rents, payments] = await Promise.all([
    supabase.from("main_data").select("*"),
    supabase.from("areas").select("*"),
    supabase.from("violations").select("*"),
    supabase.from("documents").select("*"),
    supabase.from("rents").select("*"),
    supabase.from("payments").select("*"),
  ]);

  const failures = [tenants, areas, violations, documents, rents, payments].filter((r) => r.error);
  if (failures.length) {
    handleError(failures[0].error, "تصدير نسخة CSV");
    return;
  }

  const sections = [
    ["main_data", tenants.data || []],
    ["areas", areas.data || []],
    ["violations", violations.data || []],
    ["documents", documents.data || []],
    ["rents", rents.data || []],
    ["payments", payments.data || []],
  ];

  let csv = "\uFEFF";
  sections.forEach(([name, rows]) => {
    csv += `# ${name}\n`;
    if (rows.length) {
      const headers = Object.keys(rows[0]);
      csv += headers.join(",") + "\n";
      rows.forEach((row) => {
        csv += headers.map((h) => `"${String(row[h] ?? "").replaceAll('"', '""')}"`).join(",") + "\n";
      });
    }
    csv += "\n";
  });

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `نسخة-احتياطية-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("تم تصدير النسخة", "success");
}
