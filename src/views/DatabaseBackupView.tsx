import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Database,
  HardDrive,
  Download,
  Upload,
  RotateCcw,
  RefreshCw,
  Copy,
  Check,
  Search,
  AlertTriangle,
  CheckCircle2,
  X,
  Plus,
  Globe
} from 'lucide-react';
import { useLanguage } from '../i18n';
import { serverSync } from '../services/serverSync';

interface DbStats {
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
}

interface BackupFileInfo {
  name: string;
  sizeBytes: number;
  createdAt: string;
}

interface DbStatusPayload {
  port: number;
  host: string;
  lanUrls: string[];
  stats: DbStats;
  backups: BackupFileInfo[];
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimestamp(iso: string | null | undefined, isEn: boolean): string {
  if (!iso) return isEn ? 'Not recorded yet' : 'ยังไม่มีประวัติ';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(isEn ? 'en-GB' : 'th-TH', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
}

function deriveBackupReason(fileName: string, isEn: boolean): string {
  if (fileName.includes('-manual.')) return isEn ? 'Manual' : 'สำรองด้วยตนเอง';
  if (fileName.includes('-auto.')) return isEn ? 'Auto-Schedule' : 'อัตโนมัติตามรอบ';
  if (fileName.includes('-startup.')) return isEn ? 'Server Startup' : 'เมื่อเปิด Server';
  if (fileName.includes('-pre-restore.')) return isEn ? 'Pre-Restore Safety' : 'สำรองก่อนกู้คืน';
  return isEn ? 'Snapshot' : 'สำรองข้อมูล';
}

export const DatabaseBackupView: React.FC = () => {
  const { language } = useLanguage();
  const isEn = language === 'EN' || language === 'DUAL';

  const [statusData, setStatusData] = useState<DbStatusPayload | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [pendingRestoreFile, setPendingRestoreFile] = useState<BackupFileInfo | null>(null);
  const [pendingImportPayload, setPendingImportPayload] = useState<{ fileName: string; data: unknown; keyCount: number } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadStatus = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/db/status', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const payload = (await res.json()) as DbStatusPayload;
      setStatusData(payload);
    } catch (err: any) {
      setBanner({
        type: 'error',
        message: isEn
          ? `Unable to connect to the central server database API (${err?.message || 'Unknown error'}).`
          : `ไม่สามารถเชื่อมต่อ API ฐานข้อมูลกลางได้ (${err?.message || 'Unknown error'})`
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const filteredBackups = useMemo(() => {
    const list = statusData?.backups || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(b => b.name.toLowerCase().includes(q));
  }, [statusData, searchQuery]);

  const handleCopyUrl = async (url: string) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const temp = document.createElement('textarea');
        temp.value = url;
        document.body.appendChild(temp);
        temp.select();
        document.execCommand('copy');
        document.body.removeChild(temp);
      }
      setCopiedUrl(url);
      setTimeout(() => setCopiedUrl(prev => (prev === url ? null : prev)), 2500);
    } catch {
      setBanner({
        type: 'error',
        message: isEn ? 'Clipboard copy failed. Please copy the URL manually.' : 'คัดลอกไม่สำเร็จ กรุณาคลุมดำและคัดลอก URL ด้วยตนเอง'
      });
    }
  };

  const handleCreateBackup = async () => {
    setIsBusy(true);
    setBanner(null);
    try {
      const res = await fetch('/api/db/backup', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Backup failed');
      }
      setBanner({
        type: 'success',
        message: isEn
          ? `Backup snapshot saved: ${data.backup?.name}`
          : `สำรองข้อมูลลงดิสก์เรียบร้อยแล้ว: ${data.backup?.name}`
      });
      await loadStatus();
    } catch (err: any) {
      setBanner({
        type: 'error',
        message: isEn
          ? `Failed to create backup: ${err?.message || 'Error'}`
          : `สำรองข้อมูลไม่สำเร็จ: ${err?.message || 'Error'}`
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleExportLiveDb = () => {
    const link = document.createElement('a');
    link.href = '/api/db/export';
    link.download = '';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestoreFile) return;
    setIsBusy(true);
    setBanner(null);
    try {
      const res = await fetch('/api/db/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: pendingRestoreFile.name })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Restore failed');
      }
      await serverSync.resyncFullSnapshot();
      setBanner({
        type: 'success',
        message: isEn
          ? `Database restored from ${pendingRestoreFile.name} (Revision #${data.revision}). All connected PCs synced.`
          : `กู้คืนฐานข้อมูลจาก ${pendingRestoreFile.name} สำเร็จ (Revision #${data.revision}) และซิงค์ทุกเครื่องแล้ว`
      });
      setPendingRestoreFile(null);
      await loadStatus();
    } catch (err: any) {
      setBanner({
        type: 'error',
        message: isEn
          ? `Restore failed: ${err?.message || 'Error'}`
          : `กู้คืนข้อมูลไม่สำเร็จ: ${err?.message || 'Error'}`
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
        setBanner({
          type: 'error',
          message: isEn
            ? 'Invalid backup file format. Expected a Fin Die Regrinding Pro JSON backup.'
            : 'รูปแบบไฟล์ไม่ถูกต้อง กรุณาเลือกไฟล์ Backup (.json) ของระบบเท่านั้น'
        });
        return;
      }
      const keyCount = Object.keys(parsed.data).length;
      setPendingImportPayload({
        fileName: file.name,
        data: parsed,
        keyCount
      });
    } catch {
      setBanner({
        type: 'error',
        message: isEn ? 'Could not read JSON file.' : 'ไม่สามารถอ่านไฟล์ JSON ได้'
      });
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImportPayload) return;
    setIsBusy(true);
    setBanner(null);
    try {
      const res = await fetch('/api/db/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backup: pendingImportPayload.data })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Import failed');
      }
      await serverSync.resyncFullSnapshot();
      setBanner({
        type: 'success',
        message: isEn
          ? `Imported backup "${pendingImportPayload.fileName}" (${data.restoredKeysCount} datasets). All connected PCs updated.`
          : `นำเข้าข้อมูลจากไฟล์ "${pendingImportPayload.fileName}" สำเร็จ (${data.restoredKeysCount} ชุดข้อมูล) และอัปเดตทุกเครื่องแล้ว`
      });
      setPendingImportPayload(null);
      await loadStatus();
    } catch (err: any) {
      setBanner({
        type: 'error',
        message: isEn
          ? `Import failed: ${err?.message || 'Error'}`
          : `นำเข้าข้อมูลไม่สำเร็จ: ${err?.message || 'Error'}`
      });
    } finally {
      setIsBusy(false);
    }
  };

  const stats = statusData?.stats;

  return (
    <div className="w-full max-w-[1440px] mx-auto p-3 sm:p-5 space-y-5 font-sans text-slate-100">
      {/* Hidden Import File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleFileSelected}
        className="hidden"
      />

      {/* Page Header */}
      <div className="bg-[#0c1018] border border-white/10 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight flex items-center gap-2.5">
            <Database className="w-5 h-5 text-cyan-400 shrink-0" />
            <span>
              {isEn
                ? 'Central Server Database & Backup'
                : 'จัดการฐานข้อมูลกลาง & สำรองข้อมูล (Drive D: / Server)'}
            </span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            {isEn
              ? 'Manage the shared local JSON database, view LAN access URLs, and create or restore disk backups.'
              : 'ตรวจสอบตำแหน่งเก็บข้อมูลบนเครื่อง Server ดูลิงก์ LAN สำหรับเครื่องอื่น และสำรอง/กู้คืนไฟล์ฐานข้อมูล'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadStatus()}
            disabled={isLoading || isBusy}
            className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/10 text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{isEn ? 'Refresh' : 'รีเฟรช'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportLiveDb}
            disabled={isBusy}
            className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/10 text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            <span>{isEn ? 'Export Live JSON' : 'ดาวน์โหลดไฟล์ฐานข้อมูล'}</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isBusy}
            className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/10 text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <Upload className="w-3.5 h-3.5 text-amber-400" />
            <span>{isEn ? 'Import Backup' : 'นำเข้าไฟล์ Backup'}</span>
          </button>

          <button
            type="button"
            onClick={handleCreateBackup}
            disabled={isBusy}
            className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{isEn ? 'Create Backup Now' : 'สำรองข้อมูลทันที'}</span>
          </button>
        </div>
      </div>

      {/* Dismissible Status Banner */}
      {banner && (
        <div
          className={`p-3.5 rounded-xl border text-xs sm:text-sm flex items-center justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-950/60 border-rose-500/40 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{banner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="p-1 rounded hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer shrink-0"
            aria-label="Close message"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 4-Card Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="bg-[#0c1018] border border-white/10 rounded-xl p-4 space-y-1.5">
          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>{isEn ? 'Database Storage Path' : 'ตำแหน่งไฟล์ฐานข้อมูล'}</span>
          </div>
          <div
            className="text-xs font-mono font-semibold text-white truncate"
            title={stats?.dbFile || ''}
          >
            {isLoading ? '...' : (stats?.dbFile || '-')}
          </div>
          <div className="text-[11px] text-slate-400 font-mono truncate" title={stats?.backupDir || ''}>
            {isEn ? 'Backups:' : 'โฟลเดอร์ Backup:'} {stats?.backupDir || '-'}
          </div>
        </div>

        <div className="bg-[#0c1018] border border-white/10 rounded-xl p-4 space-y-1.5">
          <div className="text-xs text-slate-400">
            {isEn ? 'Database Size & Revision' : 'ขนาดฐานข้อมูล & เวอร์ชันอัปเดต'}
          </div>
          <div className="text-lg font-bold text-white font-mono tabular-nums">
            {isLoading ? '...' : formatBytes(stats?.dbSizeBytes || 0)}
          </div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
            Revision #{stats?.revision ?? 0} · {stats?.keyCount ?? 0} {isEn ? 'datasets' : 'ชุดข้อมูล'}
          </div>
        </div>

        <div className="bg-[#0c1018] border border-white/10 rounded-xl p-4 space-y-1.5">
          <div className="text-xs text-slate-400">
            {isEn ? 'Auto-Backup Schedule' : 'รอบการสำรองข้อมูลอัตโนมัติ'}
          </div>
          <div className="text-lg font-bold text-white font-mono tabular-nums">
            {isLoading ? '...' : `${stats?.autoBackupMinutes ?? 15} ${isEn ? 'min' : 'นาที'}`}
          </div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
            {isEn
              ? `Keep latest ${stats?.maxBackupFiles ?? 30} files · ${stats?.backupCount ?? 0} stored`
              : `เก็บสูงสุด ${stats?.maxBackupFiles ?? 30} ไฟล์ · มีอยู่ ${stats?.backupCount ?? 0} ไฟล์`}
          </div>
        </div>

        <div className="bg-[#0c1018] border border-white/10 rounded-xl p-4 space-y-1.5">
          <div className="text-xs text-slate-400">
            {isEn ? 'Last Backup & Sync Time' : 'สำรองข้อมูลล่าสุด'}
          </div>
          <div className="text-sm font-bold text-emerald-300 font-mono tabular-nums">
            {isLoading ? '...' : formatTimestamp(stats?.lastBackupAt, isEn)}
          </div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
            {isEn ? 'Last DB write:' : 'อัปเดตข้อมูลล่าสุด:'} {formatTimestamp(stats?.updatedAt, isEn)}
          </div>
        </div>
      </div>

      {/* LAN Access URLs Section */}
      <div className="bg-[#0c1018] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-cyan-400 shrink-0" />
            <h2 className="text-sm font-bold text-white">
              {isEn ? 'LAN Access URLs for Other Workstations' : 'ลิงก์สำหรับเครื่องอื่นในวง LAN (IP:Port)'}
            </h2>
          </div>
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            {isEn ? 'Listening Port:' : 'พอร์ตที่เปิดใช้งาน:'} {statusData?.port ?? 3000}
          </span>
        </div>

        {statusData && statusData.lanUrls.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {statusData.lanUrls.map(url => {
              const isCopied = copiedUrl === url;
              return (
                <div
                  key={url}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0f172a] border border-white/10"
                >
                  <span className="text-xs font-mono font-semibold text-cyan-300 truncate tabular-nums">
                    {url}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl(url)}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-300">{isEn ? 'Copied' : 'คัดลอกแล้ว'}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Copy' : 'คัดลอก'}</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-400">
            {isEn
              ? `No external LAN IPv4 adapters detected. Access locally via http://localhost:${statusData?.port ?? 3000}`
              : `ไม่พบการ์ดเครือข่าย LAN ภายนอก สามารถเข้าใช้งานบนเครื่องนี้ได้ที่ http://localhost:${statusData?.port ?? 3000}`}
          </p>
        )}
      </div>

      {/* Backups History Table */}
      <div className="bg-[#0c1018] border border-white/10 rounded-2xl overflow-hidden">
        <div className="p-4 sm:px-5 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-white">
              {isEn ? 'Disk Backup Snapshots' : 'รายการไฟล์สำรองข้อมูลบนดิสก์ (Backup Snapshots)'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {isEn
                ? 'Restoring a snapshot creates a safety backup of your current database first.'
                : 'ก่อนกู้คืนข้อมูล ระบบจะสร้างไฟล์สำรองข้อมูลปัจจุบันเก็บไว้ให้อัตโนมัติ 1 ชุดเสมอ'}
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={isEn ? 'Search backup filename...' : 'ค้นหาชื่อไฟล์ Backup...'}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#0f172a] border border-white/10 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0f172a] border-b border-white/10 text-slate-400 font-medium">
              <tr>
                <th className="py-2.5 px-4">{isEn ? 'Backup File Name' : 'ชื่อไฟล์สำรองข้อมูล'}</th>
                <th className="py-2.5 px-4">{isEn ? 'Trigger Type' : 'ประเภทการสำรอง'}</th>
                <th className="py-2.5 px-4">{isEn ? 'Created At' : 'วัน-เวลาที่สร้าง'}</th>
                <th className="py-2.5 px-4 text-right">{isEn ? 'Size' : 'ขนาดไฟล์'}</th>
                <th className="py-2.5 px-4 text-right">{isEn ? 'Actions' : 'จัดการ'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {isLoading ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={5} className="py-3 px-4">
                      <div className="h-5 bg-slate-800/60 rounded animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : filteredBackups.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 px-4 text-center space-y-3">
                    <div className="text-sm font-medium text-slate-300">
                      {searchQuery
                        ? (isEn ? 'No backup files match your search.' : 'ไม่พบไฟล์สำรองข้อมูลที่ตรงกับคำค้นหา')
                        : (isEn ? 'No backup snapshots created yet.' : 'ยังไม่มีไฟล์สำรองข้อมูลในโฟลเดอร์ Backup')}
                    </div>
                    <p className="text-xs text-slate-500">
                      {isEn
                        ? 'Create a manual snapshot now to save a recoverable copy on disk.'
                        : 'กดปุ่มสำรองข้อมูลทันที เพื่อสร้างไฟล์สำรองชุดแรกเก็บไว้บนเครื่อง'}
                    </p>
                    {!searchQuery && (
                      <button
                        type="button"
                        onClick={handleCreateBackup}
                        disabled={isBusy}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{isEn ? 'Create First Backup' : 'สร้างไฟล์ Backup แรก'}</span>
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredBackups.map(file => (
                  <tr key={file.name} className="hover:bg-white/[0.03] transition-colors">
                    <td className="py-2.5 px-4 font-mono font-medium text-cyan-300 whitespace-nowrap">
                      {file.name}
                    </td>
                    <td className="py-2.5 px-4 text-slate-300 whitespace-nowrap">
                      {deriveBackupReason(file.name, isEn)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-300 whitespace-nowrap tabular-nums">
                      {formatTimestamp(file.createdAt, isEn)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-right text-slate-200 whitespace-nowrap tabular-nums">
                      {formatBytes(file.sizeBytes)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-2">
                        <a
                          href={`/api/db/backups/${encodeURIComponent(file.name)}/download`}
                          download={file.name}
                          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5 text-cyan-400" />
                          <span>{isEn ? 'Download' : 'โหลดไฟล์'}</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => setPendingRestoreFile(file)}
                          disabled={isBusy}
                          className="px-2.5 py-1 rounded bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/40 text-amber-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Restore' : 'กู้คืน'}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Restore Confirmation Modal (Server Snapshot) */}
      {pendingRestoreFile && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={e => e.stopPropagation()}
        >
          <div className="bg-[#0f172a] border border-amber-500/40 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-amber-950/60 border border-amber-500/40 text-amber-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-sm font-bold text-white">
                  {isEn ? 'Confirm Database Restore' : 'ยืนยันการกู้คืนฐานข้อมูล'}
                </h3>
                <p className="text-slate-300 leading-relaxed">
                  {isEn
                    ? `Restore central database from "${pendingRestoreFile.name}"? Current data will be backed up automatically first, and all connected PCs will update immediately.`
                    : `ต้องการกู้คืนฐานข้อมูลกลางจากไฟล์ "${pendingRestoreFile.name}" ใช่หรือไม่? ระบบจะสำรองข้อมูลปัจจุบันเก็บไว้ก่อนกู้คืน และอัปเดตไปยังทุกเครื่องที่เชื่อมต่อทันที`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setPendingRestoreFile(null)}
                disabled={isBusy}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                {isEn ? 'Cancel' : 'ยกเลิก'}
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmRestore()}
                disabled={isBusy}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                {isBusy
                  ? (isEn ? 'Restoring...' : 'กำลังกู้คืน...')
                  : (isEn ? 'Confirm Restore' : 'ยืนยันกู้คืนข้อมูล')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Confirmation Modal (Uploaded JSON File) */}
      {pendingImportPayload && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={e => e.stopPropagation()}
        >
          <div className="bg-[#0f172a] border border-cyan-500/40 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-cyan-950/60 border border-cyan-500/40 text-cyan-400 shrink-0">
                <Upload className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-sm font-bold text-white">
                  {isEn ? 'Confirm Import Backup File' : 'ยืนยันการนำเข้าไฟล์สำรองข้อมูล'}
                </h3>
                <p className="text-slate-300 leading-relaxed">
                  {isEn
                    ? `Import "${pendingImportPayload.fileName}" (${pendingImportPayload.keyCount} datasets) into the central server database? A safety backup will be created before overwriting.`
                    : `ต้องการนำเข้าไฟล์ "${pendingImportPayload.fileName}" (${pendingImportPayload.keyCount} ชุดข้อมูล) เข้าสู่ฐานข้อมูลกลางใช่หรือไม่? ระบบจะสำรองข้อมูลปัจจุบันเก็บไว้ก่อน`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setPendingImportPayload(null)}
                disabled={isBusy}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                {isEn ? 'Cancel' : 'ยกเลิก'}
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmImport()}
                disabled={isBusy}
                className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                {isBusy
                  ? (isEn ? 'Importing...' : 'กำลังนำเข้า...')
                  : (isEn ? 'Confirm Import' : 'ยืนยันนำเข้าข้อมูล')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
