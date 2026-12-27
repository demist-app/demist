-- Pro offers (owner decision 2026-12-26). Two of them, each once per person:
--   bonus_month  5 or more real lectures, never paid: a yearly plan comes with
--                an extra month free
--   month_10     opened checkout and did not pay: 10% off the first month
--
-- WHO GETS ONE IS DECIDED HERE, never by the page. An offer lasts 7 days from
-- the moment it is first given, and stripe-checkout applies it only while this
-- table says it is on. One at a time, and at least 30 days apart. Nobody gets
-- one in their first 7 days: the first-week offer runs then.
--
-- ACCESS. A client can only ask for its own offer, through my_pro_offer().

CREATE TABLE IF NOT EXISTS public.checkout_starts (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pro_offers (
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('bonus_month', 'month_10')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  redeemed_at timestamptz,
  emailed_at  timestamptz,
  PRIMARY KEY (user_id, kind)
);

ALTER TABLE public.checkout_starts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pro_offers      ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.checkout_starts, public.pro_offers FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.checkout_starts, public.pro_offers TO service_role;

CREATE OR REPLACE FUNCTION public.pro_offer_for(p_user uuid)
RETURNS TABLE (kind text, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE k text;
BEGIN
  IF p_user IS NULL THEN RETURN; END IF;
  -- Two tabs at once must not give two offers.
  PERFORM pg_advisory_xact_lock(hashtextextended('pro_offer:' || p_user::text, 0));

  -- Anyone who has ever paid, has Pro from their university or a free month,
  -- or has no email (guests add one first), gets nothing.
  IF EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = p_user
             AND (s.stripe_subscription_id IS NOT NULL OR s.store_transaction_id IS NOT NULL
                  OR (s.plan = 'pro' AND (s.current_period_end IS NULL OR s.current_period_end > now())))) THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user AND u.email IS NOT NULL
                 AND u.created_at < now() - interval '7 days') THEN RETURN; END IF;

  RETURN QUERY SELECT o.kind, o.expires_at FROM pro_offers o
    WHERE o.user_id = p_user AND o.redeemed_at IS NULL AND o.expires_at > now()
    ORDER BY o.created_at DESC LIMIT 1;
  IF FOUND THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM pro_offers o WHERE o.user_id = p_user AND o.created_at > now() - interval '30 days') THEN RETURN; END IF;

  IF NOT EXISTS (SELECT 1 FROM pro_offers o WHERE o.user_id = p_user AND o.kind = 'bonus_month')
     AND (SELECT count(*) FROM sessions s WHERE s.user_id = p_user
          AND s.ended_at - s.started_at >= interval '5 minutes'
          AND coalesce(s.source, 'live') = 'live') >= 5 THEN
    k := 'bonus_month';
  ELSIF NOT EXISTS (SELECT 1 FROM pro_offers o WHERE o.user_id = p_user AND o.kind = 'month_10')
     AND EXISTS (SELECT 1 FROM checkout_starts c WHERE c.user_id = p_user AND c.started_at < now() - interval '30 minutes') THEN
    k := 'month_10';
  ELSE RETURN; END IF;

  RETURN QUERY INSERT INTO pro_offers (user_id, kind, expires_at)
    VALUES (p_user, k, now() + interval '7 days') RETURNING pro_offers.kind, pro_offers.expires_at;
END $$;

CREATE OR REPLACE FUNCTION public.my_pro_offer()
RETURNS TABLE (kind text, expires_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM public.pro_offer_for(auth.uid());
$$;

REVOKE ALL ON FUNCTION public.pro_offer_for(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pro_offer_for(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.my_pro_offer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_pro_offer() TO authenticated;

-- People who opened checkout before this existed: stripe-checkout has always
-- saved the Stripe customer the moment the card form opens.
INSERT INTO public.checkout_starts (user_id, started_at)
SELECT s.user_id, s.updated_at FROM public.subscriptions s
JOIN auth.users u ON u.id = s.user_id
WHERE s.stripe_customer_id IS NOT NULL AND s.stripe_subscription_id IS NULL
  AND u.email IS DISTINCT FROM 'store-demo@demist.app'
ON CONFLICT DO NOTHING;
