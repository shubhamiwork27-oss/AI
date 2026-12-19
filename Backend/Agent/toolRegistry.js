import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync, spawn } from "child_process";
import { getApprovedRoots, validateApprovedPath } from "../Automation/pathGuard.js";
import { runPythonAutomation } from "../Automation/pythonBridge.js";

const PROGRAM_FILES = process.env.ProgramFiles || "C:\\Program Files";
const PROGRAM_FILES_X86 =
  process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
const LOCAL_APP_DATA =
  process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
const SYSTEM_ROOT = process.env.SystemRoot || "C:\\Windows";

const MAX_READ_BYTES = 32 * 1024;
const MAX_FIND_RESULTS = 25;
const MAX_FIND_DEPTH = 4;

const APP_ALLOWLIST = {
  chrome: {
    displayName: "Google Chrome",
    candidates: [
      path.join(PROGRAM_FILES, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(
        PROGRAM_FILES_X86,
        "Google",
        "Chrome",
        "Application",
        "chrome.exe"
      ),
      path.join(
        LOCAL_APP_DATA,
        "Google",
        "Chrome",
        "Application",
        "chrome.exe"
      ),
    ],
    whereName: "chrome.exe",
  },
  vscode: {
    displayName: "Visual Studio Code",
    candidates: [
      path.join(PROGRAM_FILES, "Microsoft VS Code", "Code.exe"),
      path.join(LOCAL_APP_DATA, "Programs", "Microsoft VS Code", "Code.exe"),
    ],
    whereName: "code",
  },
  notepad: {
    displayName: "Notepad",
    candidates: [path.join(SYSTEM_ROOT, "System32", "notepad.exe")],
    whereName: "notepad.exe",
  },
  calculator: {
    displayName: "Calculator",
    candidates: [path.join(SYSTEM_ROOT, "System32", "calc.exe")],
    whereName: "calc.exe",
  },
  explorer: {
    displayName: "File Explorer",
    candidates: [path.join(SYSTEM_ROOT, "explorer.exe")],
    whereName: "explorer.exe",
  },
};

const APP_ALIASES = {
  chrome: "chrome",
  "google chrome": "chrome",
  vscode: "vscode",
  "vs code": "vscode",
  "visual studio code": "vscode",
  code: "vscode",
  notepad: "notepad",
  calculator: "calculator",
  calc: "calculator",
  explorer: "explorer",
  "file explorer": "explorer",
};

const resolveExecutable = (appKey) => {
  const entry = APP_ALLOWLIST[appKey];
  if (!entry) return null;

  for (const candidate of entry.candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  try {
    const output = execFileSync("where.exe", [entry.whereName], {
      encoding: "utf8",
      shell: false,
      timeout: 3000,
    });
    const lines = output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    for (const found of lines) {
      if (appKey === "vscode" && found.toLowerCase().endsWith("\\bin\\code")) {
        const guiExe = path.resolve(path.dirname(found), "..", "Code.exe");
        if (fs.existsSync(guiExe)) return guiExe;
      }
      if (found.toLowerCase().endsWith(".exe") && fs.existsSync(found)) {
        return found;
      }
    }
  } catch {
    // Executable not found on PATH
  }

  return null;
};

const launchExecutable = async (executable, args = []) => {
  const child = spawn(executable, args, {
    detached: true,
    stdio: "ignore",
    shell: false,
  });

  await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("spawn", resolve);
  });

  child.unref();
  return child.pid ?? null;
};

const safeEvaluateMath = (expression) => {
  const cleaned = expression.trim();
  if (!cleaned || cleaned.length > 120) {
    throw new Error("Expression must be between 1 and 120 characters");
  }
  if (!/^[0-9+\-*/().%\s^]+$/.test(cleaned)) {
    throw new Error("Expression contains unsupported characters");
  }

  const normalized = cleaned.replace(/\^/g, "**");
  const tokens = normalized.match(/\d+(?:\.\d+)?|\*\*|[+\-*/()%]/g);
  if (!tokens || tokens.join("") !== normalized.replace(/\s+/g, "")) {
    throw new Error("Invalid mathematical syntax");
  }

  const fn = new Function(`"use strict"; return (${normalized});`);
  const value = fn();
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error("Expression did not evaluate to a finite number");
  }
  return value;
};

