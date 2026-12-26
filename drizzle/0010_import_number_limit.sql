-- An imported task may keep its number only up to a million. Otherwise one odd file could push a board's
-- counter so high that no more tasks could be added.
CREATE OR REPLACE FUNCTION app.number_task() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.import_id IS NOT NULL AND NEW.number BETWEEN 1 AND 1000000 THEN
    UPDATE public.boards b SET next_task_number = greatest(b.next_task_number, NEW.number + 1)
    WHERE b.id = NEW.board_id AND b.workspace_id = NEW.workspace_id;
    RETURN NEW;
  END IF;
  IF NEW.import_id IS NULL THEN
    NEW.created_at := now();
  END IF;
  UPDATE public.boards b SET next_task_number = b.next_task_number + 1
  WHERE b.id = NEW.board_id AND b.workspace_id = NEW.workspace_id
  RETURNING b.next_task_number - 1 INTO NEW.number;
  -- No such board: leave a valid row for the foreign key to refuse.
  NEW.number := coalesce(NEW.number, 0);
  RETURN NEW;
END
$$;
