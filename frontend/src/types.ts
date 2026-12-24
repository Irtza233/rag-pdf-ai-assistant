export type ProviderType = "gemini" | "openai-compatible";

export interface HealthResponse {
  status: string;
  version: string;
  chroma_ready: boolean;
  document_count: number;
  chunk_count: number;
  default_provider: ProviderType;
  default_models: Record<string, string>;
}

export interface DocumentInfo {
  doc_id: string;
  filename: string;
  page_count: number;
  text_pages: number;
  scanned_pages: number[];
  chunk_count: number;
  size_bytes: number;
  is_sample: boolean;
  uploaded_at: string;
  warning?: string | null;
}

export interface DocumentListResponse {
  documents: DocumentInfo[];
  total_documents: number;
  total_chunks: number;
}

export interface UploadResponse {
  document: DocumentInfo;
  deduplicated: boolean;
  message: string;
}

export interface IngestSamplesResponse {
  ingested: string[];
  skipped: string[];
  documents: DocumentInfo[];
  errors: string[];
}

export interface Citation {
  source: string;
  page: number;
  chunk_id: string;
  snippet: string;
  score: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  modelUsed?: string;
  providerUsed?: string;
  error?: string;
  isStreaming?: boolean;
}

export interface BYOKSettings {
  provider: ProviderType;
  model: string;
  apiKey: string;
  baseUrl: string;
  storageMode: "session" | "local";
}
