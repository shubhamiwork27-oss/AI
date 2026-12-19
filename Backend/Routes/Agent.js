import express from "express";
import { runAgentCommand } from "../Agent/agentService.js";
import { listTools } from "../Agent/toolRegistry.js";
import { cancelTask, getTask, listTasks } from "../Agent/taskManager.js";

const router = express.Router();

router.get("/tools", (req, res) => {
  res.json({ tools: listTools() });
});

router.get("/tasks", (req, res) => {
  res.json({ tasks: listTasks() });
});

router.get("/task/:taskId", (req, res) => {
  const task = getTask(req.params.taskId);
  if (!task) {
    return res.status(404).json({ error: "Task not found" });
  }
  return res.json(task);
});

router.post("/stop/:taskId", (req, res) => {
  const task = cancelTask(req.params.taskId);
  if (!task) {
    return res.status(404).json({ error: "Task not found" });
  }
  return res.json({ status: task.status, task });
});

router.post("/command", async (req, res) => {
  const rawCommand = req.body?.command ?? req.body?.message;
  const rawThreadId = req.body?.threadId;
  const model = req.body?.model;
  const confirmed = Boolean(req.body?.confirmed);
  const images = Array.isArray(req.body?.images) ? req.body.images.slice(0, 3) : [];

  const command = typeof rawCommand === "string" ? rawCommand.trim() : "";
  const threadId =
    typeof rawThreadId === "string" && rawThreadId.trim()
      ? rawThreadId.trim()
      : null;

  if (!command) {
    return res.status(400).json({ error: "command is required" });
  }

  try {
    const result = await runAgentCommand({
      command,
      threadId,
      model,
      confirmed,
      images,
    });
    return res.json(result);
  } catch (err) {
    console.error("Agent command error:", err);
    return res.status(500).json({
      error: "Agent failed to complete command",
      details: err.message,
      taskId: err.taskId ?? null,
      steps: err.steps ?? [],
    });
  }
});

export default router;
