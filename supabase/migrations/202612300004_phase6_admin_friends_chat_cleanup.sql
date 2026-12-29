-- Phase 6: Admin Moderation/Override RPCs, Friends Presence, Direct Chat Read Guard & Hourly 7-Day Chat Cleanup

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

-- ============================================================
-- 1. Direct Message Immutability + Recipient Read Receipt Guard
-- ============================================================
CREATE OR REPLACE FUNCTION public.guard_direct_messages_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.sender_id IS DISTINCT FROM OLD.sender_id
     OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
     OR NEW.body IS DISTINCT FROM OLD.body
     OR NEW.image_storage_path IS DISTINCT FROM OLD.image_storage_path
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'Direct message contents cannot be edited';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_direct_messages_guard_update ON public.direct_messages;
CREATE TRIGGER trg_direct_messages_guard_update
  BEFORE UPDATE ON public.direct_messages
  FOR EACH ROW EXECUTE FUNCTION public.guard_direct_messages_update();

DROP POLICY IF EXISTS direct_messages_update_read ON public.direct_messages;
CREATE POLICY direct_messages_update_read ON public.direct_messages
  FOR UPDATE USING (
    auth.uid() = recipient_id
    AND NOT public.is_user_banned()
    AND expires_at > now()
  )
  WITH CHECK (
    auth.uid() = recipient_id
    AND NOT public.is_user_banned()
  );

-- ============================================================
-- 2. Presence & Friends Helper RPCs (Respecting Appear Offline)
-- ============================================================
CREATE OR REPLACE FUNCTION public.update_my_presence(p_appear_offline boolean DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR public.is_user_banned(v_uid) THEN
    RETURN;
  END IF;

  UPDATE public.profiles
  SET
    appear_offline = COALESCE(p_appear_offline, appear_offline),
    last_seen_at = CASE
      WHEN COALESCE(p_appear_offline, appear_offline) THEN last_seen_at
      ELSE now()
    END
  WHERE id = v_uid;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_friends_and_requests()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR public.is_user_banned(v_uid) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  RETURN jsonb_build_object(
    'friendships', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', f.id,
          'requester_id', f.requester_id,
          'addressee_id', f.addressee_id,
          'status', f.status,
          'created_at', f.created_at,
          'updated_at', f.updated_at,
          'other_user', jsonb_build_object(
            'id', p.id,
            'username', p.username,
            'display_name', p.display_name,
            'appear_offline', p.appear_offline,
            'last_seen_at', CASE WHEN p.appear_offline THEN NULL ELSE p.last_seen_at END
          )
        ) ORDER BY f.updated_at DESC
      )
      FROM public.friendships f
      JOIN public.profiles p
        ON p.id = CASE WHEN f.requester_id = v_uid THEN f.addressee_id ELSE f.requester_id END
      WHERE (f.requester_id = v_uid OR f.addressee_id = v_uid)
        AND p.is_banned = false
        AND NOT public.is_blocked_between(v_uid, p.id)
    ), '[]'::jsonb),
    'blocks', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', ub.id,
          'blocked_id', ub.blocked_id,
          'username', p.username,
          'created_at', ub.created_at
        ) ORDER BY ub.created_at DESC
      )
      FROM public.user_blocks ub
      JOIN public.profiles p ON p.id = ub.blocked_id
      WHERE ub.blocker_id = v_uid
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_friends_and_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_friends_and_requests() TO authenticated;

-- ============================================================
-- 3. Hourly 7-Day Chat Cleanup (Chat Data & Reports ONLY)
-- ============================================================
CREATE OR REPLACE FUNCTION public.run_chat_cleanup_job(p_now timestamptz DEFAULT now())
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_paths text[];
  v_deleted_reports integer := 0;
  v_deleted_direct integer := 0;
  v_deleted_public integer := 0;
