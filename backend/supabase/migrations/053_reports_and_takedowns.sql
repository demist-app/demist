-- Reports, take-downs and sharing blocks (2026-12-24).
-- What docs/launch-drafts/online-safety-assessments.md says must exist before
-- study groups open: one place for every report, a fast take-down that can be
-- undone on appeal, and a record of each decision.
--
-- HIDDEN, NOT DELETED. A take-down sets hidden_at, so nobody can read it and
-- an appeal can put it back. Nothing is copied into the report: illegal
-- content must not be duplicated, and a deleted account still takes its notes.
--
-- ACCESS. No client can reach the new tables. See web/lib/reports.ts.

ALTER TABLE public.group_reports RENAME TO content_reports;
ALTER TABLE public.content_reports
  ADD COLUMN IF NOT EXISTS share_id  text,      -- a shared notes link (047); not a key, so the report outlives it
  ADD COLUMN IF NOT EXISTS about     text,      -- the title at the time, for the record
  ADD COLUMN IF NOT EXISTS contact   text CHECK (length(contact) <= 200),   -- given by people with no account
  ADD COLUMN IF NOT EXISTS closed_at timestamptz;
CREATE INDEX IF NOT EXISTS content_reports_open_idx ON public.content_reports(created_at) WHERE closed_at IS NULL;

CREATE TABLE IF NOT EXISTS public.report_decisions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id  uuid NOT NULL REFERENCES public.content_reports(id) ON DELETE CASCADE,
  action     text NOT NULL,
  note       text CHECK (length(note) <= 2000),
  decided_by text NOT NULL CHECK (length(btrim(decided_by)) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS report_decisions_report_idx ON public.report_decisions(report_id, created_at);

-- Someone who may no longer share or use groups. The rest of Demist still works.
CREATE TABLE IF NOT EXISTS public.sharing_blocks (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  report_id  uuid REFERENCES public.content_reports(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sharing_blocks_report_idx ON public.sharing_blocks(report_id);

ALTER TABLE public.shared_notes   ADD COLUMN IF NOT EXISTS hidden_at timestamptz;
ALTER TABLE public.study_groups   ADD COLUMN IF NOT EXISTS hidden_at timestamptz;
ALTER TABLE public.group_lectures ADD COLUMN IF NOT EXISTS hidden_at timestamptz;

-- Deleting a taken-down link and sharing again would undo the take-down.
DROP POLICY IF EXISTS shared_notes_own_delete ON public.shared_notes;
CREATE POLICY shared_notes_own_delete ON public.shared_notes FOR DELETE TO authenticated USING (user_id = auth.uid() AND hidden_at IS NULL);

-- A group that was taken down cannot be joined.
CREATE OR REPLACE FUNCTION public.group_join(p_user uuid, p_code text, p_shown text)
RETURNS TABLE (status text, group_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE g uuid;
BEGIN
  -- Locked, so two people cannot both take the last place.
  SELECT s.id INTO g FROM study_groups s WHERE s.invite_code = p_code AND s.hidden_at IS NULL FOR UPDATE;
  IF g IS NULL THEN RETURN QUERY SELECT 'unknown'::text, NULL::uuid; RETURN; END IF;
  IF EXISTS (SELECT 1 FROM study_group_members m WHERE m.group_id = g AND m.user_id = p_user) THEN
    RETURN QUERY SELECT 'already'::text, g; RETURN; END IF;
  IF (SELECT count(*) FROM study_group_members m WHERE m.group_id = g) >= 30 THEN RETURN QUERY SELECT 'full'::text, NULL::uuid; RETURN; END IF;
  IF (SELECT count(*) FROM study_group_members m WHERE m.user_id = p_user) >= 20 THEN RETURN QUERY SELECT 'too_many'::text, NULL::uuid; RETURN; END IF;
  INSERT INTO study_group_members(group_id, user_id, shown_name) VALUES (g, p_user, p_shown);
  RETURN QUERY SELECT 'joined'::text, g;
END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['report_decisions', 'sharing_blocks'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
  END LOOP;
END $$;
-- The log is only ever added to.
REVOKE UPDATE, DELETE ON public.report_decisions FROM service_role;
