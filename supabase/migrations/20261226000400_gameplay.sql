-- =============================================================================
-- 4. GAME RULES (called from the browser)
-- These functions are the only way to change a game, and they check everything.
-- The app repeats some rules, but only to dim illegal choices.
-- =============================================================================

-- Shuffles and deals. Any seated player may press "Deal" when all 4 are present.
create function public.start_game() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me public.players := private.lock_my_seat();
  v_number int;
  v_first int;
  v_game uuid;
  deck int[];
begin
  if (select count(*) from public.players
       where room_id = me.room_id and connected and not has_left
         and last_seen >= now() - interval '20 seconds') < 4 then
    raise exception 'need_four_players';
  end if;
  if exists (select 1 from public.games where room_id = me.room_id and phase <> 'finished') then
    raise exception 'game_in_progress';
  end if;
  select coalesce(max(number), 0) + 1 into v_number from public.games where room_id = me.room_id;
  v_first := (v_number - 1) % 4;                 -- first bidder moves clockwise each game

  insert into public.games (room_id, number, first_bidder, turn_seat)
  values (me.room_id, v_number, v_first, v_first) returning id into v_game;

  deck := private.shuffled_deck();
  insert into public.hands (game_id, seat, card) -- one card at a time, clockwise
  select v_game, (v_first + i - 1) % 4, deck[i] from generate_series(1, 52) i;

  perform private.touch_room(me.room_id);
end $$;

create function public.place_bid(p_bid int) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me public.players := private.lock_my_seat();
  g public.games := private.active_game(me, 'bidding');
  v_count int;
  v_sum int;
  v_top int;
begin
  if g.turn_seat <> me.seat then raise exception 'not_your_turn'; end if;
  if p_bid is null or p_bid not between 0 and 13 then raise exception 'bad_bid'; end if;

  select count(*), coalesce(sum(bid), 0) into v_count, v_sum from public.bids where game_id = g.id;
  if v_count = 3 and v_sum + p_bid = 13 then raise exception 'bid_total_13'; end if;
  insert into public.bids (game_id, seat, bid) values (g.id, me.seat, p_bid);

  if v_count < 3 then
    update public.games set turn_seat = (me.seat + 1) % 4 where id = g.id;
  else
    -- Highest bid chooses trump; a tie goes to whoever bid it first.
    select seat into v_top from public.bids where game_id = g.id
     order by bid desc, (seat - g.first_bidder + 4) % 4 limit 1;
    update public.games set phase = 'trump', trump_seat = v_top, turn_seat = v_top where id = g.id;
  end if;
  perform private.touch_room(me.room_id);
end $$;

create function public.choose_trump(p_suit int) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me public.players := private.lock_my_seat();
  g public.games := private.active_game(me, 'trump');
begin
  if g.turn_seat <> me.seat then raise exception 'not_your_turn'; end if;
  if p_suit is null or p_suit not between 0 and 3 then raise exception 'bad_suit'; end if;
  -- The first BIDDER leads round 1, whoever chose trump.
  update public.games set trump = p_suit, phase = 'playing', turn_seat = first_bidder where id = g.id;
  perform private.touch_room(me.room_id);
end $$;

create function public.play_card(p_card int) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me public.players := private.lock_my_seat();
  g public.games := private.active_game(me, 'playing');
  v_count int;
  v_led int;
  v_winner int;
begin
  if g.turn_seat <> me.seat then raise exception 'not_your_turn'; end if;
  if not exists (select 1 from public.hands
                  where game_id = g.id and seat = me.seat and card = p_card) then
    raise exception 'not_your_card';
  end if;

  select count(*), min(card / 13) filter (where position = 1) into v_count, v_led
    from public.plays where game_id = g.id and round_no = g.round_no;
  if v_count > 0 and p_card / 13 <> v_led
     and exists (select 1 from public.hands
                  where game_id = g.id and seat = me.seat and card / 13 = v_led) then
    raise exception 'must_follow_suit';
  end if;

  delete from public.hands where game_id = g.id and card = p_card;
  insert into public.plays (game_id, round_no, position, seat, card)
  values (g.id, g.round_no, v_count + 1, me.seat, p_card);
  v_led := coalesce(v_led, p_card / 13);

  if v_count < 3 then
    update public.games set turn_seat = (me.seat + 1) % 4 where id = g.id;
  else
    -- Highest trump wins; without a trump, the highest card of the suit led.
    select seat into v_winner from public.plays
     where game_id = g.id and round_no = g.round_no and card / 13 in (g.trump, v_led)
     order by (card / 13 = g.trump) desc, card % 13 desc limit 1;
    update public.plays set is_winner = true
     where game_id = g.id and round_no = g.round_no and seat = v_winner;
    update public.bids set rounds_won = rounds_won + 1 where game_id = g.id and seat = v_winner;
    if g.round_no = 13 then
      update public.games set phase = 'finished', turn_seat = null where id = g.id;
    else
      update public.games set round_no = round_no + 1, turn_seat = v_winner where id = g.id;
    end if;
  end if;
  perform private.touch_room(me.room_id);
end $$;
