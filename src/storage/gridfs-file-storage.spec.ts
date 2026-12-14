import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { GridFsFileStorage } from './gridfs-file-storage.js';

async function readAll(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks).toString();
}

describe('GridFsFileStorage', () => {
  let mongo: MongoMemoryServer;
  let client: mongoose.mongo.MongoClient;
  let root: string;
  let storage: GridFsFileStorage;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    client = await mongoose.mongo.MongoClient.connect(mongo.getUri());
    storage = new GridFsFileStorage(client.db('gridfs-spec'));
    root = await mkdtemp(join(tmpdir(), 'contora-gridfs-'));
  });

  afterAll(async () => {
    await client.close();
    await mongo.stop();
    await rm(root, { recursive: true, force: true });
  });

  const upload = async (name: string, content: string) => {
    const path = join(root, name);
    await writeFile(path, content);
    return path;
  };

  it('stores a file, consumes the upload, opens it and removes it', async () => {
    await storage.putFromPath('t1/ab/abcdef', await upload('upload.tmp', 'hello'));
    expect(await readdir(root)).not.toContain('upload.tmp');
    expect(await storage.exists('t1/ab/abcdef')).toBe(true);
    expect(await readAll(await storage.open('t1/ab/abcdef'))).toBe('hello');
    await storage.remove('t1/ab/abcdef');
    expect(await storage.exists('t1/ab/abcdef')).toBe(false);
    await expect(storage.remove('t1/ab/abcdef')).resolves.toBeUndefined();
  });

  it('replaces a key written twice, keeping one copy', async () => {
    await storage.putFromPath('t1/cd/same', await upload('a.tmp', 'first'));
    await storage.putFromPath('t1/cd/same', await upload('b.tmp', 'second'));
    expect(await readAll(await storage.open('t1/cd/same'))).toBe('second');
    expect(
      await client
        .db('gridfs-spec')
        .collection('files.files')
        .countDocuments({ filename: 't1/cd/same' }),
    ).toBe(1);
  });

  it('fails like the disk storage for a missing key, and refuses keys that escape the root', async () => {
    await expect(storage.open('t1/none')).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(storage.open('../escape.txt')).rejects.toThrow(/outside/);
    await expect(storage.open('t1/../../escape.txt')).rejects.toThrow(/outside/);
    await expect(storage.remove('/etc/passwd')).rejects.toThrow(/outside/);
  });
});
