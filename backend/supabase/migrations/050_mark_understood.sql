-- "I've got this now" on a moment marked "I'm lost" (2026-12-24, the list at
-- /study/again). The mark stays, because the lecture page still shows where it
-- was; this only takes it off the list of things to look at again.
--
-- Until this is applied the list shows moments without that button.
ALTER TABLE public.session_marks ADD COLUMN IF NOT EXISTS understood_at timestamptz;

DROP POLICY IF EXISTS "Users update their own marks" ON public.session_marks;
CREATE POLICY "Users update their own marks" ON public.session_marks
  FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

-- This column only: where a mark is cannot be changed. Revoked first because
-- default privileges here can hand out UPDATE on the whole table.
REVOKE UPDATE ON public.session_marks FROM anon, authenticated;
GRANT UPDATE (understood_at) ON public.session_marks TO authenticated;
