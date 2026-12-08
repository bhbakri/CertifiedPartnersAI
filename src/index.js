import { createApp } from "./server.js";
import { readConfig } from "./config.js";

try {
  const config = readConfig();
  for (const warning of config.warnings) console.warn(warning);
  const app = createApp();
  const server = app.listen(config.port, config.host, () => {
    console.log(
      `Certified Partners workspace listening on ${config.host}:${config.port}`,
    );
  });
  server.on("error", (error) => {
    console.error(
      `Unable to listen: ${error.code || "server error"}. Check HOST and PORT.`,
    );
    process.exitCode = 1;
    app.locals.researchRunner.close();
  });
  let stopping = false;
  async function shutdown(signal) {
    if (stopping) return;
    stopping = true;
    console.log(
      `${signal}: stopping new requests and pausing research batches.`,
    );
    // Hosting may impose a shorter deadline. Interrupted upstream work may be
    // billed, but pending jobs require an explicit Resume after restart.
    const deadline = setTimeout(() => process.exit(1), config.shutdownTimeout);
    try {
      await Promise.all([
        new Promise((resolve) => server.close(resolve)),
        app.locals.researchRunner.shutdown(),
      ]);
      clearTimeout(deadline);
      process.exitCode = 0;
    } catch {
      console.error(
        "Shutdown could not finish saving state. Inspect storage before resuming.",
      );
      process.exit(1);
    }
  }
  for (const signal of ["SIGTERM", "SIGINT"])
    process.on(signal, () => void shutdown(signal));
} catch (error) {
  console.error(`Startup failed: ${error.message}`);
  process.exitCode = 1;
}
