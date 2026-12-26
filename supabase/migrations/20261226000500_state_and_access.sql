-- =============================================================================
-- 5. WHAT A BROWSER MAY SEE, AND WHO MAY CALL WHAT
-- =============================================================================

-- The caller's personal view of the room, or NULL if they have no seat.
-- Other players' cards appear only as a COUNT.
create function public.get_state() returns jsonb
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
                  'connected', connected, 'hasLeft', has_left) order by seat)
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

-- Realtime: only members may listen to a room's private channel. There is no
-- INSERT policy, so browsers cannot send messages on it at all.
create function public.can_listen(p_topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.players
                  where user_id = auth.uid() and 'room:' || room_id::text = p_topic);
$$;

create policy "room members can listen" on realtime.messages
  for select to authenticated using (public.can_listen(realtime.topic()));

-- Postgres lets everyone execute new functions by default. Close that, then open
-- exactly the functions the app needs, for signed-in (anonymous login) users.
revoke all on all functions in schema private from public, anon, authenticated;

revoke all on function
  public.create_room(text, text), public.join_room(text, text, text), public.heartbeat(),
  public.leave_room(), public.start_game(), public.place_bid(int), public.choose_trump(int),
  public.play_card(int), public.get_state(), public.can_listen(text)
  from public, anon;
grant execute on function
  public.create_room(text, text), public.join_room(text, text, text), public.heartbeat(),
  public.leave_room(), public.start_game(), public.place_bid(int), public.choose_trump(int),
  public.play_card(int), public.get_state(), public.can_listen(text)
  to authenticated;
