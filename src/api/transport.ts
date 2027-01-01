/** What a backend must provide. Two exist: Supabase, and the offline dev one. */
export interface Transport {
  /** Makes sure there is a temporary login, creating one if needed. */
  ensureSession(): Promise<void>;
  hasSession(): Promise<boolean>;
  /** Forgets the temporary login on this device. */
  dropSession(): Promise<void>;
  /** Calls a database function; throws ApiError with the database's error code. */
  rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T>;
  /** Asks the video service for a pass, or to remove players who have left. */
  video<T>(action: 'join' | 'tidy'): Promise<T>;
  /** Asks the server to play the current bot's turn. */
  botTurn(): Promise<void>;
  /** Calls back whenever something in the room changes. Returns "unsubscribe". */
  subscribe(roomId: string, onChange: () => void): () => void;
}

export class ApiError extends Error {
  constructor(public code: string) { super(code); }
}
