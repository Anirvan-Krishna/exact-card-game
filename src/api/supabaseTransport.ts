import { createClient } from '@supabase/supabase-js';
import { ApiError, type Transport } from './transport';

export function supabaseTransport(url: string, key: string): Transport {
  const supabase = createClient(url, key);
  const hasSession = async () => (await supabase.auth.getSession()).data.session !== null;
  return {
    hasSession,
    async ensureSession() {
      if (await hasSession()) return;
      const { error } = await supabase.auth.signInAnonymously();
      if (error) throw new ApiError(error.code === 'anonymous_provider_disabled' ? 'anon_disabled' : 'login_failed');
    },
    async dropSession() {
      await supabase.auth.signOut({ scope: 'local' });
    },
    async rpc<T>(fn: string, args = {}) {
      const { data, error } = await supabase.rpc(fn, args);
      if (error) throw new ApiError(error.message);
      return data as T;
    },
    async video<T>(action: 'join' | 'tidy') {
      const { data, error } = await supabase.functions.invoke('video-token', { body: { action } });
      if (error) throw new ApiError('video_unavailable');
      return data as T;
    },
    async botTurn() {
      const { error } = await supabase.functions.invoke('bot-turn', { body: {} });
      if (error) throw new ApiError('bot_unavailable');
    },
    subscribe(roomId, onChange) {
      // A private channel: the database only lets members of the room listen.
      const channel = supabase
        .channel(`room:${roomId}`, { config: { private: true } })
        .on('broadcast', { event: 'state_changed' }, onChange);
      void supabase.realtime.setAuth().then(() =>
        channel.subscribe((status) => { if (status === 'SUBSCRIBED') onChange(); }));
      return () => void supabase.removeChannel(channel);
    },
  };
}
