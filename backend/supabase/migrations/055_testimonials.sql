-- Reviews shown on the website, written up by the owner at /admin/reviews.
-- They were a hardcoded list in web/lib/testimonials.ts until 2026-12-27.
--
-- ACCESS. Only the server touches these tables. The public pages are rendered
-- on the server with the shown rows; the admin page checks site_admins first.
-- profiles.is_internal is not that check: it includes family and the demo
-- account whose password app store reviewers have.

CREATE TABLE IF NOT EXISTS public.site_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.testimonials (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote      text NOT NULL CHECK (char_length(btrim(quote)) BETWEEN 1 AND 1000),
  name       text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  detail     text CHECK (char_length(detail) <= 120),
  shown      boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.site_admins  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.testimonials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.site_admins, public.testimonials FROM anon, authenticated;
GRANT SELECT ON public.site_admins TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.testimonials TO service_role;

-- The owner's account.
INSERT INTO public.site_admins (user_id)
SELECT id FROM auth.users WHERE id = 'd53bf4c0-5ab7-4ca2-ac42-319889295dcf'
ON CONFLICT DO NOTHING;

-- The two already on the site. Both checked and agreed this wording, their
-- first name and their subject, as told by the owner on 27 December 2026.
INSERT INTO public.testimonials (quote, name, detail, shown, created_at)
SELECT * FROM (VALUES
  ('When I started medicine two years ago I kept getting lost in lectures and seminars. With Demist I can follow much more easily, because I don’t have to stop and search for a term and lose my train of thought. It’s also excellent for revision and recaps afterwards.', 'Eashan', 'medical student', true, now()),
  ('I had no technical background, and Demist explained every new concept as it came up, so I could follow each part of the session. I also like that the Windows app transcribes on my own computer.', 'Taran', 'computer science student', true, now() - interval '1 minute')
) v WHERE NOT EXISTS (SELECT 1 FROM public.testimonials);
