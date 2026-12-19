import express from "express";
import "dotenv/config";
import cors from "cors";
import getGeminiAPIResponse from "./Utils/OpenAI.js";
import mongoose from "mongoose";
import chatRoutes from "./Routes/Chat.js";
import agentRoutes from "./Routes/Agent.js";

const app = express();
const PORT = process.env.PORT || 8080;

app.use(express.json({ limit: "6mb" }));
app.use(cors());

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    dbConnected: mongoose.connection.readyState === 1,
  });
});

app.use("/api", chatRoutes);
app.use("/api/agent", agentRoutes);

app.post("/test", async (req, res) => {
  try {
    const { message } = req.body;
    const answer = await getGeminiAPIResponse(message);
    res.json({ reply: answer });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      error: "Something went wrong",
      details: err.message,
    });
  }
});

const connectDB = async () => {
  if (!process.env.Mongo_connect) {
    console.error("Failed to connect with DB: Mongo_connect env var is missing");
    return false;
  }
  try {
    await mongoose.connect(process.env.Mongo_connect);
    console.log("connected with database ->");
    return true;
  } catch (err) {
    console.error("Failed to connect with DB:", err.message);
    return false;
  }
};

const startServer = async () => {
  await connectDB();
  app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
  });
};

startServer();