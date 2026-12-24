import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BookOpen,
  Database,
  KeyRound,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
} from "lucide-react";
import {
  deleteDocument,
  fetchDocuments,
  fetchHealth,
  ingestSamples,
  streamChat,
  uploadPdf,
} from "./api";
import { ChatPanel } from "./components/ChatPanel";
import { CitationInspector } from "./components/CitationInspector";
import { DocumentsPanel } from "./components/DocumentsPanel";
import { SettingsDrawer } from "./components/SettingsDrawer";
import type {
  BYOKSettings,
  ChatMessage,
  Citation,
  DocumentInfo,
  HealthResponse,
} from "./types";

const SETTINGS_KEY = "documind_byok_settings";

function loadInitialSettings(): BYOKSettings {
  const defaults: BYOKSettings = {
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    apiKey: "",
    baseUrl: "https://api.openai.com/v1",
    storageMode: "session",
  };
  try {
    const fromSession = sessionStorage.getItem(SETTINGS_KEY);
    if (fromSession) return { ...defaults, ...JSON.parse(fromSession), storageMode: "session" };
    const fromLocal = localStorage.getItem(SETTINGS_KEY);
    if (fromLocal) return { ...defaults, ...JSON.parse(fromLocal), storageMode: "local" };
  } catch {
    // Ignore storage errors
  }
  return defaults;
}

