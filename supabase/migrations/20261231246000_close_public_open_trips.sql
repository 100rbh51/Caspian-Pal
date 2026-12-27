-- Caspian Pal: removes caspian_public_open_trips().
--
-- 20261231244000 added it for a website section that listed open trips to signed-out visitors.
-- That website change was reverted, so nothing calls the function any more, and a function that
-- signed-out visitors can run should not stay around unused. Dropping it closes that door; no
-- table, row or other function changes.
--
-- Safe to re-run.

drop function if exists public.caspian_public_open_trips();

notify pgrst, 'reload schema';
