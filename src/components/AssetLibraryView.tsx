import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Film,
  HardDrive,
  History,
  Image as ImageIcon,
  Layers,
  Mic,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type {
  AnimeProject,
  ProjectRevisionEntry,
  ProjectVersionSnapshot,
  RenderedVideoArtifact,
  VisualAssetRecord,
} from '../studio/types.ts';

interface AssetLibraryViewProps {
  project: AnimeProject;
  adminToken: string | null;
  onSelectProject: (id: string) => void;
  onRefreshProject: (updated: AnimeProject) => void;
  onReloadAll: () => Promise<void>;
}

type AssetTab = 'all' | 'images' | 'videos' | 'audio' | 'snapshots' | 'revisions';

interface AssetsApiPayload {
  visualAssets: VisualAssetRecord[];
  videos: (RenderedVideoArtifact & { episodeNumber?: number })[];
  audioAssets: {
    dialogueId: string;
    episodeId: string;
    episodeNumber: number;
    sceneId: string;
    sceneNumber: number;
    characterName: string;
    hasOriginalAudio: boolean;
    dubbedLanguages: string[];
  }[];
  snapshots: ProjectVersionSnapshot[];
  revisions: ProjectRevisionEntry[];
  storageStats: {
    projectJsonBytes: number;
    imagesBytes: number;
    videosBytes: number;
    totalBytes: number;
  };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const AssetLibraryView: React.FC<AssetLibraryViewProps> = ({
  project,
  adminToken,
  onSelectProject,
  onRefreshProject,
  onReloadAll,
}) => {
  const [assets, setAssets] = useState<AssetsApiPayload | null>(null);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<AssetTab>('all');
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [cloneTitle, setCloneTitle] = useState(`${project.title} (نسخة)`);
  const [restoreJson, setRestoreJson] = useState('');
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const authHeaders = useCallback(
    (json = true): Record<string, string> => {
      const h: Record<string, string> = {};
      if (json) h['Content-Type'] = 'application/json';
      if (adminToken) h.Authorization = `Bearer ${adminToken}`;
      return h;
    },
    [adminToken],
  );

  const loadAssets = useCallback(async () => {
    const res = await fetch(`/api/studio/projects/${project.id}/assets`, {
      headers: authHeaders(false),
    });
    if (res.ok) {
      setAssets(await res.json());
    }
  }, [project.id, authHeaders]);

  useEffect(() => {
    setCloneTitle(`${project.title} (نسخة)`);
    void loadAssets();
  }, [loadAssets, project.title, project.updatedAt]);

  const handleApproveAsset = async (assetId: string) => {
    setBusy(assetId);
    setBanner(null);
    try {
      const res = await fetch(`/api/studio/projects/${project.id}/assets/${assetId}/approve`, {
        method: 'POST',
        headers: authHeaders(false),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر اعتماد الأصل البصري.');
      if (data.project) onRefreshProject(data.project);
      await loadAssets();
      setBanner({ type: 'ok', text: `تم اعتماد الصورة ${data.approved?.fileName} كنسخة نشطة.` });
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'فشل اعتماد الصورة.' });
    } finally {
      setBusy(null);
    }
  };

  const handleCreateSnapshot = async () => {
    setBusy('snapshot');
    setBanner(null);
    try {
      const res = await fetch(`/api/studio/projects/${project.id}/snapshots`, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ label: snapshotLabel.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر إنشاء نقطة الاستعادة.');
      if (data.project) onRefreshProject(data.project);
      setSnapshotLabel('');
      await loadAssets();
      setBanner({ type: 'ok', text: `تم حفظ نقطة الاستعادة: ${data.snapshot?.label}` });
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'فشل إنشاء Snapshot.' });
    } finally {
      setBusy(null);
    }
  };

  const handleRestoreSnapshot = async (snapshotId: string) => {
    setBusy(snapshotId);
    setBanner(null);
    try {
      const res = await fetch(
        `/api/studio/projects/${project.id}/snapshots/${snapshotId}/restore`,
        {
          method: 'POST',
          headers: authHeaders(false),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر استعادة الإصدار.');
      if (data.project) onRefreshProject(data.project);
      await loadAssets();
      setBanner({ type: 'ok', text: 'تمت استعادة نقطة الاستعادة بنجاح وحفظ نسخة التراجع.' });
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'فشل استعادة الإصدار.' });
    } finally {
      setBusy(null);
    }
  };

