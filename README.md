# DocuMind AI — Enterprise RAG & Citation Assistant

**Live Frontend:** https://rag-pdf-ai-assistant.vercel.app
**Backend Note:** FastAPI + ChromaDB + BYOK backend runs locally (no paid persistent cloud disk on free tier).

Production-ready full-stack PDF Retrieval-Augmented Generation (RAG) workspace built with **FastAPI**, **ChromaDB**, **React**, **Vite**, **Tailwind CSS**, and **Framer Motion**.

## Key Features

- **Dual PDF Extraction & Scanned-Page Detection**: Extracts page-numbered text using `pypdf` with `pdfplumber` fallback; detects image-only/scanned pages and surfaces clear warnings instead of silent failures.
- **Pre-Indexed Sample Corpus**: Automatically indexes `sample-docs/` (`sbp-report.pdf`, `ai-paper.pdf`) on startup (and via `POST /api/ingest-samples`).
- **ChromaDB Vector Store**: Persists overlapping chunks (`source`, `page`, `chunk_id`, `doc_id`) in `data/chroma_db/` with SHA-256 upload deduplication and document-level scoping.
- **Provider & Model Abstraction (BYOK)**: Supports **Google Gemini** and any **OpenAI-compatible** endpoint (`OpenAI`, `Groq`, `OpenRouter`, `Together`, `Ollama`, `vLLM`) with configurable model IDs and runtime `X-API-Key` header override.
- **Streaming SSE & Strict Grounded Prompting**: Streams `citations`, `token`, `done`, and `error` events over Server-Sent Events (`/api/chat`), enforcing inline `[Source: <filename>, p.<page>]` citations and explicit refusal when context is missing.
- **Responsive 3-Pane Workspace**: Desktop 3-pane layout (Knowledge Base, Streaming Chat, Citation & Snippet Inspector) + mobile collapsible drawers and a BYOK Settings drawer.

---

## Local Development

### 1. Configure Environment

```bash
cp .env.example .env
# Optional: add GEMINI_API_KEY or OPENAI_API_KEY in .env (or supply at runtime via BYOK drawer)
```

### 2. Run Backend (FastAPI)

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

Verify health: `http://localhost:8000/api/health`

### 3. Run Frontend (React + Vite)

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api/*` requests to `http://127.0.0.1:8000` automatically.

---

## Deployment

### Backend on Render or Railway (Docker)

1. Push this repository to GitHub.
2. Create a **Web Service** on Render or Railway using the root `Dockerfile`.
3. Set environment variables:
   - `CORS_ORIGINS=https://your-vercel-app.vercel.app`
   - `LLM_PROVIDER=gemini` (or `openai-compatible`)
   - `GEMINI_MODEL=gemini-3.5-flash-lite` (or your preferred model ID)
   - `PREINDEX_SAMPLES=true`
   - Optional: `GEMINI_API_KEY` / `OPENAI_API_KEY` (if not relying solely on BYOK)
   - Optional: `EMBEDDING_MODE=hash` for faster cold starts on memory-constrained free tiers.
4. *(Recommended for production)* Attach a persistent disk mounted at `/app/data` so `chroma_db/` and uploaded PDFs survive restarts.

### Frontend on Vercel

1. Import the repository in Vercel and set **Root Directory** to `frontend`.
2. Framework Preset: **Vite** (`npm run build`, output `dist`).
3. Add environment variable:
   - `VITE_API_BASE_URL=https://your-backend-service.onrender.com`
4. Deploy and ensure `CORS_ORIGINS` on the backend includes your Vercel domain.

---

## Known Limitations

- **Scanned / Image-Only PDFs**: OCR is not bundled in this lightweight container; pages without a selectable text layer are flagged in the UI and skipped during chunking.
- **Ephemeral Disk on Free Hosts**: Free tiers on Render/Railway reset the container filesystem on redeploy or sleep. `sample-docs/` will re-index automatically on startup, but user-uploaded PDFs require a persistent volume (`/app/data`) to persist across restarts.
- **LLM Rate Limits**: Free-tier API keys (Gemini / OpenAI-compatible) are subject to provider RPM/TPM quotas; streaming errors are surfaced cleanly in the chat UI.
