from __future__ import annotations

import hashlib
import json
import logging
import math
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, AsyncGenerator, Optional

import numpy as np
import pdfplumber
from dotenv import load_dotenv
from google import genai
from google.genai import types as genai_types
from openai import AsyncOpenAI
from pypdf import PdfReader

try:
    import chromadb
    from chromadb.api.types import Documents, EmbeddingFunction, Embeddings

    CHROMADB_AVAILABLE = True
except ImportError as _chroma_exc:
    chromadb = None  # type: ignore[assignment]
    Documents = list[str]  # type: ignore[misc,assignment]
    Embeddings = list[list[float]]  # type: ignore[misc,assignment]

    class EmbeddingFunction:  # type: ignore[no-redef]
        def __class_getitem__(cls, _item: Any) -> Any:
            return cls

    CHROMADB_AVAILABLE = False
    _CHROMADB_IMPORT_ERROR = str(_chroma_exc)

from schemas import ChatMessage, Citation, DocumentInfo, ProviderType

load_dotenv()

logger = logging.getLogger("documind.rag")

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.getenv("DATA_DIR", str(BASE_DIR / "data")))
CHROMA_DIR = Path(os.getenv("CHROMA_DIR", str(DATA_DIR / "chroma_db")))
UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR", str(DATA_DIR / "uploads")))
REGISTRY_PATH = Path(os.getenv("REGISTRY_PATH", str(DATA_DIR / "documents.json")))
SAMPLE_DOCS_DIR = Path(os.getenv("SAMPLE_DOCS_DIR", str(BASE_DIR / "sample-docs")))

MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", "25"))
MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024
CHUNK_SIZE = int(os.getenv("CHUNK_SIZE", "1000"))
CHUNK_OVERLAP = int(os.getenv("CHUNK_OVERLAP", "200"))

DEFAULT_PROVIDER: ProviderType = (
    "openai-compatible"
    if os.getenv("LLM_PROVIDER", "gemini").strip().lower() == "openai-compatible"
    else "gemini"
)
DEFAULT_GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
DEFAULT_OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
DEFAULT_OPENAI_BASE_URL = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1")

COLLECTION_NAME = os.getenv("CHROMA_COLLECTION", "documind_chunks")

STRICT_SYSTEM_PROMPT = """You are DocuMind AI, an enterprise RAG & citation assistant.
Your sole job is to answer the user's question strictly using the provided document excerpts below.

Rules:
1. Ground every claim in the provided context excerpts. Cite supporting excerpts inline as [Source: <filename>, p.<page>].
2. Do NOT use outside knowledge, assumptions, or extrapolate beyond what is written in the excerpts.
3. If the provided excerpts do not contain enough information to answer the question (or only partially answer it), explicitly state: "I cannot find sufficient information in the indexed documents to fully answer this question." and clearly note what is missing.
4. If the user asks about a page that had no extractable text (scanned/image-only), mention that OCR is not enabled for scanned pages.
5. Be concise, structured, and precise. Use bullet points or short paragraphs where helpful."""


class LocalHashEmbeddingFunction(EmbeddingFunction[Documents]):
    """Deterministic local fallback embedding when ONNX runtime is unavailable."""

    def __init__(self, dim: int = 384) -> None:
        self.dim = dim

    def __call__(self, input: Documents) -> Embeddings:
        vectors: list[list[float]] = []
        for text in input:
            vec = np.zeros(self.dim, dtype=np.float32)
            normalized = re.sub(r"\s+", " ", text.lower()).strip()
            tokens = re.findall(r"[a-z0-9]{2,}", normalized)
            for tok in tokens:
                digest = hashlib.blake2b(tok.encode("utf-8"), digest_size=8).digest()
                idx = int.from_bytes(digest[:4], "little") % self.dim
                sign = 1.0 if (digest[4] & 1) == 0 else -1.0
                vec[idx] += sign
            # Add character trigrams for subword matching
            for i in range(max(0, len(normalized) - 2)):
                tri = normalized[i : i + 3]
                digest = hashlib.blake2b(tri.encode("utf-8"), digest_size=8).digest()
                idx = int.from_bytes(digest[:4], "little") % self.dim
                sign = 1.0 if (digest[4] & 1) == 0 else -1.0
                vec[idx] += 0.35 * sign
            norm = float(np.linalg.norm(vec))
            if norm > 0:
                vec /= norm
            vectors.append(vec.tolist())
        return vectors


