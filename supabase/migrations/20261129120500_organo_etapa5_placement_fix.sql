-- Fix: FOR loop variable in PL/pgSQL is INTEGER; cast explicitly to SMALLINT
CREATE OR REPLACE FUNCTION public.organo_find_matrix_placement(
  p_root_sponsor_id INTEGER,
  p_matrix_width INTEGER DEFAULT 3,
  p_max_depth INTEGER DEFAULT 15
)
RETURNS TABLE(target_parent_id INTEGER, target_slot SMALLINT)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_pref TEXT;
  v_slot_idx INTEGER;
  v_curr_id INTEGER;
  v_child_id INTEGER;
  v_depth INTEGER := 0;
  v_queue INTEGER[];
  v_next_queue INTEGER[];
  v_slot INTEGER;
  v_node INTEGER;
BEGIN
  IF p_root_sponsor_id IS NULL THEN
    RETURN QUERY SELECT NULL::INTEGER, NULL::SMALLINT;
    RETURN;
  END IF;

  IF COALESCE(p_matrix_width, 3) <= 0 THEN
    RETURN QUERY SELECT p_root_sponsor_id, NULL::SMALLINT;
    RETURN;
  END IF;

  v_pref := public.organo_get_leg_preference(p_root_sponsor_id);

  IF v_pref IN ('left', 'center', 'right') THEN
    v_slot_idx := CASE v_pref WHEN 'left' THEN 0 WHEN 'center' THEN 1 ELSE 2 END;
    IF v_slot_idx >= p_matrix_width THEN
      v_slot_idx := p_matrix_width - 1;
    END IF;

    v_curr_id := p_root_sponsor_id;
    v_depth := 0;
    WHILE v_depth <= p_max_depth LOOP
      SELECT a.id INTO v_child_id
      FROM public.affiliates a
      WHERE a.sponsor_id = v_curr_id
        AND a.position_slot = v_slot_idx
        AND a.is_active = true
      ORDER BY a.created_at ASC
      LIMIT 1;

      IF v_child_id IS NULL THEN
        RETURN QUERY SELECT v_curr_id, v_slot_idx::SMALLINT;
        RETURN;
      END IF;

      v_curr_id := v_child_id;
      v_depth := v_depth + 1;
    END LOOP;
  END IF;

  v_queue := ARRAY[p_root_sponsor_id];
  v_depth := 0;
  WHILE array_length(v_queue, 1) > 0 AND v_depth <= p_max_depth LOOP
    v_next_queue := ARRAY[]::INTEGER[];
    FOREACH v_node IN ARRAY v_queue LOOP
      FOR v_slot IN 0..(p_matrix_width - 1) LOOP
        SELECT a.id INTO v_child_id
        FROM public.affiliates a
        WHERE a.sponsor_id = v_node
          AND a.position_slot = v_slot
          AND a.is_active = true
        LIMIT 1;

        IF v_child_id IS NULL THEN
          RETURN QUERY SELECT v_node, v_slot::SMALLINT;
          RETURN;
        ELSE
          v_next_queue := array_append(v_next_queue, v_child_id);
        END IF;
      END LOOP;
    END LOOP;
    v_queue := v_next_queue;
    v_depth := v_depth + 1;
  END LOOP;

  RETURN QUERY SELECT p_root_sponsor_id, 0::SMALLINT;
END;
$$;
