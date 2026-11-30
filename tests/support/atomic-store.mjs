// An in-memory implementation of the storage contract. The create/delete
// critical sections are atomic, while every I/O call deliberately yields.
export class AtomicStore {
  constructor() { this.values = new Map(); this.sequence = 0; this.failAccepted = false; this.failList = false; }
  async create(path, value) {
    await new Promise(resolve => setImmediate(resolve));
    if (this.failAccepted && path.includes('/accepted/')) throw new Error('Receipt storage offline');
    if (this.values.has(path)) return null;
    const etag = `version-${++this.sequence}`;
    this.values.set(path, { value: structuredClone(value), etag });
    return { etag };
  }
  async read(path) {
    await new Promise(resolve => setImmediate(resolve));
    return this.values.has(path) ? structuredClone(this.values.get(path).value) : null;
  }
  async list(prefix) {
    await new Promise(resolve => setImmediate(resolve));
    if (this.failList) throw new Error('Capacity storage offline');
    return [...this.values.keys()].filter(path => path.startsWith(prefix));
  }
  async delete(path, etag) {
    await new Promise(resolve => setImmediate(resolve));
    if (this.values.has(path) && this.values.get(path).etag !== etag) throw new Error('Precondition failed');
    this.values.delete(path);
  }
}
