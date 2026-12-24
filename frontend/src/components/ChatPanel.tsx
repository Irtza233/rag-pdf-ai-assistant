import { FormEvent, Fragment, ReactNode, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertCircle,
  BarChart3,
  Bot,
  Check,
  Copy,
  Cpu,
  FileSearch,
  Filter,
  Globe,
  KeyRound,
  MessageSquarePlus,
  Send,
  Sparkles,
  Square,
  TrendingUp,
  User,
  X,
  Zap,
} from "lucide-react";
import type { BYOKSettings, ChatMessage, Citation, DocumentInfo } from "../types";

interface ChatPanelProps {
  messages: ChatMessage[];
  isStreaming: boolean;
  onSend: (query: string) => void;
  onStop: () => void;
  onClear: () => void;
  onSelectCitation: (citations: Citation[], chunkId: string) => void;
  settings: BYOKSettings;
  onOpenSettings: () => void;
  documents: DocumentInfo[];
  selectedDocIds: string[];
  onClearDocFilter: () => void;
}

const HEADLINE_LINE_1 = ["Turn", "dense", "PDFs", "into"];
const HEADLINE_LINE_2 = ["cited", "answers", "instantly."];
const WORD_COLORS: Record<string, string> = {
  cited: "var(--yellow)",
  answers: "var(--green)",
  "instantly.": "var(--cyan)",
};

const HEADLINE_VARIANTS = {
  hidden: {},
  show: {
    transition: {
      staggerChildren: 0.12,
      delayChildren: 0.2,
    },
  },
};

const WORD_VARIANTS = {
  hidden: { opacity: 0, y: 24, filter: "blur(8px)" },
  show: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: { duration: 0.5 },
  },
};

const SUBTITLE_VARIANTS = {
  hidden: { opacity: 0, y: 10 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.45, delay: 0.95 },
  },
};

const CARDS_GRID_VARIANTS = {
  hidden: {},
  show: {
    transition: {
      staggerChildren: 0.08,
      delayChildren: 1.15,
    },
  },
};

const CARD_ITEM_VARIANTS = {
  hidden: { opacity: 0, y: 16 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.4, ease: [0.22, 1, 0.36, 1] },
  },
};

const STARTER_PROMPTS = [
  {
    label: "Inflation & Policy",
    doc: "sbp-report.pdf",
    preview: "Key inflation trends, GDP outlook, and policy stance.",
    prompt:
      "Summarize the inflation trends, GDP outlook, and monetary policy stance in sbp-report.pdf with page citations.",
    icon: TrendingUp,
    cardClass:
      "border-accent-yellow/30 bg-accent-yellow/[0.06] hover:border-accent-yellow hover:shadow-glow-yellow",
    iconClass: "bg-accent-yellow/15 text-accent-yellow",
    tagClass: "border-accent-yellow/35 bg-accent-yellow/15 text-accent-yellow",
  },
  {
    label: "External Sector Risks",
    doc: "sbp-report.pdf",
    preview: "Fiscal pressures and foreign reserve developments.",
    prompt:
      "What fiscal and external sector challenges or foreign reserve developments are noted in sbp-report.pdf?",
    icon: Globe,
    cardClass:
      "border-accent-green/30 bg-accent-green/[0.06] hover:border-accent-green hover:shadow-glow-green",
    iconClass: "bg-accent-green/15 text-accent-green",
    tagClass: "border-accent-green/35 bg-accent-green/15 text-accent-green",
  },
  {
    label: "Core Architecture",
    doc: "ai-paper.pdf",
    preview: "Proposed model design and problem formulation.",
    prompt:
      "What core architecture, methodology, or problem formulation does ai-paper.pdf propose? Cite pages.",
    icon: Cpu,
    cardClass:
      "border-accent-cyan/30 bg-accent-cyan/[0.06] hover:border-accent-cyan hover:shadow-glow-cyan",
    iconClass: "bg-accent-cyan/15 text-accent-cyan",
    tagClass: "border-accent-cyan/35 bg-accent-cyan/15 text-accent-cyan",
  },
  {
    label: "Results & Limits",
    doc: "ai-paper.pdf",
    preview: "Main benchmarks, findings, and stated limitations.",
    prompt:
      "Summarize the main experimental findings, benchmarks, and stated limitations in ai-paper.pdf.",
    icon: BarChart3,
    cardClass:
      "border-accent-pink/30 bg-accent-pink/[0.06] hover:border-accent-pink hover:shadow-glow-pink",
    iconClass: "bg-accent-pink/15 text-accent-pink",
    tagClass: "border-accent-pink/35 bg-accent-pink/15 text-accent-pink",
  },
];

