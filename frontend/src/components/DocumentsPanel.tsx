import { useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Database,
  FileText,
  FolderSync,
  Loader2,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import type { DocumentInfo } from "../types";

interface DocumentsPanelProps {
  documents: DocumentInfo[];
  selectedDocIds: string[];
  onToggleDoc: (docId: string) => void;
  onClearSelection: () => void;
  onUpload: (file: File) => Promise<void>;
  onIngestSamples: () => Promise<void>;
  onDelete: (docId: string) => Promise<void>;
  onClose?: () => void;
  isUploading: boolean;
  isIngestingSamples: boolean;
  statusBanner: { type: "info" | "error"; text: string } | null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DocumentsPanel({
  documents,
  selectedDocIds,
  onToggleDoc,
  onClearSelection,
  onUpload,
  onIngestSamples,
  onDelete,
  onClose,
  isUploading,
  isIngestingSamples,
  statusBanner,
}: DocumentsPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [expandedWarnings, setExpandedWarnings] = useState<Record<string, boolean>>({});

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    await onUpload(files[0]);
  };

  const toggleWarning = (docId: string) => {
    setExpandedWarnings((prev) => ({ ...prev, [docId]: !prev[docId] }));
  };

  return (
    <div className="flex h-full flex-col">
      {/* Sidebar Header */}
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <Database className="h-4 w-4 shrink-0 text-accent-violet" />
          <h2 className="font-display truncate text-[13px] font-semibold uppercase tracking-wider text-ink">
            Sources
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="min-w-0 font-mono text-[13px] font-medium text-accent-green">
            {documents.length} PDF{documents.length === 1 ? "" : "s"}
          </span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 rounded-control p-1.5 text-muted transition hover:bg-elevated hover:text-ink"
              aria-label="Close documents drawer"
              title="Close documents drawer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {/* Upload Zone */}
        <motion.div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={async (e) => {
            e.preventDefault();
            setIsDragging(false);
            await handleFiles(e.dataTransfer.files);
          }}
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.98 }}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          aria-label="Upload a PDF document"
          className={`cursor-pointer rounded-card border border-dashed p-4 text-center transition-colors ${
            isDragging
              ? "border-accent-cyan bg-accent-cyan/10"
              : "border-white/15 bg-elevated/50 hover:border-accent-violet/70 hover:bg-elevated"
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,application/pdf"
            className="hidden"
            onChange={(e) => {
              void handleFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <div className="flex flex-col items-center gap-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-control bg-accent-violet/15 text-accent-violet">
              {isUploading ? (
                <Loader2 className="h-5 w-5 animate-spin text-accent-yellow" />
              ) : (
                <UploadCloud className="h-5 w-5" />
              )}
            </div>
            <div>
              <p className="text-[13px] font-medium text-ink">
                {isUploading ? "Uploading & indexing..." : "Drop PDF or browse"}
              </p>
              <p className="mt-0.5 text-[13px] text-muted">Max 25 MB</p>
            </div>
          </div>
        </motion.div>

        {/* Sample Ingestion Trigger */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => void onIngestSamples()}
          disabled={isIngestingSamples}
          className="flex w-full items-center justify-center gap-2 rounded-control border border-accent-green/35 bg-accent-green/10 px-3 py-2.5 text-[13px] font-medium text-accent-green transition hover:border-accent-green/70 hover:bg-accent-green/15 disabled:opacity-50"
        >
          {isIngestingSamples ? (
            <Loader2 className="h-4 w-4 animate-spin text-accent-yellow" />
          ) : (
            <FolderSync className="h-4 w-4" />
          )}
          {isIngestingSamples ? "Syncing..." : "Sync sample-docs/"}
        </motion.button>

        {/* Status Banner */}
        <AnimatePresence>
          {statusBanner && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className={`rounded-control border px-3 py-2.5 text-[13px] ${
                statusBanner.type === "error"
                  ? "border-accent-pink/45 bg-accent-pink/15 text-ink"
                  : "border-accent-green/40 bg-accent-green/10 text-accent-green"
              }`}
            >
              {statusBanner.text}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Filter Status */}
        {selectedDocIds.length > 0 && (
          <div className="flex items-center justify-between rounded-control border border-accent-cyan/35 bg-accent-cyan/10 px-3 py-2 text-[13px] text-accent-cyan">
            <span>{selectedDocIds.length} focused</span>
            <button
              type="button"
              onClick={onClearSelection}
              className="font-semibold text-accent-yellow hover:underline"
            >
              Reset
            </button>
          </div>
        )}

        {/* Document List */}
        <div className="space-y-2.5">
          {documents.length === 0 ? (
            <p className="px-2 py-6 text-center text-[13px] text-muted">
              No PDFs indexed yet.
            </p>
          ) : (
            documents.map((doc) => {
              const isSelected = selectedDocIds.includes(doc.doc_id);
              const skippedCount = doc.scanned_pages?.length || 0;
              const isWarningOpen = !!expandedWarnings[doc.doc_id];

              return (
                <div
                  key={doc.doc_id}
                  className={`group rounded-control border p-3 transition-colors ${
                    isSelected
                      ? "border-accent-cyan/70 bg-elevated"
                      : "border-white/10 bg-elevated/45 hover:border-accent-violet/50 hover:bg-elevated/80"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleDoc(doc.doc_id)}
                      className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                      title="Click to filter chat by this PDF"
                    >
                      <div className="mt-0.5 shrink-0">
                        {isSelected ? (
                          <CheckCircle2 className="h-4 w-4 text-accent-green" />
                        ) : (
                          <FileText className="h-4 w-4 text-accent-violet" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-mono truncate text-[13px] font-medium text-ink">
                          {doc.filename}
                        </p>
                        <p className="mt-1 font-mono text-[13px] text-muted">
                          {doc.page_count}p ·{" "}
                          <span className="text-accent-green">{doc.chunk_count}c</span> ·{" "}
                          {formatBytes(doc.size_bytes)}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void onDelete(doc.doc_id)}
                      className="rounded-lg p-1.5 text-muted opacity-70 transition hover:bg-accent-pink/15 hover:text-accent-pink group-hover:opacity-100"
                      aria-label={`Delete ${doc.filename}`}
                      title="Remove from index"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Badges & Expandable Skipped-Pages Chip */}
                  {(doc.is_sample || doc.warning) && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {doc.is_sample && (
                        <span className="rounded-md bg-accent-violet/15 px-2 py-0.5 text-[13px] font-medium text-accent-violet">
                          Sample
                        </span>
                      )}

                      {doc.warning && (
                        <button
                          type="button"
                          onClick={() => toggleWarning(doc.doc_id)}
                          aria-expanded={isWarningOpen}
                          className="inline-flex items-center gap-1 rounded-md border border-accent-yellow/35 bg-accent-yellow/10 px-2 py-0.5 text-[13px] font-medium text-accent-yellow transition hover:bg-accent-yellow/20"
                        >
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {skippedCount > 0
                              ? `${skippedCount} pages skipped`
                              : "Scan notice"}
                          </span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${
                              isWarningOpen ? "rotate-180" : ""
                            }`}
                          />
                        </button>
                      )}
                    </div>
                  )}

                  {doc.warning && isWarningOpen && (
                    <p className="mt-2 rounded-lg border border-white/10 bg-bg/80 p-2.5 text-[13px] leading-relaxed text-muted">
                      {doc.warning}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
