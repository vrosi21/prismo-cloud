-- Events can be ticked off too (a repeating one per day, in its
-- exceptions). Migration 0009 said "a status if and only if a task"; now
-- a task always has one, an event may, notebooks and boards never do.
-- That old check has no name of its own, so it is found by what it says.
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'items'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%= (status IS NOT NULL)%'
  loop
    execute format('alter table items drop constraint %I', c);
  end loop;
end $$;

alter table items add constraint items_task_has_status check (kind <> 'task' or status is not null);
alter table items add constraint items_status_kinds check (status is null or kind in ('task', 'event'));
