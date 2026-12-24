import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Server,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { BYOKSettings, ProviderType } from "../types";

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  settings: BYOKSettings;
  onChange: (next: BYOKSettings) => void;
  defaultModels: Record<string, string>;
}

const GEMINI_PRESETS = ["gemini-3.5-flash-lite", "gemini-3.5-flash"];
const OPENAI_PRESETS = ["gpt-4o-mini", "gpt-4.1-mini", "llama-3.3-70b-versatile"];

export function SettingsDrawer({
  open,
  onClose,
  settings,
  onChange,
  defaultModels,
}: SettingsDrawerProps) {
  const [showKey, setShowKey] = useState(false);

  const presets = settings.provider === "gemini" ? GEMINI_PRESETS : OPENAI_PRESETS;

  const handleProviderSwitch = (provider: ProviderType) => {
    const nextDefault =
      defaultModels[provider] || (provider === "gemini" ? "gemini-3.5-flash-lite" : "gpt-4o-mini");
    onChange({
      ...settings,
      provider,
      model: nextDefault,
    });
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/70"
          />
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 28, stiffness: 280 }}
            className="fixed right-0 top-0 z-50 flex h-full w-full max-w-md flex-col border-l border-white/10 bg-surface shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-control bg-accent-yellow/15 text-accent-yellow">
                  <KeyRound className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="font-display text-base font-semibold text-ink">
                    BYOK &amp; Model Settings
                  </h2>
                  <p className="text-[13px] text-muted">
                    Runtime headers override server defaults
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-control p-1.5 text-muted transition hover:bg-elevated hover:text-ink"
                aria-label="Close settings"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto px-6 py-6">
              {/* Provider Selection */}
              <div className="space-y-2.5">
                <label className="text-[13px] font-semibold uppercase tracking-wider text-muted">
                  LLM Provider
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  {(["gemini", "openai-compatible"] as ProviderType[]).map((p) => {
                    const active = settings.provider === p;
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => handleProviderSwitch(p)}
                        className={`flex items-center justify-center gap-2 rounded-control border px-3 py-2.5 text-[13px] font-medium transition ${
                          active
                            ? "border-accent-cyan bg-accent-cyan/15 text-accent-cyan"
                            : "border-white/10 bg-elevated/60 text-muted hover:text-ink"
                        }`}
                      >
                        {p === "gemini" ? (
                          <Sparkles className="h-4 w-4 text-accent-yellow" />
                        ) : (
                          <Server className="h-4 w-4 text-accent-violet" />
                        )}
                        {p === "gemini" ? "Google Gemini" : "OpenAI-Compatible"}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Model ID */}
              <div className="space-y-2.5">
                <label className="text-[13px] font-semibold uppercase tracking-wider text-muted">
                  Model ID
                </label>
                <input
                  type="text"
                  value={settings.model}
                  onChange={(e) => onChange({ ...settings, model: e.target.value })}
                  placeholder={defaultModels[settings.provider] || "Enter model ID"}
                  className="w-full rounded-control border border-white/10 bg-elevated px-3.5 py-2.5 font-mono text-[13px] text-ink placeholder-muted outline-none transition focus:border-accent-cyan"
                />
                <div className="flex flex-wrap gap-2 pt-1">
                  {presets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onChange({ ...settings, model: preset })}
                      className={`rounded-lg border px-2.5 py-1 font-mono text-[13px] transition ${
                        settings.model === preset
                          ? "border-accent-green bg-accent-green/15 text-accent-green"
                          : "border-white/10 bg-elevated/60 text-muted hover:text-ink"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Base URL */}
              {settings.provider === "openai-compatible" && (
                <div className="space-y-2.5">
                  <label className="text-[13px] font-semibold uppercase tracking-wider text-muted">
                    Base URL (Optional)
                  </label>
                  <input
                    type="url"
                    value={settings.baseUrl}
                    onChange={(e) => onChange({ ...settings, baseUrl: e.target.value })}
                    placeholder="https://api.openai.com/v1"
                    className="w-full rounded-control border border-white/10 bg-elevated px-3.5 py-2.5 font-mono text-[13px] text-ink placeholder-muted outline-none transition focus:border-accent-cyan"
                  />
                  <p className="text-[13px] text-muted">
                    Works with OpenAI, Groq, OpenRouter, Together, or local Ollama/vLLM.
                  </p>
                </div>
              )}

              {/* API Key */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-[13px] font-semibold uppercase tracking-wider text-muted">
                    API Key (X-API-Key)
                  </label>
                  {settings.apiKey && (
                    <button
                      type="button"
                      onClick={() => onChange({ ...settings, apiKey: "" })}
                      className="inline-flex items-center gap-1 text-[13px] text-accent-pink hover:underline"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Clear
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showKey ? "text" : "password"}
                    value={settings.apiKey}
                    onChange={(e) => onChange({ ...settings, apiKey: e.target.value })}
                    placeholder="Leave empty to use backend .env key"
                    className="w-full rounded-control border border-white/10 bg-elevated py-2.5 pl-3.5 pr-10 font-mono text-[13px] text-ink placeholder-muted outline-none transition focus:border-accent-cyan"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                    aria-label={showKey ? "Hide API key" : "Show API key"}
                  >
                    {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Storage Mode + Security Warning */}
              <div className="space-y-3 rounded-card border border-accent-yellow/30 bg-accent-yellow/10 p-5">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-accent-yellow" />
                  <div className="space-y-1 text-[13px]">
                    <p className="font-semibold text-accent-yellow">Browser Key Storage Notice</p>
                    <p className="leading-relaxed text-ink/85">
                      Your BYOK key is sent in the <code className="font-mono">X-API-Key</code>{" "}
                      header per request and is never logged. Prefer{" "}
                      <strong>Session Only</strong> on shared devices.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  {(["session", "local"] as const).map((mode) => {
                    const active = settings.storageMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => onChange({ ...settings, storageMode: mode })}
                        className={`flex items-center justify-center gap-1.5 rounded-control border px-3 py-2 text-[13px] font-medium transition ${
                          active
                            ? "border-accent-yellow bg-accent-yellow/20 text-accent-yellow"
                            : "border-white/10 bg-bg/60 text-muted hover:text-ink"
                        }`}
                      >
                        {active && <Check className="h-3.5 w-3.5" />}
                        {mode === "session" ? "Session Only" : "LocalStorage"}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="border-t border-white/10 px-6 py-4">
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={onClose}
                className="w-full rounded-control bg-accent-yellow px-4 py-2.5 text-[14px] font-semibold text-bg shadow-glow-yellow transition hover:brightness-105"
              >
                Save &amp; Return
              </motion.button>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
