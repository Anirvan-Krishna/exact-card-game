-- =============================================================================
-- 3. ROOMS AND LOGIN (called from the browser)
-- A visitor first gets an anonymous Supabase login. Nickname + PIN then ties that
-- login to a seat, and can later move the seat to a new login or device.
-- =============================================================================

create function private.check_credentials(p_nickname text, p_pin text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_name text := btrim(regexp_replace(coalesce(p_nickname, ''), '\s+', ' ', 'g'));
begin
  if auth.uid() is null or not exists (select 1 from auth.users where id = auth.uid()) then
    raise exception 'stale_session';   -- the app signs in again and retries
  end if;
  if char_length(v_name) not between 1 and 16 then raise exception 'bad_nickname'; end if;
  if coalesce(p_pin, '') !~ '^[0-9]{4,8}$' then raise exception 'bad_pin_format'; end if;
  if exists (select 1 from public.players where user_id = auth.uid()) then
    raise exception 'already_in_room';
  end if;
  return v_name;
end $$;

create function public.create_room(p_nickname text, p_pin text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_name text := private.check_credentials(p_nickname, p_pin);
  r public.rooms;
begin
  insert into public.rooms (code) values (private.new_room_code()) returning * into r;
  insert into public.players (room_id, seat, nickname, pin_hash, user_id)
  values (r.id, 0, v_name, extensions.crypt(p_pin, extensions.gen_salt('bf')), auth.uid());
  return jsonb_build_object('ok', true, 'code', r.code);
end $$;

-- Takes a free seat, or returns a player to the seat they already own.
-- Wrong PINs are RETURNED rather than raised: raising would roll back the counter
-- that locks a seat for 5 minutes after 5 wrong attempts.
create function public.join_room(p_code text, p_nickname text, p_pin text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_name text := private.check_credentials(p_nickname, p_pin);
  v_room uuid;
  p public.players;
  v_old_user uuid;
  v_seat int;
begin
  select id into v_room from public.rooms where code = upper(btrim(p_code)) for update;
  if v_room is null then raise exception 'room_not_found'; end if;
  perform private.refresh_presence(v_room);

  select * into p from public.players
   where room_id = v_room and lower(nickname) = lower(v_name);

  if p.id is not null then                                   -- returning player
    if p.locked_until > now() then
      return jsonb_build_object('ok', false, 'error', 'pin_locked');
    end if;
    if p.pin_hash <> extensions.crypt(p_pin, p.pin_hash) then
      update public.players set
        failed_pins  = case when failed_pins >= 4 then 0 else failed_pins + 1 end,
        locked_until = case when failed_pins >= 4 then now() + interval '5 minutes' end
       where id = p.id;
      return jsonb_build_object('ok', false, 'error', 'wrong_pin');
    end if;
    v_old_user := p.user_id;
    update public.players set user_id = auth.uid(), connected = true, has_left = false,
           last_seen = now(), failed_pins = 0, locked_until = null
     where id = p.id;
    delete from auth.users where id = v_old_user and is_anonymous;  -- old device
  else                                                       -- new player
    select min(s) into v_seat from generate_series(0, 3) s
     where not exists (select 1 from public.players where room_id = v_room and seat = s);
    if v_seat is null then raise exception 'room_full'; end if;
    insert into public.players (room_id, seat, nickname, pin_hash, user_id)
    values (v_room, v_seat, v_name, extensions.crypt(p_pin, extensions.gen_salt('bf')), auth.uid());
  end if;

  perform private.touch_room(v_room);
  return jsonb_build_object('ok', true);
end $$;

-- Sent every few seconds by each open browser. It keeps the caller present and
-- notices when somebody else has gone quiet. Returns NULL if the caller has no seat.
create function public.heartbeat() returns bigint
language plpgsql volatile security definer set search_path = '' as $$
declare
  me public.players;
  v_changed boolean;
begin
  if not exists (select 1 from public.players where user_id = auth.uid()) then return null; end if;
  me := private.lock_my_seat();
  update public.players set last_seen = now(), connected = true, has_left = false where id = me.id;
  v_changed := private.refresh_presence(me.room_id);
  if v_changed or not me.connected or me.has_left then
    perform private.touch_room(me.room_id);
  end if;
  return (select version from public.rooms where id = me.room_id);
end $$;

-- Leaving takes effect at once. The last one out deletes the room.
create function public.leave_room() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare me public.players := private.lock_my_seat();
begin
  update public.players set has_left = true, connected = false, user_id = null where id = me.id;
  delete from auth.users where id = me.user_id and is_anonymous;
  perform private.refresh_presence(me.room_id);
  if exists (select 1 from public.players where room_id = me.room_id and not has_left) then
    perform private.touch_room(me.room_id);
  else
    perform private.delete_room(me.room_id);
  end if;
end $$;

-- Run every minute by the scheduler: removes rooms where everybody just closed
-- their tab, and temporary logins that never took a seat.
create function private.sweep() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare r record;
begin
  for r in select id from public.rooms for update skip locked loop
    perform private.refresh_presence(r.id);
    if not exists (select 1 from public.players where room_id = r.id and not has_left) then
      perform private.delete_room(r.id);
    end if;
  end loop;
  delete from auth.users u
   where u.is_anonymous and u.created_at < now() - interval '1 day'
     and not exists (select 1 from public.players p where p.user_id = u.id);
end $$;
