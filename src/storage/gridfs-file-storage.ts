import { createReadStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import mongoose from 'mongoose';

const { GridFSBucket } = mongoose.mongo;
type Db = mongoose.mongo.Db;
import type { FileStorage } from './file-storage.js';

/**
 * Keeps file contents in MongoDB (GridFS) instead of on disk, for hosts without a persistent
 * filesystem such as serverless functions. A key is stored as the file name; writing the same key
 * again replaces the earlier copy only once the new one is complete, so a reader never sees a
 * missing or partial file.
 */
export class GridFsFileStorage implements FileStorage {
  private readonly bucket: InstanceType<typeof GridFSBucket>;

  constructor(db: Db, bucketName = 'files') {
    this.bucket = new GridFSBucket(db, { bucketName });
  }

  async putFromPath(key: string, sourcePath: string): Promise<void> {
    this.check(key);
    const earlier = await this.idsFor(key);
    const upload = this.bucket.openUploadStream(key);
    await pipeline(createReadStream(sourcePath), upload);
    for (const id of earlier) await this.bucket.delete(id).catch(() => undefined);
    await rm(sourcePath, { force: true });
  }

  async open(key: string): Promise<Readable> {
    this.check(key);
    const [latest] = await this.bucket
      .find({ filename: key })
      .sort({ uploadDate: -1 })
      .limit(1)
      .toArray();
    if (!latest) {
      const error = new Error(`No stored file for key: ${key}`) as NodeJS.ErrnoException;
      error.code = 'ENOENT';
      throw error;
    }
    return this.bucket.openDownloadStream(latest._id);
  }

  async remove(key: string): Promise<void> {
    this.check(key);
    for (const id of await this.idsFor(key)) await this.bucket.delete(id).catch(() => undefined);
  }

  async exists(key: string): Promise<boolean> {
    this.check(key);
    return (await this.bucket.find({ filename: key }).limit(1).toArray()).length > 0;
  }

  private async idsFor(key: string) {
    return (await this.bucket.find({ filename: key }, { projection: { _id: 1 } }).toArray()).map(
      (f) => f._id,
    );
  }

  // Same rule as the disk storage: keys are relative paths that stay inside the store
  private check(key: string): void {
    if (
      !key ||
      key.startsWith('/') ||
      key.split('/').some((part) => part === '..' || part === '')
    ) {
      throw new Error(`Storage key resolves outside the storage root: ${key}`);
    }
  }
}
