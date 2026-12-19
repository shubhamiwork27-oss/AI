import path from "path";
import { spawn } from "child_process";
import { fileURLToPath } from "url";

const WORKER_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "desktop_worker.py"
);

export const runPythonAutomation = (
  action,
  args = {},
  { timeoutMs = 15000, signal = null } = {}
) =>
  new Promise((resolve, reject) => {
    const child = spawn("python", [WORKER_PATH], {
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onAbort = () => {
      child.kill();
      fail(new Error("Automation action cancelled"));
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }

    const timer = setTimeout(() => {
      child.kill();
      fail(new Error(`Python automation timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });

    child.once("error", (err) => {
      fail(new Error(`Failed to start Python worker: ${err.message}`));
    });

    child.once("close", (code) => {
      if (settled) return;
      settled = true;
      cleanup();

      let parsed = null;
      try {
        parsed = JSON.parse(stdout.trim());
      } catch {
        // Ignore parse failure and fall through to error handling
      }

      if (parsed && parsed.ok) {
        resolve(parsed.result);
        return;
      }

      const msg =
        parsed?.error ||
        stderr.trim() ||
        `Python worker exited with code ${code}`;
      reject(new Error(msg));
    });

    child.stdin.write(JSON.stringify({ action, args }));
    child.stdin.end();
  });
