-- Contract: nothing deletes several entries at once anymore (the app stopped
-- calling it in the release before this one).
DROP FUNCTION public.delete_entries(uuid, uuid[]);
