-- =============================================================================
-- Live video (optional). Tells the `video-token` function which room and seat the
-- caller holds, and which seats are still occupied. Read-only; no cards involved.
-- =============================================================================
create function public.video_access() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me public.players;
begin
  select * into me from public.players where user_id = auth.uid() and not has_left;
  if me.id is null then raise exception 'not_member'; end if;
  return jsonb_build_object(
    'roomId', me.room_id, 'seat', me.seat, 'nickname', me.nickname,
    'seated', (select jsonb_agg(p.seat order by p.seat) from public.players p
                where p.room_id = me.room_id and not p.has_left));
end $$;

revoke all on function public.video_access() from public, anon;
grant execute on function public.video_access() to authenticated;