function renderInlineTokens(
  text: string,
  citations: Citation[],
  onClickCitation: (chunkId: string) => void
): ReactNode[] {
  const tokenRegex = /(\[Source:[^\]]+\]|\*\*[^*]+\*\*|`[^`]+`)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (part.startsWith("[Source:") && part.endsWith("]")) {
      const inner = part.slice(1, -1);
      const pageMatch = inner.match(/p\.?\s*(\d+)/i);
      const targetPage = pageMatch ? Number(pageMatch[1]) : null;
      const matched = citations.find((c) => {
        const pageOk = targetPage === null || c.page === targetPage;
        const sourceOk = inner.toLowerCase().includes(c.source.toLowerCase());
        return pageOk && (sourceOk || targetPage !== null);
      });

      return (
        <button
          key={idx}
          type="button"
          onClick={() => matched && onClickCitation(matched.chunk_id)}
          title={matched ? "Inspect citation snippet" : inner}
          className={`mx-0.5 inline-flex items-center rounded-md border border-accent-cyan/40 bg-accent-cyan/15 px-2 py-0.5 font-mono text-[13px] font-medium text-accent-cyan transition ${
            matched ? "cursor-pointer hover:bg-accent-cyan/25" : "cursor-default"
          }`}
        >
          {inner}
        </button>
      );
    }

    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }

    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[13px] text-accent-cyan"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function MarkdownMessage({
  content,
  citations,
  onClickCitation,
}: {
  content: string;
  citations: Citation[];
  onClickCitation: (chunkId: string) => void;
}) {
  const lines = content.split(/\r?\n/);

  return (
    <div className="space-y-2 text-[15px] leading-[1.6] text-ink">
      {lines.map((rawLine, i) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={i} className="h-1.5" />;
        }

        const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
        if (bulletMatch) {
          return (
            <div key={i} className="flex items-start gap-2.5 pl-1">
              <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-cyan" />
              <div className="min-w-0 flex-1">
                {renderInlineTokens(bulletMatch[1], citations, onClickCitation)}
              </div>
            </div>
          );
        }

        const numMatch = line.match(/^(\d+)\.\s+(.*)$/);
        if (numMatch) {
          return (
            <div key={i} className="flex items-start gap-2.5 pl-1">
              <span className="mt-0.5 shrink-0 font-mono text-[13px] font-semibold text-accent-green">
                {numMatch[1]}.
              </span>
              <div className="min-w-0 flex-1">
                {renderInlineTokens(numMatch[2], citations, onClickCitation)}
              </div>
            </div>
          );
        }

        const headingMatch = line.match(/^#{1,3}\s+(.*)$/);
        if (headingMatch) {
          return (
            <p key={i} className="font-display pt-1 text-base font-semibold text-accent-yellow">
              {renderInlineTokens(headingMatch[1], citations, onClickCitation)}
            </p>
          );
        }

        return <p key={i}>{renderInlineTokens(rawLine, citations, onClickCitation)}</p>;
      })}
    </div>
  );
}

export function ChatPanel({
  messages,
  isStreaming,
  onSend,
  onStop,
  onClear,
  onSelectCitation,
  settings,
  onOpenSettings,
  documents,
  selectedDocIds,
  onClearDocFilter,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const [isFocused, setIsFocused] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 640 : true
  );
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 640px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isStreaming]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;
    setInput("");
    onSend(trimmed);
  };

  const handleCopy = async (msgId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(msgId);
      setTimeout(() => setCopiedId((prev) => (prev === msgId ? null : prev)), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const focusedDocs = documents.filter((d) => selectedDocIds.includes(d.doc_id));
  const filterLabel =
    focusedDocs.length === 0
      ? "All PDFs"
      : focusedDocs.length === 1
      ? focusedDocs[0].filename
      : `${focusedDocs.length} PDFs`;

  return (
    <div className="flex h-full flex-col">
      {/* Workspace Toolbar */}
      <div className="mx-auto flex w-full max-w-[880px] flex-wrap items-center justify-between gap-2 px-4 pt-4 sm:px-8">
        <div className="flex items-center gap-2.5">
          <Sparkles className="h-4 w-4 text-accent-cyan" />
          <span className="font-display text-[13px] font-semibold uppercase tracking-wider text-muted">
            Workspace
          </span>

          <div
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-medium transition ${
              focusedDocs.length > 0
                ? "border-accent-green/50 bg-accent-green/15 text-accent-green"
                : "border-white/10 bg-surface text-muted"
            }`}
          >
            <Filter className="h-3.5 w-3.5 text-accent-cyan" />
            <span className="max-w-[160px] truncate">
              {focusedDocs.length > 0 ? `Focused: ${filterLabel}` : filterLabel}
            </span>
            {focusedDocs.length > 0 && (
              <button
                type="button"
                onClick={onClearDocFilter}
                className="ml-1 inline-flex items-center gap-0.5 rounded-full bg-white/10 px-2 py-0.5 text-[13px] font-medium text-accent-yellow hover:bg-white/20"
                title="Clear document filter"
                aria-label="Clear filter"
              >
                <span>Clear</span>
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-2 rounded-control border border-white/10 bg-surface px-3 py-1.5 text-[13px] font-medium text-ink transition hover:border-accent-cyan/60"
            aria-label="Change model or provider"
          >
            <KeyRound className="h-3.5 w-3.5 text-accent-yellow" />
            <span className="hidden text-muted sm:inline">{settings.provider}</span>
            <span className="font-mono text-accent-cyan">{settings.model}</span>
          </button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={onClear}
            disabled={messages.length === 0 || isStreaming}
            className="inline-flex items-center gap-1.5 rounded-control border border-white/10 bg-surface px-3 py-1.5 text-[13px] font-medium text-ink transition hover:border-accent-cyan/60 disabled:opacity-40"
            title="Start a new chat"
            aria-label="New Chat"
          >
            <MessageSquarePlus className="h-3.5 w-3.5 text-accent-green" />
            <span className="hidden sm:inline">New Chat</span>
          </motion.button>
        </div>
      </div>

      {/* Scrollable Center Content (max-width 880px) */}
      <div className="flex-1 overflow-y-auto px-4 py-4 pb-6 sm:px-8">
        <div className="mx-auto flex min-h-full w-full max-w-[880px] flex-col">
          {messages.length === 0 ? (
            <div className="my-auto flex flex-col items-center py-2 pb-6 text-center [@media(max-height:699px)]:my-0 [@media(max-height:699px)]:py-1 [@media(max-height:699px)]:pb-6">
              <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/10 bg-surface px-3.5 py-1 text-[13px] font-medium text-muted [@media(max-height:699px)]:mb-2">
                <Zap className="h-3.5 w-3.5 text-accent-yellow" />
                <span>Grounded PDF Q&amp;A with Page Citations</span>
              </div>

              {/* Hidden on short screens (<700px height) */}
              <div className="relative mb-4 flex h-14 w-14 items-center justify-center rounded-card p-[2px] [@media(max-height:699px)]:hidden">
                <div className="conic-ring absolute inset-0 rounded-card" />
                <div className="relative flex h-full w-full items-center justify-center rounded-[18px] bg-bg text-accent-cyan">
                  <FileSearch className="h-6 w-6" />
                </div>
              </div>

              <motion.h1
                initial="hidden"
                animate="show"
                variants={HEADLINE_VARIANTS}
                style={{
                  fontSize: "clamp(2rem, min(3.4vw, 7vh), 3.75rem)",
                  fontWeight: 800,
                  lineHeight: 1.15,
                }}
                className="font-display tracking-tight text-ink"
              >
                <span className="block">
                  {HEADLINE_LINE_1.map((w, i) => (
                    <motion.span
                      key={`l1-${i}`}
                      style={{ display: "inline-block", marginRight: "0.25em", color: WORD_COLORS[w] }}
                      variants={WORD_VARIANTS}
                    >
                      {w}
                    </motion.span>
                  ))}
                </span>
                <span className="block">
                  {HEADLINE_LINE_2.map((w, i) => (
                    <motion.span
                      key={`l2-${i}`}
                      style={{
                        display: "inline-block",
                        marginRight: i === HEADLINE_LINE_2.length - 1 ? 0 : "0.25em",
                        color: WORD_COLORS[w],
                      }}
                      variants={WORD_VARIANTS}
                    >
                      {w}
                    </motion.span>
                  ))}
                </span>
              </motion.h1>

              <motion.p
                initial="hidden"
                animate="show"
                variants={SUBTITLE_VARIANTS}
                className="mt-3 max-w-xl text-[15px] text-muted sm:text-base [@media(max-height:699px)]:mt-1.5"
              >
                Ask anything. Every answer shows the exact page it came from.
              </motion.p>

              {documents.length === 0 && (
                <div className="mt-3 rounded-control border border-accent-yellow/40 bg-accent-yellow/10 px-4 py-2 text-[13px] text-accent-yellow">
                  No documents indexed yet. Upload a PDF or click{" "}
                  <strong>Sync sample-docs/</strong> in Sources.
                </div>
              )}

              {/* 2x2 Starter Cards: 80ms stagger after subtitle */}
              <motion.div
                initial="hidden"
                animate="show"
                variants={CARDS_GRID_VARIANTS}
                className="mt-7 grid w-full grid-cols-1 gap-5 sm:grid-cols-2 [@media(max-height:699px)]:mt-4 [@media(max-height:699px)]:gap-3"
              >
                {STARTER_PROMPTS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <motion.button
                      key={item.label}
                      type="button"
                      variants={CARD_ITEM_VARIANTS}
                      whileHover={{ y: -4 }}
                      whileTap={{ scale: 0.97 }}
                      onClick={() => onSend(item.prompt)}
                      className={`rounded-card border p-6 text-left transition-colors [@media(max-height:699px)]:p-4 ${item.cardClass}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-control ${item.iconClass}`}
                          >
                            <Icon className="h-4 w-4" />
                          </div>
                          <span className="font-display truncate text-[15px] font-semibold text-ink">
                            {item.label}
                          </span>
                        </div>
                        <span
                          className={`font-mono shrink-0 rounded-md border px-2 py-0.5 text-[13px] font-medium ${item.tagClass}`}
                        >
                          {item.doc}
                        </span>
                      </div>
                      <p className="mt-2.5 line-clamp-2 text-[14px] leading-relaxed text-muted [@media(max-height:699px)]:mt-1.5">
                        {item.preview}
                      </p>
                    </motion.button>
                  );
                })}
              </motion.div>
            </div>
          ) : (
            <div className="space-y-6 py-2">
              {messages.map((msg) => (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`flex gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  {msg.role === "assistant" && (
                    <div
                      className={`mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-surface text-accent-cyan ring-1 ${
                        msg.isStreaming ? "ring-accent-cyan" : "ring-white/10"
                      }`}
                    >
                      <Bot className="h-4 w-4" />
                    </div>
                  )}

                  <div
                    className={`max-w-[86%] space-y-2.5 sm:max-w-[82%] ${
                      msg.role === "user" ? "items-end" : "items-start"
                    }`}
                  >
                    <div
                      className={`rounded-card px-5 py-4 ${
                        msg.role === "user"
                          ? "border border-white/10 bg-elevated text-ink"
                          : "border border-white/10 bg-surface text-ink"
                      }`}
                    >
                      {msg.error ? (
                        <div className="flex items-start gap-2.5 text-[14px] text-accent-pink">
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                          <span>{msg.error}</span>
                        </div>
                      ) : msg.isStreaming && !msg.content ? (
                        <div className="w-56 space-y-2 py-1 sm:w-72">
                          <div className="shimmer-line h-2.5 w-full rounded-full" />
                          <div className="shimmer-line h-2.5 w-4/5 rounded-full" />
                          <div className="shimmer-line h-2.5 w-3/5 rounded-full" />
                        </div>
                      ) : msg.role === "assistant" ? (
                        <div>
                          <MarkdownMessage
                            content={msg.content}
                            citations={msg.citations || []}
                            onClickCitation={(chunkId) =>
                              onSelectCitation(msg.citations || [], chunkId)
                            }
                          />
                          {msg.isStreaming && (
                            <span className="mt-1 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-accent-cyan align-middle" />
                          )}
                        </div>
                      ) : (
                        <div className="whitespace-pre-wrap text-[15px] leading-[1.6]">
                          {msg.content}
                        </div>
                      )}
                    </div>

                    {/* Citation Chips */}
                    {msg.role === "assistant" && msg.citations && msg.citations.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {msg.citations.map((cit, idx) => (
                          <button
                            key={cit.chunk_id}
                            type="button"
                            onClick={() => onSelectCitation(msg.citations || [], cit.chunk_id)}
                            className="inline-flex items-center gap-1.5 rounded-full border border-accent-cyan/35 bg-accent-cyan/10 px-3 py-1 text-[13px] font-medium text-accent-cyan transition hover:bg-accent-cyan/20"
                          >
                            <span className="font-mono font-bold text-accent-yellow">
                              #{idx + 1}
                            </span>
                            <span className="max-w-[150px] truncate">{cit.source}</span>
                            <span className="font-mono text-ink">p.{cit.page}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Assistant Footer */}
                    {msg.role === "assistant" && !msg.isStreaming && msg.content && !msg.error && (
                      <div className="flex items-center justify-between gap-3 pt-0.5">
                        <p className="font-mono text-[13px] text-muted">
                          {msg.providerUsed} ·{" "}
                          <span className="text-accent-green">{msg.modelUsed}</span>
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleCopy(msg.id, msg.content)}
                          className="inline-flex items-center gap-1.5 rounded-control border border-white/10 bg-surface px-2.5 py-1 text-[13px] font-medium text-muted transition hover:border-accent-cyan/50 hover:text-ink"
                          aria-label="Copy answer"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-accent-green" />
                              <span className="text-accent-green">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  {msg.role === "user" && (
                    <div className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-elevated text-accent-yellow ring-1 ring-white/10">
                      <User className="h-4 w-4" />
                    </div>
                  )}
                </motion.div>
              ))}
              <div ref={bottomRef} />
            </div>
          )}
        </div>
      </div>

      {/* Pinned Bottom Chat Input (max-width 880px) */}
      <form onSubmit={handleSubmit} className="shrink-0 px-4 pb-4 pt-2 sm:px-8">
        <div className="mx-auto w-full max-w-[880px]">
          <div
            className={`flex items-center gap-2 rounded-card border bg-surface p-2 transition-colors sm:items-end sm:p-2.5 ${
              isFocused ? "border-accent-cyan" : "border-white/10"
            }`}
          >
            <textarea
              rows={1}
              value={input}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit(e);
                }
              }}
              placeholder={
                isDesktop
                  ? "Ask a question about your PDFs... (Shift+Enter for newline)"
                  : "Ask a question about your PDFs..."
              }
              className="max-h-32 min-h-[40px] min-w-0 flex-1 resize-none bg-transparent px-3 py-2 text-[15px] text-ink placeholder-muted outline-none"
            />
            {isStreaming ? (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={onStop}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-accent-pink/20 text-accent-pink ring-1 ring-accent-pink/50 transition hover:bg-accent-pink/30"
                title="Stop streaming"
                aria-label="Stop streaming"
              >
                <Square className="h-4 w-4 fill-current" />
              </motion.button>
            ) : (
              <motion.button
                type="submit"
                whileTap={{ scale: 0.97 }}
                disabled={!input.trim()}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-accent-yellow text-bg shadow-glow-yellow transition hover:brightness-105 disabled:opacity-35"
                title="Send message"
                aria-label="Send message"
              >
                <Send className="h-4 w-4" />
              </motion.button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