const searchDirectory = (dirPath, queryLower, depth, matches) => {
  if (depth > MAX_FIND_DEPTH || matches.length >= MAX_FIND_RESULTS) return;
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (matches.length >= MAX_FIND_RESULTS) break;
    const lower = entry.name.toLowerCase();
    if (lower === "node_modules" || lower === ".git" || lower.startsWith(".env")) {
      continue;
    }
    const full = path.join(dirPath, entry.name);
    if (lower.includes(queryLower)) {
      matches.push({
        name: entry.name,
        path: full,
        type: entry.isDirectory() ? "directory" : "file",
      });
    }
    if (entry.isDirectory()) {
      searchDirectory(full, queryLower, depth + 1, matches);
    }
  }
};

const TOOLS = [
  {
    name: "open_app",
    description:
      "Launch an approved Windows desktop application on the user's computer.",
    parameters: {
      type: "object",
      properties: {
        app: {
          type: "string",
          enum: Object.keys(APP_ALLOWLIST),
          description:
            "The application to launch: chrome, vscode, notepad, calculator, or explorer.",
        },
      },
      required: ["app"],
    },
    permission: "safe",
    timeoutMs: 8000,
    maxRetries: 0,
    handler: async ({ app }) => {
      const normalized = APP_ALIASES[String(app || "").trim().toLowerCase()];
      if (!normalized) {
        throw new Error(
          `Application "${app}" is not in the approved list (${Object.keys(APP_ALLOWLIST).join(", ")})`
        );
      }

      const executable = resolveExecutable(normalized);
      if (!executable) {
        throw new Error(
          `${APP_ALLOWLIST[normalized].displayName} executable was not found on this machine`
        );
      }

      const pid = await launchExecutable(executable);

      return {
        launched: true,
        app: normalized,
        displayName: APP_ALLOWLIST[normalized].displayName,
        executable,
        pid,
      };
    },
  },
  {
    name: "close_app",
    description:
      "Close a running approved desktop application (requires confirmation).",
    parameters: {
      type: "object",
      properties: {
        app: {
          type: "string",
          enum: ["chrome", "vscode", "notepad", "calculator"],
          description: "Application to close: chrome, vscode, notepad, or calculator.",
        },
      },
      required: ["app"],
    },
    permission: "confirm",
    timeoutMs: 8000,
    maxRetries: 0,
    handler: async ({ app }, { signal }) =>
      runPythonAutomation("close_app", { app }, { timeoutMs: 7000, signal }),
  },
  {
    name: "get_running_apps",
    description:
      "List top currently running applications and memory usage on Windows.",
    parameters: {
      type: "object",
      properties: {},
      required: [],
    },
    permission: "safe",
    timeoutMs: 8000,
    maxRetries: 1,
    handler: async (_args, { signal }) =>
      runPythonAutomation("get_running_apps", {}, { timeoutMs: 7000, signal }),
  },
  {
    name: "open_url",
    description: "Open a valid http or https URL in Google Chrome.",
    parameters: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "Full URL starting with https:// or http://",
        },
      },
      required: ["url"],
    },
    permission: "safe",
    timeoutMs: 8000,
    maxRetries: 0,
    handler: async ({ url }) => {
      let parsed;
      try {
        parsed = new URL(url.trim());
      } catch {
        throw new Error("Invalid URL format");
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("Only http:// and https:// URLs are allowed");
      }
      const chromeExe = resolveExecutable("chrome");
      if (!chromeExe) {
        throw new Error("Google Chrome executable not found");
      }
      const pid = await launchExecutable(chromeExe, [parsed.toString()]);
      return { opened: true, url: parsed.toString(), pid };
    },
  },
  {
    name: "search_web",
    description:
      "Search the live web using Playwright headless browser automation and return top results.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Search query text.",
        },
        maxResults: {
          type: "number",
          description: "Maximum number of search results (1-8).",
        },
      },
      required: ["query"],
    },
    permission: "safe",
    timeoutMs: 25000,
    maxRetries: 1,
    handler: async ({ query, maxResults }, { signal }) =>
      runPythonAutomation(
        "search_web",
        { query, maxResults },
        { timeoutMs: 24000, signal }
      ),
  },
  {
    name: "create_folder",
    description: "Create a new folder inside an approved directory.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Target folder path inside approved directories.",
        },
      },
      required: ["path"],
    },
    permission: "safe",
    timeoutMs: 4000,
    maxRetries: 0,
    handler: async ({ path: targetPath }) => {
      const safePath = validateApprovedPath(targetPath);
      fs.mkdirSync(safePath, { recursive: true });
      return { created: true, path: safePath };
    },
  },
  {
    name: "create_file",
    description: "Create a new text file inside an approved directory.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Target file path inside approved directories.",
        },
        content: {
          type: "string",
          description: "Text content to write to the file.",
        },
        overwrite: {
          type: "boolean",
          description: "Whether to overwrite if file exists (default false).",
        },
      },
      required: ["path", "content"],
    },
    permission: "safe",
    timeoutMs: 4000,
    maxRetries: 0,
    handler: async ({ path: targetPath, content, overwrite = false }) => {
      const safePath = validateApprovedPath(targetPath);
      if (fs.existsSync(safePath) && !overwrite) {
        throw new Error(
          `File already exists at "${safePath}". Set overwrite=true or pick another name.`
        );
      }
      fs.mkdirSync(path.dirname(safePath), { recursive: true });
      fs.writeFileSync(safePath, content, "utf8");
      return {
        created: true,
        path: safePath,
        bytes: Buffer.byteLength(content, "utf8"),
      };
    },
  },
  {
    name: "find_file",
    description:
      "Search for files or folders by name inside approved directories.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Filename substring to search for.",
        },
        directory: {
          type: "string",
          description:
            "Optional approved directory to scope the search. Defaults to all approved directories.",
        },
      },
      required: ["query"],
    },
    permission: "safe",
    timeoutMs: 8000,
    maxRetries: 0,
    handler: async ({ query, directory }) => {
      const q = query.trim().toLowerCase();
      if (!q) throw new Error("query must not be empty");
      const roots = directory
        ? [validateApprovedPath(directory)]
        : getApprovedRoots();
      const matches = [];
      for (const root of roots) {
        if (matches.length >= MAX_FIND_RESULTS) break;
        searchDirectory(root, q, 0, matches);
      }
      return { query, count: matches.length, matches };
    },
  },
  {
    name: "read_file",
    description:
      "Read the text content of a file inside an approved directory (up to 32KB).",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "File path inside approved directories.",
        },
      },
      required: ["path"],
    },
    permission: "safe",
    timeoutMs: 4000,
    maxRetries: 0,
    handler: async ({ path: targetPath }) => {
      const safePath = validateApprovedPath(targetPath);
      if (!fs.existsSync(safePath)) {
        throw new Error(`File not found: ${safePath}`);
      }
      const stat = fs.statSync(safePath);
      if (!stat.isFile()) {
        throw new Error(`Path is not a file: ${safePath}`);
      }
      const fd = fs.openSync(safePath, "r");
      try {
        const len = Math.min(stat.size, MAX_READ_BYTES);
        const buf = Buffer.alloc(len);
        fs.readSync(fd, buf, 0, len, 0);
        return {
          path: safePath,
          sizeBytes: stat.size,
          truncated: stat.size > MAX_READ_BYTES,
          content: buf.toString("utf8"),
        };
      } finally {
        fs.closeSync(fd);
      }
    },
  },
  {
    name: "list_directory",
    description:
      "List files and subdirectories inside an approved directory (or show approved root directories).",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description:
            "Optional approved directory path. Omit to list approved root directories.",
        },
      },
      required: [],
    },
    permission: "safe",
    timeoutMs: 4000,
    maxRetries: 0,
    handler: async ({ path: targetPath } = {}) => {
      if (!targetPath) {
        return { approvedRoots: getApprovedRoots() };
      }
      const safePath = validateApprovedPath(targetPath);
      if (!fs.existsSync(safePath)) {
        throw new Error(`Directory not found: ${safePath}`);
      }
      const entries = fs
        .readdirSync(safePath, { withFileTypes: true })
        .slice(0, 100)
        .map((entry) => ({
          name: entry.name,
          type: entry.isDirectory() ? "directory" : "file",
        }));
      return { path: safePath, count: entries.length, entries };
    },
  },
  {
    name: "move_file",
    description:
      "Move a file or folder between approved directories (requires confirmation).",
    parameters: {
      type: "object",
      properties: {
        source: { type: "string", description: "Existing source path." },
        destination: { type: "string", description: "Destination path." },
      },
      required: ["source", "destination"],
    },
    permission: "confirm",
    timeoutMs: 5000,
    maxRetries: 0,
    handler: async ({ source, destination }) => {
      const safeSrc = validateApprovedPath(source);
      const safeDst = validateApprovedPath(destination);
      if (!fs.existsSync(safeSrc)) {
        throw new Error(`Source does not exist: ${safeSrc}`);
      }
      if (fs.existsSync(safeDst)) {
        throw new Error(`Destination already exists: ${safeDst}`);
      }
      fs.mkdirSync(path.dirname(safeDst), { recursive: true });
      fs.renameSync(safeSrc, safeDst);
      return { moved: true, source: safeSrc, destination: safeDst };
    },
  },
  {
    name: "rename_file",
    description:
      "Rename a file or folder within an approved directory (requires confirmation).",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Existing file or folder path." },
        newName: { type: "string", description: "New filename (no slashes)." },
      },
      required: ["path", "newName"],
    },
    permission: "confirm",
    timeoutMs: 4000,
    maxRetries: 0,
    handler: async ({ path: targetPath, newName }) => {
      const cleanName = newName.trim();
      if (!cleanName || cleanName.includes("/") || cleanName.includes("\\")) {
        throw new Error("newName must be a filename without directory separators");
      }
      const safeSrc = validateApprovedPath(targetPath);
      const safeDst = validateApprovedPath(
        path.join(path.dirname(safeSrc), cleanName)
      );
      if (!fs.existsSync(safeSrc)) {
        throw new Error(`Path does not exist: ${safeSrc}`);
      }
      if (fs.existsSync(safeDst)) {
        throw new Error(`Target already exists: ${safeDst}`);
      }
      fs.renameSync(safeSrc, safeDst);
      return { renamed: true, from: safeSrc, to: safeDst };
    },
  },
  {
    name: "delete_file",
    description:
      "Delete a file inside an approved directory (requires explicit confirmation).",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "File path to delete." },
      },
      required: ["path"],
    },
    permission: "confirm",
    timeoutMs: 4000,
    maxRetries: 0,
    handler: async ({ path: targetPath }) => {
      const safePath = validateApprovedPath(targetPath);
      if (!fs.existsSync(safePath)) {
        throw new Error(`File not found: ${safePath}`);
      }
      const stat = fs.statSync(safePath);
      if (!stat.isFile()) {
        throw new Error("delete_file only deletes individual files");
      }
      fs.unlinkSync(safePath);
      return { deleted: true, path: safePath };
    },
  },
  {
    name: "get_open_windows",
    description:
      "Get the currently active Windows window title and all visible open application windows.",
    parameters: {
      type: "object",
      properties: {},
      required: [],
    },
    permission: "safe",
    timeoutMs: 6000,
    maxRetries: 1,
    handler: async (_args, { signal }) =>
      runPythonAutomation("get_open_windows", {}, { timeoutMs: 5000, signal }),
  },
  {
    name: "inspect_screen",
    description:
      "Capture a live screenshot of the desktop along with active/open window titles so you can visually read text, errors, apps, and UI elements on screen.",
    parameters: {
      type: "object",
      properties: {
        quality: {
          type: "number",
          description: "Optional JPEG quality from 45 to 90 (default 78).",
        },
      },
      required: [],
    },
    permission: "safe",
    timeoutMs: 10000,
    maxRetries: 0,
    handler: async ({ quality } = {}, { signal }) =>
      runPythonAutomation("inspect_screen", { quality }, { timeoutMs: 9000, signal }),
  },
  {
    name: "take_screenshot",
    description: "Capture a screenshot of the current Windows desktop screen.",
    parameters: {
      type: "object",
      properties: {
        filename: {
          type: "string",
          description: "Optional PNG filename (e.g. desktop.png).",
        },
      },
      required: [],
    },
    permission: "safe",
    timeoutMs: 8000,
    maxRetries: 0,
    handler: async ({ filename } = {}, { signal }) =>
      runPythonAutomation(
        "take_screenshot",
        { filename },
        { timeoutMs: 7000, signal }
      ),
  },
  {
    name: "type_text",
    description:
      "Type text into the currently focused window using PyAutoGUI.",
    parameters: {
      type: "object",
      properties: {
        text: {
          type: "string",
          description: "Text to type (1-500 characters).",
        },
      },
      required: ["text"],
    },
    permission: "safe",
    timeoutMs: 10000,
    maxRetries: 0,
    handler: async ({ text }, { signal }) =>
      runPythonAutomation("type_text", { text }, { timeoutMs: 9000, signal }),
  },
  {
    name: "press_key",
    description:
      "Press a keyboard key or safe shortcut (e.g. 'enter', 'ctrl+c', 'ctrl+s') via PyAutoGUI.",
    parameters: {
      type: "object",
      properties: {
        keys: {
          type: "string",
          description: "Key name or '+'-separated hotkey (e.g. 'enter' or 'ctrl+l').",
        },
      },
      required: ["keys"],
    },
    permission: "safe",
    timeoutMs: 5000,
    maxRetries: 0,
    handler: async ({ keys }, { signal }) =>
      runPythonAutomation("press_key", { keys }, { timeoutMs: 4000, signal }),
  },
  {
    name: "click_mouse",
    description:
      "Click the mouse at screen coordinates (x, y) or at the current cursor position.",
    parameters: {
      type: "object",
      properties: {
        x: { type: "number", description: "X coordinate." },
        y: { type: "number", description: "Y coordinate." },
        coordinateSpace: {
          type: "string",
          enum: ["pixels", "normalized_1000"],
          description:
            "Use 'normalized_1000' for 0-1000 visual coordinates or 'pixels' for raw screen pixels.",
        },
        button: {
          type: "string",
          enum: ["left", "right", "middle"],
          description: "Mouse button (default left).",
        },
        clicks: {
          type: "number",
          description: "Number of clicks: 1 or 2.",
        },
      },
      required: [],
    },
    permission: "safe",
    timeoutMs: 5000,
    maxRetries: 0,
    handler: async ({ x, y, coordinateSpace, button, clicks } = {}, { signal }) =>
      runPythonAutomation(
        "click_mouse",
        { x, y, coordinateSpace, button, clicks },
        { timeoutMs: 4000, signal }
      ),
  },
  {
    name: "get_system_info",
    description:
      "Inspect Windows CPU usage, core counts, RAM usage, and disk space.",
    parameters: {
      type: "object",
      properties: {},
      required: [],
    },
    permission: "safe",
    timeoutMs: 5000,
    maxRetries: 1,
    handler: async (_args, { signal }) =>
      runPythonAutomation("get_system_info", {}, { timeoutMs: 4000, signal }),
  },
  {
    name: "get_battery_status",
    description: "Check laptop battery percentage and AC power status.",
    parameters: {
      type: "object",
      properties: {},
      required: [],
    },
    permission: "safe",
    timeoutMs: 5000,
    maxRetries: 1,
    handler: async (_args, { signal }) =>
      runPythonAutomation("get_battery_status", {}, { timeoutMs: 4000, signal }),
  },
  {
    name: "get_current_time",
    description:
      "Get the current local date, time, day of week, and timezone on the user's machine.",
    parameters: {
      type: "object",
      properties: {},
      required: [],
    },
    permission: "safe",
    timeoutMs: 2000,
    maxRetries: 1,
    handler: async () => {
      const now = new Date();
      return {
        iso: now.toISOString(),
        local: now.toLocaleString("en-IN", {
          dateStyle: "full",
          timeStyle: "medium",
        }),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
    },
  },
  {
    name: "calculate",
    description: "Evaluate a basic arithmetic expression accurately.",
    parameters: {
      type: "object",
      properties: {
        expression: {
          type: "string",
          description:
            "Arithmetic expression using numbers, parentheses, +, -, *, /, %, and ^.",
        },
      },
      required: ["expression"],
    },
    permission: "safe",
    timeoutMs: 2000,
    maxRetries: 0,
    handler: async ({ expression }) => {
      const result = safeEvaluateMath(expression);
      return { expression, result };
    },
  },
];

const TOOL_MAP = new Map(TOOLS.map((tool) => [tool.name, tool]));

export const getTool = (name) => TOOL_MAP.get(name) ?? null;

export const getToolDefinitions = () =>
  TOOLS.map(({ name, description, parameters }) => ({
    type: "function",
    name,
    description,
    parameters,
  }));

export const listTools = () =>
  TOOLS.map(({ name, description, parameters, permission }) => ({
    name,
    description,
    parameters,
    permission,
  }));
