import fs from 'fs';
import path from 'path';

export const STORE_SCHEMA_VERSION = 2;

export interface VersionedStoreShape {
  schemaVersion?: number;
  users: unknown[];
  rooms: unknown[];
  exams?: unknown[];
  settingsByUser?: Record<string, unknown>;
}

/**
 * Clean persistence repository interface.
 * Swap `JsonFileStoreAdapter` for a Postgres/Supabase adapter (using db/schema.sql)
 * whenever DATABASE_URL is provisioned in production.
 */
export interface StoreAdapter<T extends VersionedStoreShape> {
  load(createInitial: () => T, normalize: (parsed: T) => T): T;
  save(data: T): void;
  describe(): string;
}

export class JsonFileStoreAdapter<T extends VersionedStoreShape> implements StoreAdapter<T> {
  private readonly dataDir: string;
  private readonly storeFile: string;

  constructor(dataDir: string, fileName = 'store.json') {
    this.dataDir = dataDir;
    this.storeFile = path.resolve(dataDir, fileName);
  }

  describe(): string {
    return `json-file:${this.storeFile} (schema v${STORE_SCHEMA_VERSION})`;
  }

  load(createInitial: () => T, normalize: (parsed: T) => T): T {
    try {
      if (fs.existsSync(this.storeFile)) {
        const raw = fs.readFileSync(this.storeFile, 'utf8');
        const parsed = JSON.parse(raw) as T;
        if (Array.isArray(parsed.users) && Array.isArray(parsed.rooms)) {
          const normalized = normalize(parsed);
          if (normalized.schemaVersion !== STORE_SCHEMA_VERSION) {
            normalized.schemaVersion = STORE_SCHEMA_VERSION;
            this.save(normalized);
          }
          return normalized;
        }
      }
    } catch (err) {
      console.warn('Could not read existing store file, backing up and re-initializing:', err);
      this.backupCorruptFile();
    }
    const fresh = createInitial();
    fresh.schemaVersion = STORE_SCHEMA_VERSION;
    this.save(fresh);
    return fresh;
  }

  save(data: T): void {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      const payload = { ...data, schemaVersion: STORE_SCHEMA_VERSION };
      const tmpFile = `${this.storeFile}.${process.pid}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmpFile, this.storeFile);
    } catch (err) {
      console.error('Failed to persist store:', err);
    }
  }

  private backupCorruptFile(): void {
    try {
      if (fs.existsSync(this.storeFile)) {
        const backupPath = `${this.storeFile}.corrupt.${Date.now()}.bak`;
        fs.renameSync(this.storeFile, backupPath);
      }
    } catch {
      // ignore backup failure if file cannot be moved
    }
  }
}

export function createStoreAdapter<T extends VersionedStoreShape>(
  dataDir: string
): StoreAdapter<T> {
  return new JsonFileStoreAdapter<T>(dataDir, 'store.json');
}
