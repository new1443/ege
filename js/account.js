import { supabase, logAction } from "./supabaseClient.js";
import { getCurrentProfile, signOut } from "./auth.js";
import { escapeHtml } from "./search.js";
import { applyTheme, applyFontScale } from "./theme.js";
import { loadingHTML, emptyHTML } from "./utils/uiState.js";
import { getPushSubscriptionStatus, enablePushNotifications, disablePushNotifications } from "./notifications.js";

export async function renderAccountTab(container) {
  const profile = await getCurrentProfile(true);
  const roleLabels = { admin: "مسؤول", editor: "محرر بيانات", viewer: "مشاهد فقط" };

  container.innerHTML = `
    <h2>👤 حسابي</h2>
    <div class="calc-card">
      <h3>البيانات الشخصية</h3>
      <label>الاسم الكامل
        <input id="acc-fullname" value="${escapeHtml(profile?.full_name ?? "")}" />
      </label>
      <label>البريد الإلكتروني<input value="${escapeHtml(profile?.email ?? "")}" disabled /></label>
      <label>الدور الوظيفي<input value="${roleLabels[profile?.role] ?? "—"}" disabled /></label>
      <button id="acc-save-name" class="mini-btn">حفظ الاسم</button>
    </div>

    <div class="calc-card">
      <h3>كلمة المرور</h3>
      <input id="acc-new-password" type="password" placeholder="كلمة مرور جديدة (٦ أحرف على الأقل)" />
      <button id="acc-change-password" class="mini-btn">تغيير كلمة المرور</button>
      <div id="acc-pw-msg" class="muted"></div>
    </div>

    <div class="calc-card">
      <h3>الإعدادات</h3>
      <label class="switch-row"><span>تذكير الاستحقاقات</span>
        <input type="checkbox" id="acc-notify-due" ${profile?.notify_due ? "checked" : ""} /></label>
      <label class="switch-row"><span>تذكير المذكرة</span>
        <input type="checkbox" id="acc-notify-notes" ${profile?.notify_notes ? "checked" : ""} /></label>
      <label class="switch-row"><span>الوضع الداكن</span>
        <input type="checkbox" id="acc-theme-dark" ${profile?.theme === "dark" ? "checked" : ""} /></label>
      <label>حجم الخط
        <input type="range" id="acc-font-scale" min="0.85" max="1.3" step="0.05" value="${profile?.font_scale ?? 1}" />
      </label>
      <button id="acc-save-settings" class="mini-btn">حفظ الإعدادات</button>
    </div>

    <div class="calc-card">
      <h3>🔔 إشعارات المتصفح</h3>
      <p class="muted">
        فعّل إشعارات الدفع (Push) لتصلك تنبيهات فورية على هذا الجهاز قبل موعد
        استحقاق أي إيجار بـ 7 أيام (متاح لـ المسؤول والمحرر، ويعتمد أيضاً على
        تفعيل "تذكير الاستحقاقات" أعلاه).
      </p>
      <div id="acc-push-status" class="muted">${loadingHTML("جارٍ التحقق من الحالة...")}</div>
      <button id="acc-push-toggle" class="mini-btn" style="display:none;"></button>
    </div>

    <div class="calc-card">
      <h3>سجل نشاطي الأخير</h3>
      <div id="acc-activity" class="notes-list">${loadingHTML()}</div>
    </div>

    <button id="acc-signout" class="danger-btn">تسجيل الخروج</button>
  `;

  container.querySelector("#acc-save-name").addEventListener("click", async () => {
    const full_name = container.querySelector("#acc-fullname").value.trim();
    const { data: { user } } = await supabase.auth.getUser();
    await supabase.from("profiles").update({ full_name }).eq("id", user.id);
    await logAction("INFO", "UPDATE", "تحديث الاسم الشخصي", "profiles");
    alert("تم الحفظ");
  });

  container.querySelector("#acc-change-password").addEventListener("click", async () => {
    const pw = container.querySelector("#acc-new-password").value;
    const msg = container.querySelector("#acc-pw-msg");
    if (pw.length < 6) {
      msg.textContent = "كلمة المرور قصيرة جداً (٦ أحرف على الأقل)";
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: pw });
    msg.textContent = error ? "خطأ: " + error.message : "تم تغيير كلمة المرور بنجاح";
    if (!error) {
      await logAction("INFO", "UPDATE", "تغيير كلمة المرور", "auth");
      container.querySelector("#acc-new-password").value = "";
    }
  });

  container.querySelector("#acc-save-settings").addEventListener("click", async () => {
    const notify_due = container.querySelector("#acc-notify-due").checked;
    const notify_notes = container.querySelector("#acc-notify-notes").checked;
    const theme = container.querySelector("#acc-theme-dark").checked ? "dark" : "light";
    const font_scale = Number(container.querySelector("#acc-font-scale").value);
    const { data: { user } } = await supabase.auth.getUser();
    await supabase.from("profiles").update({ notify_due, notify_notes, theme, font_scale }).eq("id", user.id);
    applyTheme(theme);
    applyFontScale(font_scale);
    alert("تم حفظ الإعدادات");
  });

  container.querySelector("#acc-signout").addEventListener("click", async () => {
    await signOut();
    location.reload();
  });

  loadActivity(container);
  loadPushStatus(container);
}

async function loadPushStatus(container) {
  const statusBox = container.querySelector("#acc-push-status");
  let toggleBtn = container.querySelector("#acc-push-toggle");

  const status = await getPushSubscriptionStatus();
  const STATUS_LABELS = {
    unsupported: "متصفحك أو جهازك لا يدعم إشعارات الدفع (Push) حالياً.",
    denied: "تم حظر إذن الإشعارات من إعدادات المتصفح. فعّله يدوياً من إعدادات الموقع للمتابعة.",
    "not-subscribed": "الإشعارات غير مفعّلة على هذا الجهاز حالياً.",
    subscribed: "الإشعارات مفعّلة على هذا الجهاز ✅",
  };
  statusBox.textContent = STATUS_LABELS[status] ?? "";

  if (status === "unsupported" || status === "denied") {
    toggleBtn.style.display = "none";
    return;
  }

  // استنساخ الزر يُزيل أي مستمع نقر مضاف في استدعاء سابق (يمنع تراكم
  // المستمعين وتكرار التنفيذ عند تبديل الحالة عدة مرات متتالية)
  const freshBtn = toggleBtn.cloneNode(true);
  toggleBtn.replaceWith(freshBtn);
  toggleBtn = freshBtn;

  toggleBtn.style.display = "inline-block";
  toggleBtn.textContent = status === "subscribed" ? "إيقاف الإشعارات" : "🔔 تفعيل الإشعارات";

  toggleBtn.addEventListener("click", async () => {
    toggleBtn.disabled = true;
    if (status === "subscribed") {
      await disablePushNotifications();
    } else {
      await enablePushNotifications();
    }
    toggleBtn.disabled = false;
    loadPushStatus(container);
  });
}

async function loadActivity(container) {
  const box = container.querySelector("#acc-activity");
  const { data: { user } } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from("system_logs")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error || !data?.length) {
    box.innerHTML = emptyHTML("لا يوجد نشاط مسجّل بعد");
    return;
  }
  box.innerHTML = data
    .map(
      (l) => `<div class="list-row">
      <b>${escapeHtml(l.operation ?? "")}</b>
      <span>${escapeHtml(l.details ?? "")}</span>
      <small>${new Date(l.created_at).toLocaleString("ar-EG")}</small>
    </div>`
    )
    .join("");
}
