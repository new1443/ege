// ============================================================
// قسم النسخ الاحتياطية: سجل النسخ (تلقائية عبر Edge Function
// مجدولة + يدوية موثّقة) وتصدير CSV فوري لأهم الجداول، بالإضافة
// لاستعادة أي نسخة تلقائية (تحتوي مساراً في Storage) بضغطة زر.
// ============================================================
import { supabase, logAction, escapeHtml, handleError, showToast } from "./shared.js";
import { loadingHTML, emptyHTML, errorHTML } from "../utils/uiState.js";
import { SUPABASE_URL } from "../config.js";
import { isAdmin } from "../auth.js";

const RESTORE_FUNCTION_URL = `${SUPABASE_URL}/functions/v1/restore-backup`;

export async function renderBackupsSection(box) {
  box.innerHTML = `
    <div class="calc-card">
      <h3>تسجيل نسخة احتياطية</h3>
      <p class="muted">
        النسخ الاحتياطية التلقائية تعمل أسبوعياً عبر Edge Function مجدولة (راجع
        <code>supabase/functions/backup</code>)، وتظهر هنا تلقائياً بعد كل تشغيل،
        ويمكن استعادة أي منها مباشرة بزر "استعادة" أدناه (المسؤول فقط).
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
    loadBackupsTable(box);
  });

  loadBackupsTable(box);
}

async function loadBackupsTable(box) {
  const table = box.querySelector("#backups-table");
  table.innerHTML = loadingHTML();
  const { data, error } = await supabase
    .from("backups")
    .select("id, backup_date, backup_time, backup_type, notes, download_url, file_path")
    .order("backup_date", { ascending: false })
    .order("backup_time", { ascending: false })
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

  const profile = await getCurrentProfileSafe();
  const canRestore = isAdmin(profile);

  table.innerHTML = data
    .map(
      (b) => `<div class="list-row" data-id="${b.id}" data-path="${escapeHtml(b.file_path ?? "")}">
      <b>${escapeHtml(b.backup_type ?? "نسخة")}</b>
      <span>${b.backup_date ?? ""} ${b.backup_time ?? ""}</span>
      ${b.notes ? `<span>${escapeHtml(b.notes)}</span>` : ""}
      <div class="row-actions">
        ${b.download_url ? `<a href="${b.download_url}" target="_blank" rel="noopener" class="mini-btn">تحميل ↗</a>` : ""}
        ${canRestore && b.file_path ? `<button class="mini-btn danger-mini restore-btn">↩️ استعادة</button>` : ""}
      </div>
    </div>`
    )
    .join("");

  table.querySelectorAll(".restore-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      const row = e.target.closest(".list-row");
      openRestoreConfirmModal(row.dataset.path, () => loadBackupsTable(box));
    });
  });
}

async function getCurrentProfileSafe() {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const { data } = await supabase.from("profiles").select("role").eq("id", user.id).single();
    return data ?? null;
  } catch (_) {
    return null;
  }
}

/**
 * نافذة تأكيد قبل استعادة نسخة احتياطية (عملية خطيرة تستبدل بيانات حالية).
 * @param {string} path - عمود file_path في جدول backups
 * @param {() => void} onDone - يُستدعى بعد نجاح/فشل الاستعادة لتحديث الجدول
 */
function openRestoreConfirmModal(path, onDone) {
  const overlay = document.createElement("div");
  overlay.className = "tenant-overlay";
  overlay.innerHTML = `
    <div class="tenant-sheet" style="max-width:420px;">
      <button class="close-btn" id="restore-close">✕</button>
      <h2>⚠️ تأكيد استعادة النسخة الاحتياطية</h2>
      <p>
        هذه العملية ستستبدل البيانات الحالية في قاعدة البيانات ببيانات هذه النسخة
        (سيتم تحديث السجلات المطابقة وإدراج أي سجلات مفقودة). لا يمكن التراجع عن
        هذا الإجراء تلقائياً. هل أنت متأكد من المتابعة؟
      </p>
      <div class="report-modal-actions">
        <button id="restore-cancel" class="mini-btn">إلغاء</button>
        <button id="restore-confirm" class="mini-btn danger-mini">نعم، استعادة الآن</button>
      </div>
      <div id="restore-result" class="report-result"></div>
    </div>
  `;
  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  overlay.querySelector("#restore-close").addEventListener("click", close);
  overlay.querySelector("#restore-cancel").addEventListener("click", close);

  overlay.querySelector("#restore-confirm").addEventListener("click", async () => {
    const confirmBtn = overlay.querySelector("#restore-confirm");
    const resultBox = overlay.querySelector("#restore-result");
    confirmBtn.disabled = true;
    confirmBtn.textContent = "جارٍ الاستعادة...";
    resultBox.innerHTML = "";

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("no_session");

      const res = await fetch(RESTORE_FUNCTION_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ path }),
      });
      const json = await res.json();

      if (!res.ok || !json.success) {
        if (json.partial) {
          showToast(`تمت استعادة جزئية: ${json.total_restored ?? 0} سجل، مع بعض الأخطاء`, "warning");
        } else {
          throw new Error(json.error || `HTTP ${res.status}`);
        }
      } else {
        showToast(`تمت الاستعادة بنجاح (${json.total_restored ?? 0} سجل)`, "success");
      }

      await logAction("WARNING", "RESTORE", `استعادة نسخة احتياطية: ${path}`, "backups");
      resultBox.innerHTML = `<p class="muted">${escapeHtml(JSON.stringify(json.summary ?? {}, null, 2))}</p>`;
      onDone();
      setTimeout(close, 1800);
    } catch (err) {
      handleError(err, "استعادة النسخة الاحتياطية");
      confirmBtn.disabled = false;
      confirmBtn.textContent = "نعم، استعادة الآن";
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
