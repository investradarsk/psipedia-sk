/** Gemini-specific contracts. Never import legacy automation source contracts here. */
export type GeminiFailureCode =
  | "CONFIG_MISSING" | "AUTH_FAILED" | "RATE_LIMITED" | "TIMEOUT"
  | "PROVIDER_ERROR" | "INVALID_RESPONSE";

export type GeminiRunStatus = "RUNNING" | "SUCCESS" | "FAILED";