def _build_embedding_function() -> EmbeddingFunction[Documents]:
    mode = os.getenv("EMBEDDING_MODE", "auto").strip().lower()
    if mode == "hash" or not CHROMADB_AVAILABLE:
        logger.info("Using LocalHashEmbeddingFunction")
        return LocalHashEmbeddingFunction()
    try:
        from chromadb.utils.embedding_functions import DefaultEmbeddingFunction

        ef = DefaultEmbeddingFunction()
        # Probe once to verify onnxruntime works in this Python runtime
        ef(["healthcheck"])
        logger.info("Using Chroma DefaultEmbeddingFunction (ONNX MiniLM)")
        return ef
    except Exception as exc:
        logger.warning(
            "Chroma DefaultEmbeddingFunction unavailable (%s); falling back to LocalHashEmbeddingFunction",
            exc,
        )
        return LocalHashEmbeddingFunction()


class LocalVectorCollection:
    """Persistent NumPy cosine-similarity fallback when chromadb/grpcio is blocked."""

    def __init__(self, store_dir: Path, embedding_fn: EmbeddingFunction[Documents]) -> None:
        self._store_path = store_dir / "local_vectors.json"
        self._embedding_fn = embedding_fn
        self._records: dict[str, dict[str, Any]] = {}
        self._load()

    def _load(self) -> None:
        if not self._store_path.exists():
            return
        try:
            self._records = json.loads(self._store_path.read_text(encoding="utf-8"))
        except Exception:
            self._records = {}

    def _save(self) -> None:
        self._store_path.parent.mkdir(parents=True, exist_ok=True)
        self._store_path.write_text(json.dumps(self._records), encoding="utf-8")

    def count(self) -> int:
        return len(self._records)

    def upsert(
        self,
        ids: list[str],
        documents: list[str],
        metadatas: list[dict[str, Any]],
    ) -> None:
        embeddings = self._embedding_fn(documents)
        for cid, doc, meta, emb in zip(ids, documents, metadatas, embeddings):
            self._records[cid] = {
                "document": doc,
                "metadata": meta,
                "embedding": emb,
            }
        self._save()

    def delete(self, where: dict[str, Any]) -> None:
        target_doc_id = where.get("doc_id")
        if not target_doc_id:
            return
        to_remove = [
            cid
            for cid, rec in self._records.items()
            if rec.get("metadata", {}).get("doc_id") == target_doc_id
        ]
        for cid in to_remove:
            self._records.pop(cid, None)
        if to_remove:
            self._save()

    def query(
        self,
        query_texts: list[str],
        n_results: int = 6,
        where: Optional[dict[str, Any]] = None,
        include: Optional[list[str]] = None,
    ) -> dict[str, list[list[Any]]]:
        if not self._records or not query_texts:
            return {"documents": [[]], "metadatas": [[]], "distances": [[]]}

        q_vec = np.asarray(self._embedding_fn(query_texts)[0], dtype=np.float32)
        q_norm = float(np.linalg.norm(q_vec))

        allowed_doc_ids: Optional[set[str]] = None
        if where:
            doc_filter = where.get("doc_id")
            if isinstance(doc_filter, str):
                allowed_doc_ids = {doc_filter}
            elif isinstance(doc_filter, dict) and "$in" in doc_filter:
                allowed_doc_ids = set(doc_filter["$in"])

        scored: list[tuple[float, dict[str, Any]]] = []
        for rec in self._records.values():
            meta = rec.get("metadata", {})
            if allowed_doc_ids is not None and meta.get("doc_id") not in allowed_doc_ids:
                continue
            emb = np.asarray(rec["embedding"], dtype=np.float32)
            denom = q_norm * float(np.linalg.norm(emb))
            sim = float(np.dot(q_vec, emb) / denom) if denom > 0 else 0.0
            dist = max(0.0, 1.0 - sim)
            scored.append((dist, rec))

        scored.sort(key=lambda item: item[0])
        top = scored[:n_results]
        return {
            "documents": [[r["document"] for _, r in top]],
            "metadatas": [[r["metadata"] for _, r in top]],
            "distances": [[d for d, _ in top]],
        }


