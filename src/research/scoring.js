import { readFileSync } from "node:fs";
import vm from "node:vm";
// Reuse the dashboard's pure scoring functions instead of maintaining a second algorithm.
const context = { module: { exports: {} }, Date };
vm.runInNewContext(
  readFileSync(new URL("../../public/js/scoring.js", import.meta.url), "utf8"),
  context,
);
export default context.module.exports;
