-- Study groups (2026-12-23): classmates combine their notes from one lecture.
-- Plan: docs/designs/study-groups-master-sheet-plan.md
--
-- WHAT IS STORED. A private group, its members, its lectures, and for each
-- lecture a COPY of each member's notes, made on the server from that member's
-- own saved notes (or typed by them). Never a transcript, never audio.
-- group_lectures.grouping holds only which points say the same thing, as
-- references, so the sheet is worked out when it is read and one person's
-- notes leave it the moment they take them back.
--
-- ACCESS. No client can reach these tables at all. Everything goes through
-- web/app/api/groups and the class-sheet edge function, which check membership.
-- That keeps members' account ids private and shared notes real.

CREATE TABLE IF NOT EXISTS public.study_groups (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  invite_code text NOT NULL UNIQUE CHECK (invite_code ~ '^[A-Za-z0-9_-]{16,40}$'),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.study_group_members (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id     uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role         text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  shown_name   text CHECK (length(shown_name) BETWEEN 1 AND 40),   -- null: "A classmate"
  agreed_at    timestamptz,   -- read what sharing means, before their first notes
  last_seen_at timestamptz,
  joined_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS study_group_members_user_idx ON public.study_group_members(user_id);

CREATE TABLE IF NOT EXISTS public.group_lectures (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id      uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
  title         text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  held_at       timestamptz NOT NULL,
  timed         boolean NOT NULL DEFAULT false,  -- held_at is a real start time, not an upload date
  grouping      jsonb,
  grouping_from text,          -- the contributions the grouping was made from
  building_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS group_lectures_group_idx ON public.group_lectures(group_id, held_at DESC);

CREATE TABLE IF NOT EXISTS public.group_contributions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),  -- adding again makes a new row, so references to old points die
  lecture_id uuid NOT NULL REFERENCES public.group_lectures(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id uuid REFERENCES public.sessions(id) ON DELETE CASCADE,  -- null: typed in
  sections   jsonb NOT NULL,
  reminders  jsonb NOT NULL DEFAULT '[]'::jsonb,
  words      jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lecture_id, user_id)
);
CREATE INDEX IF NOT EXISTS group_contributions_user_idx ON public.group_contributions(user_id);
CREATE INDEX IF NOT EXISTS group_contributions_session_idx ON public.group_contributions(session_id);

CREATE TABLE IF NOT EXISTS public.group_reports (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id    uuid REFERENCES public.study_groups(id) ON DELETE SET NULL,
  lecture_id  uuid REFERENCES public.group_lectures(id) ON DELETE SET NULL,
  reporter_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reason      text NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
  created_at  timestamptz NOT NULL DEFAULT now()
);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['study_groups','study_group_members','group_lectures','group_contributions','group_reports'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    -- Default privileges here hand anon and authenticated rights on new tables.
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- A group outlives its owner: when the owner leaves or deletes their account,
-- the member who has been there longest takes over. An empty group goes.
CREATE OR REPLACE FUNCTION public.study_group_after_leave()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM 1 FROM study_groups WHERE id = old.group_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;   -- the group itself is being deleted
  IF NOT EXISTS (SELECT 1 FROM study_group_members WHERE group_id = old.group_id) THEN
    DELETE FROM study_groups WHERE id = old.group_id;
  ELSIF NOT EXISTS (SELECT 1 FROM study_group_members WHERE group_id = old.group_id AND role = 'owner') THEN
    UPDATE study_group_members SET role = 'owner'
     WHERE id = (SELECT id FROM study_group_members WHERE group_id = old.group_id ORDER BY joined_at, id LIMIT 1);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS study_group_after_leave ON public.study_group_members;
CREATE TRIGGER study_group_after_leave AFTER DELETE ON public.study_group_members
  FOR EACH ROW EXECUTE FUNCTION public.study_group_after_leave();

-- A lecture nobody has notes for any more is not a lecture.
CREATE OR REPLACE FUNCTION public.group_lecture_after_withdraw()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM group_lectures l WHERE l.id = old.lecture_id
    AND NOT EXISTS (SELECT 1 FROM group_contributions c WHERE c.lecture_id = l.id);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS group_lecture_after_withdraw ON public.group_contributions;
CREATE TRIGGER group_lecture_after_withdraw AFTER DELETE ON public.group_contributions
  FOR EACH ROW EXECUTE FUNCTION public.group_lecture_after_withdraw();

CREATE OR REPLACE FUNCTION public.group_create(p_user uuid, p_name text, p_code text, p_shown text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE g uuid;
BEGIN
  IF (SELECT count(*) FROM study_group_members WHERE user_id = p_user) >= 20 THEN RETURN NULL; END IF;
  INSERT INTO study_groups(name, invite_code) VALUES (btrim(p_name), p_code) RETURNING id INTO g;
  INSERT INTO study_group_members(group_id, user_id, role, shown_name, last_seen_at) VALUES (g, p_user, 'owner', p_shown, now());
  RETURN g;
END $$;

-- 'joined' | 'already' | 'unknown' | 'full' | 'too_many'
CREATE OR REPLACE FUNCTION public.group_join(p_user uuid, p_code text, p_shown text)
RETURNS TABLE (status text, group_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE g uuid;
BEGIN
  -- Locked, so two people cannot both take the last place.
  SELECT s.id INTO g FROM study_groups s WHERE s.invite_code = p_code FOR UPDATE;
  IF g IS NULL THEN RETURN QUERY SELECT 'unknown'::text, NULL::uuid; RETURN; END IF;
  IF EXISTS (SELECT 1 FROM study_group_members m WHERE m.group_id = g AND m.user_id = p_user) THEN
    RETURN QUERY SELECT 'already'::text, g; RETURN; END IF;
  IF (SELECT count(*) FROM study_group_members m WHERE m.group_id = g) >= 30 THEN RETURN QUERY SELECT 'full'::text, NULL::uuid; RETURN; END IF;
  IF (SELECT count(*) FROM study_group_members m WHERE m.user_id = p_user) >= 20 THEN RETURN QUERY SELECT 'too_many'::text, NULL::uuid; RETURN; END IF;
  INSERT INTO study_group_members(group_id, user_id, shown_name) VALUES (g, p_user, p_shown);
  RETURN QUERY SELECT 'joined'::text, g;
END $$;

-- Someone goes, by choice or because the owner removed them. Their notes stay
-- only if they chose that.
CREATE OR REPLACE FUNCTION public.group_part(p_user uuid, p_group uuid, p_keep_notes boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT p_keep_notes THEN
    DELETE FROM group_contributions c USING group_lectures l
     WHERE c.lecture_id = l.id AND l.group_id = p_group AND c.user_id = p_user;
  END IF;
  DELETE FROM study_group_members WHERE group_id = p_group AND user_id = p_user;
END $$;

-- One person's notes into one lecture, replacing any they added before. Makes
-- the lecture when p_lecture is null. Returns the lecture.
CREATE OR REPLACE FUNCTION public.group_add_notes(
  p_user uuid, p_group uuid, p_lecture uuid, p_title text, p_held timestamptz, p_timed boolean,
  p_session uuid, p_sections jsonb, p_reminders jsonb, p_words jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l uuid; old uuid;
BEGIN
  IF p_lecture IS NULL THEN
    INSERT INTO group_lectures(group_id, title, held_at, timed) VALUES (p_group, p_title, p_held, p_timed) RETURNING id INTO l;
  ELSE
    SELECT id INTO l FROM group_lectures WHERE id = p_lecture AND group_id = p_group FOR UPDATE;
    IF l IS NULL THEN RETURN NULL; END IF;
  END IF;
  SELECT id INTO old FROM group_contributions WHERE lecture_id = l AND user_id = p_user;
  -- Replaced under a new id without the lecture ever being empty.
  IF old IS NOT NULL THEN
    UPDATE group_contributions SET id = gen_random_uuid(), session_id = p_session, sections = p_sections,
      reminders = p_reminders, words = p_words, created_at = now() WHERE id = old;
  ELSE
    INSERT INTO group_contributions(lecture_id, user_id, session_id, sections, reminders, words)
    VALUES (l, p_user, p_session, p_sections, p_reminders, p_words);
  END IF;
  -- The same lecture must not also sit in the group a second time.
  IF p_session IS NOT NULL THEN
    DELETE FROM group_contributions c USING group_lectures g
     WHERE c.lecture_id = g.id AND g.group_id = p_group AND c.session_id = p_session AND c.lecture_id <> l;
  END IF;
  RETURN l;
END $$;

-- One combining at a time per lecture. Returns the claim's time, or null when
-- someone else's is under way; saving needs the same time back.
CREATE OR REPLACE FUNCTION public.group_sheet_claim(p_lecture uuid)
RETURNS timestamptz LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE group_lectures SET building_at = clock_timestamp()
   WHERE id = p_lecture AND (building_at IS NULL OR building_at < now() - interval '90 seconds')
  RETURNING building_at
$$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY[
    'study_group_after_leave()', 'group_lecture_after_withdraw()',
    'group_create(uuid,text,text,text)', 'group_join(uuid,text,text)', 'group_part(uuid,uuid,boolean)',
    'group_add_notes(uuid,uuid,uuid,text,timestamptz,boolean,uuid,jsonb,jsonb,jsonb)', 'group_sheet_claim(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;
