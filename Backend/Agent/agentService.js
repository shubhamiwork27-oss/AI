import Thread from "../Model/Threads.js";
import { createGeminiInteraction } from "../Utils/OpenAI.js";
import { getToolDefinitions } from "./toolRegistry.js";
import { executeToolCall } from "./executor.js";
import {
  addPlannedStep,
  completeTask,
  createTask,
  failTask,
  finishStep,
  incrementIteration,
  setTaskRunning,
} from "./taskManager.js";

const MAX_ITERATIONS = 8;

const JARVIS_SYSTEM_INSTRUCTION = [
  "You are JARVIS, a capable, concise personal AI desktop assistant running on Windows.",
  "You understand English, Hindi, and Hinglish naturally, and reply in a natural, conversational, spoken-friendly way.",
  "When the user asks you to perform a computer action or check live machine state, invoke the appropriate registered tool(s) rather than guessing or explaining manual steps.",
  "When asked what is on the screen, to inspect an open window/error (such as VS Code), or to interact with visible UI elements, call inspect_screen first.",
  "When clicking a visible UI element located from a screenshot, pass coordinateSpace='normalized_1000' with x,y in 0..1000 (or exact screen pixels), and ALWAYS call inspect_screen again afterwards to verify the visual result before reporting success.",
  "When multiple independent actions are requested in one command (for example opening two applications), call the tools for all requested actions.",
  "Never claim an action succeeded unless the tool output explicitly confirms success. If a tool fails, is denied, or needs confirmation, report the exact failure or requirement honestly.",
].join(" ");

const formatToolResultForModel = (outcome) => {
  const parts = [
    {
      type: "text",
      text: JSON.stringify({
        status: outcome.status,
        result: outcome.result,
        error: outcome.error,
      }),
    },
  ];

  if (outcome.modelImage?.data && outcome.modelImage?.mimeType) {
    parts.push({
      type: "image",
      data: outcome.modelImage.data,
      mime_type: outcome.modelImage.mimeType,
    });
  }

  return {
    type: "function_result",
    call_id: outcome.callId,
    name: outcome.name,
    result: parts,
  };
};

const buildUserTurnInput = (command, images = []) => {
  const validImages = Array.isArray(images)
    ? images.filter(
        (img) =>
          img &&
          typeof img.data === "string" &&
          img.data.length > 0 &&
          typeof img.mimeType === "string" &&
          img.mimeType.startsWith("image/")
      )
    : [];

  if (!validImages.length) {
    return command;
  }

  return [
    ...validImages.map((img) => ({
      type: "image",
      data: img.data,
      mime_type: img.mimeType,
    })),
    { type: "text", text: command },
  ];
};

export const runAgentCommand = async ({
  command,
  threadId = null,
  model,
  confirmed = false,
  images = [],
}) => {
  const { task, signal } = createTask({
    command,
    threadId,
    maxIterations: MAX_ITERATIONS,
  });
  setTaskRunning(task.id);

  try {
    let thread = null;
    if (threadId) {
      thread = await Thread.findOne({ threadId });
      if (!thread) {
        thread = new Thread({
          threadId,
          title: command.slice(0, 60),
          messages: [{ role: "user", content: command }],
        });
      } else {
        thread.messages.push({ role: "user", content: command });
      }
    }

    const tools = getToolDefinitions();
    let interactionId = thread?.lastInteractionId || null;

    const initialInput =
      Array.isArray(images) && images.length > 0
        ? buildUserTurnInput(command, images)
        : interactionId || !thread
          ? command
          : thread.messages;

    let response = await createGeminiInteraction(initialInput, {
      model,
      previousInteractionId: interactionId,
      tools,
      systemInstruction: JARVIS_SYSTEM_INSTRUCTION,
      signal,
    });

    if (response.interactionId) {
      interactionId = response.interactionId;
    }

    while (
      (response.status === "requires_action" ||
        response.functionCalls.length > 0) &&
      task.iterations < MAX_ITERATIONS
    ) {
      if (signal.aborted) {
        throw new Error("Agent task cancelled");
      }

      incrementIteration(task.id);

      const functionResults = [];
      for (const call of response.functionCalls) {
        addPlannedStep(task.id, {
          callId: call.id,
          name: call.name,
          arguments: call.arguments,
        });

        const outcome = await executeToolCall(call, { confirmed, signal });
        finishStep(task.id, call.id, outcome);

        console.log(
          `[Agent:${task.id}] tool=${outcome.name} status=${outcome.status} duration=${outcome.durationMs}ms`
        );

        functionResults.push(formatToolResultForModel(outcome));
      }

      response = await createGeminiInteraction(functionResults, {
        model,
        previousInteractionId: interactionId,
        tools,
        systemInstruction: JARVIS_SYSTEM_INSTRUCTION,
        signal,
      });

      if (response.interactionId) {
        interactionId = response.interactionId;
      }
    }

    if (
      !response.reply &&
      (response.status === "requires_action" ||
        response.functionCalls.length > 0)
    ) {
      throw new Error(
        `Agent reached maximum iteration limit (${MAX_ITERATIONS}) before finishing`
      );
    }

    const finalReply =
      response.reply || "Completed the requested tool actions.";

    if (thread) {
      thread.messages.push({
        role: "assistant",
        content: finalReply,
        ...(task.steps.length ? { steps: task.steps } : {}),
      });
      if (interactionId) {
        thread.lastInteractionId = interactionId;
      }
      thread.updatedAt = new Date();
      await thread.save();
    }

    const needsConfirmation = task.steps.some(
      (s) => s.status === "needs_confirmation"
    );

    completeTask(task.id, finalReply);

    return {
      taskId: task.id,
      threadId: thread?.threadId ?? threadId,
      title: thread?.title ?? command.slice(0, 60),
      status: task.status,
      reply: finalReply,
      steps: task.steps,
      iterations: task.iterations,
      needsConfirmation,
    };
  } catch (err) {
    failTask(task.id, err.message);
    throw Object.assign(err, { taskId: task.id, steps: task.steps });
  }
};
