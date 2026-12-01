// A fixed-window limit per client address, so the service can't be used to
// guess pairing codes or Immich passwords quickly.

export type RateLimiter = {
  // Counts an attempt; false when the client has used up its window.
  take(key: string): boolean;
};

export function createRateLimiter(
  limit: number,
  windowMs: number,
  now: () => number = Date.now
): RateLimiter {
  const windows = new Map<string, { count: number; startedAt: number }>();

  return {
    take(key) {
      const time = now();

      for (const [windowKey, window] of windows) {
        if (time - window.startedAt >= windowMs) {
          windows.delete(windowKey);
        }
      }

      const window = windows.get(key);

      if (!window) {
        windows.set(key, { count: 1, startedAt: time });
        return true;
      }

      window.count += 1;
      return window.count <= limit;
    }
  };
}
