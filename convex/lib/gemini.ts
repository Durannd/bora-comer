// Compatibilidade do código antigo: a implementação canônica do Gemini e a seleção multi-LLM
// vivem em ./llm. Novos fluxos devem importar llmJson/hasLlm diretamente; este arquivo existe
// para o copiloto Gemini e para callers legados continuarem tipados sem duplicar cliente HTTP.
export {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL,
  GeminiError,
  geminiGrounded,
  geminiJson,
  hasGemini,
  isRetryable,
  withFallback,
  type GeminiPart,
  type GroundedAnswer,
} from "./llm";
