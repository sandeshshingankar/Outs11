// Per-process burst protection only. Never use this store as payment state.
const counters = new Map<string, { expires: number; count: number }>();
export function allowBurst(uid: string, action: string, max: number, now = Date.now()) {
  const key = action + '/' + uid;
  const bucket = counters.get(key);
  if (bucket && now < bucket.expires) return ++bucket.count <= max;
  if (counters.size >= 10000) {
    for (const [id, value] of counters) if (value.expires <= now) counters.delete(id);
    if (counters.size >= 10000) return false;
  }
  counters.set(key, { expires: now + 60000, count: 1 });
  return true;
}
