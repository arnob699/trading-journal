-- Phase 3: Daily Feedback Scheduled Jobs, Reminders, Discipline Flags & Streaks

-- ============================================================
-- 1. Recompute Consecutive On-Time Daily Feedback Streak
-- ============================================================
CREATE OR REPLACE FUNCTION public.recompute_feedback_streak(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cur int := 0;
  v_max int := 0;
  v_run int := 0;
  v_first_req date;
  v_last_flag date;
  v_rec record;
BEGIN
  SELECT first_feedback_required_date INTO v_first_req
  FROM public.profiles
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Longest streak across all submitted dates interrupted by any discipline flag
  FOR v_rec IN (
    SELECT dt, has_fb, has_flag
    FROM (
      SELECT feedback_date AS dt, true AS has_fb, false AS has_flag
      FROM public.daily_feedback
      WHERE user_id = p_user_id AND feedback_date >= v_first_req
      UNION ALL
      SELECT flag_date AS dt, false AS has_fb, true AS has_flag
      FROM public.discipline_flags
      WHERE user_id = p_user_id
    ) combined
    ORDER BY dt ASC
  ) LOOP
    IF v_rec.has_flag THEN
      v_run := 0;
    ELSIF v_rec.has_fb THEN
      v_run := v_run + 1;
      IF v_run > v_max THEN
        v_max := v_run;
      END IF;
    END IF;
  END LOOP;

  SELECT MAX(flag_date) INTO v_last_flag
  FROM public.discipline_flags
  WHERE user_id = p_user_id;

  SELECT COUNT(*) INTO v_cur
  FROM public.daily_feedback
  WHERE user_id = p_user_id
    AND feedback_date >= v_first_req
    AND (v_last_flag IS NULL OR feedback_date > v_last_flag);

  UPDATE public.login_streaks
  SET
    current_feedback_streak = v_cur,
    longest_feedback_streak = GREATEST(longest_feedback_streak, v_max, v_cur),
    updated_at = now()
  WHERE user_id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.after_feedback_or_flag_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.recompute_feedback_streak(COALESCE(NEW.user_id, OLD.user_id));
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_daily_feedback_streak ON public.daily_feedback;
CREATE TRIGGER trg_daily_feedback_streak
  AFTER INSERT OR UPDATE OR DELETE ON public.daily_feedback
  FOR EACH ROW EXECUTE FUNCTION public.after_feedback_or_flag_change();

DROP TRIGGER IF EXISTS trg_discipline_flags_streak ON public.discipline_flags;
CREATE TRIGGER trg_discipline_flags_streak
  AFTER INSERT OR UPDATE OR DELETE ON public.discipline_flags
  FOR EACH ROW EXECUTE FUNCTION public.after_feedback_or_flag_change();

-- ============================================================
-- 2. In-App Reminders Job (23:00 and 01:30 Asia/Dhaka)
-- ============================================================
CREATE OR REPLACE FUNCTION public.run_daily_feedback_reminders(
  p_stage text,
  p_now timestamptz DEFAULT now()
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_dhaka_today date := public.dhaka_date(p_now);
  v_target_date date;
  v_type text;
  v_title text;
  v_body text;
  v_inserted integer := 0;
BEGIN
  IF p_stage = '23_00' THEN
    v_target_date := v_dhaka_today;
    v_type := 'feedback_reminder_open';
    v_title := 'Daily feedback window is open';
    v_body := 'Submit your daily feedback for ' || to_char(v_target_date, 'YYYY-MM-DD') || ' before 02:00 BST to keep your discipline clean.';
  ELSIF p_stage = '01_30' THEN
    v_target_date := v_dhaka_today - 1;
    v_type := 'feedback_reminder_urgent';
    v_title := '30 minutes left for daily feedback';
    v_body := 'Daily feedback for ' || to_char(v_target_date, 'YYYY-MM-DD') || ' locks at 02:00 BST. Submit now to avoid a discipline flag.';
  ELSE
    RAISE EXCEPTION 'Invalid reminder stage: %', p_stage;
  END IF;

  WITH eligible AS (
    SELECT p.id AS user_id
    FROM public.profiles p
    WHERE p.is_banned = false
      AND v_target_date >= p.first_feedback_required_date
      AND (
        EXTRACT(ISODOW FROM v_target_date) BETWEEN 1 AND 5
        OR EXISTS (
          SELECT 1 FROM public.trades t
          WHERE t.user_id = p.id AND t.opened_date_dhaka = v_target_date
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.daily_feedback df
        WHERE df.user_id = p.id AND df.feedback_date = v_target_date
      )
  ),
  ins AS (
    INSERT INTO public.notifications (user_id, type, title, body, reference_date)
    SELECT e.user_id, v_type, v_title, v_body, v_target_date
    FROM eligible e
    ON CONFLICT (user_id, type, reference_date) WHERE reference_date IS NOT NULL DO NOTHING
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_inserted FROM ins;

  RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.run_daily_feedback_reminders(text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_daily_feedback_reminders(text, timestamptz) TO service_role;

-- ============================================================
-- 3. Scheduled Discipline Flag Job (Runs at 02:00+ BST; catches missed required dates)
-- ============================================================
CREATE OR REPLACE FUNCTION public.run_discipline_flag_job(p_now timestamptz DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_local timestamp := p_now AT TIME ZONE 'Asia/Dhaka';
  v_dhaka_today date := v_local::date;
  v_latest_closed_date date;
  v_profile record;
  v_d date;
  v_win_open timestamptz;
  v_win_close timestamptz;
  v_was_banned boolean;
  v_created integer := 0;
  v_row_count integer;
BEGIN
  -- If local time >= 02:00, yesterday's window (D=today-1, closing today 02:00) has ended.
  -- If local time < 02:00, yesterday's window is still open, so latest closed is today-2.
  IF v_local::time >= time '02:00:00' THEN
    v_latest_closed_date := v_dhaka_today - 1;
  ELSE
    v_latest_closed_date := v_dhaka_today - 2;
  END IF;

  FOR v_profile IN
    SELECT id, first_feedback_required_date, is_banned, banned_at
    FROM public.profiles
  LOOP
    IF v_latest_closed_date < v_profile.first_feedback_required_date THEN
      CONTINUE;
    END IF;

    -- Bound catchup scan reasonably to first_feedback_required_date
    v_d := GREATEST(v_profile.first_feedback_required_date, v_latest_closed_date - 30);

    WHILE v_d <= v_latest_closed_date LOOP
      -- Required Mon-Fri OR any weekend date with a trade opened
      IF EXTRACT(ISODOW FROM v_d) BETWEEN 1 AND 5
         OR EXISTS (
           SELECT 1 FROM public.trades t
           WHERE t.user_id = v_profile.id AND t.opened_date_dhaka = v_d
         ) THEN

        -- Skip if feedback submitted
        IF NOT EXISTS (
          SELECT 1 FROM public.daily_feedback df
          WHERE df.user_id = v_profile.id AND df.feedback_date = v_d
        ) THEN
          SELECT window_open, window_close INTO v_win_open, v_win_close
          FROM public.feedback_window_bounds(v_d);

          -- Check whether user was banned during date D or its feedback window
          SELECT (
            (v_profile.is_banned AND (v_profile.banned_at IS NULL OR v_profile.banned_at <= v_win_close))
            OR EXISTS (
              SELECT 1 FROM public.user_bans ub
              WHERE ub.user_id = v_profile.id
                AND ub.banned_at <= v_win_close
                AND (ub.unbanned_at IS NULL OR ub.unbanned_at >= (v_d::timestamp AT TIME ZONE 'Asia/Dhaka'))
            )
          ) INTO v_was_banned;

          IF NOT COALESCE(v_was_banned, false) THEN
            INSERT INTO public.discipline_flags (user_id, flag_date, message)
            VALUES (
              v_profile.id,
              v_d,
              'You Broke Discipline on ' || to_char(v_d, 'YYYY-MM-DD')
            )
            ON CONFLICT (user_id, flag_date) DO NOTHING;

            GET DIAGNOSTICS v_row_count = ROW_COUNT;
            v_created := v_created + v_row_count;
          END IF;
        END IF;
      END IF;

      v_d := v_d + 1;
    END LOOP;
  END LOOP;

  RETURN v_created;
END;
$$;

REVOKE ALL ON FUNCTION public.run_discipline_flag_job(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_discipline_flag_job(timestamptz) TO service_role;

-- ============================================================
-- 4. Optional pg_cron Schedule Registration (if pg_cron extension is enabled)
-- ============================================================
DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    -- 23:00 Asia/Dhaka = 17:00 UTC
    PERFORM cron.schedule('feedback-reminder-2300-bst', '0 17 * * *', $sql$SELECT public.run_daily_feedback_reminders('23_00', now());$sql$);
    -- 01:30 Asia/Dhaka = 19:30 UTC
    PERFORM cron.schedule('feedback-reminder-0130-bst', '30 19 * * *', $sql$SELECT public.run_daily_feedback_reminders('01_30', now());$sql$);
    -- 02:01 Asia/Dhaka = 20:01 UTC
    PERFORM cron.schedule('discipline-flags-0201-bst', '1 20 * * *', $sql$SELECT public.run_discipline_flag_job(now());$sql$);
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $cron$;
