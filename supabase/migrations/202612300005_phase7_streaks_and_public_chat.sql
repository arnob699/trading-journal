-- Phase 7: Login Streaks, Feedback Discipline Badges, Profile Frames & Public Chat Room

-- ============================================================
-- 1. Profile Active Frame (Must Be Unlocked in user_badges)
--    + Refresh JWT role helper & account guard for Supabase compatibility
-- ============================================================
CREATE OR REPLACE FUNCTION public.caller_jwt_role()
RETURNS text
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_role text := NULLIF(current_setting('request.jwt.claim.role', true), '');
  v_claims_raw text := NULLIF(current_setting('request.jwt.claims', true), '');
BEGIN
  IF v_role IS NOT NULL THEN
    RETURN v_role;
  END IF;
  IF v_claims_raw IS NOT NULL THEN
    BEGIN
      v_role := NULLIF((v_claims_raw::jsonb ->> 'role'), '');
      IF v_role IS NOT NULL THEN
        RETURN v_role;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;
  IF current_user IN ('authenticated', 'anon', 'service_role') THEN
    RETURN current_user::text;
  END IF;
  RETURN '';
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_accounts()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_jwt_role text := public.caller_jwt_role();
  v_breach_verified text := COALESCE(current_setting('app.breach_verified', true), '');
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_breached = true OR NEW.breached_at IS NOT NULL THEN
      RAISE EXCEPTION 'New accounts cannot start as breached';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.is_breached = true THEN
      IF NEW.is_breached IS DISTINCT FROM OLD.is_breached
         OR NEW.breached_at IS DISTINCT FROM OLD.breached_at THEN
        RAISE EXCEPTION 'Account breach is permanent and cannot be reversed';
      END IF;
    END IF;

    IF OLD.is_breached = false AND NEW.is_breached = true THEN
      IF v_jwt_role IN ('authenticated', 'anon') AND v_breach_verified <> 'true' THEN
        RAISE EXCEPTION 'Password re-verification is required to mark an account as breached';
      END IF;
      NEW.breached_at := COALESCE(NEW.breached_at, now());
    END IF;

    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.trade_accounts WHERE account_id = OLD.id) THEN
      RAISE EXCEPTION 'Accounts with trades cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS active_frame_code text;

CREATE OR REPLACE FUNCTION public.guard_profile_changes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_jwt_role text := public.caller_jwt_role();
  v_caller_admin boolean := public.is_admin(auth.uid());
BEGIN
  -- Admin role can ONLY be assigned directly in the database (never via client API or signup)
  IF NEW.role IS DISTINCT FROM OLD.role AND v_jwt_role <> '' THEN
    RAISE EXCEPTION 'Role can only be assigned directly in the database';
  END IF;

  -- Non-admins via JWT cannot alter moderation/discipline anchor columns
  IF v_jwt_role IN ('authenticated', 'anon') AND NOT v_caller_admin THEN
    IF NEW.is_banned IS DISTINCT FROM OLD.is_banned
       OR NEW.banned_at IS DISTINCT FROM OLD.banned_at
       OR NEW.ban_reason IS DISTINCT FROM OLD.ban_reason
       OR NEW.banned_by IS DISTINCT FROM OLD.banned_by
       OR NEW.public_chat_muted_until IS DISTINCT FROM OLD.public_chat_muted_until
       OR NEW.public_chat_mute_reason IS DISTINCT FROM OLD.public_chat_mute_reason
       OR NEW.registered_date_dhaka IS DISTINCT FROM OLD.registered_date_dhaka
       OR NEW.first_feedback_required_date IS DISTINCT FROM OLD.first_feedback_required_date
       OR NEW.admin_notice_accepted_at IS DISTINCT FROM OLD.admin_notice_accepted_at THEN
      RAISE EXCEPTION 'Protected profile fields cannot be modified';
    END IF;
  END IF;

  -- Validate equipped profile frame against unlocked badges
  IF NEW.active_frame_code IS DISTINCT FROM OLD.active_frame_code
     AND NEW.active_frame_code IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.user_badges ub
      WHERE ub.user_id = NEW.id AND ub.frame_code = NEW.active_frame_code
    ) THEN
      RAISE EXCEPTION 'Profile frame not unlocked';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ============================================================
