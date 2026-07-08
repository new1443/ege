// ============================================================
// إشعارات Push للاستحقاقات (Web Push API)
// ============================================================
// يتولى هذا الملف الجانب الأمامي فقط: طلب إذن الإشعارات من المتصفح،
// إنشاء اشتراك Push عبر Service Worker المسجَّل مسبقاً في app.js،
// وتخزينه في جدول push_subscriptions ليصل إليه Edge Function
// "send-notifications" لاحقاً عند اقتراب موعد استحقاق أي إيجار.
// ============================================================
import { supabase, logAction } from "./supabaseClient.js";
import { VAPID_PUBLIC_KEY } from "./config.js";
import { handleError, showToast } from "./errorHandler.js";

/** يُستخدم لعرض الحالة الحالية للاشتراك في واجهة تبويب "حسابي" */
export async function getPushSubscriptionStatus() {
  if (!isPushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const registration = await navigator.serviceWorker.ready.catch(() => null);
  if (!registration) return "unsupported";
  const existing = await registration.pushManager.getSubscription().catch(() => null);
  return existing ? "subscribed" : "not-subscribed";
}

export function isPushSupported() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/**
 * يطلب إذن الإشعارات (إن لم يُمنح بعد)، وينشئ اشتراك Push جديد،
 * ويخزّنه في push_subscriptions. يُرجع true عند النجاح.
 */
export async function enablePushNotifications() {
  if (!isPushSupported()) {
    showToast("متصفحك لا يدعم إشعارات الدفع (Push)", "warning");
    return false;
  }
  if (!VAPID_PUBLIC_KEY || VAPID_PUBLIC_KEY.includes("YOUR-VAPID-PUBLIC-KEY")) {
    showToast("لم يتم إعداد مفتاح VAPID بعد — راجع js/config.js وREADME.md", "warning");
    return false;
  }

  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      showToast("تم رفض إذن الإشعارات من المتصفح", "warning");
      return false;
    }

    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      });
    }

    const json = subscription.toJSON();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) throw new Error("لا توجد جلسة مستخدم نشطة");

    const { error } = await supabase.from("push_subscriptions").upsert(
      {
        user_id: user.id,
        endpoint: json.endpoint,
        p256dh: json.keys?.p256dh,
        auth: json.keys?.auth,
        user_agent: navigator.userAgent,
      },
      { onConflict: "endpoint" }
    );
    if (error) throw error;

    await logAction("INFO", "INSERT", "تفعيل إشعارات Push", "push_subscriptions");
    showToast("تم تفعيل إشعارات الاستحقاقات بنجاح 🔔", "success");
    return true;
  } catch (err) {
    handleError(err, "تفعيل إشعارات Push");
    return false;
  }
}

/** يلغي الاشتراك الحالي في هذا المتصفح ويحذفه من قاعدة البيانات */
export async function disablePushNotifications() {
  if (!isPushSupported()) return false;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      const endpoint = subscription.endpoint;
      await subscription.unsubscribe();
      await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
    }
    await logAction("INFO", "DELETE", "إيقاف إشعارات Push", "push_subscriptions");
    showToast("تم إيقاف إشعارات الاستحقاقات", "info");
    return true;
  } catch (err) {
    handleError(err, "إيقاف إشعارات Push");
    return false;
  }
}

/** يحوّل مفتاح VAPID العام من Base64 URL-safe إلى Uint8Array (تنسيق مطلوب من PushManager) */
function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
