import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { BookOpen, FileText, Hash, X } from "lucide-react";
import type { Citation } from "../types";

interface CitationInspectorProps {
  citations: Citation[];
  activeChunkId: string | null;
  onSelectCitation: (chunkId: string) => void;
  onClose?: () => void;
}

export function CitationInspector({
  citations,
  activeChunkId,
  onSelectCitation,
  onClose,
}: CitationInspectorProps) {
  const itemRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    if (activeChunkId && itemRefs.current[activeChunkId]) {
      itemRefs.current[activeChunkId]?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [activeChunkId]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-accent-cyan" />
          <h2 className="font-display text-[13px] font-semibold uppercase tracking-wider text-ink">
            Citations ({citations.length})
          </h2>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted transition hover:bg-elevated hover:text-ink"
            aria-label="Close citations panel"
            title="Close citations panel"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {citations.map((cit, idx) => {
          const isActive = cit.chunk_id === activeChunkId;
          const pct = Math.round(Math.max(0, Math.min(1, cit.score)) * 100);

          return (
            <motion.div
              key={cit.chunk_id}
              ref={(el) => {
                itemRefs.current[cit.chunk_id] = el;
              }}
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: idx * 0.04 }}
              onClick={() => onSelectCitation(cit.chunk_id)}
              className={`cursor-pointer rounded-card border p-5 transition-colors ${
                isActive
                  ? "border-accent-cyan bg-elevated"
                  : "border-white/10 bg-elevated/45 hover:border-accent-cyan/50 hover:bg-elevated/80"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-mono text-[13px] font-semibold text-accent-yellow">
                    #{idx + 1}
                  </span>
                  <FileText className="h-4 w-4 shrink-0 text-accent-violet" />
                  <span className="font-mono truncate text-[13px] font-medium text-ink">
                    {cit.source}
                  </span>
                </div>
                <span className="shrink-0 rounded-md bg-accent-cyan/15 px-2 py-0.5 font-mono text-[13px] font-semibold text-accent-cyan">
                  p.{cit.page}
                </span>
              </div>

              {/* Relevance Bar */}
              <div className="mt-3 flex items-center gap-2.5">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-accent-green"
                    style={{ width: `${Math.max(8, pct)}%` }}
                  />
                </div>
                <span className="font-mono text-[13px] text-accent-green">{pct}%</span>
              </div>

              {/* Snippet */}
              <p className="mt-3 whitespace-pre-wrap rounded-control border border-white/10 bg-bg/85 p-3 text-[14px] leading-relaxed text-ink">
                {cit.snippet}
              </p>

              <div className="mt-2.5 flex items-center gap-1 font-mono text-[13px] text-muted">
                <Hash className="h-3.5 w-3.5" />
                <span className="truncate">{cit.chunk_id}</span>
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
