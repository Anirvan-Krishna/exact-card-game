-- =============================================================================
-- 2. INTERNAL HELPERS (schema `private`, not callable from a browser)
-- Every function sets an empty search_path, so names are always fully qualified.
-- =============================================================================

-- Uniform random integer in [0, n) from the cryptographic generator.
-- Values in the incomplete last bucket are rejected, which avoids modulo bias.
create function private.random_int(n int) returns int
language plpgsql volatile set search_path = '' as $$
declare
  span constant bigint := 4294967296;  -- 2^32
  v bigint;
begin
  loop
    v := ('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint;
    if v < span - (span % n) then
      return (v % n)::int;
    end if;
  end loop;
end $$;

-- Fisher-Yates shuffle of the 52 cards.
create function private.shuffled_deck() returns int[]
language plpgsql volatile set search_path = '' as $$
declare
  deck int[] := array(select generate_series(0, 51));
  j int;
  tmp int;
begin
  for i in reverse 52..2 loop
    j := 1 + private.random_int(i);
    tmp := deck[i]; deck[i] := deck[j]; deck[j] := tmp;
  end loop;
  return deck;
end $$;

-- Six characters, without look-alikes (0/O, 1/I/L).
create function private.new_room_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text;
begin
  loop
    v_code := '';
    for i in 1..6 loop
      v_code := v_code || substr(alphabet, 1 + private.random_int(length(alphabet)), 1);
    end loop;
    exit when not exists (select 1 from public.rooms r where r.code = v_code);
  end loop;
  return v_code;
end $$;

-- Records a visible change and tells the room about it. The message carries only
-- a version number, never cards; each browser then fetches its own view.
create function private.touch_room(p_room uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v bigint;
begin
  update public.rooms set version = version + 1 where id = p_room returning version into v;
  perform realtime.send(jsonb_build_object('version', v), 'state_changed',
                        'room:' || p_room::text, true);
end $$;

-- Finds the caller's seat and locks the room, so changes to one room happen
-- strictly one at a time. Every function that writes starts here.
create function private.lock_my_seat() returns public.players
language plpgsql volatile security definer set search_path = '' as $$
declare
  me public.players;
  v_room uuid;
begin
  select room_id into v_room from public.players where user_id = auth.uid();
  if v_room is null then raise exception 'not_member'; end if;
  perform 1 from public.rooms where id = v_room for update;
  -- Read again under the lock: the seat may have changed while waiting.
  select * into me from public.players where user_id = auth.uid() and room_id = v_room;
  if me.id is null then raise exception 'not_member'; end if;
  return me;
end $$;

-- Applies the time limits: 20 s of silence pauses the game, 2 min counts as
-- leaving. Returns true if anything changed. Caller must hold the room lock.
create function private.refresh_presence(p_room uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare n int; total int := 0;
begin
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

-- Permanently deletes a room (cascade) and its players' temporary logins.
create function private.delete_room(p_room uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_users uuid[];
begin
  select array_agg(user_id) into v_users
    from public.players where room_id = p_room and user_id is not null;
  delete from public.rooms where id = p_room;
  delete from auth.users where id = any(v_users) and is_anonymous;
end $$;

-- Locks the caller's room and returns its unfinished game, refusing while anyone
-- is missing. Used by all three in-game moves.
create function private.active_game(me public.players, p_phase text) returns public.games
language plpgsql volatile security definer set search_path = '' as $$
declare g public.games;
begin
  update public.players set last_seen = now(), connected = true, has_left = false
   where id = me.id;
  if (select count(*) from public.players
       where room_id = me.room_id and connected and not has_left
         and last_seen >= now() - interval '20 seconds') < 4 then
    raise exception 'game_paused';
  end if;
  select * into g from public.games where room_id = me.room_id and phase <> 'finished';
  if g.id is null or g.phase <> p_phase then raise exception 'wrong_phase'; end if;
  return g;
end $$;
