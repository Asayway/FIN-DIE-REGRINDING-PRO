import { safeStorage } from './safeStorage';

interface SnapshotResponse {
  revision: number;
  updatedAt: string;
  data: Record<string, string>;
}

interface RevisionResponse {
  revision: number;
  updatedAt: string;
}

interface PatchEventPayload {
  type: 'db:patch';
  clientId: string;
  revision: number;
  updatedAt: string;
  updatedKeys: string[];
  data: Record<string, string | null>;
}

function generateClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `client-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

class ServerSyncClient {
  private readonly clientId = generateClientId();
  private currentRevision = 0;
  private pendingWrites = new Map<string, string | null>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private isFlushing = false;
  private eventSource: EventSource | null = null;
  private fallbackPollTimer: ReturnType<typeof setInterval> | null = null;
  private hookRegistered = false;

  public async hydrateFromServer(): Promise<{ serverHasData: boolean; revision: number }> {
    this.ensureWriteHookRegistered();

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch('/api/db/snapshot', {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal
      });
      clearTimeout(timeout);

      if (!res.ok) {
        return { serverHasData: false, revision: 0 };
      }

      const snapshot = (await res.json()) as SnapshotResponse;
      const hasData = snapshot.revision > 0 && snapshot.data && Object.keys(snapshot.data).length > 0;
      this.currentRevision = snapshot.revision || 0;

      if (hasData) {
        safeStorage.hydrateFromServerSnapshot(snapshot.data);
      }

      return { serverHasData: hasData, revision: this.currentRevision };
    } catch (err) {
      console.warn('[ServerSync] Initial server hydration fallback to local cache:', err);
      return { serverHasData: false, revision: 0 };
    }
  }

  public async seedServerIfEmpty(): Promise<void> {
    const snapshot = safeStorage.exportSharedKeysSnapshot();
    if (Object.keys(snapshot).length === 0) return;

    try {
      const res = await fetch('/api/db/kv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: this.clientId,
          ifEmpty: true,
          updates: snapshot
        })
      });

      if (!res.ok) return;
      const result = (await res.json()) as { applied?: boolean; revision?: number };
      if (result.applied && typeof result.revision === 'number') {
        this.currentRevision = result.revision;
      } else if (!result.applied && typeof result.revision === 'number' && result.revision > 0) {
        await this.resyncFullSnapshot();
      }
    } catch (err) {
      console.warn('[ServerSync] Initial seed push skipped:', err);
    }
  }

  public startLiveSync(): void {
    this.ensureWriteHookRegistered();

    if (typeof window === 'undefined') return;

    if (typeof EventSource !== 'undefined' && !this.eventSource) {
      const url = `/api/db/events?clientId=${encodeURIComponent(this.clientId)}`;
      const es = new EventSource(url);

      es.addEventListener('connected', (event: MessageEvent) => {
        try {
          const payload = JSON.parse(event.data) as { revision?: number };
          if (typeof payload.revision === 'number' && payload.revision > this.currentRevision) {
            void this.resyncFullSnapshot();
          }
        } catch {
          // ignore malformed payload
        }
      });

      es.addEventListener('db:patch', (event: MessageEvent) => {
        try {
          const payload = JSON.parse(event.data) as PatchEventPayload;
          if (payload.clientId === this.clientId) {
            this.currentRevision = Math.max(this.currentRevision, payload.revision);
            return;
          }

          if (this.currentRevision > 0 && payload.revision > this.currentRevision + 1) {
            void this.resyncFullSnapshot();
            return;
          }

          if (payload.data && typeof payload.data === 'object') {
            safeStorage.applyRemotePatch(payload.data);
          }
          this.currentRevision = Math.max(this.currentRevision, payload.revision);
        } catch (err) {
          console.warn('[ServerSync] Failed to apply SSE patch:', err);
        }
      });

      this.eventSource = es;
    }

    if (!this.fallbackPollTimer) {
      this.fallbackPollTimer = setInterval(() => {
        if (this.eventSource && this.eventSource.readyState === EventSource.OPEN) {
          return;
        }
        void this.checkRevisionFallback();
      }, 10_000);
    }

    window.addEventListener('pagehide', this.handleFlushBeforeUnload);
    window.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private ensureWriteHookRegistered(): void {
    if (this.hookRegistered) return;
    this.hookRegistered = true;
    safeStorage.registerServerWriteHook((key, value) => {
      this.pendingWrites.set(key, value);
      if (this.flushTimer) {
        clearTimeout(this.flushTimer);
      }
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        void this.flushWrites(false);
      }, 60);
    });
  }

  private handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      void this.flushWrites(true);
    }
  };

  private handleFlushBeforeUnload = () => {
    void this.flushWrites(true);
  };

  private async flushWrites(useKeepAlive: boolean): Promise<void> {
    if (this.pendingWrites.size === 0 || (this.isFlushing && !useKeepAlive)) {
      return;
    }

    const batch: Record<string, string | null> = {};
    for (const [k, v] of this.pendingWrites.entries()) {
      batch[k] = v;
    }
    this.pendingWrites.clear();
    this.isFlushing = true;

    try {
      const res = await fetch('/api/db/kv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: useKeepAlive,
        body: JSON.stringify({
          clientId: this.clientId,
          updates: batch
        })
      });

      if (res.ok) {
        const result = (await res.json()) as { revision?: number };
        if (typeof result.revision === 'number') {
          this.currentRevision = Math.max(this.currentRevision, result.revision);
        }
      }
    } catch (err) {
      console.warn('[ServerSync] Write-through sync failed; retaining local copy:', err);
    } finally {
      this.isFlushing = false;
      if (this.pendingWrites.size > 0 && !useKeepAlive) {
        void this.flushWrites(false);
      }
    }
  }

  private async checkRevisionFallback(): Promise<void> {
    try {
      const res = await fetch('/api/db/revision', { cache: 'no-store' });
      if (!res.ok) return;
      const rev = (await res.json()) as RevisionResponse;
      if (typeof rev.revision === 'number' && rev.revision > this.currentRevision) {
        await this.resyncFullSnapshot();
      }
    } catch {
      // silent retry on next interval
    }
  }

  public async resyncFullSnapshot(): Promise<void> {
    try {
      const res = await fetch('/api/db/snapshot', { cache: 'no-store' });
      if (!res.ok) return;
      const snapshot = (await res.json()) as SnapshotResponse;
      if (snapshot.data && typeof snapshot.data === 'object') {
        safeStorage.applyRemotePatch(snapshot.data);
        this.currentRevision = Math.max(this.currentRevision, snapshot.revision || 0);
      }
    } catch (err) {
      console.warn('[ServerSync] Snapshot resync failed:', err);
    }
  }
}

export const serverSync = new ServerSyncClient();
