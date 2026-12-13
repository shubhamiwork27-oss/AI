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

// main().catch(console.error);

import express from "express";
import "dotenv/config";
import cors from "cors";

const app = express();
const PORT = 8080;

app.use(express.json());
app.use(cors());

app.post("/test", async (req, res) => {

    try {

        const response = await fetch(
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json",
                    "x-goog-api-key": process.env.GEMINI_API_KEY
                },

                body: JSON.stringify({
                    contents: [{
                        role: "user",
                        parts: [{
                            text: req.body.message
                        }]
                    }]
                })
            }
        );

        const rawData = await response.text();

        let data;

        try {
            data = JSON.parse(rawData);
        } catch {
            return res.status(502).json({
                error: "Gemini returned a non-JSON response",
                details: rawData.slice(0, 500)
            });
        }

        if (!response.ok) {
            return res.status(response.status).json(data);
        }

        const answer = data.candidates?.[0]?.content?.parts
            ?.map(part => part.text || "")
            .join("");

        console.log(answer);

        res.json({
            reply: answer
        });

    } catch (err) {

        console.error(err);

        res.status(500).json({
            error: "Something went wrong",
            details: err.message
        });
    }
});

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});