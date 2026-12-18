-- Shared lecture notes (2026-12-18): demist.app/n/<id>.
--
-- WHY. Sign-ups come almost only from ChatGPT answers, and the invite link
-- (045) has never been used: nobody shares an ad. Students do share notes,
-- in their course group chat. A student can now share one lecture's notes as
-- a link; the page shows the notes, and a classmate who signs up from it is a
-- referral (045), so both get a month of Pro.
--
-- WHAT IS STORED. A copy of the notes exactly as the owner saw them when they
-- pressed Share (headings, points, the lecturer's dates and reminders), made
-- on the server from the owner's own session (web/app/api/notes/share). Never
-- the transcript. Deleting the share, the session or the account removes it.
-- Anyone with the link can read it, so the id is long and random, and the page
-- is not indexed.

CREATE TABLE IF NOT EXISTS public.shared_notes (
  id         text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9_-]{16,40}$'),
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id uuid NOT NULL UNIQUE REFERENCES public.sessions(id) ON DELETE CASCADE,
  title      text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  sections   jsonb NOT NULL,
  reminders  jsonb NOT NULL DEFAULT '[]'::jsonb,
  ref_code   text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shared_notes_user_idx ON public.shared_notes(user_id);

ALTER TABLE public.shared_notes ENABLE ROW LEVEL SECURITY;
-- Owners can see and stop their own shares. Creating one goes through the
-- server route, so the stored notes are always the owner's real notes.
DROP POLICY IF EXISTS shared_notes_own_select ON public.shared_notes;
CREATE POLICY shared_notes_own_select ON public.shared_notes FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS shared_notes_own_delete ON public.shared_notes;
CREATE POLICY shared_notes_own_delete ON public.shared_notes FOR DELETE TO authenticated USING (user_id = auth.uid());
-- Default privileges in this project hand anon and authenticated TRUNCATE and
-- more on every new table; only what is listed here is meant.
REVOKE ALL ON public.shared_notes FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.shared_notes FROM authenticated;
GRANT SELECT, DELETE ON public.shared_notes TO authenticated;
-- service_role has no table grants by default in this schema (027/028).
GRANT SELECT, INSERT, UPDATE, DELETE ON public.shared_notes TO service_role;
