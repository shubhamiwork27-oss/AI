import crypto from "crypto";

const MAX_TASK_HISTORY = 50;
const tasks = new Map();
const controllers = new Map();

const trimHistory = () => {
  while (tasks.size > MAX_TASK_HISTORY) {
    const oldestKey = tasks.keys().next().value;
    if (!oldestKey) break;
    tasks.delete(oldestKey);
    controllers.delete(oldestKey);
  }
};

export const createTask = ({ command, threadId = null, maxIterations = 6 }) => {
  const id = crypto.randomUUID();
  const controller = new AbortController();
  const task = {
    id,
    threadId,
    command,
    status: "planned",
    iterations: 0,
    maxIterations,
    steps: [],
    reply: "",
    error: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  tasks.set(id, task);
  controllers.set(id, controller);
  trimHistory();

  return { task, signal: controller.signal };
};

export const setTaskRunning = (taskId) => {
  const task = tasks.get(taskId);
  if (!task) return null;
  task.status = "running";
  task.updatedAt = new Date().toISOString();
  return task;
};

export const incrementIteration = (taskId) => {
  const task = tasks.get(taskId);
  if (!task) return 0;
  task.iterations += 1;
  task.updatedAt = new Date().toISOString();
  return task.iterations;
};

export const addPlannedStep = (taskId, { callId, name, arguments: args }) => {
  const task = tasks.get(taskId);
  if (!task) return null;
  const step = {
    id: callId,
    name,
    arguments: args || {},
    status: "running",
    attempts: 0,
    durationMs: 0,
    result: null,
    error: null,
    timestamp: new Date().toISOString(),
  };
  task.steps.push(step);
  task.updatedAt = new Date().toISOString();
  return step;
};

export const finishStep = (taskId, callId, outcome) => {
  const task = tasks.get(taskId);
  if (!task) return null;
  const step = task.steps.find((s) => s.id === callId);
  if (!step) return null;
  step.status = outcome.status;
  step.attempts = outcome.attempts;
  step.durationMs = outcome.durationMs;
  step.result = outcome.result;
  step.error = outcome.error;
  step.timestamp = new Date().toISOString();
  task.updatedAt = new Date().toISOString();
  return step;
};

export const completeTask = (taskId, reply) => {
  const task = tasks.get(taskId);
  if (!task) return null;
  task.status = "completed";
  task.reply = reply;
  task.updatedAt = new Date().toISOString();
  controllers.delete(taskId);
  return task;
};

export const failTask = (taskId, errorMessage) => {
  const task = tasks.get(taskId);
  if (!task) return null;
  task.status = controllers.get(taskId)?.signal.aborted
    ? "cancelled"
    : "failed";
  task.error = errorMessage;
  task.updatedAt = new Date().toISOString();
  controllers.delete(taskId);
  return task;
};

export const cancelTask = (taskId) => {
  const task = tasks.get(taskId);
  if (!task) return null;
  const ac = controllers.get(taskId);
  if (ac) {
    ac.abort();
    controllers.delete(taskId);
  }
  if (task.status === "planned" || task.status === "running") {
    task.status = "cancelled";
    task.error = "Task cancelled by user";
    task.updatedAt = new Date().toISOString();
  }
  return task;
};

export const getTask = (taskId) => tasks.get(taskId) ?? null;

export const listTasks = () => Array.from(tasks.values()).reverse();
