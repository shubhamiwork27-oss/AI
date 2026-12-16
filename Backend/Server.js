
import express from "express";
import "dotenv/config";
import cors from "cors";
import getGeminiAPIResponse from "./Utils/OpenAI.js"
import mongoose from "mongoose"
import chatRoutes from "./Routes/Chat.js"
const app = express();
const PORT = 8080;

app.use(express.json());
app.use(cors());

app.use("/api" , chatRoutes);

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

const connectDB = async() => {
    try {
        await mongoose.connect(process.env.Mongo_connect);
        console.log("connected with database ->");
    } catch (err) {
    console.log("Failed to connect with DB:", err.message);
    }
}

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
  connectDB();
});