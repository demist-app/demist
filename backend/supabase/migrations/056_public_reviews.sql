-- Anyone can send in a review at /review. It waits until the owner approves it
-- at /admin/reviews. As in 055, only the server touches the table.

ALTER TABLE public.testimonials
  -- Sent in and not looked at yet.
  ADD COLUMN IF NOT EXISTS pending     boolean NOT NULL DEFAULT false,
  -- Written by the person themselves at /review, not typed up by the owner.
  ADD COLUMN IF NOT EXISTS sent_in     boolean NOT NULL DEFAULT false,
  -- They were signed in to Demist when they sent it: a sign it is genuine.
  -- Not which account, which nothing here needs to know.
  ADD COLUMN IF NOT EXISTS has_account boolean NOT NULL DEFAULT false;

-- Whatever the code does, a review nobody has approved cannot be on the site.
ALTER TABLE public.testimonials DROP CONSTRAINT IF EXISTS testimonials_pending_hidden;
ALTER TABLE public.testimonials ADD CONSTRAINT testimonials_pending_hidden CHECK (NOT (pending AND shown));
