import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  BookOpen,
  CheckCircle2,
  Clapperboard,
  Film,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Languages,
  Layers,
  LayoutDashboard,
  Menu,
  Mic,
  PlusSquare,
  Scissors,
  Settings,
  ShieldCheck,
  Sparkles,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import {
  AudioStudioView,
  EditingStudioView,
  QualityControlView,
  VoiceStudioView,
} from './components/AudioAndPostStudios.tsx';
import {
  ExportCenterView,
  ProjectLibraryAndCoreView,
  SettingsAndAuditView,
} from './components/DeliveryAndCoreStudios.tsx';
import {
  CharacterStudioView,
  StoryStudioView,
  WorldBuilderView,
} from './components/NarrativeStudios.tsx';
import { DashboardView, NewProjectView } from './components/OverviewAndCreation.tsx';
import {
  AnimationStudioView,
  ImageStudioView,
  ScreenplayStudioView,
  StoryboardStudioView,
} from './components/ProductionStudios.tsx';
import { ProvidersManagementView } from './components/ProvidersManagementView.tsx';
import { SubtitlesAndDubbingView } from './components/SubtitlesAndDubbingView.tsx';
import type {
  AIProviderInfo,
  AnimeProject,
  Phase1AuditReport,
  ProductionJob,
  StudioSectionId,
} from './studio/types.ts';

export interface StudioAuthStatus {
  isAdminConfigured: boolean;
  authMode: string;
  authenticated: boolean;
  workspaceId?: string;
  role?: 'admin' | 'member';
}

