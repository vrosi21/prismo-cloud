-- Reminders and push notifications, like Google Calendar's.
--
-- reminders: minutes before an item starts to remind of it (0 = at its
-- time; an item with a day but no time starts at 09:00). Null: the default
-- (its calendar's, else 10 minutes before a timed event, at the time of a
-- timed task, 09:00 on the day for the rest). Empty: no reminder.
alter table items add column reminders integer[];
alter table calendars add column reminders integer[];

-- A browser or installed app that gets the notifications (Web Push).
create table push_subscriptions (
    id          uuid primary key default uuidv7(),
    owner_id    uuid not null references users (id) on delete cascade,
    endpoint    text not null unique check (endpoint like 'https://%' and char_length(endpoint) <= 1000),
    p256dh      text not null check (char_length(p256dh) between 40 and 200),
    auth        text not null check (char_length(auth) between 10 and 100),
    label       text not null default '' check (char_length(label) <= 60),
    created_at  timestamptz not null default now(),
    failures    integer not null default 0
);
create index push_subscriptions_owner_idx on push_subscriptions (owner_id);

-- Per owner: the time zone the days and times are in, and the morning brief
-- (null: none) with the last day it went out.
create table push_settings (
    owner_id    uuid primary key references users (id) on delete cascade,
    time_zone   text not null default 'UTC' check (char_length(time_zone) between 1 and 60),
    brief_at    time default '07:00',
    brief_last  date
);

-- What was sent, so each reminder goes out once.
create table push_sent (
    owner_id    uuid not null references users (id) on delete cascade,
    item_id     uuid not null,
    occurs_at   timestamptz not null,
    offset_min  integer not null,
    sent_at     timestamptz not null default now(),
    primary key (item_id, occurs_at, offset_min)
);

-- One-off notifications for later: "snooze 10 min".
create table push_queue (
    id          uuid primary key default uuidv7(),
    owner_id    uuid not null references users (id) on delete cascade,
    item_id     uuid,
    due_at      timestamptz not null,
    title       text not null check (char_length(title) between 1 and 200),
    body        text not null default '' check (char_length(body) <= 500)
);
create index push_queue_due_idx on push_queue (due_at);

-- Secrets the server makes for itself on first start (the Web Push key).
create table app_secrets (
    name   text primary key,
    value  text not null
);
