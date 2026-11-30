import { put, head, list, del, BlobError, BlobPreconditionFailedError, BlobNotFoundError } from '@vercel/blob';
import { createCapacityGate, unavailable } from './reopening-capacity.mjs';

export function createBlobCapacityStore() {
  return {
    async create(pathname, value) {
      try { return await put(pathname, JSON.stringify(value), { access: 'public',
        addRandomSuffix: false, allowOverwrite: false, contentType: 'application/json', cacheControlMaxAge: 60 }); }
      catch (error) {
        if (error instanceof BlobPreconditionFailedError ||
            (error instanceof BlobError && /^Vercel Blob: This blob already exists\b/.test(error.message))) return null;
        throw error;
      }
    },
    async read(pathname) {
      let metadata;
      try { metadata = await head(pathname); }
      catch (error) { if (error instanceof BlobNotFoundError) return null; throw error; }
      const url = new URL(metadata.url);
      url.searchParams.set('version', metadata.etag);
      const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw unavailable();
      return response.json();
    },
    async delete(pathname, etag) {
      if (!etag) throw unavailable();
      await del(pathname, { ifMatch: etag });
    },
    async list(prefix) {
      const names = []; let cursor;
      do { const page = await list({ prefix, limit: 1000, cursor });
        names.push(...page.blobs.map(blob => blob.pathname)); cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);
      return names;
    },
  };
}
export function productionCapacityGate() {
  return createCapacityGate(createBlobCapacityStore(), process.env.BLOB_READ_WRITE_TOKEN, Date.now, true);
}