const NAV_ITEMS: { id: StudioSectionId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'new-project', label: 'New Project', icon: PlusSquare },
  { id: 'story', label: 'Story Studio', icon: Sparkles },
  { id: 'characters', label: 'Character Studio', icon: Users },
  { id: 'world', label: 'World Builder', icon: Globe },
  { id: 'screenplay', label: 'Screenplay Studio', icon: BookOpen },
  { id: 'storyboard', label: 'Storyboard Studio', icon: Layers },
  { id: 'image', label: 'Image Studio', icon: ImageIcon },
  { id: 'animation', label: 'Animation Studio', icon: Film },
  { id: 'voice', label: 'Voice Studio', icon: Mic },
  { id: 'audio', label: 'Audio Studio', icon: Volume2 },
  { id: 'editing', label: 'Editing Studio', icon: Scissors },
  { id: 'subtitles', label: 'Subtitles & Dubbing', icon: Languages },
  { id: 'qc', label: 'Quality Control', icon: CheckCircle2 },
  { id: 'export', label: 'Export Center', icon: Archive },
  { id: 'library', label: 'Project Library', icon: FolderOpen },
  { id: 'ai-providers', label: 'AI Providers Management', icon: KeyRound },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function App() {
  const [activeSection, setActiveSection] = useState<StudioSectionId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [projects, setProjects] = useState<AnimeProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [activeEpisodeId, setActiveEpisodeId] = useState<string>('');
  const [jobs, setJobs] = useState<ProductionJob[]>([]);
  const [audit, setAudit] = useState<Phase1AuditReport | null>(null);
  const [providers, setProviders] = useState<AIProviderInfo[]>([]);
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [openaiConfigured, setOpenaiConfigured] = useState(false);
  const [envStatus, setEnvStatus] = useState<any>(null);
  // Kept strictly in React state memory (never stored in localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<StudioAuthStatus>({
    isAdminConfigured: false,
    authMode: 'first_run_claim',
    authenticated: false,
  });
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<{
    status: 'idle' | 'saving' | 'saved' | 'error';
    message?: string;
  }>({ status: 'idle' });

  const loadAll = useCallback(async (tokenOverride?: string | null) => {
    const tokenToUse = tokenOverride !== undefined ? tokenOverride : adminToken;
    const headers: Record<string, string> = tokenToUse
      ? { Authorization: `Bearer ${tokenToUse}` }
      : {};
    try {
      const [projRes, auditRes, provRes, authRes] = await Promise.all([
        fetch('/api/studio/projects', { headers }),
        fetch('/api/audit'),
        fetch('/api/providers'),
        fetch('/api/auth/status', { headers }),
      ]);
      const projData = await projRes.json();
      const auditData = await auditRes.json();
      const provData = await provRes.json();
      const authData = await authRes.json();

      const list: AnimeProject[] = projData.projects ?? [];
      setProjects(list);
      setJobs(projData.jobs ?? []);
      setAudit(auditData);
      setProviders(provData.providers ?? []);
      setGeminiConfigured(Boolean(provData.geminiConfigured));
      setOpenaiConfigured(Boolean(provData.openaiConfigured));
      setEnvStatus(provData.env ?? null);
      setAuthStatus(authData);

      if (list.length > 0) {
        setActiveProjectId((prev) => (list.some((p) => p.id === prev) ? prev : list[0].id));
      }
    } finally {
      setLoading(false);
    }
  }, [adminToken]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0];
  const activeEpisode =
    activeProject?.episodes.find((ep) => ep.id === activeEpisodeId) ??
    activeProject?.episodes[0];

  const getAuthHeaders = (json = true): Record<string, string> => {
    const headers: Record<string, string> = {};
    if (json) headers['Content-Type'] = 'application/json';
    if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
    return headers;
  };

  const handleSaveProject = async (updated: AnimeProject) => {
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setSaveState({ status: 'saving' });
    try {
      const res = await fetch(`/api/studio/projects/${updated.id}`, {
        method: 'PUT',
        headers: getAuthHeaders(true),
        body: JSON.stringify(updated),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'تعذر حفظ المشروع على الخادم.');
      }
      if (data.project) {
        setProjects((prev) => prev.map((p) => (p.id === data.project.id ? data.project : p)));
      }
      setSaveState({ status: 'saved', message: 'تم الحفظ' });
      setTimeout(() => {
        setSaveState((prev) => (prev.status === 'saved' ? { status: 'idle' } : prev));
      }, 2200);
    } catch (err: any) {
      setSaveState({ status: 'error', message: err?.message || 'فشل الحفظ' });
      throw err;
    }
  };

  const handleRefreshProject = (updated: AnimeProject) => {
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  };

  const handleCreateProject = async (payload: {
    mode: 'auto' | 'gemini' | 'openai' | 'hikaya-local' | 'local';
    title: string;
    japaneseTitle: string;
    genre: string;
    premise: string;
  }) => {
    const res = await fetch('/api/studio/projects', {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify(
        payload.mode === 'auto'
          ? { ...payload, mode: 'ai', aiProvider: 'auto' }
          : payload,
      ),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'تعذر إنشاء المشروع.');
    const created: AnimeProject = data.project;
    setProjects((prev) => [created, ...prev]);
    setActiveProjectId(created.id);
    if (created.episodes[0]) setActiveEpisodeId(created.episodes[0].id);
    setActiveSection('dashboard');
    void loadAll();
  };

  const handleGenerateEpisode = async (
    prompt: string,
    aiProvider: 'auto' | 'gemini' | 'openai' | 'hikaya-local' = 'auto',
  ) => {
    if (!activeProject) return;
    const res = await fetch(`/api/studio/projects/${activeProject.id}/episodes/generate`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ prompt, aiProvider }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'تعذر توليد الحلقة.');
    if (data.project) {
      handleRefreshProject(data.project);
      if (data.episode) setActiveEpisodeId(data.episode.id);
    }
  };

  const handleDeleteProject = async (id: string) => {
    await fetch(`/api/studio/projects/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(false),
    });
    await loadAll();
  };

  if (loading || !activeProject) {
    return (
      <div className="min-h-screen bg-[#05070D] text-slate-200 flex items-center justify-center">
        <div className="text-sm font-mono text-sky-400">جاري تحميل HIKAYA AI STUDIO...</div>
      </div>
    );
  }

  const navigateTo = (sec: StudioSectionId) => {
    setActiveSection(sec);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#05070D] text-slate-100 flex relative overflow-x-hidden">
      {/* Mobile Backdrop Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/70 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar Navigation (18 Studio Sections, responsive mobile drawer + desktop fixed column) */}
      <aside
        className={`fixed inset-y-0 right-0 z-40 w-64 shrink-0 border-l border-slate-800/80 bg-[#070B14] flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : 'translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="px-5 py-5 border-b border-slate-800/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Clapperboard className="w-6 h-6 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <div className="font-bold text-base tracking-tight text-slate-50 whitespace-nowrap">
                HIKAYA AI STUDIO
              </div>
              <div className="text-[11px] font-mono text-sky-400 whitespace-nowrap">
                GOOGLE-V5
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden rounded p-1 text-slate-400 hover:text-slate-100"
            aria-label="إغلاق القائمة"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="أقسام الاستوديو">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`w-full flex items-center gap-3 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-sky-500/15 text-sky-300 border border-sky-500/40'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-100 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-sky-400' : 'text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean 3-Zone Top Header */}
        <header className="h-16 border-b border-slate-800/80 bg-[#070B14]/90 px-4 lg:px-6 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden rounded-md border border-slate-700 bg-slate-900 p-2 text-slate-200 hover:bg-slate-800 shrink-0"
              aria-label="فتح قائمة الأقسام"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm font-semibold text-slate-200 truncate">
              {activeProject.title}
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-400 min-w-0">
            {activeProject.episodes.length > 0 && (
              <select
                value={activeEpisode?.id ?? ''}
                onChange={(e) => setActiveEpisodeId(e.target.value)}
                className="max-w-[140px] sm:max-w-xs rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 truncate"
                aria-label="اختيار الحلقة"
              >
                {activeProject.episodes.map((ep) => (
                  <option key={ep.id} value={ep.id}>
                    S{ep.seasonNumber}E{ep.episodeNumber}: {ep.title}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {saveState.status !== 'idle' && (
              <span
                className={`hidden md:inline-block text-[11px] font-mono px-2 py-1 rounded border ${
                  saveState.status === 'error'
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                    : saveState.status === 'saving'
                      ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                      : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                }`}
              >
                {saveState.status === 'saving'
                  ? 'جاري الحفظ...'
                  : saveState.status === 'saved'
                    ? 'تم الحفظ ✓'
                    : saveState.message}
              </span>
            )}
            <button
              type="button"
              onClick={() => navigateTo('ai-providers')}
              className={`hidden sm:inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-[11px] font-mono whitespace-nowrap shrink-0 ${
                authStatus.authenticated
                  ? authStatus.role === 'member'
                    ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
              title="حالة الجلسة والصلاحية"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                {authStatus.authenticated
                  ? authStatus.role === 'member'
                    ? 'MEMBER'
                    : 'ADMIN'
                  : 'SESSION'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => navigateTo('export')}
              className="rounded-md bg-amber-500 px-3 sm:px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
            >
              تصدير ZIP
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto min-w-0">
          {activeSection === 'dashboard' && (
            <DashboardView
              project={activeProject}
              audit={audit}
              jobs={jobs}
              geminiConfigured={geminiConfigured}
              onNavigate={navigateTo}
            />
          )}

          {activeSection === 'new-project' && (
            <NewProjectView
              geminiConfigured={geminiConfigured}
              openaiConfigured={openaiConfigured}
              onCreateProject={handleCreateProject}
            />
          )}

          {activeSection === 'story' && (
            <StoryStudioView
              project={activeProject}
              adminToken={adminToken}
              onSaveProject={handleSaveProject}
              onGenerateEpisode={handleGenerateEpisode}
            />
          )}

          {activeSection === 'characters' && (
            <CharacterStudioView project={activeProject} onSaveProject={handleSaveProject} />
          )}

          {activeSection === 'world' && (
            <WorldBuilderView project={activeProject} onSaveProject={handleSaveProject} />
          )}

          {activeSection === 'screenplay' && activeEpisode && (
            <ScreenplayStudioView
              project={activeProject}
              activeEpisode={activeEpisode}
              adminToken={adminToken}
              onSaveProject={handleSaveProject}
            />
          )}

          {activeSection === 'storyboard' && activeEpisode && (
            <StoryboardStudioView
              project={activeProject}
              activeEpisode={activeEpisode}
              onSaveProject={handleSaveProject}
            />
          )}

          {activeSection === 'image' && activeEpisode && (
            <ImageStudioView
              project={activeProject}
              activeEpisode={activeEpisode}
              adminToken={adminToken}
              onRefreshProject={handleRefreshProject}
            />
          )}

          {activeSection === 'animation' && activeEpisode && (
            <AnimationStudioView
              project={activeProject}
              activeEpisode={activeEpisode}
              adminToken={adminToken}
              onRefreshProject={handleRefreshProject}
            />
          )}

          {activeSection === 'voice' && activeEpisode && (
            <VoiceStudioView
              project={activeProject}
              activeEpisode={activeEpisode}
              adminToken={adminToken}
              onSaveProject={handleSaveProject}
              onRefreshProject={handleRefreshProject}
            />
          )}

          {activeSection === 'audio' && activeEpisode && (
            <AudioStudioView project={activeProject} activeEpisode={activeEpisode} />
          )}

          {activeSection === 'editing' && activeEpisode && (
            <EditingStudioView
              project={activeProject}
              activeEpisode={activeEpisode}
              adminToken={adminToken}
              onRefreshProject={handleRefreshProject}
            />
          )}

          {activeSection === 'subtitles' && activeEpisode && (
            <SubtitlesAndDubbingView
              project={activeProject}
              activeEpisode={activeEpisode}
              adminToken={adminToken}
              onSaveProject={handleSaveProject}
              onRefreshProject={handleRefreshProject}
            />
          )}

          {activeSection === 'qc' && activeEpisode && (
            <QualityControlView
              project={activeProject}
              activeEpisode={activeEpisode}
              adminToken={adminToken}
              onSaveProject={handleSaveProject}
              onRefreshProject={handleRefreshProject}
            />
          )}

          {activeSection === 'export' && activeEpisode && (
            <ExportCenterView
              project={activeProject}
              activeEpisode={activeEpisode}
              adminToken={adminToken}
            />
          )}

          {activeSection === 'library' && (
            <ProjectLibraryAndCoreView
              projects={projects}
              activeProject={activeProject}
              activeProjectId={activeProject.id}
              adminToken={adminToken}
              onSelectProject={(id) => {
                setActiveProjectId(id);
                navigateTo('dashboard');
              }}
              onDeleteProject={handleDeleteProject}
              onRefreshProject={handleRefreshProject}
              onReloadAll={() => loadAll()}
            />
          )}

          {activeSection === 'ai-providers' && (
            <ProvidersManagementView
              activeProject={activeProject}
              adminToken={adminToken}
              authStatus={authStatus}
              onSetAdminToken={async (nextToken) => {
                setAdminToken(nextToken);
                await loadAll(nextToken);
              }}
              onChanged={() => loadAll()}
              onRefreshProject={handleRefreshProject}
            />
          )}

          {activeSection === 'settings' && (
            <SettingsAndAuditView
              audit={audit}
              providers={providers}
              jobs={jobs}
              adminToken={adminToken}
              envStatus={envStatus}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