class RAGEngine:
    def __init__(self) -> None:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        CHROMA_DIR.mkdir(parents=True, exist_ok=True)
        UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

        self._embedding_fn = _build_embedding_function()
        if CHROMADB_AVAILABLE and chromadb is not None:
            self._client = chromadb.PersistentClient(path=str(CHROMA_DIR))
            self._collection: Any = self._client.get_or_create_collection(
                name=COLLECTION_NAME,
                embedding_function=self._embedding_fn,
                metadata={"hnsw:space": "cosine"},
            )
        else:
            logger.warning(
                "ChromaDB unavailable (%s); using LocalVectorCollection in %s",
                globals().get("_CHROMADB_IMPORT_ERROR", "import error"),
                CHROMA_DIR,
            )
            self._client = None
            self._collection = LocalVectorCollection(CHROMA_DIR, self._embedding_fn)
        self._registry: dict[str, DocumentInfo] = self._load_registry()

    def _load_registry(self) -> dict[str, DocumentInfo]:
        if not REGISTRY_PATH.exists():
            return {}
        try:
            raw = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
            return {k: DocumentInfo(**v) for k, v in raw.items()}
        except Exception as exc:
            logger.error("Failed to load registry: %s", exc)
            return {}

    def _save_registry(self) -> None:
        REGISTRY_PATH.parent.mkdir(parents=True, exist_ok=True)
        payload = {k: v.model_dump() for k, v in self._registry.items()}
        REGISTRY_PATH.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    @staticmethod
    def compute_doc_id(file_bytes: bytes) -> str:
        return hashlib.sha256(file_bytes).hexdigest()[:16]

    def list_documents(self) -> list[DocumentInfo]:
        docs = list(self._registry.values())
        docs.sort(key=lambda d: d.uploaded_at, reverse=True)
        return docs

    def total_chunks(self) -> int:
        try:
            return self._collection.count()
        except Exception:
            return sum(d.chunk_count for d in self._registry.values())

    def extract_pdf_pages(self, pdf_path: Path) -> tuple[list[tuple[int, str]], list[int], int]:
        """Extract text per 1-based page; detect scanned/image-only pages."""
        pages_text: list[tuple[int, str]] = []
        scanned_pages: list[int] = []

        reader = PdfReader(str(pdf_path))
        total_pages = len(reader.pages)

        plumber_doc = None
        try:
            for idx, page in enumerate(reader.pages, start=1):
                text = (page.extract_text() or "").strip()
                if len(re.sub(r"\s+", "", text)) < 20:
                    # Fallback to pdfplumber for complex layouts
                    try:
                        if plumber_doc is None:
                            plumber_doc = pdfplumber.open(str(pdf_path))
                        if idx - 1 < len(plumber_doc.pages):
                            alt_text = (plumber_doc.pages[idx - 1].extract_text() or "").strip()
                            if len(re.sub(r"\s+", "", alt_text)) > len(re.sub(r"\s+", "", text)):
                                text = alt_text
                    except Exception:
                        pass

                if len(re.sub(r"\s+", "", text)) < 20:
                    scanned_pages.append(idx)
                else:
                    cleaned = re.sub(r"[ \t]+", " ", text)
                    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
                    pages_text.append((idx, cleaned))
        finally:
            if plumber_doc is not None:
                plumber_doc.close()

        return pages_text, scanned_pages, total_pages

    @staticmethod
    def chunk_pages(
        doc_id: str,
        filename: str,
        pages_text: list[tuple[int, str]],
        chunk_size: int = CHUNK_SIZE,
        chunk_overlap: int = CHUNK_OVERLAP,
    ) -> list[dict[str, Any]]:
        chunks: list[dict[str, Any]] = []
        for page_num, text in pages_text:
            start = 0
            text_len = len(text)
            local_idx = 0
            while start < text_len:
                end = min(start + chunk_size, text_len)
                if end < text_len:
                    # Prefer breaking on paragraph, newline, or sentence boundary
                    window = text[start:end]
                    for sep in ("\n\n", "\n", ". ", " "):
                        pos = window.rfind(sep)
                        if pos > int(chunk_size * 0.5):
                            end = start + pos + len(sep)
                            break

                piece = text[start:end].strip()
                if piece:
                    chunk_id = f"{doc_id}_p{page_num}_c{local_idx}"
                    chunks.append(
                        {
                            "id": chunk_id,
                            "text": piece,
                            "metadata": {
                                "doc_id": doc_id,
                                "source": filename,
                                "page": page_num,
                                "chunk_id": chunk_id,
                            },
                        }
                    )
                    local_idx += 1

                if end >= text_len:
                    break
                next_start = max(end - chunk_overlap, start + 1)
                start = next_start
        return chunks

    def ingest_pdf_bytes(
        self,
        filename: str,
        file_bytes: bytes,
        is_sample: bool = False,
        source_path: Optional[Path] = None,
    ) -> tuple[DocumentInfo, bool]:
        doc_id = self.compute_doc_id(file_bytes)
        if doc_id in self._registry:
            return self._registry[doc_id], True

        safe_name = Path(filename).name
        target_path = source_path
        if target_path is None:
            target_path = UPLOAD_DIR / f"{doc_id}_{safe_name}"
            target_path.write_bytes(file_bytes)

        pages_text, scanned_pages, total_pages = self.extract_pdf_pages(target_path)
        chunks = self.chunk_pages(doc_id, safe_name, pages_text)

        if chunks:
            batch_size = 100
            for i in range(0, len(chunks), batch_size):
                batch = chunks[i : i + batch_size]
                self._collection.upsert(
                    ids=[c["id"] for c in batch],
                    documents=[c["text"] for c in batch],
                    metadatas=[c["metadata"] for c in batch],
                )

        warning: Optional[str] = None
        if total_pages == 0:
            warning = "PDF contains 0 pages."
        elif len(pages_text) == 0:
            warning = (
                "All pages appear to be scanned or image-only with no selectable text layer. "
                "OCR is not enabled in this build, so no text chunks were indexed."
            )
        elif scanned_pages:
            preview = ", ".join(str(p) for p in scanned_pages[:8])
            suffix = "..." if len(scanned_pages) > 8 else ""
            warning = (
                f"{len(scanned_pages)} page(s) ({preview}{suffix}) appear to be scanned/image-only "
                "and were skipped."
            )

        doc_info = DocumentInfo(
            doc_id=doc_id,
            filename=safe_name,
            page_count=total_pages,
            text_pages=len(pages_text),
            scanned_pages=scanned_pages,
            chunk_count=len(chunks),
            size_bytes=len(file_bytes),
            is_sample=is_sample,
            uploaded_at=datetime.now(timezone.utc).isoformat(),
            warning=warning,
        )
        self._registry[doc_id] = doc_info
        self._save_registry()
        return doc_info, False

    def ingest_samples(self) -> tuple[list[str], list[str], list[DocumentInfo], list[str]]:
        ingested: list[str] = []
        skipped: list[str] = []
        docs: list[DocumentInfo] = []
        errors: list[str] = []

        if not SAMPLE_DOCS_DIR.exists():
            return ingested, skipped, docs, [f"Sample directory not found: {SAMPLE_DOCS_DIR}"]

        for pdf_file in sorted(SAMPLE_DOCS_DIR.glob("*.pdf")):
            try:
                file_bytes = pdf_file.read_bytes()
                doc_info, deduplicated = self.ingest_pdf_bytes(
                    filename=pdf_file.name,
                    file_bytes=file_bytes,
                    is_sample=True,
                    source_path=pdf_file,
                )
                docs.append(doc_info)
                if deduplicated:
                    skipped.append(pdf_file.name)
                else:
                    ingested.append(pdf_file.name)
            except Exception as exc:
                logger.exception("Failed ingesting sample %s", pdf_file.name)
                errors.append(f"{pdf_file.name}: {exc}")

        return ingested, skipped, docs, errors

    def delete_document(self, doc_id: str) -> bool:
        if doc_id not in self._registry:
            return False

        doc_info = self._registry.pop(doc_id)
        self._save_registry()

        try:
            self._collection.delete(where={"doc_id": doc_id})
        except Exception as exc:
            logger.warning("Chroma delete for doc_id=%s failed: %s", doc_id, exc)

        if not doc_info.is_sample:
            uploaded_file = UPLOAD_DIR / f"{doc_id}_{doc_info.filename}"
            if uploaded_file.exists():
                try:
                    uploaded_file.unlink()
                except OSError:
                    pass
        return True

    def retrieve(
        self,
        query: str,
        top_k: int = 6,
        doc_ids: Optional[list[str]] = None,
    ) -> list[Citation]:
        if self.total_chunks() == 0:
            return []

        where_filter: Optional[dict[str, Any]] = None
        if doc_ids:
            if len(doc_ids) == 1:
                where_filter = {"doc_id": doc_ids[0]}
            else:
                where_filter = {"doc_id": {"$in": doc_ids}}

        n_results = min(top_k, max(1, self.total_chunks()))
        results = self._collection.query(
            query_texts=[query],
            n_results=n_results,
            where=where_filter,
            include=["documents", "metadatas", "distances"],
        )

        docs = (results.get("documents") or [[]])[0]
        metas = (results.get("metadatas") or [[]])[0]
        dists = (results.get("distances") or [[]])[0]

        citations: list[Citation] = []
        for text, meta, dist in zip(docs, metas, dists):
            similarity = max(0.0, min(1.0, 1.0 - float(dist))) if dist is not None else 0.0
            if math.isnan(similarity):
                similarity = 0.0
            citations.append(
                Citation(
                    source=str(meta.get("source", "unknown.pdf")),
                    page=int(meta.get("page", 1)),
                    chunk_id=str(meta.get("chunk_id", "")),
                    snippet=text,
                    score=round(similarity, 4),
                )
            )
        return citations

    @staticmethod
    def _build_context_prompt(
        query: str,
        citations: list[Citation],
        history: list[ChatMessage],
    ) -> str:
        if not citations:
            context_block = "NO DOCUMENT EXCERPTS AVAILABLE."
        else:
            parts = []
            for i, c in enumerate(citations, start=1):
                parts.append(
                    f"[Excerpt {i} | Source: {c.source} | Page: {c.page} | Relevance: {c.score:.2f}]\n{c.snippet}"
                )
            context_block = "\n\n---\n\n".join(parts)

        history_block = ""
        if history:
            recent = history[-6:]
            lines = [f"{m.role.upper()}: {m.content}" for m in recent]
            history_block = "Recent Conversation:\n" + "\n".join(lines) + "\n\n"

        return (
            f"{history_block}"
            f"Document Excerpts:\n{context_block}\n\n"
            f"User Question: {query}\n\n"
            f"Provide a grounded answer with inline citations [Source: <filename>, p.<page>]."
        )

    async def stream_answer(
        self,
        query: str,
        citations: list[Citation],
        history: list[ChatMessage],
        provider: Optional[ProviderType] = None,
        model: Optional[str] = None,
        base_url: Optional[str] = None,
        api_key: Optional[str] = None,
    ) -> AsyncGenerator[str, None]:
        active_provider: ProviderType = provider or DEFAULT_PROVIDER
        user_prompt = self._build_context_prompt(query, citations, history)

        if not citations:
            yield (
                "I cannot find any indexed document excerpts to answer this question. "
                "Please upload a PDF or ingest the sample documents first."
            )
            return

        if active_provider == "gemini":
            resolved_key = (api_key or os.getenv("GEMINI_API_KEY", "")).strip()
            if not resolved_key:
                raise ValueError(
                    "Missing Gemini API key. Provide one in the BYOK Settings drawer or set GEMINI_API_KEY."
                )
            resolved_model = (model or DEFAULT_GEMINI_MODEL).strip()
            client = genai.Client(api_key=resolved_key)
            stream = await client.aio.models.generate_content_stream(
                model=resolved_model,
                contents=user_prompt,
                config=genai_types.GenerateContentConfig(
                    system_instruction=STRICT_SYSTEM_PROMPT,
                    temperature=0.2,
                ),
            )
            async for chunk in stream:
                text = getattr(chunk, "text", None)
                if text:
                    yield text
            return

        if active_provider == "openai-compatible":
            resolved_key = (api_key or os.getenv("OPENAI_API_KEY", "")).strip()
            resolved_base_url = (base_url or DEFAULT_OPENAI_BASE_URL).strip()
            if not resolved_key:
                raise ValueError(
                    "Missing OpenAI-compatible API key. Provide one in the BYOK Settings drawer or set OPENAI_API_KEY."
                )
            resolved_model = (model or DEFAULT_OPENAI_MODEL).strip()
            client = AsyncOpenAI(api_key=resolved_key, base_url=resolved_base_url)
            messages = [{"role": "system", "content": STRICT_SYSTEM_PROMPT}]
            messages.append({"role": "user", "content": user_prompt})
            stream = await client.chat.completions.create(
                model=resolved_model,
                messages=messages,
                temperature=0.2,
                stream=True,
            )
            async for chunk in stream:
                delta = chunk.choices[0].delta if chunk.choices else None
                if delta and delta.content:
                    yield delta.content
            return

        raise ValueError(f"Unsupported provider: {active_provider}")
