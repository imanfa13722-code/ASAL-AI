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

async function readResponse(response) {
    const text = await response.text();

    let data;

    try {
        data = JSON.parse(text);
    } catch {
        throw new Error(
            `Invalid server response: ${text.slice(0, 300)}`
        );
    }

    if (!response.ok) {
        throw new Error(
            `HTTP ${response.status}: ${
                data.error?.message || "API request failed"
            }`
        );
    }

    return data;
}

// GEMINI ENGINE
async function gemini(history) {
    const key = process.env.GEMINI_API_KEY;

    if (!key) {
        throw new Error("GEMINI_API_KEY is missing");
    }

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

    const data = await readResponse(response);

    const reply = data.candidates?.[0]?.content?.parts
        ?.map(p => p.text || "")
        .join("")
        .trim();

    if (!reply) {
        throw new Error(
            data.promptFeedback?.blockReason ||
            "Gemini returned an empty response"
        );
    }

    return reply;
}

// OPENAI ENGINE
async function openAICompatible(history) {
    const key = process.env.OPENAI_API_KEY;
    const model = process.env.OPENAI_MODEL;

    if (!key || !model) {
        throw new Error("OpenAI is not configured");
    }

    const base = (
        process.env.OPENAI_BASE_URL ||
        "https://api.openai.com/v1"
    ).replace(/\/+$/, "");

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

    const data = await readResponse(response);

    const reply = data.choices?.[0]?.message?.content;

    if (!reply || typeof reply !== "string") {
        throw new Error("OpenAI returned an empty response");
    }

    return reply.trim();
}

// SMART ENGINE
async function smartEngine(history, selected) {

    const engines = {
        gemini,
        openai: openAICompatible
    };

    let order = selected === "auto"
        ? ["gemini", "openai"]
        : [selected];

    const errors = [];

    for (const name of order) {

        if (name === "openai") {
            if (!process.env.OPENAI_API_KEY ||
                !process.env.OPENAI_MODEL) {
                console.log("OpenAI skipped: not configured");
                continue;
            }
        }

        try {
            console.log("Trying engine:", name);

            const reply = await engines[name](history);

            console.log("Engine success:", name);

            return {
                reply,
                engine: name
            };

        } catch (error) {

            console.error(
                name + " error:",
                error.message
            );

            errors.push({
                engine: name,
                error: error.message
            });
        }
    }

    const details = errors
        .map(x => x.engine + ": " + x.error)
        .join(" | ");

    throw new Error(
        details || "No AI engine is configured"
    );
}

// HEALTH
app.get("/health", (req, res) => {
    res.json({
        status: "ASAL AI online",
        version: "3.0"
    });
});

// PROVIDERS
app.get("/api/providers", (req, res) => {
    res.json({
        gemini: Boolean(process.env.GEMINI_API_KEY),
        openai: Boolean(
            process.env.OPENAI_API_KEY &&
            process.env.OPENAI_MODEL
        )
    });
});

// CHAT
app.post("/api/chat", async (req, res) => {

    try {

        const history = getHistory(req.body.history);

        if (!history.length ||
            !history.some(x => x.role === "user")) {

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
            error: "AI engines unavailable",
            details: error.message
        });
    }
});

app.listen(PORT, "0.0.0.0", () => {
    console.log("ASAL AI V3 running on port " + PORT);
});
