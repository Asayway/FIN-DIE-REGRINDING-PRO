import { SHARED_DB_KEYS, isSharedDbKey } from '../shared/storageKeys';

/**
 * Safe Storage Service
 * Resilient wrapper around in-memory cache + localStorage with central-server
 * write-through sync, QuotaExceeded recovery, and loop-safe remote patch application.
 */

const IN_MEMORY_CACHE = new Map<string, string>();

// Known log keys that can be safely compacted in browser localStorage when quota is tight
const COMPACTABLE_LOG_KEYS = [
  'fin_press_audit_logs',
  'fin_press_shot_logs',
  'fin_press_downtime_logs',
  'fin_press_system_alerts',
  'fin_press_offline_buffer',
  'fin_press_replacements',
  'fin_press_inspections'
];

type ServerWriteHook = (key: string, value: string | null) => void;
type RemoteChangeListener = (changedKeys: string[]) => void;

class SafeStorage {
  private hasInitialized = false;
  private isApplyingRemote = false;
  private writeHook: ServerWriteHook | null = null;
  private remoteListeners = new Set<RemoteChangeListener>();

  constructor() {
    this.initCleanup();
  }

  private initCleanup() {
    if (this.hasInitialized) return;
    this.hasInitialized = true;
    try {
      this.purgeObsoleteKeys();
    } catch {
      // Ignore background cleanup issues
    }
  }

  public registerServerWriteHook(hook: ServerWriteHook): void {
    this.writeHook = hook;
  }

  public onRemoteChange(listener: RemoteChangeListener): () => void {
    this.remoteListeners.add(listener);
    return () => {
      this.remoteListeners.delete(listener);
    };
  }

  public hydrateFromServerSnapshot(data: Record<string, string>): void {
    this.isApplyingRemote = true;
    try {
      for (const [key, value] of Object.entries(data)) {
        if (!isSharedDbKey(key) || typeof value !== 'string') continue;
        IN_MEMORY_CACHE.set(key, value);
        this.writeLocalStorageBestEffort(key, value);
      }
    } finally {
      this.isApplyingRemote = false;
    }
  }

  public applyRemotePatch(updates: Record<string, string | null>): string[] {
    const changedKeys: string[] = [];
    this.isApplyingRemote = true;
    try {
      for (const [key, value] of Object.entries(updates)) {
        if (!isSharedDbKey(key)) continue;

        if (value === null) {
          const hadKey = IN_MEMORY_CACHE.has(key) || this.readLocalStorageSafe(key) !== null;
          IN_MEMORY_CACHE.delete(key);
          this.removeLocalStorageSafe(key);
          if (hadKey) changedKeys.push(key);
        } else if (typeof value === 'string') {
          const prev = IN_MEMORY_CACHE.get(key) ?? this.readLocalStorageSafe(key);
          if (prev !== value) {
            IN_MEMORY_CACHE.set(key, value);
            this.writeLocalStorageBestEffort(key, value);
            changedKeys.push(key);
          }
        }
      }
    } finally {
      this.isApplyingRemote = false;
    }

    if (changedKeys.length > 0) {
      this.remoteListeners.forEach(listener => {
        try {
          listener(changedKeys);
        } catch (err) {
          console.warn('[SafeStorage] Remote change listener error:', err);
        }
      });
    }

    return changedKeys;
  }

  public exportSharedKeysSnapshot(): Record<string, string> {
    const snapshot: Record<string, string> = {};
    for (const key of SHARED_DB_KEYS) {
      const val = this.getItem(key);
      if (typeof val === 'string') {
        snapshot[key] = val;
      }
    }
    return snapshot;
  }

  private readLocalStorageSafe(key: string): string | null {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private removeLocalStorageSafe(key: string): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }

