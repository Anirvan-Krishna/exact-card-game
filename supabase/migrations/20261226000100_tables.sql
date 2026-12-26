-- =============================================================================
-- 1. TABLES
-- Everything hangs off `rooms` with ON DELETE CASCADE, so deleting a room
-- permanently deletes its players, games, hands, bids and plays.
--
-- Encodings used throughout:
--   seat : 0..3, and seat + 1 is the next player CLOCKWISE.
--   card : 0..51. suit = card / 13 (0 spades, 1 hearts, 2 clubs, 3 diamonds)
--                 rank = card % 13 (0 = two ... 12 = ace, ace is highest)
-- =============================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- Internal helpers live here. The schema is never exposed by the Supabase API.
create schema if not exists private;
revoke all on schema private from public;

create table public.rooms (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique,             -- the 6-character code friends type in
  version    bigint not null default 1,        -- +1 on every visible change
  created_at timestamptz not null default now()
);

create table public.players (
  id           uuid primary key default gen_random_uuid(),
  room_id      uuid not null references public.rooms(id) on delete cascade,
  seat         smallint not null check (seat between 0 and 3),
  nickname     text not null check (char_length(nickname) between 1 and 16),
  pin_hash     text not null,                  -- bcrypt; the PIN itself is never stored
  -- The temporary (anonymous) login controlling this seat. NULL after "Leave".
  user_id      uuid unique references auth.users(id) on delete set null,
  connected    boolean not null default true,  -- false after 20 s without a heartbeat
  has_left     boolean not null default false, -- true after "Leave", or 2 min of silence
  last_seen    timestamptz not null default now(),
  failed_pins  smallint not null default 0,
  locked_until timestamptz,
  unique (room_id, seat)
);
create unique index players_nickname_per_room on public.players (room_id, lower(nickname));

create table public.games (
  id           uuid primary key default gen_random_uuid(),
  room_id      uuid not null references public.rooms(id) on delete cascade,
  number       int not null,                   -- 1, 2, 3 ... within the room
  phase        text not null default 'bidding'
               check (phase in ('bidding', 'trump', 'playing', 'finished')),
  first_bidder smallint not null check (first_bidder between 0 and 3),
  turn_seat    smallint check (turn_seat between 0 and 3), -- NULL once finished
  trump_seat   smallint check (trump_seat between 0 and 3),-- who chooses trump
  trump        smallint check (trump between 0 and 3),
  round_no     smallint not null default 1 check (round_no between 1 and 13),
  created_at   timestamptz not null default now(),
  unique (room_id, number)
);

-- Cards still held. A row is deleted when its card is played.
create table public.hands (
  game_id uuid not null references public.games(id) on delete cascade,
  seat    smallint not null check (seat between 0 and 3),
  card    smallint not null check (card between 0 and 51),
  primary key (game_id, card)
);

create table public.bids (
  game_id    uuid not null references public.games(id) on delete cascade,
  seat       smallint not null check (seat between 0 and 3),
  bid        smallint not null check (bid between 0 and 13),
  rounds_won smallint not null default 0,
  primary key (game_id, seat)
);

create table public.plays (
  game_id   uuid not null references public.games(id) on delete cascade,
  round_no  smallint not null check (round_no between 1 and 13),
  position  smallint not null check (position between 1 and 4), -- 1 = led the round
  seat      smallint not null check (seat between 0 and 3),
  card      smallint not null check (card between 0 and 51),
  is_winner boolean not null default false,
  primary key (game_id, round_no, position),
  unique (game_id, round_no, seat),
  unique (game_id, card)
);

-- -----------------------------------------------------------------------------
-- Lock the tables. Row level security is on with NO policies, and the API roles
-- have no privileges: a browser can only call the functions in later files.
-- This is what keeps other players' cards secret.
-- -----------------------------------------------------------------------------
alter table public.rooms   enable row level security;
alter table public.players enable row level security;
alter table public.games   enable row level security;
alter table public.hands   enable row level security;
alter table public.bids    enable row level security;
alter table public.plays   enable row level security;

revoke all on public.rooms, public.players, public.games,
              public.hands, public.bids, public.plays
  from public, anon, authenticated;
