-- referral_pro_base (migration 045) still gave accounts created from
-- 2026-12-02 a 14 day trial. They have 7 (web/lib/entitlementRules.ts), so a
-- referral month was added on top of a week they never had.
-- CREATE OR REPLACE keeps the existing privileges.
CREATE OR REPLACE FUNCTION public.referral_pro_base(p_user uuid)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT greatest(
    now(),
    coalesce((SELECT s.current_period_end FROM subscriptions s WHERE s.user_id = p_user AND s.plan = 'pro'), now()),
    coalesce((SELECT u.created_at + CASE WHEN u.created_at >= '2026-12-02' THEN interval '7 days'
                                         WHEN u.created_at >= '2026-11-19' THEN interval '14 days'
                                         WHEN u.created_at >= '2026-09-23' THEN interval '30 days'
                                         ELSE interval '0 days' END
              FROM auth.users u WHERE u.id = p_user), now())
  )
$$;
