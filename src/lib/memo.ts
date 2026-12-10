/**
 * One read at a time per key (single flight), an answer kept for `ttl` (negative answers too: the read decides what to
 * return), and a recent good answer kept when a refresh fails. At most `max` keys; past that the cache starts over.
 */
export function memo<T>(ttl: number, read: (key: string) => Promise<T>, max = 500) {
  const cache = new Map<string, { at: number; value: T }>();
  const flying = new Map<string, Promise<T>>();
  return async (key: string): Promise<T> => {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.value;
    const busy = flying.get(key);
    if (busy) return busy;
    const p = read(key)
      .then((value) => {
        if (cache.size >= max) cache.clear();
        cache.set(key, { at: Date.now(), value });
        return value;
      })
      .catch((e) => {
        if (hit) return hit.value;
        throw e;
      })
      .finally(() => flying.delete(key));
    flying.set(key, p);
    return p;
  };
}
