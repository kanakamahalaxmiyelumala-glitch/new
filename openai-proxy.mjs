import "dotenv/config"; // load local .env into process.env for local dev
import express from "express";
import cors from "cors";

const app = express();

app.use(cors({ origin: true }));
app.use(express.json());

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
if (!OPENAI_API_KEY) {
  // Warn at startup; requests will fail without a key.
  // This is intentionally not thrown so local dev can still run other parts of the app.
  // Do NOT commit the API key to source control.
  // Set OPENAI_API_KEY in your environment or in a local, gitignored `.env`.
  // Example: OPENAI_API_KEY=sk-...
  // Use a process manager or host this on a server in production.
  // eslint-disable-next-line no-console
  console.warn("OPENAI_API_KEY is not set. OpenAI proxy requests will fail.");
}

app.post("/api/openai", async (req, res) => {
  try {
    const openaiRes = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(req.body),
    });

    const data = await openaiRes.json();
    res.status(openaiRes.status).json(data);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("OpenAI proxy error:", err);
    res.status(500).json({ error: "openai_proxy_error" });
  }
});

const port = process.env.OPENAI_PORT || 8787;
app.listen(port, () => {
  // eslint-disable-next-line no-console
  console.log(`OpenAI proxy listening on http://localhost:${port}/api/openai`);
});
