-- Types of tickets (the "type:<key>" tag on an item): what the owner calls
-- them, their colour, how a card of that type is drawn, and the chapter of
-- a notebook its notes go under. Made and changed by the owner; the first
-- read fills in the usual ones (api/types.go).
create table item_types (
    owner_id  uuid not null references users (id) on delete cascade,
    key       text not null check (key ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
    name      text not null check (char_length(name) between 1 and 40),
    color     smallint check (color between 1 and 6),
    style     text not null default 'bar' check (style in ('bar', 'fill', 'outline', 'underline', 'dot')),
    chapter   text not null default '' check (char_length(chapter) <= 40),
    sort      integer not null default 0,
    primary key (owner_id, key)
);
