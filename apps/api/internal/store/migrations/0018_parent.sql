-- A ticket can sit under another one: the steps of a project. Only tasks
-- and events take part; the API keeps it to the owner's own items and
-- refuses a loop. Deleting the parent for good lets its steps go free.
alter table items add column parent_id uuid references items (id) on delete set null;
alter table items add constraint items_parent_not_self check (parent_id <> id);
create index items_parent on items (parent_id) where parent_id is not null;
