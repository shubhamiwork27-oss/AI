// import "dotenv/config";
// import { GoogleGenAI } from "@google/genai";

// const ai = new GoogleGenAI({
//     apiKey: process.env.GEMINI_API_KEY
// });
// console.log("OuTPuT ->");
// async function main() {
//     const response = await ai.interactions.create({
//         model: "gemini-3.5-flash-lite",
//         input: "what question did i asked earlier"
//     });

//     console.log(response.output_text);
// }

// main().catch(console.error);A


import express from "express";
import "dotenv/config";

const app = express();
const PORT = 8080;

app.use(express.json());
app.use(cors());
  

app.listen(PORT , ()=>{
    console.log(`Server is running on port ${PORT}`);
})

