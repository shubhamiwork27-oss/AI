import "dotenv/config";

const getGeminiAPIResponse = async (message) => {
  const response = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [{ text: message }],
          },
        ],
      }),
    }
  );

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

  const answer = data.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || "")
    .join("");

  return answer;
};

export default getGeminiAPIResponse;