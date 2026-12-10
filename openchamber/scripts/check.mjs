import { readFileSync } from "node:fs";
import { parseManifestJson } from "../node_modules/@openchamber/sdk/dist/schemas.js";

const parsed = parseManifestJson(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
if (!parsed.ok) {
  console.error(`${parsed.code}: ${parsed.message}`);
  process.exit(1);
}
const code = readFileSync(new URL("../service/main.js", import.meta.url), "utf8");
const problems = [];
if (/from\s+["']@openchamber\/sdk/.test(code)) problems.push("service/main.js still imports @openchamber/sdk");
if (!code.includes("OPENCHAMBER_SERVICE_PORT")) problems.push("service/main.js never reads OPENCHAMBER_SERVICE_PORT");
if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log("Package is ready to add in Settings → Extensions.");
