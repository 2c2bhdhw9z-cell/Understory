const topics = new Map();

export const bus = {
  on(topic, fn) {
    if (!topics.has(topic)) topics.set(topic, new Set());
    topics.get(topic).add(fn);
    return () => topics.get(topic)?.delete(fn);
  },
  emit(topic, data) {
    for (const fn of [...(topics.get(topic) || [])]) {
      try { fn(data); } catch (e) { console.error(e); }
    }
  },
};
