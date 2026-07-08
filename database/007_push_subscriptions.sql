-- ============================================================
-- 007 — جدول اشتراكات إشعارات Push (Web Push API)
-- ============================================================
-- كل صف يمثّل اشتراك متصفح واحد (جهاز/متصفح) لمستخدم معيّن. يمكن أن
-- يكون لنفس المستخدم أكثر من اشتراك (عدة أجهزة)، لذلك المفتاح الفريد
-- هو endpoint (وليس user_id)، ونسمح بعدة صفوف لنفس user_id.

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id ON push_subscriptions(user_id);

ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;

-- كل مستخدم يدير اشتراكاته الخاصة فقط (تسجيل/حذف عند تفعيل أو إلغاء الإشعارات
-- من جهازه)؛ القراءة الشاملة عبر كل المستخدمين تتم فقط من Edge Function
-- "send-notifications" باستخدام مفتاح service_role الذي يتجاوز RLS.
CREATE POLICY "push_subscriptions_owner_select" ON push_subscriptions FOR SELECT TO authenticated
  USING (user_id = auth.uid());
CREATE POLICY "push_subscriptions_owner_insert" ON push_subscriptions FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
CREATE POLICY "push_subscriptions_owner_delete" ON push_subscriptions FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- ------------------------------------------------------------
-- ملاحظة: عمودا notify_due وnotify_notes موجودان بالفعل في جدول profiles
-- (انظر database/002_enhancements.sql)، ويُستخدم notify_due هنا كمفتاح
-- تفضيل: لا تُرسَل إشعارات الاستحقاق إلا لمن هو admin أو editor AND
-- notify_due = true AND لديه اشتراك push مسجَّل (انظر send-notifications).
-- ------------------------------------------------------------

-- ------------------------------------------------------------
-- جدولة تشغيل send-notifications يومياً عبر Supabase Cron (اختياري،
-- يتطلب تفعيل إضافتي pg_cron وpg_net من Database → Extensions):
-- ------------------------------------------------------------
-- select cron.schedule(
--   'daily-due-notifications',
--   '0 7 * * *', -- كل يوم الساعة 7:00 صباحاً UTC
--   $$
--   select net.http_post(
--     url := 'https://<PROJECT-REF>.functions.supabase.co/send-notifications',
--     headers := jsonb_build_object('x-notify-secret', '<ضع-NOTIFY_SECRET-هنا>')
--   );
--   $$
-- );
