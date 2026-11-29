
import express from "express";
import cors from "cors";
import "dotenv/config";

const app = express();
const PORT = 3000;

app.use(cors({
  origin: "http://localhost:5173"
}));

app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "SONIC AI V3 Backend is running!"
  });
});

app.post("/api/chat", async (req, res) => {
  try {
    const { messages } = req.body;

    if (!process.env.OPENROUTER_API_KEY) {
      return res.status(500).json({
        error: "OpenRouter API key is not configured."
      });
    }

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({
        error: "Please provide chat messages."
      });
    }

    const response = await fetch(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${process.env.OPENROUTER_API_KEY}`,
          "Content-Type": "application/json",
          "X-Title": "SONIC AI V3"
        },
        body: JSON.stringify({
          model: process.env.OPENROUTER_MODEL || "openrouter/auto",
          messages: [
            {
              role: "system",
              content: "You are SONIC AI V3, a helpful, intelligent and friendly AI assistant."
            },
            ...messages
          ],
          temperature: 0.7
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("OpenRouter error:", data);
      return res.status(response.status).json({
        error: data.error?.message || "AI request failed."
      });
    }

    res.json({
      success: true,
      reply: data.choices?.[0]?.message?.content || "No response received."
    });

  } catch (error) {
    console.error("Server error:", error);
    res.status(500).json({
      error: "Internal server error."
    });
  }
});

app.post("/api/image", async (req, res) => {
  try {
    const { prompt } = req.body;

    if (!process.env.OPENROUTER_API_KEY) {
      return res.status(500).json({
        error: "OpenRouter API key missing."
      });
    }

    if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
      return res.status(400).json({
        error: "Please enter an image description."
      });
    }

    if (prompt.length > 3000) {
      return res.status(400).json({
        error: "Prompt must be under 3000 characters."
      });
    }

    const response = await fetch(
      "https://openrouter.ai/api/v1/images",
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${process.env.OPENROUTER_API_KEY}`,
          "Content-Type": "application/json",
          "X-Title": "SONIC AI V3"
        },
        body: JSON.stringify({
          model: process.env.OPENROUTER_IMAGE_MODEL,
          prompt: prompt.trim()
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("Image API error:", data);
      return res.status(response.status).json({
        error: data.error?.message || "Image generation failed."
      });
    }

    const generated = data.data?.[0];

    if (!generated?.b64_json && !generated?.url) {
      return res.status(502).json({
        error: "No generated image was returned."
      });
    }

    res.json({
      success: true,
      image: generated.b64_json
        ? `data:${generated.media_type || "image/png"};base64,${generated.b64_json}`
        : generated.url,
      cost: data.usage?.cost ?? null
    });

  } catch (error) {
    console.error("Image generation error:", error);
    res.status(500).json({
      error: "Image generation server error."
    });
  }
});

app.listen(PORT, () => {
  console.log(`SONIC AI V3 Backend: http://localhost:${PORT}`);
});
