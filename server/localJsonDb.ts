import fs from 'fs';
import path from 'path';
import { isSharedDbKey } from '../src/shared/storageKeys';

export interface CentralJsonDbFile {
  schemaVersion: number;
  revision: number;
  updatedAt: string;
  lastBackupAt: string | null;
  data: Record<string, string>;
}

export interface BackupFileInfo {
  name: string;
  sizeBytes: number;
  createdAt: string;
}

export interface DbMutationResult {
  applied: boolean;
  revision: number;
  updatedAt: string;
  updatedKeys: string[];
  appliedUpdates: Record<string, string | null>;
}

const BACKUP_FILENAME_PATTERN = /^findie-db-[A-Za-z0-9_.-]+\.json$/;

function resolveConfinedPath(baseDir: string, targetName: string): string {
  const normalizedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(normalizedBase, targetName);
  if (!resolvedTarget.startsWith(normalizedBase + path.sep)) {
    throw new Error('Invalid file path outside confined database directory');
  }
  return resolvedTarget;
}

function formatTimestampForFilename(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

export class LocalJsonDb {
  public readonly dbDir: string;
  public readonly dbFile: string;
  public readonly backupDir: string;
  public readonly maxBackupFiles: number;
  public readonly autoBackupIntervalMs: number;

  private state: CentralJsonDbFile;
  private writeQueue: Promise<unknown> = Promise.resolve();
  private lastBackupMs = 0;

  constructor(options?: {
    dbDir?: string;
    maxBackupFiles?: number;
    autoBackupMinutes?: number;
  }) {
    const rawDir = options?.dbDir || process.env.DB_DIR || 'data';
    this.dbDir = path.isAbsolute(rawDir) ? path.normalize(rawDir) : path.resolve(process.cwd(), rawDir);
    this.dbFile = resolveConfinedPath(this.dbDir, 'findie-db.json');
    this.backupDir = resolveConfinedPath(this.dbDir, 'backups');

    const parsedMax = Number(options?.maxBackupFiles ?? process.env.DB_BACKUP_MAX_FILES);
    this.maxBackupFiles = Number.isFinite(parsedMax) && parsedMax >= 5
      ? Math.min(200, Math.floor(parsedMax))
      : 30;

    const parsedIntervalMin = Number(options?.autoBackupMinutes ?? process.env.DB_AUTO_BACKUP_MINUTES);
    const intervalMinutes = Number.isFinite(parsedIntervalMin) && parsedIntervalMin >= 1
      ? parsedIntervalMin
      : 15;
    this.autoBackupIntervalMs = intervalMinutes * 60_000;

    fs.mkdirSync(this.dbDir, { recursive: true });
    fs.mkdirSync(this.backupDir, { recursive: true });

    this.state = this.loadFromDisk();

    if (this.state.revision > 0 && Object.keys(this.state.data).length > 0) {
      try {
        this.createBackupSync('startup');
      } catch (err) {
        console.warn('[LocalJsonDb] Startup backup skipped:', err);
      }
    }
  }

  private createEmptyState(): CentralJsonDbFile {
    return {
      schemaVersion: 1,
      revision: 0,
      updatedAt: new Date().toISOString(),
      lastBackupAt: null,
      data: {}
    };
  }

  private sanitizeLoadedData(rawData: unknown): Record<string, string> {
    const clean: Record<string, string> = {};
    if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
      return clean;
    }
    for (const [k, v] of Object.entries(rawData as Record<string, unknown>)) {
      if (Object.prototype.hasOwnProperty.call(rawData, k) && isSharedDbKey(k) && typeof v === 'string') {
        clean[k] = v;
      }
    }
    return clean;
  }

  private loadFromDisk(): CentralJsonDbFile {
    if (!fs.existsSync(this.dbFile)) {
      const empty = this.createEmptyState();
      this.atomicWriteFileSync(this.dbFile, JSON.stringify(empty, null, 2));
      return empty;
    }

    try {
      const raw = fs.readFileSync(this.dbFile, 'utf8');
      if (!raw.trim()) {
        return this.createEmptyState();
      }
      const parsed = JSON.parse(raw) as Partial<CentralJsonDbFile>;
      const data = this.sanitizeLoadedData(parsed.data);
      const revision = typeof parsed.revision === 'number' && Number.isFinite(parsed.revision)
        ? Math.max(0, Math.floor(parsed.revision))
        : (Object.keys(data).length > 0 ? 1 : 0);

      if (parsed.lastBackupAt) {
        const parsedTime = new Date(parsed.lastBackupAt).getTime();
        if (Number.isFinite(parsedTime)) {
          this.lastBackupMs = parsedTime;
        }
      }

      return {
        schemaVersion: 1,
        revision,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        lastBackupAt: typeof parsed.lastBackupAt === 'string' ? parsed.lastBackupAt : null,
        data
      };
    } catch (err) {
      console.error('[LocalJsonDb] Failed to parse main DB file, attempting latest backup recovery:', err);
      const backups = this.listBackupsSync();
      for (const b of backups) {
        try {
          const backupPath = resolveConfinedPath(this.backupDir, b.name);
          const rawBackup = fs.readFileSync(backupPath, 'utf8');
          const parsedBackup = JSON.parse(rawBackup) as Partial<CentralJsonDbFile>;
          const recovered: CentralJsonDbFile = {
            schemaVersion: 1,
            revision: typeof parsedBackup.revision === 'number' ? parsedBackup.revision : 1,
            updatedAt: typeof parsedBackup.updatedAt === 'string' ? parsedBackup.updatedAt : new Date().toISOString(),
            lastBackupAt: typeof parsedBackup.lastBackupAt === 'string' ? parsedBackup.lastBackupAt : null,
            data: this.sanitizeLoadedData(parsedBackup.data)
          };
          console.warn(`[LocalJsonDb] Recovered DB from backup: ${b.name}`);
          this.atomicWriteFileSync(this.dbFile, JSON.stringify(recovered, null, 2));
          return recovered;
        } catch {
          // try older backup
        }
      }
      return this.createEmptyState();
    }
  }

  private atomicWriteFileSync(targetPath: string, content: string): void {
    const dir = path.dirname(targetPath);
    const base = path.basename(targetPath);
    const tmpPath = resolveConfinedPath(dir, `.${base}.tmp.${process.pid}.${Date.now()}`);
    fs.writeFileSync(tmpPath, content, 'utf8');

    const maxAttempts = 5;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        fs.renameSync(tmpPath, targetPath);
        return;
      } catch (err: any) {
        const code = err?.code;
        const isTransientWindowsLock = code === 'EPERM' || code === 'EBUSY' || code === 'EACCES';
        if (isTransientWindowsLock && attempt < maxAttempts) {
          // Brief pause so Windows Defender / indexer can release handle
          try {
            const waitBuf = new Int32Array(new SharedArrayBuffer(4));
            Atomics.wait(waitBuf, 0, 0, 40 * attempt);
          } catch {
            // Fallback busy-wait if SharedArrayBuffer is unavailable
            const until = Date.now() + 40 * attempt;
            while (Date.now() < until) { /* wait */ }
          }
          continue;
        }
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {
          // ignore cleanup failure
        }
        throw err;
      }
    }
  }

  private pruneOldBackupsSync(): void {
    const entries = fs.readdirSync(this.backupDir)
      .filter(name => BACKUP_FILENAME_PATTERN.test(name))
      .map(name => {
        const fullPath = resolveConfinedPath(this.backupDir, name);
        const stat = fs.statSync(fullPath);
        return { name, fullPath, mtimeMs: stat.mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    if (entries.length <= this.maxBackupFiles) return;
    for (const oldEntry of entries.slice(this.maxBackupFiles)) {
      try {
        fs.unlinkSync(oldEntry.fullPath);
      } catch (err) {
        console.warn(`[LocalJsonDb] Failed to prune old backup ${oldEntry.name}:`, err);
      }
    }
  }

  private createBackupSync(reason: 'startup' | 'auto' | 'manual' | 'pre-restore'): BackupFileInfo {
    const now = new Date();
    const fileName = `findie-db-${formatTimestampForFilename(now)}-${reason}.json`;
    const backupPath = resolveConfinedPath(this.backupDir, fileName);
    const serialized = JSON.stringify(this.state, null, 2);
    this.atomicWriteFileSync(backupPath, serialized);
    this.lastBackupMs = now.getTime();
    this.state.lastBackupAt = now.toISOString();
    this.pruneOldBackupsSync();
    const stat = fs.statSync(backupPath);
    return {
      name: fileName,
      sizeBytes: stat.size,
      createdAt: now.toISOString()
    };
  }

  public getDbStats(): {
    dbDir: string;
    dbFile: string;
    backupDir: string;
    dbSizeBytes: number;
    keyCount: number;
    revision: number;
    updatedAt: string;
    lastBackupAt: string | null;
    maxBackupFiles: number;
    autoBackupMinutes: number;
    backupCount: number;
  } {
    let dbSizeBytes = 0;
    try {
      if (fs.existsSync(this.dbFile)) {
        dbSizeBytes = fs.statSync(this.dbFile).size;
      }
    } catch {
      dbSizeBytes = 0;
    }

    return {
      dbDir: this.dbDir,
      dbFile: this.dbFile,
      backupDir: this.backupDir,
      dbSizeBytes,
      keyCount: Object.keys(this.state.data).length,
      revision: this.state.revision,
      updatedAt: this.state.updatedAt,
      lastBackupAt: this.state.lastBackupAt,
      maxBackupFiles: this.maxBackupFiles,
      autoBackupMinutes: Math.round(this.autoBackupIntervalMs / 60_000),
      backupCount: this.listBackupsSync().length
    };
  }

  public resolveSafeBackupPath(fileName: string): string {
    if (!BACKUP_FILENAME_PATTERN.test(fileName)) {
      throw new Error('Invalid backup file name');
    }
    const backupPath = resolveConfinedPath(this.backupDir, fileName);
    if (!fs.existsSync(backupPath)) {
      throw new Error('Backup file not found');
    }
    return backupPath;
  }

  public getFullFilePayload(): CentralJsonDbFile {
    return {
      schemaVersion: this.state.schemaVersion,
      revision: this.state.revision,
      updatedAt: this.state.updatedAt,
      lastBackupAt: this.state.lastBackupAt,
      data: { ...this.state.data }
    };
  }

  public getSnapshot(): { revision: number; updatedAt: string; lastBackupAt: string | null; data: Record<string, string> } {
    return {
      revision: this.state.revision,
      updatedAt: this.state.updatedAt,
      lastBackupAt: this.state.lastBackupAt,
      data: { ...this.state.data }
    };
  }

  public getRevisionInfo(): { revision: number; updatedAt: string; lastBackupAt: string | null } {
    return {
      revision: this.state.revision,
      updatedAt: this.state.updatedAt,
      lastBackupAt: this.state.lastBackupAt
    };
  }

  public listBackupsSync(): BackupFileInfo[] {
    if (!fs.existsSync(this.backupDir)) return [];
    return fs.readdirSync(this.backupDir)
      .filter(name => BACKUP_FILENAME_PATTERN.test(name))
      .map(name => {
        const fullPath = resolveConfinedPath(this.backupDir, name);
        const stat = fs.statSync(fullPath);
        return {
          name,
          sizeBytes: stat.size,
          createdAt: stat.mtime.toISOString()
        };
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  private enqueue<T>(fn: () => T): Promise<T> {
    const next = this.writeQueue.then(fn, fn);
    this.writeQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  public applyUpdates(
    updates: Record<string, string | null>,
    options?: { ifEmpty?: boolean }
  ): Promise<DbMutationResult> {
    return this.enqueue(() => {
      if (options?.ifEmpty && (this.state.revision > 0 || Object.keys(this.state.data).length > 0)) {
        return {
          applied: false,
          revision: this.state.revision,
          updatedAt: this.state.updatedAt,
          updatedKeys: [],
          appliedUpdates: {}
        };
      }

      const appliedUpdates: Record<string, string | null> = {};
      const updatedKeys: string[] = [];

      for (const [key, val] of Object.entries(updates)) {
        if (!isSharedDbKey(key)) continue;

        if (val === null) {
          if (Object.prototype.hasOwnProperty.call(this.state.data, key)) {
            delete this.state.data[key];
            appliedUpdates[key] = null;
            updatedKeys.push(key);
          }
        } else if (typeof val === 'string') {
          if (this.state.data[key] !== val) {
            this.state.data[key] = val;
            appliedUpdates[key] = val;
            updatedKeys.push(key);
          }
        }
      }

      if (updatedKeys.length === 0) {
        return {
          applied: false,
          revision: this.state.revision,
          updatedAt: this.state.updatedAt,
          updatedKeys: [],
          appliedUpdates: {}
        };
      }

      const now = Date.now();
      this.state.revision += 1;
      this.state.updatedAt = new Date(now).toISOString();

      if (now - this.lastBackupMs >= this.autoBackupIntervalMs) {
        try {
          this.createBackupSync('auto');
        } catch (err) {
          console.warn('[LocalJsonDb] Auto backup warning:', err);
        }
      }

      this.atomicWriteFileSync(this.dbFile, JSON.stringify(this.state, null, 2));

      return {
        applied: true,
        revision: this.state.revision,
        updatedAt: this.state.updatedAt,
        updatedKeys,
        appliedUpdates
      };
    });
  }

  public createManualBackup(): Promise<BackupFileInfo> {
    return this.enqueue(() => {
      const info = this.createBackupSync('manual');
      this.atomicWriteFileSync(this.dbFile, JSON.stringify(this.state, null, 2));
      return info;
    });
  }

  public restoreFromBackup(fileName: string): Promise<DbMutationResult> {
    return this.enqueue(() => {
      if (!BACKUP_FILENAME_PATTERN.test(fileName)) {
        throw new Error('Invalid backup file name');
      }
      const backupPath = resolveConfinedPath(this.backupDir, fileName);
      if (!fs.existsSync(backupPath)) {
        throw new Error('Backup file not found');
      }

      // Safety snapshot of current DB before restoring
      if (this.state.revision > 0 && Object.keys(this.state.data).length > 0) {
        this.createBackupSync('pre-restore');
      }

      const raw = fs.readFileSync(backupPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<CentralJsonDbFile>;
      const restoredData = this.sanitizeLoadedData(parsed.data);

      const allKeys = new Set<string>([
        ...Object.keys(this.state.data),
        ...Object.keys(restoredData)
      ]);
      const appliedUpdates: Record<string, string | null> = {};
      const updatedKeys: string[] = [];

      for (const key of allKeys) {
        if (Object.prototype.hasOwnProperty.call(restoredData, key)) {
          appliedUpdates[key] = restoredData[key];
          updatedKeys.push(key);
        } else {
          appliedUpdates[key] = null;
          updatedKeys.push(key);
        }
      }

      this.state.data = restoredData;
      this.state.revision += 1;
      this.state.updatedAt = new Date().toISOString();
      this.atomicWriteFileSync(this.dbFile, JSON.stringify(this.state, null, 2));

      return {
        applied: true,
        revision: this.state.revision,
        updatedAt: this.state.updatedAt,
        updatedKeys,
        appliedUpdates
      };
    });
  }

  public importSnapshotData(rawPayload: unknown): Promise<DbMutationResult> {
    return this.enqueue(() => {
      if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
        throw new Error('Invalid backup JSON format');
      }

      const rawData = (rawPayload as { data?: unknown }).data;
      if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
        throw new Error('Backup JSON must contain a valid "data" object');
      }

      const importedData = this.sanitizeLoadedData(rawData);
      if (Object.keys(importedData).length === 0) {
        throw new Error('Backup file contains no valid application records');
      }

      if (this.state.revision > 0 && Object.keys(this.state.data).length > 0) {
        this.createBackupSync('pre-restore');
      }

      const allKeys = new Set<string>([
        ...Object.keys(this.state.data),
        ...Object.keys(importedData)
      ]);
      const appliedUpdates: Record<string, string | null> = {};
      const updatedKeys: string[] = [];

      for (const key of allKeys) {
        if (Object.prototype.hasOwnProperty.call(importedData, key)) {
          appliedUpdates[key] = importedData[key];
          updatedKeys.push(key);
        } else {
          appliedUpdates[key] = null;
          updatedKeys.push(key);
        }
      }

      this.state.data = importedData;
      this.state.revision += 1;
      this.state.updatedAt = new Date().toISOString();
      this.atomicWriteFileSync(this.dbFile, JSON.stringify(this.state, null, 2));

      return {
        applied: true,
        revision: this.state.revision,
        updatedAt: this.state.updatedAt,
        updatedKeys,
        appliedUpdates
      };
    });
  }
}