  const handleDuplicateProject = async () => {
    setBusy('duplicate');
    setBanner(null);
    try {
      const res = await fetch(`/api/studio/projects/${project.id}/duplicate`, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ title: cloneTitle.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر استنساخ المشروع.');
      await onReloadAll();
      if (data.project?.id) onSelectProject(data.project.id);
      setBanner({ type: 'ok', text: `تم استنساخ المشروع: ${data.project?.title}` });
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'فشل استنساخ المشروع.' });
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadEncryptedBackup = async () => {
    if (!adminToken) {
      setBanner({
        type: 'err',
        text: 'يلزم تسجيل دخول المسؤول من قسم AI Providers Management لتصدير نسخة مشفرة V2.',
      });
      return;
    }
    setBusy('download-enc');
    setBanner(null);
    try {
      const res = await fetch(`/api/studio/projects/${project.id}/backup/encrypted`, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ passphrase: backupPassphrase.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر إنشاء النسخة المشفرة.');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hikaya_backup_v2_enc_${project.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBanner({ type: 'ok', text: 'تم تنزيل النسخة الاحتياطية المشفرة (AES-256-GCM V2).' });
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'فشل تصدير النسخة المشفرة.' });
    } finally {
      setBusy(null);
    }
  };

  const handleRestoreBackup = async () => {
    if (!adminToken) {
      setBanner({
        type: 'err',
        text: 'يلزم فتح جلسة المسؤول من قسم AI Providers Management قبل استعادة نسخة احتياطية.',
      });
      return;
    }
    if (!restoreJson.trim()) {
      setBanner({ type: 'err', text: 'يرجى لصق محتوى ملف النسخة الاحتياطية JSON أو اختياره من جهازك.' });
      return;
    }
    setBusy('restore-backup');
    setBanner(null);
    try {
      const parsed = JSON.parse(restoreJson);
      const res = await fetch('/api/studio/backups/restore', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          envelope: parsed,
          passphrase: backupPassphrase.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل استعادة النسخة الاحتياطية.');
      setRestoreJson('');
      await onReloadAll();
      if (data.project?.id) onSelectProject(data.project.id);
      setBanner({
        type: 'ok',
        text: `تم التحقق من سلامة SHA-256 وفك التشفير واستعادة المشروع "${data.project?.title}" بنجاح.`,
      });
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'ملف النسخة الاحتياطية غير صالح أو تالف.' });
    } finally {
      setBusy(null);
    }
  };

  const handleBackupFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRestoreJson(text);
  };

  const q = query.trim().toLowerCase();
  const filteredImages = (assets?.visualAssets ?? []).filter(
    (a) =>
      !q ||
      a.fileName.toLowerCase().includes(q) ||
      a.targetId.toLowerCase().includes(q) ||
      a.prompt.toLowerCase().includes(q),
  );
  const filteredVideos = (assets?.videos ?? []).filter(
    (v) =>
      !q ||
      v.fileName.toLowerCase().includes(q) ||
      (v.sceneId ?? '').toLowerCase().includes(q),
  );
  const filteredAudio = (assets?.audioAssets ?? []).filter(
    (au) =>
      !q ||
      au.characterName.toLowerCase().includes(q) ||
      au.dialogueId.toLowerCase().includes(q),
  );
  const filteredSnapshots = (assets?.snapshots ?? []).filter(
    (s) => !q || s.label.toLowerCase().includes(q) || s.summary.toLowerCase().includes(q),
  );
  const filteredRevisions = (assets?.revisions ?? []).filter(
    (r) => !q || r.action.toLowerCase().includes(q) || r.details.toLowerCase().includes(q),
  );

  return (
    <div className="space-y-6 rounded-lg border border-slate-800 bg-[#0B101B] p-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <div className="text-xs font-mono text-amber-400">
            CENTRAL ASSET LIBRARY · VERSIONING · VERIFIED BACKUP
          </div>
          <h3 className="text-xl font-bold text-slate-100 mt-1">
            مكتبة الأصول المركزية وسجل الإصدارات ({project.title})
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            إدارة الصور المولدة واعتماد النسخة النشطة، ملفات الفيديو MP4، المسارات الصوتية، نقاط الاستعادة (Snapshots)، والاستنساخ والنسخ الاحتياطي الموثق بـ SHA-256.
          </p>
        </div>

        {assets?.storageStats && (
          <div className="flex items-center gap-3 rounded border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-300">
            <HardDrive className="w-4 h-4 text-sky-400 shrink-0" />
            <span>
              الحجم: {formatBytes(assets.storageStats.totalBytes)} (صور{' '}
              {formatBytes(assets.storageStats.imagesBytes)} · فيديو{' '}
              {formatBytes(assets.storageStats.videosBytes)})
            </span>
          </div>
        )}
      </div>

      {banner && (
        <div
          className={`rounded-md border px-4 py-2.5 text-xs ${
            banner.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Search + Category Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(
            [
              ['all', 'الكل'],
              ['images', `الصور (${assets?.visualAssets.length ?? 0})`],
              ['videos', `الفيديو (${assets?.videos.length ?? 0})`],
              ['audio', `الصوت والدبلجة (${assets?.audioAssets.length ?? 0})`],
              ['snapshots', `الإصدارات (${assets?.snapshots.length ?? 0})`],
              ['revisions', `سجل التعديلات (${assets?.revisions.length ?? 0})`],
            ] as [AssetTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded px-3 py-1.5 font-medium whitespace-nowrap shrink-0 ${
                tab === id
                  ? 'bg-sky-500 text-slate-950'
                  : 'border border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute right-3 top-2.5" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث في الأصول والسجلات..."
            className="w-full rounded border border-slate-700 bg-slate-950 pr-8 pl-3 py-1.5 text-xs text-slate-100"
          />
        </div>
      </div>

      {/* Versioning, Cloning & Verified Backup Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        <div className="rounded border border-slate-800 bg-slate-950 p-4 space-y-3">
          <div className="font-semibold text-sky-400 flex items-center gap-2">
            <Layers className="w-4 h-4" />
            <span>نقاط الاستعادة (Snapshots) والاستنساخ</span>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={snapshotLabel}
              onChange={(e) => setSnapshotLabel(e.target.value)}
              placeholder="اسم نقطة الاستعادة (اختياري)..."
              className="flex-1 rounded border border-slate-700 bg-[#0B101B] px-2.5 py-1.5 text-slate-100"
            />
            <button
              type="button"
              disabled={busy === 'snapshot'}
              onClick={() => void handleCreateSnapshot()}
              className="inline-flex items-center gap-1.5 rounded bg-sky-500 px-3 py-1.5 font-semibold text-slate-950 hover:bg-sky-400 whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>حفظ Snapshot</span>
            </button>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={cloneTitle}
              onChange={(e) => setCloneTitle(e.target.value)}
              placeholder="اسم المشروع المستنسخ..."
              className="flex-1 rounded border border-slate-700 bg-[#0B101B] px-2.5 py-1.5 text-slate-100"
            />
            <button
              type="button"
              disabled={busy === 'duplicate'}
              onClick={() => void handleDuplicateProject()}
              className="inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 font-semibold text-amber-300 hover:bg-amber-500/25 whitespace-nowrap shrink-0"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>استنساخ المشروع</span>
            </button>
          </div>
        </div>

        <div className="rounded border border-slate-800 bg-slate-950 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-emerald-400 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" />
              <span>النسخ الاحتياطي الموثق V1/V2 (خالي من الأسرار)</span>
            </span>
            <div className="flex flex-wrap gap-1.5">
              <a
                href={`/api/studio/projects/${project.id}/backup`}
                download={`hikaya_backup_${project.id}.json`}
                className="inline-flex items-center gap-1 rounded bg-emerald-500 px-2.5 py-1 font-semibold text-slate-950 hover:bg-emerald-400 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Backup V1</span>
              </a>
              <button
                type="button"
                disabled={busy === 'download-enc'}
                onClick={() => void handleDownloadEncryptedBackup()}
                className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-semibold text-amber-300 hover:bg-amber-500/25 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تصدير مشفر V2</span>
              </button>
            </div>
          </div>
          <input
            type="password"
            value={backupPassphrase}
            onChange={(e) => setBackupPassphrase(e.target.value)}
            placeholder="عبارة مرور اختيارية لتشفير/فك تشفير النسخة V2 (AES-256-GCM)..."
            className="w-full rounded border border-slate-800 bg-[#0B101B] px-2.5 py-1.5 text-slate-200"
          />
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#0B101B] px-2.5 py-1.5 text-slate-300 cursor-pointer hover:border-sky-500">
              <Upload className="w-3.5 h-3.5" />
              <span>اختيار ملف Backup JSON</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleBackupFileUpload(e)}
                className="hidden"
              />
            </label>
            <button
              type="button"
              disabled={busy === 'restore-backup'}
              onClick={() => void handleRestoreBackup()}
              className="inline-flex items-center gap-1.5 rounded border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 font-semibold text-sky-300 hover:bg-sky-500/25 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>التحقق واستعادة النسخة الاحتياطية</span>
            </button>
          </div>
          <textarea
            rows={2}
            value={restoreJson}
            onChange={(e) => setRestoreJson(e.target.value)}
            placeholder="أو الصق محتوى JSON للنسخة الاحتياطية V1/V2 هنا..."
            className="w-full rounded border border-slate-800 bg-[#0B101B] px-2.5 py-1.5 font-mono text-[11px] text-slate-200"
          />
        </div>
      </div>

      {/* Visual Assets Section */}
      {(tab === 'all' || tab === 'images') && (
        <div className="space-y-3">
          <h4 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-sky-400" />
            <span>سجل الأصول البصرية وتاريخ الاعتماد ({filteredImages.length})</span>
          </h4>
          {filteredImages.length === 0 ? (
            <div className="text-xs text-slate-500">لا توجد صور مولدة محفوظة لهذا المشروع بعد.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {filteredImages.map((asset) => (
                <div
                  key={asset.id}
                  className={`rounded border p-3 space-y-2 text-xs ${
                    asset.approved
                      ? 'border-emerald-500/50 bg-emerald-500/5'
                      : 'border-slate-800 bg-slate-950'
                  }`}
                >
                  <img
                    src={asset.imageUrl}
                    alt={asset.fileName}
                    className="w-full h-36 object-cover rounded border border-slate-800"
                  />
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="text-sky-400">
                      {asset.targetType}:{asset.targetId}
                    </span>
                    <span className="text-slate-400">{formatBytes(asset.fileSizeBytes)}</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 truncate">
                    SHA256: {asset.sha256.slice(0, 12)} · {asset.providerUsed}/{asset.modelUsed}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    {asset.approved ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>نسخة معتمدة نشطة</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busy === asset.id}
                        onClick={() => void handleApproveAsset(asset.id)}
                        className="rounded border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-sky-300 hover:bg-sky-500/25"
                      >
                        اعتماد كنسخة نشطة
                      </button>
                    )}
                    <a
                      href={asset.imageUrl}
                      download={asset.fileName}
                      className="text-slate-400 hover:text-slate-200"
                    >
                      تنزيل
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Videos & Audio */}
      {(tab === 'all' || tab === 'videos') && (
        <div className="space-y-3">
          <h4 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <Film className="w-4 h-4 text-amber-400" />
            <span>ملفات الفيديو المُصيّرة ({filteredVideos.length})</span>
          </h4>
          {filteredVideos.length === 0 ? (
            <div className="text-xs text-slate-500">لم يُصيّر فيديو MP4 لهذا المشروع بعد.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredVideos.map((v) => (
                <div key={v.id} className="rounded border border-slate-800 bg-slate-950 p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between font-mono text-sky-400">
                    <span>
                      {v.renderKind === 'neural' ? 'Neural Video' : 'Animatic MP4 (FFmpeg)'} ·{' '}
                      {v.width}x{v.height}
                    </span>
                    <span className="text-slate-400">{formatBytes(v.fileSizeBytes)}</span>
                  </div>
                  <video controls src={v.videoUrl} className="w-full max-h-40 rounded bg-black" />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {(tab === 'all' || tab === 'audio') && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <Mic className="w-4 h-4 text-emerald-400" />
            <span>الأصول الصوتية والدبلجة ({filteredAudio.length})</span>
          </h4>
          {filteredAudio.length === 0 ? (
            <div className="text-xs text-slate-500">لا توجد مسارات صوتية مولدة بعد.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
              {filteredAudio.map((a) => (
                <div
                  key={a.dialogueId}
                  className="rounded border border-slate-800 bg-slate-950 px-3 py-2 flex items-center justify-between"
                >
                  <span className="text-slate-200">
                    ح{a.episodeNumber} · م{a.sceneNumber} — {a.characterName}
                  </span>
                  <span className="font-mono text-sky-400">
                    {a.hasOriginalAudio ? 'Original' : 'No Orig'} · Dub:{' '}
                    {a.dubbedLanguages.length > 0 ? a.dubbedLanguages.join(',') : 'none'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Snapshots & Revisions */}
      {(tab === 'all' || tab === 'snapshots') && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <History className="w-4 h-4 text-sky-400" />
            <span>نقاط الاستعادة المحفوظة ({filteredSnapshots.length})</span>
          </h4>
          {filteredSnapshots.length === 0 ? (
            <div className="text-xs text-slate-500">لا توجد نقاط استعادة محفوظة بعد.</div>
          ) : (
            <div className="space-y-2 text-xs">
              {filteredSnapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="rounded border border-slate-800 bg-slate-950 p-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-semibold text-slate-100">{snap.label}</div>
                    <div className="text-slate-400">{snap.summary}</div>
                    <div className="text-[11px] font-mono text-slate-500">{snap.createdAt}</div>
                  </div>
                  <button
                    type="button"
                    disabled={busy === snap.id}
                    onClick={() => void handleRestoreSnapshot(snap.id)}
                    className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-amber-300 hover:bg-amber-500/25"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>استعادة</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {(tab === 'all' || tab === 'revisions') && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-slate-200">
            سجل التعديلات التاريخي ({filteredRevisions.length})
          </h4>
          {filteredRevisions.length === 0 ? (
            <div className="text-xs text-slate-500">لا توجد تعديلات مسجلة بعد.</div>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs font-mono">
              {filteredRevisions.slice(0, 20).map((rev) => (
                <div key={rev.id} className="rounded border border-slate-800 bg-slate-950 px-3 py-2">
                  <span className="text-sky-400">[{rev.action}]</span>{' '}
                  <span className="text-slate-200">{rev.details}</span>{' '}
                  <span className="text-slate-500">({rev.timestamp})</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
