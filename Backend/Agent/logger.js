import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const LOG_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "logs"
);
const LOG_FILE = path.join(LOG_DIR, "agent-actions.log");
const MAX_LOG_BYTES = 1024 * 1024;

export const writeExecutionLog = (entry) => {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > MAX_LOG_BYTES) {
      fs.renameSync(LOG_FILE, path.join(LOG_DIR, "agent-actions.prev.log"));
    }
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      ...entry,
    });
    fs.appendFileSync(LOG_FILE, `${line}\n`, "utf8");
  } catch (err) {
    console.error("Failed to write execution log:", err.message);
  }
};
