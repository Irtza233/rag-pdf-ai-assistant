from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field


ProviderType = Literal["gemini", "openai-compatible"]


class HealthResponse(BaseModel):
    status: str
    version: str
    chroma_ready: bool
    document_count: int
    chunk_count: int
    default_provider: ProviderType
    default_models: dict[str, str]


class DocumentInfo(BaseModel):
    doc_id: str
    filename: str
    page_count: int
    text_pages: int
    scanned_pages: list[int] = Field(default_factory=list)
    chunk_count: int
    size_bytes: int
    is_sample: bool = False
    uploaded_at: str
    warning: Optional[str] = None


class DocumentListResponse(BaseModel):
    documents: list[DocumentInfo]
    total_documents: int
    total_chunks: int


class UploadResponse(BaseModel):
    document: DocumentInfo
    deduplicated: bool = False
    message: str


class IngestSamplesResponse(BaseModel):
    ingested: list[str]
    skipped: list[str]
    documents: list[DocumentInfo]
    errors: list[str] = Field(default_factory=list)


class DeleteDocumentResponse(BaseModel):
    doc_id: str
    deleted: bool
    message: str


class Citation(BaseModel):
    source: str
    page: int
    chunk_id: str
    snippet: str
    score: float = 0.0


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=4000)
    history: list[ChatMessage] = Field(default_factory=list)
    provider: Optional[ProviderType] = None
    model: Optional[str] = None
    base_url: Optional[str] = None
    doc_ids: Optional[list[str]] = None
    top_k: int = Field(default=6, ge=1, le=15)
