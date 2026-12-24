from __future__ import annotations

import json
import logging
import os
import threading
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from typing import AsyncGenerator, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, File, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

from rag import (
    DEFAULT_GEMINI_MODEL,
    DEFAULT_OPENAI_MODEL,
    DEFAULT_PROVIDER,
    MAX_UPLOAD_BYTES,
    MAX_UPLOAD_MB,
    RAGEngine,
)
from schemas import (
    ChatRequest,
    DeleteDocumentResponse,
    DocumentListResponse,
    HealthResponse,
    IngestSamplesResponse,
    UploadResponse,
)

load_dotenv()

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("documind.api")

APP_VERSION = "1.0.0"
rag_engine: Optional[RAGEngine] = None

RATE_LIMIT_WINDOW_SECONDS = int(os.getenv("RATE_LIMIT_WINDOW_SECONDS", "60"))
RATE_LIMIT_UPLOAD_MAX = int(os.getenv("RATE_LIMIT_UPLOAD_MAX", "10"))
RATE_LIMIT_CHAT_MAX = int(os.getenv("RATE_LIMIT_CHAT_MAX", "30"))


class SlidingWindowRateLimiter:
    """Lightweight per-IP sliding-window rate limiter."""

    def __init__(self, window_seconds: int) -> None:
        self._window = max(1, window_seconds)
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, max_requests: int) -> None:
        if max_requests <= 0:
            return
        now = time.monotonic()
        cutoff = now - self._window
        with self._lock:
            bucket = self._hits[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= max_requests:
                retry_after = max(1, int(bucket[0] + self._window - now) + 1)
                raise HTTPException(
                    status_code=429,
                    detail=f"Rate limit exceeded. Try again in {retry_after}s.",
                    headers={"Retry-After": str(retry_after)},
                )
            bucket.append(now)


rate_limiter = SlidingWindowRateLimiter(RATE_LIMIT_WINDOW_SECONDS)


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def get_engine() -> RAGEngine:
    if rag_engine is None:
        raise HTTPException(status_code=503, detail="RAG engine is still initializing.")
    return rag_engine


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncGenerator[None, None]:
    global rag_engine
    logger.info("Initializing DocuMind RAG engine...")
    rag_engine = RAGEngine()
    if os.getenv("PREINDEX_SAMPLES", "true").strip().lower() in {"1", "true", "yes"}:
        ingested, skipped, _, errors = rag_engine.ingest_samples()
        logger.info(
            "Startup sample indexing complete | ingested=%s skipped=%s errors=%s",
            ingested,
            skipped,
            errors,
        )
    yield
    logger.info("Shutting down DocuMind API.")


app = FastAPI(
    title="DocuMind AI — Enterprise RAG & Citation Assistant",
    version=APP_VERSION,
    lifespan=lifespan,
)

raw_origins = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173",
)
allowed_origins = [o.strip() for o in raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(_: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled backend error: %s", exc)
    return JSONResponse(
        status_code=502,
        content={"detail": "Upstream or internal processing error. Please try again."},
    )


def _sse_event(event: str, data: object) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


@app.get("/health")
def root_health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/health", response_model=HealthResponse)
def health() -> HealthResponse:
    engine = get_engine()
    docs = engine.list_documents()
    return HealthResponse(
        status="ok",
        version=APP_VERSION,
        chroma_ready=True,
        document_count=len(docs),
        chunk_count=engine.total_chunks(),
        default_provider=DEFAULT_PROVIDER,
        default_models={
            "gemini": DEFAULT_GEMINI_MODEL,
            "openai-compatible": DEFAULT_OPENAI_MODEL,
        },
    )


@app.get("/api/documents", response_model=DocumentListResponse)
def list_documents() -> DocumentListResponse:
    engine = get_engine()
    docs = engine.list_documents()
    return DocumentListResponse(
        documents=docs,
        total_documents=len(docs),
        total_chunks=engine.total_chunks(),
    )


@app.delete("/api/documents/{doc_id}", response_model=DeleteDocumentResponse)
def delete_document(doc_id: str) -> DeleteDocumentResponse:
    engine = get_engine()
    deleted = engine.delete_document(doc_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Document '{doc_id}' not found.")
    return DeleteDocumentResponse(
        doc_id=doc_id,
        deleted=True,
        message="Document and its vector chunks have been removed.",
    )


@app.post("/api/ingest-samples", response_model=IngestSamplesResponse)
def ingest_samples() -> IngestSamplesResponse:
    engine = get_engine()
    ingested, skipped, docs, errors = engine.ingest_samples()
    return IngestSamplesResponse(
        ingested=ingested,
        skipped=skipped,
        documents=docs,
        errors=errors,
    )


@app.post("/api/upload", response_model=UploadResponse)
async def upload_pdf(request: Request, file: UploadFile = File(...)) -> UploadResponse:
    rate_limiter.check(f"upload:{_client_ip(request)}", RATE_LIMIT_UPLOAD_MAX)
    engine = get_engine()
    filename = (file.filename or "").strip()
    if not filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only .pdf files are supported.")

    chunks: list[bytes] = []
    total_size = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total_size += len(chunk)
        if total_size > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"File exceeds maximum allowed size of {MAX_UPLOAD_MB} MB.",
            )
        chunks.append(chunk)

    file_bytes = b"".join(chunks)
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    if not file_bytes.lstrip()[:5].startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail="Invalid PDF file signature.")

    try:
        doc_info, deduplicated = engine.ingest_pdf_bytes(
            filename=filename,
            file_bytes=file_bytes,
            is_sample=False,
        )
    except Exception as exc:
        logger.exception("PDF ingestion failed for %s", filename)
        raise HTTPException(status_code=422, detail=f"Failed to parse PDF: {exc}") from exc

    if deduplicated:
        msg = "Document already indexed (deduplicated by content hash)."
    elif doc_info.chunk_count == 0:
        msg = doc_info.warning or (
            "No selectable text was found in this PDF (it may be scanned or image-only); "
            "OCR is not enabled."
        )
    else:
        msg = f"Indexed {doc_info.chunk_count} chunks across {doc_info.text_pages} text page(s)."
    return UploadResponse(document=doc_info, deduplicated=deduplicated, message=msg)


@app.post("/api/chat")
async def chat(
    request: Request,
    payload: ChatRequest,
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
    x_llm_provider: Optional[str] = Header(default=None, alias="X-LLM-Provider"),
    x_llm_model: Optional[str] = Header(default=None, alias="X-LLM-Model"),
    x_openai_base_url: Optional[str] = Header(default=None, alias="X-OpenAI-Base-Url"),
) -> StreamingResponse:
    rate_limiter.check(f"chat:{_client_ip(request)}", RATE_LIMIT_CHAT_MAX)
    engine = get_engine()

    provider = payload.provider or (
        "openai-compatible"
        if (x_llm_provider or "").strip().lower() == "openai-compatible"
        else ("gemini" if (x_llm_provider or "").strip().lower() == "gemini" else DEFAULT_PROVIDER)
    )
    model = payload.model or x_llm_model
    base_url = payload.base_url or x_openai_base_url

    citations = engine.retrieve(
        query=payload.query,
        top_k=payload.top_k,
        doc_ids=payload.doc_ids,
    )

    async def event_stream() -> AsyncGenerator[str, None]:
        yield _sse_event(
            "citations",
            [c.model_dump() for c in citations],
        )
        try:
            async for token in engine.stream_answer(
                query=payload.query,
                citations=citations,
                history=payload.history,
                provider=provider,
                model=model,
                base_url=base_url,
                api_key=x_api_key,
            ):
                yield _sse_event("token", {"token": token})

            resolved_model = (
                model
                or (DEFAULT_OPENAI_MODEL if provider == "openai-compatible" else DEFAULT_GEMINI_MODEL)
            )
            yield _sse_event("done", {"provider": provider, "model": resolved_model})
        except Exception as exc:
            logger.exception("Streaming chat error")
            yield _sse_event("error", {"message": str(exc)})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
