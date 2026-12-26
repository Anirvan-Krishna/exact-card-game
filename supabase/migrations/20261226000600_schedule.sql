-- =============================================================================
-- 6. CLEAN-UP SCHEDULE
-- Runs the sweep once a minute. (Skipped by the local tests, which have no
-- scheduler and call private.sweep() directly.)
-- =============================================================================
create extension if not exists pg_cron;
select cron.schedule('sweep-rooms', '* * * * *', 'select private.sweep()');
