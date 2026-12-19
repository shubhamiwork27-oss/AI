import { getTool } from "./toolRegistry.js";
import { authorizeToolExecution } from "./permissions.js";
import { writeExecutionLog } from "./logger.js";

const DEFAULT_TIMEOUT_MS = 10000;

const runWithTimeout = (promise, timeoutMs) => {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Tool execution timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timer);
  });
};

export const executeToolCall = async (call, options = {}) => {
  const startedAt = Date.now();
  const tool = getTool(call.name);
  const auth = authorizeToolExecution(tool, call.arguments, options);

  if (!auth.allowed) {
    const outcome = {
      callId: call.id,
      name: call.name,
      arguments: call.arguments || {},
      status: auth.needsConfirmation ? "needs_confirmation" : "denied",
      attempts: 0,
      durationMs: Date.now() - startedAt,
      result: null,
      error: auth.reason,
    };
    writeExecutionLog({
      callId: outcome.callId,
      tool: outcome.name,
      arguments: outcome.arguments,
      status: outcome.status,
      durationMs: outcome.durationMs,
      error: outcome.error,
    });
    return outcome;
  }

  const maxAttempts = 1 + Math.max(0, tool.maxRetries ?? 0);
  const timeoutMs = tool.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (options.signal?.aborted) {
      return {
        callId: call.id,
        name: call.name,
        arguments: auth.args,
        status: "cancelled",
        attempts: attempt - 1,
        durationMs: Date.now() - startedAt,
        result: null,
        error: "Task was cancelled",
      };
    }

    try {
      const rawResult = await runWithTimeout(
        Promise.resolve(tool.handler(auth.args, options)),
        timeoutMs
      );
      let modelImage = null;
      let storedResult = rawResult;

      if (
        rawResult &&
        typeof rawResult === "object" &&
        typeof rawResult.base64 === "string" &&
        typeof rawResult.mimeType === "string"
      ) {
        const { base64, mimeType, ...rest } = rawResult;
        modelImage = { data: base64, mimeType };
        storedResult = { ...rest, mimeType, imageAttached: true };
      }

      const outcome = {
        callId: call.id,
        name: call.name,
        arguments: auth.args,
        status: "success",
        attempts: attempt,
        durationMs: Date.now() - startedAt,
        result: storedResult,
        modelImage,
        error: null,
      };
      writeExecutionLog({
        callId: outcome.callId,
        tool: outcome.name,
        arguments: outcome.arguments,
        status: outcome.status,
        attempts: outcome.attempts,
        durationMs: outcome.durationMs,
      });
      return outcome;
    } catch (err) {
      lastError = err;
    }
  }

  const outcome = {
    callId: call.id,
    name: call.name,
    arguments: auth.args,
    status: "failed",
    attempts: maxAttempts,
    durationMs: Date.now() - startedAt,
    result: null,
    error: lastError?.message || "Tool execution failed",
  };
  writeExecutionLog({
    callId: outcome.callId,
    tool: outcome.name,
    arguments: outcome.arguments,
    status: outcome.status,
    attempts: outcome.attempts,
    durationMs: outcome.durationMs,
    error: outcome.error,
  });
  return outcome;
};
