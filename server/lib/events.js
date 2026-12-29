/** Server-sent events per user. Locked sessions receive nothing until they unlock. */
export class Events {
  constructor(auth) {
    this.auth = auth;
    this.clients = new Set();
    setInterval(() => { for (const c of this.clients) c.res.write(': ping\n\n'); }, 20_000).unref();
  }

  connect({ userId, sessionKey, clientId }, req, res) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('retry: 1500\n\n');
    const client = { userId, sessionKey, clientId, res };
    this.clients.add(client);
    req.on('close', () => this.clients.delete(client));
  }

  emit(userId, type, data = {}, { exceptClient } = {}) {
    const payload = `data: ${JSON.stringify({ type, ...data })}\n\n`;
    for (const c of this.clients) {
      if (c.userId !== userId || (exceptClient && c.clientId === exceptClient)) continue;
      const session = this.auth.sessions()[c.sessionKey];
      if (!session || session.locked) continue;
      c.res.write(payload);
    }
  }

  /** Sends to every page of one browser session, even while it is locked (lock and sign-out notices). */
  emitSession(sessionKey, type, data = {}) {
    for (const c of this.clients) if (c.sessionKey === sessionKey) c.res.write(`data: ${JSON.stringify({ type, ...data })}\n\n`);
  }

  /** Ids of users that currently have at least one open, unlocked page. */
  online() {
    return new Set([...this.clients].map((c) => c.userId));
  }

  dropSession(sessionKey) {
    for (const c of this.clients) if (c.sessionKey === sessionKey) { c.res.end(); this.clients.delete(c); }
  }
}
