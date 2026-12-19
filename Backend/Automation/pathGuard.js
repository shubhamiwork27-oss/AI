import fs from "fs";
import os from "os";
import path from "path";

const DEFAULT_APPROVED_ROOTS = [
  path.join(os.homedir(), "Desktop"),
  path.join(os.homedir(), "OneDrive", "Desktop"),
  path.join(os.homedir(), "Documents"),
  path.join(os.homedir(), "OneDrive", "Documents"),
  path.join(os.homedir(), "Downloads"),
  path.join(os.homedir(), "Pictures"),
  path.resolve("d:\\Code"),
];

const BLOCKED_SEGMENTS = new Set([
  ".git",
  "node_modules",
  ".env",
  ".env.local",
  ".env.production",
]);

export const getApprovedRoots = () => {
  const raw = process.env.JARVIS_ALLOWED_DIRS;
  const roots = raw
    ? raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((p) => path.resolve(p))
    : DEFAULT_APPROVED_ROOTS;

  return roots.filter((root) => fs.existsSync(root));
};

const resolveWithExistingAncestor = (targetPath) => {
  const resolved = path.resolve(targetPath);
  let current = resolved;
  const tail = [];

  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) {
      return resolved;
    }
    tail.unshift(path.basename(current));
    current = parent;
  }

  const realBase = fs.realpathSync(current);
  return path.join(realBase, ...tail);
};

const isInsideRoot = (candidatePath, rootPath) => {
  const realRoot = fs.existsSync(rootPath)
    ? fs.realpathSync(rootPath)
    : path.resolve(rootPath);
  const rel = path.relative(realRoot, candidatePath);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

export const validateApprovedPath = (rawPath) => {
  if (typeof rawPath !== "string" || !rawPath.trim()) {
    throw new Error("A valid file or directory path is required");
  }

  let expanded = rawPath.trim();
  if (expanded === "~" || expanded.startsWith("~/") || expanded.startsWith("~\\")) {
    expanded = path.join(os.homedir(), expanded.slice(2));
  }

  const canonical = resolveWithExistingAncestor(expanded);
  const segments = canonical.split(path.sep).map((s) => s.toLowerCase());

  for (const blocked of BLOCKED_SEGMENTS) {
    if (segments.includes(blocked)) {
      throw new Error(`Access to protected path segment "${blocked}" is denied`);
    }
  }

  const roots = getApprovedRoots();
  const allowed = roots.some((root) => isInsideRoot(canonical, root));
  if (!allowed) {
    throw new Error(
      `Path "${rawPath}" is outside approved directories (${roots.join("; ")})`
    );
  }

  return canonical;
};