  private writeLocalStorageBestEffort(key: string, value: string): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      localStorage.setItem(key, value);
    } catch {
      // Keep full payload in IN_MEMORY_CACHE + Central Server DB even if browser localStorage is full
    }
  }

  /**
   * Purge legacy versioned keys and orphaned data from previous app iterations
   */
  public purgeObsoleteKeys(): void {
    if (typeof window === 'undefined' || !window.localStorage) return;

    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;

        if (key === 'fin_die_regrind_queue_v1' || key === 'fin_die_regrind_queue_v2') {
          keysToRemove.push(key);
        } else if (key === 'fin_die_regrind_matrices_v1') {
          keysToRemove.push(key);
        } else if (key === 'fin_die_regrind_masters_v1') {
          keysToRemove.push(key);
        } else if (key === 'fin_die_purchasing_requisitions_v1') {
          keysToRemove.push(key);
        } else if (key.startsWith('fin_press_seed_init_') && key !== 'fin_press_seed_init_v12_stages_2025') {
          keysToRemove.push(key);
        } else if (key.startsWith('test_') || key.includes('__temp__')) {
          keysToRemove.push(key);
        }
      }

      for (const k of keysToRemove) {
        this.removeLocalStorageSafe(k);
      }
    } catch {
      // ignore
    }
  }

  /**
   * Compact bloated history arrays in browser localStorage to free local cache space
   */
  public compactLogs(): void {
    if (typeof window === 'undefined' || !window.localStorage) return;

    for (const key of COMPACTABLE_LOG_KEYS) {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 30) {
          const compacted = parsed.slice(0, 30);
          localStorage.setItem(key, JSON.stringify(compacted));
        }
      } catch {
        try {
          if (key === 'fin_press_offline_buffer' || key === 'fin_press_shot_drafts') {
            localStorage.removeItem(key);
          }
        } catch {
          // ignore
        }
      }
    }
  }

  /**
   * Safely set an item with full in-memory + server write-through and resilient browser cache fallback
   */
  public setItem(key: string, value: string): boolean {
    const prevValue = IN_MEMORY_CACHE.get(key) ?? this.readLocalStorageSafe(key);
    IN_MEMORY_CACHE.set(key, value);

    if (!this.isApplyingRemote && isSharedDbKey(key) && this.writeHook && prevValue !== value) {
      this.writeHook(key, value);
    }

    if (typeof window === 'undefined' || !window.localStorage) {
      return true;
    }

    try {
      localStorage.setItem(key, value);
      return true;
    } catch (err: any) {
      const isQuotaError =
        err?.name === 'QuotaExceededError' ||
        err?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        err?.code === 22 ||
        err?.code === 1014;

      if (!isQuotaError) {
        console.warn(`[SafeStorage] Non-quota error while saving "${key}":`, err?.message || err);
        return true;
      }

      console.warn(`[SafeStorage] Browser localStorage quota reached for "${key}". Compacting browser cache (server retains full copy).`);

      try {
        this.purgeObsoleteKeys();
        this.compactLogs();
        localStorage.setItem(key, value);
        return true;
      } catch {
        // Proceed to local-only compaction without altering IN_MEMORY_CACHE or central DB payload
      }

      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed) && parsed.length > 25) {
          if (key.includes('regrind_queue')) {
            const active = parsed.filter((t: any) => t.status === 'PENDING' || t.status === 'IN_PROCESS' || t.status === 'PAUSED');
            const finished = parsed.filter((t: any) => t.status === 'READY' || t.status === 'SCRAP').slice(0, 20);
            localStorage.setItem(key, JSON.stringify([...active, ...finished]));
            return true;
          } else {
            localStorage.setItem(key, JSON.stringify(parsed.slice(0, 25)));
            return true;
          }
        }
      } catch {
        // Not a JSON array
      }

      try {
        localStorage.removeItem('fin_press_offline_buffer');
        localStorage.removeItem('fin_press_shot_logs');
        localStorage.setItem('fin_press_audit_logs', JSON.stringify([]));
        localStorage.setItem(key, value);
        return true;
      } catch {
        return true;
      }
    }
  }

  /**
   * Safely retrieve an item from in-memory cache (authoritative server copy) or localStorage fallback
   */
  public getItem(key: string): string | null {
    const cached = IN_MEMORY_CACHE.get(key);
    if (cached !== undefined) {
      return cached;
    }

    const localVal = this.readLocalStorageSafe(key);
    if (localVal !== null) {
      IN_MEMORY_CACHE.set(key, localVal);
      return localVal;
    }

    return null;
  }

  /**
   * Safely remove an item
   */
  public removeItem(key: string): void {
    const hadKey = IN_MEMORY_CACHE.has(key) || this.readLocalStorageSafe(key) !== null;
    IN_MEMORY_CACHE.delete(key);

    if (!this.isApplyingRemote && isSharedDbKey(key) && this.writeHook && hadKey) {
      this.writeHook(key, null);
    }

    this.removeLocalStorageSafe(key);
  }

  /**
   * Check if a key exists
   */
  public hasItem(key: string): boolean {
    return this.getItem(key) !== null;
  }
}

export const safeStorage = new SafeStorage();
