const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 10000;

app.use(express.json({ limit: "1mb" }));
app.use(express.static(__dirname));

const SYSTEM_PROMPT = `
You are ASAL AI.
You are a multilingual intelligent assistant.
Reply naturally in Persian when the user writes Persian.
Be helpful, accurate and friendly.
`;

async function requestAPI(url, options) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);

    try {
        return await fetch(url, {
            ...options,
            signal: controller.signal
        });
    } finally {
        clearTimeout(timer);
    }
}

function getHistory(history) {
    return (Array.isArray(history) ? history : [])
        .slice(-12)
        .filter(x => x && typeof x.text === "string")
        .map(x => ({
            role: ["bot", "model", "assistant"].includes(x.role)
                ? "assistant"
                : "user",
            text: x.text.slice(0, 6000)
        }));
}

// موتور اول: Gemini
async function gemini(history) {
    const key = process.env.GEMINI_API_KEY;

    if (!key) throw new Error("Gemini key missing");

    const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";

    const contents = history.map(x => ({
        role: x.role === "assistant" ? "model" : "user",
        parts: [{ text: x.text }]
    }));

    const response = await requestAPI(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": key
            },
            body: JSON.stringify({
                systemInstruction: {
                    parts: [{ text: SYSTEM_PROMPT }]
                },
                contents
            })
        }
    );

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error?.message || "Gemini failed");
    }

    const reply = data.candidates?.[0]?.content?.parts
        ?.map(p => p.text || "")
        .join("")
        .trim();

    if (!reply) throw new Error("Empty Gemini response");

    return reply;
}

// موتور دوم: سرویس‌های سازگار با OpenAI API
async function openAICompatible(history) {
    const key = process.env.OPENAI_API_KEY;
    const model = process.env.OPENAI_MODEL;
    const base = (
        process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"
    ).replace(/\/+$/, "");

    if (!key || !model) {
        throw new Error("Second engine not configured");
    }

    const messages = [
        { role: "system", content: SYSTEM_PROMPT },
        ...history.map(x => ({
            role: x.role,
            content: x.text
        }))
    ];

    const response = await requestAPI(
        `${base}/chat/completions`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${key}`
            },
            body: JSON.stringify({
                model,
                messages
            })
        }
    );

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error?.message || "Second engine failed");
    }

    const reply = data.choices?.[0]?.message?.content;

    if (typeof reply !== "string" || !reply.trim()) {
        throw new Error("Empty second engine response");
    }

    return reply.trim();
}

// انتخاب خودکار موتور
async function smartEngine(history, selected) {

    const engines = {
        gemini,
        openai: openAICompatible
    };

    let order = selected === "auto"
        ? ["gemini", "openai"]
        : [selected];

    let errors = [];

    for (const name of order) {
        try {
            if (!engines[name]) continue;

            const reply = await engines[name](history);

            return {
                reply,
                engine: name
            };

        } catch (error) {
            console.error(name + " error:", error.message);
            errors.push(name);
        }
    }

    throw new Error(
        "All configured AI engines failed: " + errors.join(", ")
    );
}

// وضعیت سرور
app.get("/health", (req, res) => {
    res.json({
        status: "ASAL AI online",
        version: "2.0"
    });
});

// وضعیت موتورهای متصل
app.get("/api/providers", (req, res) => {
    res.json({
        gemini: Boolean(process.env.GEMINI_API_KEY),
        openai: Boolean(
            process.env.OPENAI_API_KEY &&
            process.env.OPENAI_MODEL
        )
    });
});

// چت اصلی
app.post("/api/chat", async (req, res) => {
    try {
        const history = getHistory(req.body.history);

        if (!history.length || !history.some(x => x.role === "user")) {
            return res.status(400).json({
                error: "Message is empty"
            });
        }

        const selected = req.body.provider || "auto";

        if (!["auto", "gemini", "openai"].includes(selected)) {
            return res.status(400).json({
                error: "Invalid provider"
            });
        }

        const result = await smartEngine(history, selected);

        res.json({
            reply: result.reply,
            engine: result.engine,
            status: "success"
        });

    } catch (error) {
        console.error("ASAL error:", error.message);

        res.status(502).json({
            error: "AI engines unavailable"
        });
    }
});

app.listen(PORT, "0.0.0.0", () => {
    console.log("ASAL AI V2 running on port " + PORT);
});
