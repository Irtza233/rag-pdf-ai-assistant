import type {
  BYOKSettings,
  Citation,
  DocumentListResponse,
  HealthResponse,
  IngestSamplesResponse,
  UploadResponse,
} from "./types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "") || "";

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(apiUrl("/api/health"));
  if (!res.ok) {
    throw new Error(`Health check failed (${res.status})`);
  }
  return res.json();
}

export async function fetchDocuments(): Promise<DocumentListResponse> {
  const res = await fetch(apiUrl("/api/documents"));
  if (!res.ok) {
    throw new Error(`Failed to fetch documents (${res.status})`);
  }
  return res.json();
}

export async function uploadPdf(file: File): Promise<UploadResponse> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(apiUrl("/api/upload"), {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || `Upload failed (${res.status})`);
  }
  return res.json();
}

export async function ingestSamples(): Promise<IngestSamplesResponse> {
  const res = await fetch(apiUrl("/api/ingest-samples"), { method: "POST" });
  if (!res.ok) {
    throw new Error(`Sample ingestion failed (${res.status})`);
  }
  return res.json();
}

export async function deleteDocument(docId: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/documents/${encodeURIComponent(docId)}`), {
    method: "DELETE",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || `Delete failed (${res.status})`);
  }
}

export interface StreamChatHandlers {
  onCitations: (citations: Citation[]) => void;
  onToken: (token: string) => void;
  onDone: (meta: { provider: string; model: string }) => void;
  onError: (message: string) => void;
}

export async function streamChat(
  params: {
    query: string;
    history: Array<{ role: "user" | "assistant"; content: string }>;
    docIds?: string[];
    settings: BYOKSettings;
    signal?: AbortSignal;
  },
  handlers: StreamChatHandlers
): Promise<void> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (params.settings.apiKey.trim()) {
    headers["X-API-Key"] = params.settings.apiKey.trim();
  }
  if (params.settings.provider) {
    headers["X-LLM-Provider"] = params.settings.provider;
  }
  if (params.settings.model.trim()) {
    headers["X-LLM-Model"] = params.settings.model.trim();
  }
  if (params.settings.provider === "openai-compatible" && params.settings.baseUrl.trim()) {
    headers["X-OpenAI-Base-Url"] = params.settings.baseUrl.trim();
  }

  const res = await fetch(apiUrl("/api/chat"), {
    method: "POST",
    headers,
    signal: params.signal,
    body: JSON.stringify({
      query: params.query,
      history: params.history,
      provider: params.settings.provider,
      model: params.settings.model.trim() || undefined,
      base_url:
        params.settings.provider === "openai-compatible"
          ? params.settings.baseUrl.trim() || undefined
          : undefined,
      doc_ids: params.docIds && params.docIds.length > 0 ? params.docIds : undefined,
      top_k: 6,
    }),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(errText || `Chat request failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName = "message";
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join("\n");
    try {
      const parsed = JSON.parse(rawData);
      if (eventName === "citations") {
        handlers.onCitations(parsed as Citation[]);
      } else if (eventName === "token") {
        handlers.onToken(parsed.token || "");
      } else if (eventName === "done") {
        handlers.onDone(parsed);
      } else if (eventName === "error") {
        handlers.onError(parsed.message || "Unknown streaming error");
      }
    } catch {
      // Ignore malformed chunk
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIndex: number;
    while ((sepIndex = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, sepIndex).trim();
      buffer = buffer.slice(sepIndex + 2);
      if (block) processBlock(block);
    }
  }

  if (buffer.trim()) {
    processBlock(buffer.trim());
  }
}