BEGIN
  SELECT COALESCE(array_agg(p), ARRAY[]::text[]) INTO v_paths
  FROM (
    SELECT image_storage_path AS p
    FROM public.direct_messages
    WHERE expires_at <= p_now AND image_storage_path IS NOT NULL
    UNION
    SELECT image_storage_path AS p
    FROM public.public_messages
    WHERE expires_at <= p_now AND image_storage_path IS NOT NULL
  ) sub;

  DELETE FROM public.message_reports WHERE expires_at <= p_now;
  GET DIAGNOSTICS v_deleted_reports = ROW_COUNT;

  DELETE FROM public.direct_messages WHERE expires_at <= p_now;
  GET DIAGNOSTICS v_deleted_direct = ROW_COUNT;

  DELETE FROM public.public_messages WHERE expires_at <= p_now;
  GET DIAGNOSTICS v_deleted_public = ROW_COUNT;

  RETURN jsonb_build_object(
    'deleted_reports', v_deleted_reports,
    'deleted_direct', v_deleted_direct,
    'deleted_public', v_deleted_public,
    'image_paths', to_jsonb(v_paths)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.run_chat_cleanup_job(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_chat_cleanup_job(timestamptz) TO service_role;

-- ============================================================
-- 4. Server-Only Admin Action RPCs (Audit-Logged; Breach Stays Irreversible)
-- ============================================================
CREATE OR REPLACE FUNCTION public.is_admin_override()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(current_setting('app.admin_override', true), '') = 'true'
    AND (
      public.is_admin(auth.uid())
      OR (
        public.caller_jwt_role() IN ('service_role', '')
        AND public.is_admin(NULLIF(current_setting('app.admin_override_uid', true), '')::uuid)
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.admin_ban_trader(
  p_admin_id uuid,
  p_target_user_id uuid,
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
    RAISE EXCEPTION 'Admin cannot ban themselves';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Ban reason is required';
  END IF;

  SELECT to_jsonb(p) INTO v_before FROM public.profiles p WHERE p.id = p_target_user_id;
  IF v_before IS NULL THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  UPDATE public.profiles
  SET is_banned = true,
      banned_at = now(),
      ban_reason = trim(p_reason),
      banned_by = p_admin_id
  WHERE id = p_target_user_id
  RETURNING to_jsonb(profiles.*) INTO v_after;

  INSERT INTO public.user_bans (user_id, banned_by, reason, banned_at)
  VALUES (p_target_user_id, p_admin_id, trim(p_reason), now());

  -- Remove from live leaderboard snapshots immediately
  DELETE FROM public.leaderboard_snapshots WHERE user_id = p_target_user_id;

  -- Revoke active Supabase Auth sessions if accessible
  BEGIN
    DELETE FROM auth.sessions WHERE user_id = p_target_user_id;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  INSERT INTO public.admin_audit_logs (
    admin_id, action, target_user_id, target_table, target_record_id, reason, before_data, after_data
  ) VALUES (
    p_admin_id, 'ban_user', p_target_user_id, 'profiles', p_target_user_id, trim(p_reason), v_before, v_after
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_unban_trader(
  p_admin_id uuid,
  p_target_user_id uuid,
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
  IF length(trim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Unban reason is required';
  END IF;

  SELECT to_jsonb(p) INTO v_before FROM public.profiles p WHERE p.id = p_target_user_id;
  IF v_before IS NULL THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  UPDATE public.profiles
  SET is_banned = false,
      banned_at = NULL,
      ban_reason = NULL,
      banned_by = NULL
  WHERE id = p_target_user_id
  RETURNING to_jsonb(profiles.*) INTO v_after;

  UPDATE public.user_bans
  SET unbanned_at = now(),
      unbanned_by = p_admin_id
  WHERE id = (
    SELECT id FROM public.user_bans
    WHERE user_id = p_target_user_id AND unbanned_at IS NULL
    ORDER BY banned_at DESC
    LIMIT 1
  );

  INSERT INTO public.admin_audit_logs (
    admin_id, action, target_user_id, target_table, target_record_id, reason, before_data, after_data
  ) VALUES (
    p_admin_id, 'unban_user', p_target_user_id, 'profiles', p_target_user_id, trim(p_reason), v_before, v_after
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_edit_trade_record(
  p_admin_id uuid,
  p_trade_id uuid,
  p_reason text,
  p_asset text DEFAULT NULL,
  p_direction text DEFAULT NULL,
  p_entry_price numeric DEFAULT NULL,
  p_exit_price numeric DEFAULT NULL,
  p_net_pnl_by_ta jsonb DEFAULT NULL -- [{"trade_account_id": uuid, "net_pnl_amount": numeric}]
)
RETURNS public.trades
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before jsonb;
  v_after jsonb;
  v_trade public.trades;
  v_elem jsonb;
BEGIN
  IF NOT public.is_admin(p_admin_id) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Reason is required for admin trade edits';
  END IF;

  SELECT * INTO v_trade FROM public.trades WHERE id = p_trade_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Trade not found';
  END IF;

  v_before := to_jsonb(v_trade);
  PERFORM set_config('app.admin_override', 'true', true);
  PERFORM set_config('app.admin_override_uid', p_admin_id::text, true);

  UPDATE public.trades
  SET
    asset = COALESCE(NULLIF(trim(p_asset), ''), asset),
    direction = COALESCE(NULLIF(trim(p_direction), ''), direction),
    entry_price = COALESCE(p_entry_price, entry_price),
    exit_price = COALESCE(p_exit_price, exit_price),
    edited_by_admin = true,
    admin_edit_reason = trim(p_reason),
    admin_edited_at = now(),
    admin_edited_by = p_admin_id
  WHERE id = p_trade_id;

  IF p_net_pnl_by_ta IS NOT NULL AND jsonb_typeof(p_net_pnl_by_ta) = 'array' THEN
    FOR v_elem IN SELECT * FROM jsonb_array_elements(p_net_pnl_by_ta)
    LOOP
      UPDATE public.trade_accounts
      SET net_pnl_amount = (v_elem->>'net_pnl_amount')::numeric
      WHERE id = (v_elem->>'trade_account_id')::uuid
        AND trade_id = p_trade_id;
    END LOOP;
  END IF;

  PERFORM public.recalculate_trade_state(p_trade_id);
  PERFORM set_config('app.admin_override', 'false', true);
  PERFORM set_config('app.admin_override_uid', '', true);

  SELECT * INTO v_trade FROM public.trades WHERE id = p_trade_id;
  v_after := to_jsonb(v_trade);

  INSERT INTO public.admin_audit_logs (
    admin_id, action, target_user_id, target_table, target_record_id, reason, before_data, after_data
  ) VALUES (
    p_admin_id, 'edit_trade', v_trade.user_id, 'trades', p_trade_id, trim(p_reason), v_before, v_after
  );

  RETURN v_trade;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_delete_record(
  p_admin_id uuid,
  p_table text,
  p_record_id uuid,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_user uuid;
  v_before jsonb;
BEGIN
  IF NOT public.is_admin(p_admin_id) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Reason is required for admin deletion';
  END IF;

  PERFORM set_config('app.admin_override', 'true', true);
  PERFORM set_config('app.admin_override_uid', p_admin_id::text, true);

  IF p_table = 'trades' THEN
    SELECT user_id, to_jsonb(trades.*) INTO v_target_user, v_before FROM public.trades WHERE id = p_record_id;
    DELETE FROM public.trades WHERE id = p_record_id;
  ELSIF p_table = 'daily_feedback' THEN
    SELECT user_id, to_jsonb(daily_feedback.*) INTO v_target_user, v_before FROM public.daily_feedback WHERE id = p_record_id;
    DELETE FROM public.daily_feedback WHERE id = p_record_id;
  ELSIF p_table = 'discipline_flags' THEN
    SELECT user_id, to_jsonb(discipline_flags.*) INTO v_target_user, v_before FROM public.discipline_flags WHERE id = p_record_id;
    DELETE FROM public.discipline_flags WHERE id = p_record_id;
  ELSIF p_table = 'direct_messages' THEN
    SELECT sender_id, to_jsonb(direct_messages.*) INTO v_target_user, v_before FROM public.direct_messages WHERE id = p_record_id;
    DELETE FROM public.direct_messages WHERE id = p_record_id;
  ELSIF p_table = 'public_messages' THEN
    SELECT user_id, to_jsonb(public_messages.*) INTO v_target_user, v_before FROM public.public_messages WHERE id = p_record_id;
    DELETE FROM public.public_messages WHERE id = p_record_id;
  ELSE
    RAISE EXCEPTION 'Unsupported table for admin deletion: %', p_table;
  END IF;

  PERFORM set_config('app.admin_override', 'false', true);
  PERFORM set_config('app.admin_override_uid', '', true);

  IF v_before IS NULL THEN
    RAISE EXCEPTION 'Record not found';
  END IF;

  INSERT INTO public.admin_audit_logs (
    admin_id, action, target_user_id, target_table, target_record_id, reason, before_data, after_data
  ) VALUES (
    p_admin_id, 'delete_' || p_table, v_target_user, p_table, p_record_id, trim(p_reason), v_before, NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_ban_trader(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_unban_trader(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_edit_trade_record(uuid, uuid, text, text, text, numeric, numeric, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_delete_record(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_ban_trader(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_unban_trader(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_edit_trade_record(uuid, uuid, text, text, text, numeric, numeric, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_delete_record(uuid, text, uuid, text) TO service_role;

-- Optional hourly pg_cron registration for expired chat rows
DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.schedule('chat-cleanup-hourly', '0 * * * *', $sql$SELECT public.run_chat_cleanup_job(now());$sql$);
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $cron$;
