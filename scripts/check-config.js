import { readConfig } from "../src/config.js";
try {
  const config = readConfig();
  console.log("Configuration syntax is valid. No AI requests were made.");
  console.log(`Listen: ${config.host}:${config.port}`);
  console.log(`Research storage: ${config.researchDirectory}`);
  console.log(`Profile storage: ${config.dashboardFile}`);
  for (const warning of config.warnings) console.warn(`WARNING: ${warning}`);
  console.log(
    "Confirm disk persistence, directory permissions and provider access separately.",
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
