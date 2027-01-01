-- =============================================================================
-- Computer players. A bot is a seat with no login. The `bot-turn` function (which
-- holds the service key) reads the bot's own view and sends its move; the move then
-- goes through the same rule functions as a person's. Browsers can add and remove
-- bots, but can never read a bot's cards or move for it.
-- =============================================================================
alter table public.players add column is_bot boolean not null default false;

-- Bots never go quiet, so they never pause a game.
create or replace function private.refresh_presence(p_room uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare n int; total int := 0;
begin
  update public.players set last_seen = now() where room_id = p_room and is_bot;
  update public.players set connected = false
   where room_id = p_room and connected and last_seen < now() - interval '20 seconds';
  get diagnostics n = row_count; total := total + n;
  update public.players set has_left = true, connected = false
   where room_id = p_room and not has_left and last_seen < now() - interval '2 minutes';
  get diagnostics n = row_count; total := total + n;
  -- Before the first game there is nothing to come back to: free the seat.
  delete from public.players p
   where p.room_id = p_room and p.has_left
     and not exists (select 1 from public.games g where g.room_id = p_room);
  get diagnostics n = row_count; total := total + n;
  return total > 0;
end $$;

-- As before, but inside bot_move() the seat is the bot's. Only bot_move() sets
-- 'exact.bot_player', for its own transaction; browsers have no way to set it.
create or replace function private.lock_my_seat() returns public.players
language plpgsql volatile security definer set search_path = '' as $$
declare
  me public.players;
  v_room uuid;
  v_bot uuid := nullif(current_setting('exact.bot_player', true), '')::uuid;
begin
  select room_id into v_room from public.players
   where case when v_bot is null then user_id = auth.uid() else id = v_bot and is_bot end;
  if v_room is null then raise exception 'not_member'; end if;
  perform 1 from public.rooms where id = v_room for update;
  update public.players set last_seen = now() where room_id = v_room and is_bot;
  -- Read again under the lock: the seat may have changed while waiting.
  select * into me from public.players
   where room_id = v_room
     and case when v_bot is null then user_id = auth.uid() else id = v_bot and is_bot end;
  if me.id is null then raise exception 'not_member'; end if;
  return me;
end $$;

-- A room with only bots left is empty: these two now count people only.
create or replace function public.leave_room() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare me public.players := private.lock_my_seat();
begin
  update public.players set has_left = true, connected = false, user_id = null where id = me.id;
  delete from auth.users where id = me.user_id and is_anonymous;
  perform private.refresh_presence(me.room_id);
  if exists (select 1 from public.players where room_id = me.room_id and not has_left and not is_bot) then
    perform private.touch_room(me.room_id);
  else
    perform private.delete_room(me.room_id);
  end if;
end $$;

create or replace function private.sweep() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare r record;
begin
  for r in select id from public.rooms for update skip locked loop
    perform private.refresh_presence(r.id);
    if not exists (select 1 from public.players where room_id = r.id and not has_left and not is_bot) then
      perform private.delete_room(r.id);
    end if;
  end loop;
  delete from auth.users u
   where u.is_anonymous and u.created_at < now() - interval '1 day'
     and not exists (select 1 from public.players p where p.user_id = u.id);
end $$;

-- The same view as before, plus which players are bots.
create or replace function public.get_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.players;
  r public.rooms;
  g public.games;
  v_game jsonb;
begin
  select * into me from public.players where user_id = auth.uid();
  if me.id is null then return null; end if;
  select * into r from public.rooms where id = me.room_id;
  select * into g from public.games where room_id = r.id order by number desc limit 1;

  if g.id is not null then
    v_game := jsonb_build_object(
      'number', g.number, 'phase', g.phase, 'firstBidder', g.first_bidder,
      'turnSeat', g.turn_seat, 'trumpSeat', g.trump_seat, 'trump', g.trump,
      'roundNo', g.round_no,
      -- Spades, hearts, clubs, diamonds; ace down to two within each suit.
      'hand', coalesce((select jsonb_agg(card order by card / 13, card % 13 desc)
                          from public.hands where game_id = g.id and seat = me.seat), '[]'),
      'handCounts', (select jsonb_agg((select count(*) from public.hands h
                                        where h.game_id = g.id and h.seat = s) order by s)
                       from generate_series(0, 3) s),
      'bids', (select jsonb_agg((select b.bid from public.bids b
                                  where b.game_id = g.id and b.seat = s) order by s)
                 from generate_series(0, 3) s),
      'roundsWon', (select jsonb_agg(coalesce((select b.rounds_won from public.bids b
                                  where b.game_id = g.id and b.seat = s), 0) order by s)
                 from generate_series(0, 3) s),
      -- The middle cards, plus the previous round so its result can be shown.
      'plays', coalesce((select jsonb_agg(jsonb_build_object(
                   'round', p.round_no, 'seat', p.seat, 'card', p.card, 'winner', p.is_winner)
                   order by p.round_no, p.position)
                 from public.plays p
                where p.game_id = g.id and p.round_no >= g.round_no - 1), '[]'));
  end if;

  return jsonb_build_object(
    'roomId', r.id, 'code', r.code, 'version', r.version, 'mySeat', me.seat,
    'players', (select jsonb_agg(jsonb_build_object(
                  'seat', seat, 'nickname', nickname,
                  'connected', connected, 'hasLeft', has_left, 'isBot', is_bot) order by seat)
                from public.players where room_id = r.id),
    'game', v_game,
    'history', coalesce((select jsonb_agg(jsonb_build_object(
                  'number', h.number, 'trump', h.trump,
                  'bids', (select jsonb_agg(b.bid order by b.seat)
                             from public.bids b where b.game_id = h.id),
                  'roundsWon', (select jsonb_agg(b.rounds_won order by b.seat)
                             from public.bids b where b.game_id = h.id)) order by h.number)
                from public.games h where h.room_id = r.id and h.phase = 'finished'), '[]'));
end $$;

-- ---------- called from the browser, before the first game only ----------
create function public.add_bot(p_seat int) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me public.players := private.lock_my_seat();
  v_name text;
begin
  if exists (select 1 from public.games where room_id = me.room_id) then
    raise exception 'game_in_progress';
  end if;
  if p_seat is null or p_seat not between 0 and 3 then raise exception 'bad_seat'; end if;
  perform private.refresh_presence(me.room_id);
  if exists (select 1 from public.players where room_id = me.room_id and seat = p_seat) then
    raise exception 'seat_taken';
  end if;
  select n into v_name
    from unnest(array['Asha (bot)', 'Ben (bot)', 'Chen (bot)', 'Dev (bot)']) with ordinality t(n, i)
   where not exists (select 1 from public.players
                      where room_id = me.room_id and lower(nickname) = lower(n))
   order by i limit 1;
  -- The PIN is a random value nobody knows, so nobody can log in as the bot.
  insert into public.players (room_id, seat, nickname, pin_hash, is_bot)
  values (me.room_id, p_seat, v_name,
          extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')), true);
  perform private.touch_room(me.room_id);
end $$;

create function public.remove_bot(p_seat int) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare me public.players := private.lock_my_seat();
begin
  if exists (select 1 from public.games where room_id = me.room_id) then
    raise exception 'game_in_progress';
  end if;
  delete from public.players where room_id = me.room_id and seat = p_seat and is_bot;
  if found then perform private.touch_room(me.room_id); end if;
end $$;

-- ---------- called by the bot-turn function only ----------
-- If it is a bot's turn and nobody is missing: what that bot may see, which is its
-- own cards and every card played so far. (The bot then "forgets" some by itself.)
create function public.bot_view(p_room uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  g public.games;
  v_version bigint;
begin
  select version into v_version from public.rooms where id = p_room;
  select * into g from public.games where room_id = p_room and phase <> 'finished';
  if g.id is null
     or not exists (select 1 from public.players
                     where room_id = p_room and seat = g.turn_seat and is_bot)
     or (select count(*) from public.players
          where room_id = p_room and connected and not has_left) < 4 then
    return null;
  end if;
  return jsonb_build_object(
    'version', v_version, 'seat', g.turn_seat,
    'seed', ('x' || substr(md5(g.id::text), 1, 7))::bit(28)::int, -- the same for the whole game
    'game', jsonb_build_object(
      'number', g.number, 'phase', g.phase, 'firstBidder', g.first_bidder,
      'trump', g.trump, 'roundNo', g.round_no,
      'hand', (select jsonb_agg(card order by card / 13, card % 13 desc)
                 from public.hands where game_id = g.id and seat = g.turn_seat),
      'handCounts', (select jsonb_agg((select count(*) from public.hands h
                                        where h.game_id = g.id and h.seat = s) order by s)
                       from generate_series(0, 3) s),
      'bids', (select jsonb_agg((select b.bid from public.bids b
                                  where b.game_id = g.id and b.seat = s) order by s)
                 from generate_series(0, 3) s),
      'roundsWon', (select jsonb_agg(coalesce((select b.rounds_won from public.bids b
                                  where b.game_id = g.id and b.seat = s), 0) order by s)
                 from generate_series(0, 3) s),
      'plays', coalesce((select jsonb_agg(jsonb_build_object(
                   'round', p.round_no, 'seat', p.seat, 'card', p.card)
                   order by p.round_no, p.position)
                 from public.plays p where p.game_id = g.id), '[]')));
end $$;

-- Makes the move, unless the room has changed since bot_view(): several browsers may
-- ask for the same turn, and only the first one counts.
create function public.bot_move(p_room uuid, p_version bigint, p_move int) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  g public.games;
  v_bot uuid;
begin
  perform 1 from public.rooms where id = p_room and version = p_version for update;
  if not found then return false; end if;
  select * into g from public.games where room_id = p_room and phase <> 'finished';
  select id into v_bot from public.players where room_id = p_room and seat = g.turn_seat and is_bot;
  if v_bot is null then return false; end if;
  perform set_config('exact.bot_player', v_bot::text, true);
  case g.phase
    when 'bidding' then perform public.place_bid(p_move);
    when 'trump'   then perform public.choose_trump(p_move);
    else                perform public.play_card(p_move);
  end case;
  perform set_config('exact.bot_player', '', true);
  return true;
end $$;

revoke all on function public.add_bot(int), public.remove_bot(int), public.bot_view(uuid),
  public.bot_move(uuid, bigint, int) from public, anon, authenticated;
grant execute on function public.add_bot(int), public.remove_bot(int) to authenticated;
grant execute on function public.bot_view(uuid), public.bot_move(uuid, bigint, int) to service_role;
