const ALLOWED_PERMISSIONS = new Set(["safe", "confirm"]);

export const validateToolArgs = (tool, rawArgs) => {
  if (rawArgs !== undefined && rawArgs !== null && typeof rawArgs !== "object") {
    return { valid: false, error: "Tool arguments must be an object" };
  }

  const args = rawArgs && !Array.isArray(rawArgs) ? rawArgs : {};
  const schema = tool.parameters || {};
  const properties = schema.properties || {};
  const required = Array.isArray(schema.required) ? schema.required : [];

  for (const field of required) {
    const value = args[field];
    if (
      value === undefined ||
      value === null ||
      (typeof value === "string" && value.trim() === "")
    ) {
      return { valid: false, error: `Missing required argument: ${field}` };
    }
  }

  for (const [key, value] of Object.entries(args)) {
    if (!(key in properties)) {
      return { valid: false, error: `Unexpected argument: ${key}` };
    }
    const spec = properties[key];
    if (spec.type === "string" && typeof value !== "string") {
      return { valid: false, error: `Argument "${key}" must be a string` };
    }
    if (
      spec.type === "number" &&
      (typeof value !== "number" || !Number.isFinite(value))
    ) {
      return { valid: false, error: `Argument "${key}" must be a number` };
    }
    if (spec.type === "boolean" && typeof value !== "boolean") {
      return { valid: false, error: `Argument "${key}" must be a boolean` };
    }
    if (Array.isArray(spec.enum) && !spec.enum.includes(value)) {
      return {
        valid: false,
        error: `Argument "${key}" must be one of: ${spec.enum.join(", ")}`,
      };
    }
  }

  return { valid: true, args };
};

export const authorizeToolExecution = (tool, rawArgs, options = {}) => {
  if (!tool) {
    return {
      allowed: false,
      needsConfirmation: false,
      reason: "Tool is not registered on the allowlist",
    };
  }

  if (!ALLOWED_PERMISSIONS.has(tool.permission)) {
    return {
      allowed: false,
      needsConfirmation: false,
      reason: `Tool "${tool.name}" is blocked by policy`,
    };
  }

  const validation = validateToolArgs(tool, rawArgs);
  if (!validation.valid) {
    return {
      allowed: false,
      needsConfirmation: false,
      reason: validation.error,
    };
  }

  if (tool.permission === "confirm" && !options.confirmed) {
    return {
      allowed: false,
      needsConfirmation: true,
      reason: `Tool "${tool.name}" requires explicit user confirmation`,
    };
  }

  return {
    allowed: true,
    needsConfirmation: false,
    args: validation.args,
  };
};