-- 2. Badge Sync Trigger & Server-Validated Streak Claim RPC
--    Never rewards trade count, lot size, or profit.
-- ============================================================
CREATE OR REPLACE FUNCTION public.sync_user_streak_badges(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec public.login_streaks%ROWTYPE;
  v_best_login integer;
  v_best_feedback integer;
  v_t integer;
BEGIN
  SELECT * INTO v_rec FROM public.login_streaks WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_best_login := GREATEST(v_rec.current_streak, v_rec.longest_streak);
  v_best_feedback := GREATEST(v_rec.current_feedback_streak, v_rec.longest_feedback_streak);

  FOREACH v_t IN ARRAY ARRAY[3, 7, 30, 100, 365]
  LOOP
    IF v_best_login >= v_t THEN
      INSERT INTO public.user_badges (
        user_id, badge_category, threshold_days, badge_code, frame_code
      ) VALUES (
        p_user_id, 'login_streak', v_t, 'login_' || v_t || 'd', 'frame_login_' || v_t
      )
      ON CONFLICT (user_id, badge_code) DO NOTHING;
    END IF;

    IF v_best_feedback >= v_t THEN
      INSERT INTO public.user_badges (
        user_id, badge_category, threshold_days, badge_code, frame_code
      ) VALUES (
        p_user_id, 'feedback_streak', v_t, 'discipline_' || v_t || 'd', 'frame_disc_' || v_t
      )
      ON CONFLICT (user_id, badge_code) DO NOTHING;
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.after_login_streaks_sync_badges()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.sync_user_streak_badges(NEW.user_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_login_streaks_sync_badges ON public.login_streaks;
CREATE TRIGGER trg_login_streaks_sync_badges
  AFTER INSERT OR UPDATE OF current_streak, longest_streak, current_feedback_streak, longest_feedback_streak
  ON public.login_streaks
  FOR EACH ROW EXECUTE FUNCTION public.after_login_streaks_sync_badges();

-- Backfill any existing users' earned streak badges
DO $$
DECLARE
  v_uid uuid;
BEGIN
  FOR v_uid IN SELECT user_id FROM public.login_streaks
  LOOP
    PERFORM public.sync_user_streak_badges(v_uid);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.claim_login_streak()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := public.dhaka_date(now());
  v_row public.login_streaks%ROWTYPE;
  v_new_cur integer;
  v_new_longest integer;
  v_before_badges integer;
  v_after_badges integer;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_trader(v_uid) THEN
    RAISE EXCEPTION 'Unauthorized or banned account';
  END IF;

  INSERT INTO public.login_streaks (user_id)
  VALUES (v_uid)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_row
  FROM public.login_streaks
  WHERE user_id = v_uid
  FOR UPDATE;

  IF v_row.last_claimed_date = v_today OR EXISTS (
    SELECT 1 FROM public.login_streak_claims
    WHERE user_id = v_uid AND claim_date = v_today
  ) THEN
    RAISE EXCEPTION 'Login streak already claimed for today (% Asia/Dhaka)', v_today;
  END IF;

  IF v_row.last_claimed_date = (v_today - 1) THEN
    v_new_cur := v_row.current_streak + 1;
  ELSE
    v_new_cur := 1;
  END IF;

  v_new_longest := GREATEST(v_row.longest_streak, v_new_cur);

  SELECT COUNT(*) INTO v_before_badges
  FROM public.user_badges WHERE user_id = v_uid;

  INSERT INTO public.login_streak_claims (user_id, claim_date, claimed_at)
  VALUES (v_uid, v_today, now());

  UPDATE public.login_streaks
  SET
    current_streak = v_new_cur,
    longest_streak = v_new_longest,
    last_claimed_date = v_today,
    updated_at = now()
  WHERE user_id = v_uid;

  SELECT COUNT(*) INTO v_after_badges
  FROM public.user_badges WHERE user_id = v_uid;

  RETURN jsonb_build_object(
    'today_dhaka', v_today,
    'current_streak', v_new_cur,
    'longest_streak', v_new_longest,
    'last_claimed_date', v_today,
    'newly_unlocked_count', GREATEST(0, v_after_badges - v_before_badges)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.claim_login_streak() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_login_streak() TO authenticated;

CREATE OR REPLACE FUNCTION public.select_profile_frame(p_frame_code text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text := NULLIF(trim(COALESCE(p_frame_code, '')), '');
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_trader(v_uid) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF v_clean IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.user_badges
    WHERE user_id = v_uid AND frame_code = v_clean
  ) THEN
    RAISE EXCEPTION 'Profile frame not unlocked yet';
  END IF;

  UPDATE public.profiles
  SET active_frame_code = v_clean,
      updated_at = now()
  WHERE id = v_uid;

  RETURN v_clean;
END;
$$;

REVOKE ALL ON FUNCTION public.select_profile_frame(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.select_profile_frame(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_trader_public_badges(p_user_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL OR public.is_user_banned(auth.uid()) THEN NULL
    ELSE (
      SELECT jsonb_build_object(
        'active_frame_code', p.active_frame_code,
        'login_current_streak', CASE
          WHEN ls.last_claimed_date IN (public.dhaka_date(now()), public.dhaka_date(now()) - 1)
          THEN ls.current_streak
          ELSE 0
        END,
        'login_longest_streak', COALESCE(ls.longest_streak, 0),
        'feedback_current_streak', COALESCE(ls.current_feedback_streak, 0),
        'feedback_longest_streak', COALESCE(ls.longest_feedback_streak, 0),
        'badges', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'badge_category', ub.badge_category,
              'threshold_days', ub.threshold_days,
              'badge_code', ub.badge_code,
              'frame_code', ub.frame_code,
              'unlocked_at', ub.unlocked_at
            ) ORDER BY
              CASE WHEN ub.badge_category = 'feedback_streak' THEN 0 ELSE 1 END ASC,
              ub.threshold_days DESC
          )
          FROM public.user_badges ub
          WHERE ub.user_id = p.id
        ), '[]'::jsonb)
      )
      FROM public.profiles p
      LEFT JOIN public.login_streaks ls ON ls.user_id = p.id
      WHERE p.id = p_user_id AND p.is_banned = false
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.get_trader_public_badges(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_trader_public_badges(uuid) TO authenticated;

-- ============================================================
-- 3. Public Chat Rate Limit, Block Visibility & Moderation
-- ============================================================
DROP POLICY IF EXISTS public_messages_select ON public.public_messages;
CREATE POLICY public_messages_select ON public.public_messages
  FOR SELECT USING (
    expires_at > now()
    AND (
      public.is_admin()
      OR (
        public.is_active_trader()
        AND NOT EXISTS (
          SELECT 1 FROM public.profiles au
          WHERE au.id = public_messages.user_id AND au.is_banned = true
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.user_blocks ub
          WHERE ub.blocker_id = auth.uid() AND ub.blocked_id = public_messages.user_id
        )
      )
    )
  );

CREATE OR REPLACE FUNCTION public.guard_public_message_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_jwt_role text := public.caller_jwt_role();
  v_recent_count integer;
  v_muted_until timestamptz;
BEGIN
  IF v_jwt_role IN ('authenticated', 'anon') THEN
    IF public.is_user_banned(NEW.user_id) THEN
      RAISE EXCEPTION 'Banned traders cannot post in public chat';
    END IF;

    SELECT public_chat_muted_until INTO v_muted_until
    FROM public.profiles
    WHERE id = NEW.user_id;

    IF v_muted_until IS NOT NULL AND v_muted_until > now() THEN
      RAISE EXCEPTION 'You are muted in public chat until %', v_muted_until;
    END IF;

    -- Rate limit: max 5 messages per 15 seconds per user
    SELECT COUNT(*) INTO v_recent_count
    FROM public.public_messages
    WHERE user_id = NEW.user_id
      AND created_at > (now() - interval '15 seconds');

    IF v_recent_count >= 5 THEN
      RAISE EXCEPTION 'Rate limit exceeded: please wait a few seconds before posting again';
    END IF;

    -- Force server-side 7-day expiry and strip client pin attempts
    NEW.expires_at := now() + interval '7 days';
    NEW.is_pinned := false;
    NEW.pinned_by := NULL;
    NEW.pinned_at := NULL;
  END IF;

  IF NEW.reply_to_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.public_messages pm
      WHERE pm.id = NEW.reply_to_id AND pm.expires_at > now()
    ) THEN
      RAISE EXCEPTION 'Cannot reply to a missing or expired message';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_public_messages_before_insert ON public.public_messages;
CREATE TRIGGER trg_public_messages_before_insert
  BEFORE INSERT ON public.public_messages
  FOR EACH ROW EXECUTE FUNCTION public.guard_public_message_insert();

CREATE OR REPLACE FUNCTION public.get_public_chat_feed(p_limit integer DEFAULT 150)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean := public.is_admin(auth.uid());
  v_lim integer := LEAST(GREATEST(COALESCE(p_limit, 150), 1), 300);
BEGIN
  IF v_uid IS NULL OR public.is_user_banned(v_uid) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(item ORDER BY item->>'created_at' ASC)
    FROM (
      SELECT jsonb_build_object(
        'id', pm.id,
        'user_id', pm.user_id,
        'reply_to_id', pm.reply_to_id,
        'body', pm.body,
        'image_storage_path', pm.image_storage_path,
        'is_pinned', pm.is_pinned,
        'pinned_at', pm.pinned_at,
        'created_at', pm.created_at,
        'expires_at', pm.expires_at,
        'author', jsonb_build_object(
          'id', au.id,
          'username', au.username,
          'display_name', au.display_name,
          'role', au.role,
          'active_frame_code', au.active_frame_code,
          'appear_offline', au.appear_offline,
          'last_seen_at', CASE WHEN au.appear_offline THEN NULL ELSE au.last_seen_at END,
          'badges', COALESCE((
            SELECT jsonb_agg(
              jsonb_build_object(
                'badge_category', ub.badge_category,
                'threshold_days', ub.threshold_days,
                'badge_code', ub.badge_code
              ) ORDER BY
                CASE WHEN ub.badge_category = 'feedback_streak' THEN 0 ELSE 1 END ASC,
                ub.threshold_days DESC
            )
            FROM public.user_badges ub
            WHERE ub.user_id = au.id
          ), '[]'::jsonb)
        ),
        'reply_preview', CASE
          WHEN parent_pm.id IS NOT NULL
            AND parent_pm.expires_at > now()
            AND parent_au.is_banned = false
            AND (
              v_is_admin OR NOT EXISTS (
                SELECT 1 FROM public.user_blocks ub2
                WHERE ub2.blocker_id = v_uid AND ub2.blocked_id = parent_pm.user_id
              )
            )
          THEN jsonb_build_object(
            'id', parent_pm.id,
            'username', parent_au.username,
            'body', COALESCE(NULLIF(left(trim(parent_pm.body), 120), ''), '[image]')
          )
          ELSE NULL
        END
      ) AS item
      FROM public.public_messages pm
      JOIN public.profiles au ON au.id = pm.user_id
      LEFT JOIN public.public_messages parent_pm ON parent_pm.id = pm.reply_to_id
      LEFT JOIN public.profiles parent_au ON parent_au.id = parent_pm.user_id
      WHERE pm.expires_at > now()
        AND au.is_banned = false
        AND (
          v_is_admin OR NOT EXISTS (
            SELECT 1 FROM public.user_blocks ub
            WHERE ub.blocker_id = v_uid AND ub.blocked_id = pm.user_id
          )
        )
      ORDER BY pm.created_at DESC
      LIMIT v_lim
    ) sub
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_chat_feed(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_public_chat_feed(integer) TO authenticated;

-- ============================================================
-- 4. Server-Only Admin Pin & Mute RPCs (Audit-Logged)
-- ============================================================
CREATE OR REPLACE FUNCTION public.admin_pin_public_message(
  p_admin_id uuid,
  p_message_id uuid,
  p_pinned boolean,
  p_reason text
)
RETURNS public.public_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before jsonb;
  v_after jsonb;
  v_row public.public_messages;
BEGIN
  IF NOT public.is_admin(p_admin_id) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Reason is required for pinning or unpinning messages';
  END IF;

  SELECT * INTO v_row FROM public.public_messages
  WHERE id = p_message_id AND expires_at > now();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found or already expired';
  END IF;

  v_before := to_jsonb(v_row);

  UPDATE public.public_messages
  SET is_pinned = p_pinned,
      pinned_by = CASE WHEN p_pinned THEN p_admin_id ELSE NULL END,
      pinned_at = CASE WHEN p_pinned THEN now() ELSE NULL END
  WHERE id = p_message_id
  RETURNING * INTO v_row;

  v_after := to_jsonb(v_row);

  INSERT INTO public.admin_audit_logs (
    admin_id, action, target_user_id, target_table, target_record_id, reason, before_data, after_data
  ) VALUES (
    p_admin_id,
    CASE WHEN p_pinned THEN 'pin_public_message' ELSE 'unpin_public_message' END,
    v_row.user_id,
    'public_messages',
    p_message_id,
    trim(p_reason),
    v_before,
    v_after
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_mute_public_chat(
  p_admin_id uuid,
  p_target_user_id uuid,
  p_muted_until timestamptz,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before jsonb;
  v_after jsonb;
BEGIN
  IF NOT public.is_admin(p_admin_id) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;
  IF p_admin_id = p_target_user_id THEN
    RAISE EXCEPTION 'Admin cannot mute themselves';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Reason is required';
  END IF;

  SELECT to_jsonb(p) INTO v_before FROM public.profiles p WHERE p.id = p_target_user_id;
  IF v_before IS NULL THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  UPDATE public.profiles
  SET public_chat_muted_until = p_muted_until,
      public_chat_mute_reason = CASE WHEN p_muted_until IS NULL THEN NULL ELSE trim(p_reason) END
  WHERE id = p_target_user_id
  RETURNING to_jsonb(profiles.*) INTO v_after;

  INSERT INTO public.admin_audit_logs (
    admin_id, action, target_user_id, target_table, target_record_id, reason, before_data, after_data
  ) VALUES (
    p_admin_id,
    CASE WHEN p_muted_until IS NULL THEN 'unmute_public_chat' ELSE 'mute_public_chat' END,
    p_target_user_id,
    'profiles',
    p_target_user_id,
    trim(p_reason),
    v_before,
    v_after
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_pin_public_message(uuid, uuid, boolean, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_mute_public_chat(uuid, uuid, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_pin_public_message(uuid, uuid, boolean, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_mute_public_chat(uuid, uuid, timestamptz, text) TO service_role;
