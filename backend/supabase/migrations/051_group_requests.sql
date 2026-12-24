-- Asking the group (2026-12-24): "did anyone get Tuesday's lecture?", and
-- "can anyone add more on this?" under one part of the class notes.
--
-- Not a chat: a request is a lecture's name and date, or a pointer at a part
-- of the notes with no words of its own. The only thing anyone writes is a
-- point that answers one.
--
-- ACCESS. The same as migration 048: no client can reach these tables.
-- Everything goes through web/app/api/groups, which checks membership.
-- PRIVACY. All of it goes with the account that wrote it.

CREATE TABLE IF NOT EXISTS public.group_requests (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id    uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('lecture', 'more')),
  -- 'lecture': one nobody has added yet. If the notes that answered it are
  -- taken back it is open again. not_lecture: the asker said this was not it.
  title       text CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  held_on     date,
  answered_by uuid REFERENCES public.group_lectures(id) ON DELETE SET NULL,
  answered_at timestamptz,
  not_lecture uuid REFERENCES public.group_lectures(id) ON DELETE SET NULL,
  -- 'more': the points of the part asked about, as references. Never their
  -- words, so notes someone takes back are not kept here.
  lecture_id  uuid REFERENCES public.group_lectures(id) ON DELETE CASCADE,
  refs        jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (octet_length(refs::text) <= 40000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (kind <> 'lecture' OR (title IS NOT NULL AND held_on IS NOT NULL AND lecture_id IS NULL)),
  CHECK (kind <> 'more' OR (title IS NULL AND lecture_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS group_requests_group_idx ON public.group_requests(group_id, kind, created_at);
CREATE INDEX IF NOT EXISTS group_requests_lecture_idx ON public.group_requests(lecture_id);
CREATE INDEX IF NOT EXISTS group_requests_user_idx ON public.group_requests(user_id);
CREATE INDEX IF NOT EXISTS group_requests_answered_idx ON public.group_requests(answered_by);
CREATE INDEX IF NOT EXISTS group_requests_not_idx ON public.group_requests(not_lecture);

CREATE TABLE IF NOT EXISTS public.group_request_points (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id  uuid NOT NULL REFERENCES public.group_requests(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body        text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 600),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS group_request_points_request_idx ON public.group_request_points(request_id, created_at);
CREATE INDEX IF NOT EXISTS group_request_points_user_idx ON public.group_request_points(user_id);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['group_requests', 'group_request_points'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- Null when there are already as many as a group, or a lecture, may have.
CREATE OR REPLACE FUNCTION public.group_ask(p_user uuid, p_group uuid, p_title text, p_held date, p_lecture uuid, p_refs jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r uuid;
BEGIN
  -- Locked, so many at once cannot pass the count together.
  PERFORM 1 FROM study_groups WHERE id = p_group FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_lecture IS NULL THEN
    IF (SELECT count(*) FROM group_requests WHERE group_id = p_group AND kind = 'lecture' AND answered_by IS NULL) >= 20 THEN RETURN NULL; END IF;
    INSERT INTO group_requests(group_id, user_id, kind, title, held_on) VALUES (p_group, p_user, 'lecture', p_title, p_held) RETURNING id INTO r;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM group_lectures WHERE id = p_lecture AND group_id = p_group) THEN RETURN NULL; END IF;
    IF (SELECT count(*) FROM group_requests WHERE lecture_id = p_lecture) >= 30 THEN RETURN NULL; END IF;
    INSERT INTO group_requests(group_id, user_id, kind, lecture_id, refs) VALUES (p_group, p_user, 'more', p_lecture, p_refs) RETURNING id INTO r;
  END IF;
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION public.group_answer(p_user uuid, p_request uuid, p_body text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r uuid;
BEGIN
  PERFORM 1 FROM group_requests WHERE id = p_request AND kind = 'more' FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF (SELECT count(*) FROM group_request_points WHERE request_id = p_request) >= 20 THEN RETURN NULL; END IF;
  INSERT INTO group_request_points(request_id, user_id, body) VALUES (p_request, p_user, p_body) RETURNING id INTO r;
  RETURN r;
END $$;

-- As in 048, and now also: someone who has gone is not still asking for a
-- lecture, and points they added are their notes, so they go with the notes.
-- A question they asked about the notes stays, because others answered it.
CREATE OR REPLACE FUNCTION public.group_part(p_user uuid, p_group uuid, p_keep_notes boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM group_requests WHERE group_id = p_group AND user_id = p_user AND kind = 'lecture';
  IF NOT p_keep_notes THEN
    DELETE FROM group_request_points a USING group_requests r
     WHERE a.request_id = r.id AND r.group_id = p_group AND a.user_id = p_user;
    DELETE FROM group_contributions c USING group_lectures l
     WHERE c.lecture_id = l.id AND l.group_id = p_group AND c.user_id = p_user;
  END IF;
  DELETE FROM study_group_members WHERE group_id = p_group AND user_id = p_user;
END $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['group_ask(uuid,uuid,text,date,uuid,jsonb)', 'group_answer(uuid,uuid,text)', 'group_part(uuid,uuid,boolean)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;
