import "dotenv/config";

const INTERACTIONS_URL =
  "https://generativelanguage.googleapis.com/v1beta/interactions";
const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const ALLOWED_MODELS = new Set([
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
  "gemini-3.8-flash",
]);

const extractReplyText = (data) => {
  if (Array.isArray(data?.steps)) {
    const modelSteps = data.steps.filter((step) => step?.type === "model_output");
    const targetSteps = modelSteps.length ? modelSteps : data.steps;
    const text = targetSteps
      .flatMap((step) => (Array.isArray(step?.content) ? step.content : []))
      .filter((part) => part?.type === "text" || typeof part?.text === "string")
      .map((part) => part.text || "")
      .join("");
    if (text) return text;
  }

  if (Array.isArray(data?.outputs)) {
    const text = data.outputs
      .filter((part) => part?.type === "text" || typeof part?.text === "string")
      .map((part) => part?.text || "")
      .join("");
    if (text) return text;
  }

  return "";
};

const extractFunctionCalls = (data) => {
  const sources = [];
  if (Array.isArray(data?.steps)) sources.push(...data.steps);
  if (Array.isArray(data?.outputs)) sources.push(...data.outputs);

  const calls = [];
  const seen = new Set();

  for (const item of sources) {
    if (item?.type !== "function_call" || !item?.name) continue;
    const key = item.id || `${item.name}:${calls.length}`;
    if (seen.has(key)) continue;
    seen.add(key);
    calls.push({
      id: item.id || key,
      name: item.name,
      arguments:
        item.arguments && typeof item.arguments === "object"
          ? item.arguments
          : {},
    });
  }

  return calls;
};

const formatInput = (input, previousInteractionId) => {
  if (!Array.isArray(input)) {
    return input;
  }
  if (
    input.length > 0 &&
    input.every(
      (item) =>
        item &&
        typeof item === "object" &&
        typeof item.type === "string"
    )
  ) {
    return input;
  }
  if (previousInteractionId) {
    const lastMessage = input[input.length - 1];
    return lastMessage?.content ?? "";
  }
  return input.map((msg) => ({
    type: msg.role === "assistant" ? "model_output" : "user_input",
    content: [{ type: "text", text: msg.content }],
  }));
};

export const createGeminiInteraction = async (
  input,
  {
    model = DEFAULT_MODEL,
    previousInteractionId = null,
    tools = null,
    systemInstruction = null,
    signal = null,
  } = {}
) => {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is missing in Backend/.env");
  }

  const selectedModel = ALLOWED_MODELS.has(model) ? model : DEFAULT_MODEL;
  const payload = {
    model: selectedModel,
    input: formatInput(input, previousInteractionId),
  };

  if (previousInteractionId) {
    payload.previous_interaction_id = previousInteractionId;
  }
  if (systemInstruction) {
    payload.system_instruction = systemInstruction;
  }
  if (Array.isArray(tools) && tools.length > 0) {
    payload.tools = tools;
  }

  const response = await fetch(INTERACTIONS_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": process.env.GEMINI_API_KEY,
    },
    body: JSON.stringify(payload),
    signal,
  });

  const rawData = await response.text();
  let data;

  try {
    data = JSON.parse(rawData);
  } catch {
    throw new Error(`Gemini returned a non-JSON response: ${rawData.slice(0, 500)}`);
  }

  if (!response.ok) {
    throw new Error(data?.error?.message || "Gemini API request failed");
  }

  const reply = extractReplyText(data);
  const functionCalls = extractFunctionCalls(data);

  if (!reply && functionCalls.length === 0) {
    throw new Error("Gemini returned an empty response");
  }

  return {
    reply,
    interactionId: data?.id ?? null,
    status: data?.status ?? "completed",
    functionCalls,
  };
};

const getGeminiAPIResponse = async (input, model = DEFAULT_MODEL) => {
  const { reply } = await createGeminiInteraction(input, { model });
  return reply;
};

export default getGeminiAPIResponse;