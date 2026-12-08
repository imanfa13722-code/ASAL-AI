
const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 10000;

app.use(express.json({ limit: "1mb" }));
app.use(express.static(__dirname));

app.get("/health", (req, res) => {
  res.json({ status: "ASAL AI online" });
});

app.post("/api/chat", async (req, res) => {
  try {
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return res.status(503).json({
        error: "AI key is not configured"
      });
    }

    const history = Array.isArray(req.body.history)
      ? req.body.history.slice(-12)
      : [];

    const contents = history
      .filter(x => x && typeof x.text === "string")
      .map(x => ({
        role: x.role === "bot" ? "model" : "user",
        parts: [{ text: x.text.slice(0, 6000) }]
      }));

    if (!contents.length) {
      return res.status(400).json({
        error: "Message is empty"
      });
    }

    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{
              text: "You are ASAL AI, a helpful multilingual assistant. Reply naturally in Persian when the user writes Persian. Be accurate, friendly and clear."
            }]
          },
          contents
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("AI provider error:", data.error?.message);
      return res.status(502).json({
        error: "AI provider request failed"
      });
    }

    const reply = data.candidates?.[0]?.content?.parts
      ?.map(part => part.text || "")
      .join("")
      .trim();

    if (!reply) {
      return res.status(502).json({
        error: "No response from AI"
      });
    }

    res.json({ reply });

  } catch (error) {
    console.error("Server error:", error.message);
    res.status(500).json({
      error: "Internal server error"
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("ASAL AI server running on port " + PORT);
});
      
