-- Study tools (2026-12-24): a student's own changes to their notes, things
-- made from a lecture (quiz questions, cards, answers, shorter notes), their
-- timetable and their deadlines. docs/designs/feature-sprint-plan.md.
--
-- PRIVACY. All owner-only, like the lecture they come from, and all gone when
-- the account goes. Removing a lecture removes what was made from it; a
-- deadline stays, because the essay is still due.

-- The student's version of the notes, kept apart from sessions.summary so the
-- original can always be brought back. doc: { v: 1, sections: [{ heading,
-- points: [text] }] }, the same shape as the notes themselves.
CREATE TABLE IF NOT EXISTS public.note_edits (
  session_id  uuid PRIMARY KEY REFERENCES public.sessions(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  doc         jsonb NOT NULL CHECK (octet_length(doc::text) <= 400000),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS note_edits_user_idx ON public.note_edits(user_id);

-- Anything made from a lecture once and kept. ref says which one of its kind
-- (a language, a point, a module). stats holds how the student did.
CREATE TABLE IF NOT EXISTS public.study_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id  uuid REFERENCES public.sessions(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('question', 'card', 'answer', 'length', 'translation', 'simpler', 'exam_sheet')),
  ref         text NOT NULL DEFAULT '' CHECK (char_length(ref) <= 400),
  body        jsonb NOT NULL CHECK (octet_length(body::text) <= 200000),
  stats       jsonb NOT NULL DEFAULT '{}' CHECK (octet_length(stats::text) <= 4000),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS study_items_user_idx ON public.study_items(user_id, kind, created_at DESC);
CREATE INDEX IF NOT EXISTS study_items_session_idx ON public.study_items(session_id, kind);
-- One copy of each made-once thing. Questions, cards and answers repeat.
CREATE UNIQUE INDEX IF NOT EXISTS study_items_once_idx ON public.study_items(user_id, kind, COALESCE(session_id, '00000000-0000-0000-0000-000000000000'::uuid), ref)
  WHERE kind IN ('length', 'translation', 'simpler', 'exam_sheet');

-- Classes, from the university calendar file or added by hand. uid is the
-- calendar's own id, so importing the same file twice changes rather than
-- doubles.
CREATE TABLE IF NOT EXISTS public.timetable_entries (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  uid         text NOT NULL DEFAULT gen_random_uuid()::text CHECK (char_length(uid) BETWEEN 1 AND 400),
  title       text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  module      text CHECK (char_length(module) <= 120),
  location    text CHECK (char_length(location) <= 200),
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, uid, starts_at)
);
CREATE INDEX IF NOT EXISTS timetable_user_idx ON public.timetable_entries(user_id, starts_at);

-- quote is the lecturer's own sentence. key stops the same sentence being
-- offered twice, including after the student has said no to it ('hidden').
CREATE TABLE IF NOT EXISTS public.deadlines (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id  uuid REFERENCES public.sessions(id) ON DELETE SET NULL,
  key         text NOT NULL DEFAULT gen_random_uuid()::text CHECK (char_length(key) BETWEEN 1 AND 400),
  title       text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  quote       text CHECK (char_length(quote) <= 400),
  module      text CHECK (char_length(module) <= 120),
  due_on      date,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'hidden')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, key)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['note_edits', 'study_items', 'timetable_entries', 'deadlines'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Owner only" ON public.%I', t);
    EXECUTE format('CREATE POLICY "Owner only" ON public.%I FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id)', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
  END LOOP;
  -- A lecture's belongings must hang off the student's own lecture.
  FOREACH t IN ARRAY ARRAY['note_edits', 'study_items', 'deadlines'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Own lecture only" ON public.%I', t);
    EXECUTE format('CREATE POLICY "Own lecture only" ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (session_id IS NULL OR EXISTS (SELECT 1 FROM public.sessions s WHERE s.id = session_id AND s.user_id = (SELECT auth.uid())))', t);
  END LOOP;
END $$;
