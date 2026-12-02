-- Progress: how far along something is, 0 to 100, shown as a bar under its
-- card wherever it is (calendar, pinboards, folders, boards). Null: not
-- given. A type can show the bar on all its items by default (projects do).
alter table items add column progress smallint check (progress between 0 and 100);
alter table item_types add column progress boolean not null default false;
update item_types set progress = true where key = 'project';