export default function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [documents, setDocuments] = useState<DocumentInfo[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeCitations, setActiveCitations] = useState<Citation[]>([]);
  const [activeChunkId, setActiveChunkId] = useState<string | null>(null);
  const [citationsPanelOpen, setCitationsPanelOpen] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [isIngestingSamples, setIsIngestingSamples] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{
    type: "info" | "error";
    text: string;
  } | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileDocsOpen, setMobileDocsOpen] = useState(false);
  const [mobileCitationsOpen, setMobileCitationsOpen] = useState(false);
  const [settings, setSettings] = useState<BYOKSettings>(loadInitialSettings);

  const abortRef = useRef<AbortController | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [h, d] = await Promise.all([fetchHealth(), fetchDocuments()]);
      setHealth(h);
      setDocuments(d.documents);
    } catch {
      setHealth(null);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handleSettingsChange = (next: BYOKSettings) => {
    setSettings(next);
    try {
      const serialized = JSON.stringify(next);
      if (next.storageMode === "local") {
        localStorage.setItem(SETTINGS_KEY, serialized);
        sessionStorage.removeItem(SETTINGS_KEY);
      } else {
        sessionStorage.setItem(SETTINGS_KEY, serialized);
        localStorage.removeItem(SETTINGS_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleUpload = async (file: File) => {
    setIsUploading(true);
    setStatusBanner(null);
    try {
      const res = await uploadPdf(file);
      setStatusBanner({ type: "info", text: res.message });
      await refreshAll();
    } catch (err) {
      setStatusBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Upload failed.",
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleIngestSamples = async () => {
    setIsIngestingSamples(true);
    setStatusBanner(null);
    try {
      const res = await ingestSamples();
      const summary =
        res.ingested.length > 0
          ? `Indexed: ${res.ingested.join(", ")}`
          : `All sample docs already indexed (${res.skipped.length}).`;
      setStatusBanner({
        type: res.errors.length > 0 ? "error" : "info",
        text: res.errors.length > 0 ? res.errors.join("; ") : summary,
      });
      await refreshAll();
    } catch (err) {
      setStatusBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Sample ingestion failed.",
      });
    } finally {
      setIsIngestingSamples(false);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    try {
      await deleteDocument(docId);
      setSelectedDocIds((prev) => prev.filter((id) => id !== docId));
      await refreshAll();
    } catch (err) {
      setStatusBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Delete failed.",
      });
    }
  };

  const handleToggleDoc = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  const handleSend = async (query: string) => {
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      content: query,
    };
    const assistantId = `a_${Date.now()}`;
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      citations: [],
      isStreaming: true,
    };

    const historyPayload = messages
      .filter((m) => !m.error && m.content.trim())
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamChat(
        {
          query,
          history: historyPayload,
          docIds: selectedDocIds,
          settings,
          signal: controller.signal,
        },
        {
          onCitations: (cits) => {
            setActiveCitations(cits);
            setActiveChunkId(cits[0]?.chunk_id || null);
            if (cits.length > 0) {
              setCitationsPanelOpen(true);
            }
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, citations: cits } : m))
            );
          },
          onToken: (token) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + token } : m
              )
            );
          },
          onDone: (meta) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      isStreaming: false,
                      providerUsed: meta.provider,
                      modelUsed: meta.model,
                    }
                  : m
              )
            );
          },
          onError: (errMsg) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, isStreaming: false, error: errMsg } : m
              )
            );
          },
        }
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  isStreaming: false,
                  error: err instanceof Error ? err.message : "Streaming request failed.",
                }
              : m
          )
        );
      } else {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, isStreaming: false } : m))
        );
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleSelectCitation = (citations: Citation[], chunkId: string) => {
    setActiveCitations(citations);
    setActiveChunkId(chunkId);
    if (window.innerWidth < 1024) {
      setMobileCitationsOpen(true);
    } else {
      setCitationsPanelOpen(true);
    }
  };

  const showRightPanel = citationsPanelOpen && activeCitations.length > 0;

  return (
    <div className="bg-cosmic-canvas relative flex h-screen flex-col overflow-hidden text-ink">
      {/* Subtle Drifting Background Orbs (behind all content, pointer-events-none) */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
        <div className="orb-drift-a absolute -left-24 -top-24 h-96 w-96 rounded-full bg-accent-violet/[0.12] blur-3xl" />
        <div className="orb-drift-b absolute -right-24 top-1/4 h-96 w-96 rounded-full bg-accent-cyan/[0.10] blur-3xl" />
        <div className="orb-drift-c absolute -bottom-28 left-1/3 h-80 w-80 rounded-full bg-accent-pink/[0.09] blur-3xl" />
      </div>

      {/* 72px Header */}
      <header className="relative z-20 flex h-[72px] shrink-0 items-center justify-between gap-4 border-b border-white/10 bg-bg/90 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          {/* Desktop Sidebar Collapse Toggle */}
          <button
            type="button"
            onClick={() => setSidebarOpen((o) => !o)}
            className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-control border border-white/10 bg-surface text-muted transition hover:border-accent-cyan/50 hover:text-ink lg:inline-flex"
            aria-label={sidebarOpen ? "Collapse documents sidebar" : "Expand documents sidebar"}
            title={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
          >
            {sidebarOpen ? (
              <PanelLeftClose className="h-4 w-4" />
            ) : (
              <PanelLeftOpen className="h-4 w-4" />
            )}
          </button>

          <img
            src="/favicon.svg"
            alt="DocuMind AI"
            className="h-9 w-9 shrink-0 rounded-control"
          />
          <div className="min-w-0">
            <h1 className="font-display truncate text-base font-bold tracking-tight text-ink sm:text-lg">
              DocuMind AI
            </h1>
            <p className="hidden truncate text-xs text-muted sm:block">
              PDF Q&amp;A with Page Citations
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          {/* Single Merged Status Pill */}
          <div className="hidden items-center gap-2 rounded-full border border-white/10 bg-surface px-3.5 py-1.5 font-mono text-[13px] md:flex">
            <span className="relative flex h-2 w-2">
              {health?.chroma_ready && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent-green opacity-75" />
              )}
              <span
                className={`relative inline-flex h-2 w-2 rounded-full ${
                  health?.chroma_ready ? "bg-accent-green" : "bg-accent-pink"
                }`}
              />
            </span>
            <span className="text-ink">
              {health
                ? `${health.document_count} docs · ${health.chunk_count} chunks`
                : "Backend offline"}
            </span>
          </div>

          {/* Mobile Drawer Toggles */}
          <button
            type="button"
            onClick={() => setMobileDocsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-control border border-white/10 bg-surface px-3 py-2 text-[13px] font-medium text-ink transition hover:border-accent-violet/60 lg:hidden"
            aria-label="Open documents drawer"
          >
            <Database className="h-4 w-4 text-accent-violet" />
            <span className="hidden sm:inline">Docs</span>
          </button>

          {activeCitations.length > 0 && (
            <button
              type="button"
              onClick={() => setMobileCitationsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-control border border-white/10 bg-surface px-3 py-2 text-[13px] font-medium text-ink transition hover:border-accent-cyan/60 lg:hidden"
              aria-label="Open citations drawer"
            >
              <BookOpen className="h-4 w-4 text-accent-cyan" />
              <span className="hidden sm:inline">Citations ({activeCitations.length})</span>
            </button>
          )}

          {/* Primary Yellow BYOK CTA */}
          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => setSettingsOpen(true)}
            className={`inline-flex items-center gap-2 rounded-control px-3.5 py-2 text-[13px] font-semibold transition ${
              settings.apiKey
                ? "border border-accent-green/50 bg-accent-green/15 text-accent-green shadow-glow-green"
                : "bg-accent-yellow text-bg shadow-glow-yellow hover:brightness-105"
            }`}
            aria-label="Configure BYOK API key and model"
          >
            {settings.apiKey ? (
              <ShieldCheck className="h-4 w-4" />
            ) : (
              <KeyRound className="h-4 w-4" />
            )}
            <span>BYOK</span>
            <span className="hidden items-center gap-1 rounded-full bg-black/15 px-2 py-0.5 text-[11px] font-semibold sm:inline-flex">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  settings.apiKey ? "bg-accent-green" : "bg-bg"
                }`}
              />
              {settings.apiKey ? "Key Ready" : "Add Key"}
            </span>
          </motion.button>
        </div>
      </header>

      {/* Main Spacious Workspace */}
      <main className="relative z-10 flex min-h-0 flex-1 overflow-hidden">
        {/* Collapsible 280px Left Sidebar */}
        <AnimatePresence initial={false}>
          {sidebarOpen && (
            <motion.aside
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 280, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ type: "spring", stiffness: 320, damping: 32 }}
              className="hidden shrink-0 overflow-hidden border-r border-white/10 bg-surface/60 lg:block"
            >
              <div className="h-full w-[280px]">
                <DocumentsPanel
                  documents={documents}
                  selectedDocIds={selectedDocIds}
                  onToggleDoc={handleToggleDoc}
                  onClearSelection={() => setSelectedDocIds([])}
                  onUpload={handleUpload}
                  onIngestSamples={handleIngestSamples}
                  onDelete={handleDeleteDoc}
                  isUploading={isUploading}
                  isIngestingSamples={isIngestingSamples}
                  statusBanner={statusBanner}
                />
              </div>
            </motion.aside>
          )}
        </AnimatePresence>

        {/* Center Workspace (max-width 880px centered in free space) */}
        <section className="flex min-w-0 flex-1 flex-col">
          <ChatPanel
            messages={messages}
            isStreaming={isStreaming}
            onSend={handleSend}
            onStop={handleStop}
            onClear={() => {
              setMessages([]);
              setActiveCitations([]);
              setActiveChunkId(null);
              setCitationsPanelOpen(false);
            }}
            onSelectCitation={handleSelectCitation}
            settings={settings}
            onOpenSettings={() => setSettingsOpen(true)}
            documents={documents}
            selectedDocIds={selectedDocIds}
            onClearDocFilter={() => setSelectedDocIds([])}
          />
        </section>

        {/* Right Citations Panel: Hidden until citations exist/clicked, slides in at 360px */}
        <AnimatePresence initial={false}>
          {showRightPanel && (
            <motion.aside
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 360, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ type: "spring", stiffness: 320, damping: 32 }}
              className="hidden shrink-0 overflow-hidden border-l border-white/10 bg-surface/60 lg:block"
            >
              <div className="h-full w-[360px]">
                <CitationInspector
                  citations={activeCitations}
                  activeChunkId={activeChunkId}
                  onSelectCitation={setActiveChunkId}
                  onClose={() => setCitationsPanelOpen(false)}
                />
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
      </main>

      {/* Mobile Left Drawer (Documents) */}
      <AnimatePresence>
        {mobileDocsOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileDocsOpen(false)}
              className="fixed inset-0 z-40 bg-black/70 lg:hidden"
            />
            <motion.div
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", damping: 28, stiffness: 280 }}
              className="fixed inset-y-0 left-0 z-50 w-[280px] max-w-[85vw] border-r border-white/10 bg-surface lg:hidden"
            >
              <DocumentsPanel
                documents={documents}
                selectedDocIds={selectedDocIds}
                onToggleDoc={handleToggleDoc}
                onClearSelection={() => setSelectedDocIds([])}
                onUpload={handleUpload}
                onIngestSamples={handleIngestSamples}
                onDelete={handleDeleteDoc}
                onClose={() => setMobileDocsOpen(false)}
                isUploading={isUploading}
                isIngestingSamples={isIngestingSamples}
                statusBanner={statusBanner}
              />
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Mobile Right Drawer (Citations) */}
      <AnimatePresence>
        {mobileCitationsOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileCitationsOpen(false)}
              className="fixed inset-0 z-40 bg-black/70 lg:hidden"
            />
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 28, stiffness: 280 }}
              className="fixed inset-y-0 right-0 z-50 w-[340px] max-w-[90vw] border-l border-white/10 bg-surface lg:hidden"
            >
              <CitationInspector
                citations={activeCitations}
                activeChunkId={activeChunkId}
                onSelectCitation={setActiveChunkId}
                onClose={() => setMobileCitationsOpen(false)}
              />
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* BYOK Settings Drawer */}
      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onChange={handleSettingsChange}
        defaultModels={
          health?.default_models || {
            gemini: "gemini-3.5-flash-lite",
            "openai-compatible": "gpt-4o-mini",
          }
        }
      />
    </div>
  );
}
