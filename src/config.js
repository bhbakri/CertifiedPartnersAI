import { resolve } from "node:path";

// Validation is separate so configuration can be checked without paid requests.
export function readConfig(env = process.env) {
  const port = Number(env.PORT || 3000);
  const shutdownTimeout = Number(env.SHUTDOWN_TIMEOUT_MS || 10000);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("PORT must be an integer between 1 and 65535.");
  if (
    !Number.isInteger(shutdownTimeout) ||
    shutdownTimeout < 1000 ||
    shutdownTimeout > 300000
  )
    throw new Error("SHUTDOWN_TIMEOUT_MS must be between 1000 and 300000.");
  if (
    !env.EMAIL_DEMO_KEY?.trim() ||
    env.EMAIL_DEMO_KEY === "replace-with-your-private-workspace-password"
  )
    throw new Error(
      "Set EMAIL_DEMO_KEY to your own workspace password before starting.",
    );
  const warnings = [];
  if (!env.OPENROUTER_API_KEY)
    warnings.push(
      "Research is unavailable until OPENROUTER_API_KEY is configured. Local review and exports remain available.",
    );
  if (
    env.NODE_ENV === "production" &&
    (!env.RESEARCH_DATA_DIR || !env.DASHBOARD_STATE_FILE)
  )
    warnings.push(
      "Storage paths are using local defaults. Configure both paths on persistent storage before saving production data.",
    );
  if (env.ENABLE_EXAMPLES === "true")
    warnings.push(
      "Legacy workbook examples are enabled and publicly readable. Keep private data out of data/workbook.json.",
    );
  return {
    port,
    host: env.HOST || "0.0.0.0",
    shutdownTimeout,
    researchDirectory: resolve(env.RESEARCH_DATA_DIR || ".runtime/research"),
    dashboardFile: resolve(
      env.DASHBOARD_STATE_FILE || ".runtime/dashboard.json",
    ),
    warnings,
  };
}
