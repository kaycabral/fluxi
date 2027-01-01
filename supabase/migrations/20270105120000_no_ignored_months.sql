-- "Ignored" months are gone: an old import left some occurrences skipped without
-- having been deleted, and nothing shows them anymore. They count again; from
-- here on the only month out of a series is one that was deleted.

-- An undo from before would bring the mark back (and be refused below).
DELETE FROM public.undo_snapshots
WHERE entry_overrides @> '[{"skipped": true, "deleted": false}]';

-- Only the mark: without it there is nothing to override.
DELETE FROM public.entry_overrides
WHERE skipped AND NOT deleted AND amount_cents IS NULL AND day IS NULL;

UPDATE public.entry_overrides SET skipped = false
WHERE skipped AND NOT deleted;

-- With "deleted is skipped", the two columns now always say the same.
ALTER TABLE public.entry_overrides
  ADD CONSTRAINT entry_overrides_skipped_is_deleted CHECK (NOT skipped OR deleted);
