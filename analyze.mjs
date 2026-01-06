import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";
import { createClient } from "@supabase/supabase-js";

const app = express();
app.use(cors({ origin: true }));
app.use(express.json({ limit: "2mb" }));

// Accept multipart/form-data uploads (for curl -F tests)
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

const OPENAI_PROXY = process.env.OPENAI_PROXY_URL || "http://localhost:8787/api/openai";
const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE = process.env.SUPABASE_SERVICE_ROLE;

let supabase = null;
if (SUPABASE_URL && SUPABASE_SERVICE_ROLE) {
  supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE);
} else {
  // eslint-disable-next-line no-console
  console.warn("Supabase service role not configured. Analyses will not be saved to DB.");
}

async function callOpenAI(messages, opts = {}) {
  try {
    const body = { model: opts.model || "gpt-4o-mini", messages, temperature: opts.temperature ?? 0.8, max_tokens: opts.max_tokens ?? 300 };
    const res = await fetch(OPENAI_PROXY, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`OpenAI proxy responded with ${res.status}`);
    }
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content ?? data?.choices?.[0]?.text ?? null;
    const usage = data?.usage ?? null;
    // Log raw response and usage for debugging
    // eslint-disable-next-line no-console
    console.log("OpenAI raw response:", content);
    // eslint-disable-next-line no-console
    console.log("OpenAI usage:", usage);
    return { content, usage, raw: data };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn("OpenAI proxy call failed; will generate fallback:", err?.message || err);
    return null;
  }
}

function generateReportFromText(text) {
  const lower = (text || "").toLowerCase();
  const length = text ? text.length : 0;

  // Basic heuristics
  const skillPool = ["python", "sql", "aws", "gcp", "machine learning", "ml", "javascript", "react", "node", "docker", "kubernetes", "sql", "excel", "tableau", "powerbi"];
  const foundSkills = Array.from(new Set(skillPool.filter((s) => lower.includes(s))));

  const achievementsMatches = (lower.match(/increas|reduc|improv|\b%\b|\b\d+%|\bsaved\b|\bsuccess\b/g) || []).length;
  const yearsMatch = lower.match(/(\d+)\s*(years|yrs|year)/);
  const years = yearsMatch ? parseInt(yearsMatch[1], 10) : 0;

  // Scores
  let overall = 50;
  overall += Math.min(20, Math.floor(foundSkills.length * 6));
  overall += Math.min(15, Math.floor(achievementsMatches * 4));
  overall += Math.min(10, Math.floor(years / 2));
  overall += length > 2000 ? 5 : length > 1000 ? 2 : 0;
  overall = Math.max(30, Math.min(95, overall));

  const scoreCategories = [
    { name: "ATS Compatibility", score: Math.min(100, 40 + foundSkills.length * 6 + (length > 1000 ? 10 : 0)) },
    { name: "Impact & Achievements", score: Math.min(100, 30 + achievementsMatches * 12 + (years > 3 ? 10 : 0)) },
    { name: "Skills Coverage", score: Math.min(100, 30 + foundSkills.length * 12) },
    { name: "Experience Relevance", score: Math.min(100, 40 + (years >= 1 ? Math.min(20, years * 3) : 0)) },
  ];

  const desiredSkills = ["python", "machine learning", "sql", "aws", "docker", "kubernetes"];
  const skillGaps = desiredSkills.map((s) => {
    const present = foundSkills.some((fs) => fs.includes(s) || s.includes(fs));
    return {
      skill: s,
      current: present ? 70 + Math.floor(Math.random() * 20) : 20 + Math.floor(Math.random() * 20),
      required: 80,
      priority: present ? "medium" : "high",
    };
  });

  const recommendations = [];
  if (achievementsMatches === 0) {
    recommendations.push({ type: "improvement", title: "Add Quantifiable Achievements", description: "Include numbers and metrics (e.g., 'increased revenue by 20%')." });
  }
  if (foundSkills.length < 3) {
    recommendations.push({ type: "improvement", title: "Broaden Skill Coverage", description: `Consider adding relevant skills such as ${desiredSkills.filter(s=>!foundSkills.includes(s)).slice(0,3).join(", ")}.` });
  }
  if (years < 1) {
    recommendations.push({ type: "warning", title: "Add More Experience Details", description: "Expand on project descriptions and responsibilities to show impact." });
  }

  return {
    overallScore: overall,
    scoreCategories,
    skillGaps,
    recommendations,
    generatedBy: "local_heuristics",
  };
}

app.post("/api/analyze", upload.single("file"), async (req, res) => {
  try {
    // Support file uploads (multipart/form-data) as well as JSON body
    let text = "";
    let filename = "unknown";

    if (req.file) {
      filename = req.file.originalname || "uploaded-file";
      // If it's a PDF, note that we didn't parse it here (frontend uses pdf extraction)
      const buf = req.file.buffer;
      const isPdf = req.file.mimetype === "application/pdf" || buf.slice(0, 4).toString() === "%PDF";
      if (isPdf) {
        text = `Attached PDF file (${filename}) - content not parsed by multipart demo. Please send text or use the frontend PDF extractor.`;
      } else {
        try {
          text = buf.toString("utf8");
        } catch (e) {
          text = `Attached file (${filename}) - could not decode as text.`;
        }
      }
    } else {
      text = (req.body && req.body.text) || "";
      filename = (req.body && req.body.filename) || filename;
    }

    if (!text || text.length === 0) {
      return res.status(400).json({ error: "no_text_provided" });
    }

    // Build a focused prompt: only filename and optional text, and strict output format
    const basePool = ["Python","Java","SQL","Machine Learning","Data Structures","React","Node.js","AWS","Docker","Git","Communication"];

    const systemPrompt = `You are a practical, recruiter-oriented resume screening assistant. Respond ONLY in the exact textual format below and nothing else. Avoid generic phrases like \"AI analysis\". Be concise and actionable, and vary your results between similar inputs. Enforce these constraints programmatically on your side: Match Score between 50% and 90%; include 2–4 Matched Skills; include 1–3 Missing Skills; do NOT overlap matched and missing skills; use skills primarily from this pool: ${basePool.join(", ")}. Use recruiter tone, practical wording.`;

    const userPrompt = `Filename: ${filename}\n${text ? `Text:\n${text.slice(0,20000)}` : ""}\n\nPlease produce the output in exactly the format below (including headings and symbols):\n\nMatch Score: XX%\n\nMatched Skills:\n✔ Skill 1\n✔ Skill 2\n\nMissing Skills:\n✘ Skill 1\n✘ Skill 2\n\nFeedback:\n\nStrengths:\n- ...\n\nWeaknesses:\n- ...\n\nSuggestions:\n- ...\n- ...\n`;

    const messages = [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ];

    const aiResult = await callOpenAI(messages, { model: "gpt-4o-mini", temperature: 0.8, max_tokens: 300 });

    // parser for the exact textual format
    function parseScreeningText(s) {
      if (!s || typeof s !== "string") return null;
      const out = { raw: s };
      const scoreMatch = s.match(/Match\s*Score:\s*(\d+)%/i);
      out.matchScore = scoreMatch ? parseInt(scoreMatch[1], 10) : null;

      const matched = [];
      const missing = [];
      const lines = s.split(/\r?\n/).map((l) => l.trim());
      let section = null;
      for (const line of lines) {
        if (/^Matched Skills:/i.test(line)) { section = "matched"; continue; }
        if (/^Missing Skills:/i.test(line)) { section = "missing"; continue; }
        if (/^Strengths:/i.test(line)) { section = "strengths"; continue; }
        if (/^Weaknesses:/i.test(line)) { section = "weaknesses"; continue; }
        if (/^Suggestions:/i.test(line)) { section = "suggestions"; continue; }
        if (section === "matched" && /^✔\s*(.+)/.test(line)) {
          matched.push(line.replace(/^✔\s*/, "").trim());
        }
        if (section === "missing" && /^✘\s*(.+)/.test(line)) {
          missing.push(line.replace(/^✘\s*/, "").trim());
        }
      }
      out.matched = matched;
      out.missing = missing;
      // extract bullet sections
      const strengthsMatch = s.split(/Strengths:/i)[1]?.split(/Weaknesses:/i)[0];
      const weaknessesMatch = s.split(/Weaknesses:/i)[1]?.split(/Suggestions:/i)[0];
      const suggestionsMatch = s.split(/Suggestions:/i)[1];
      out.strengths = strengthsMatch ? strengthsMatch.split(/\n/).map(l => l.trim()).filter(l => l.startsWith('-')).map(l => l.replace(/^-\s*/,'')) : [];
      out.weaknesses = weaknessesMatch ? weaknessesMatch.split(/\n/).map(l => l.trim()).filter(l => l.startsWith('-')).map(l => l.replace(/^-\s*/,'')) : [];
      out.suggestions = suggestionsMatch ? suggestionsMatch.split(/\n/).map(l => l.trim()).filter(l => l.startsWith('-')).map(l => l.replace(/^-\s*/,'')) : [];
      return out;
    }

    function ensureConstraints(parsed) {
      // Work with basePool and ensure matched/missing are subsets and counts
      const pool = basePool.slice();
      const normalize = (s) => s.trim();

      let matched = (parsed?.matched || []).map(normalize).filter(Boolean);
      let missing = (parsed?.missing || []).map(normalize).filter(Boolean);

      // Map to pool items if possible (case-insensitive matching)
      const mapToPool = (arr) => {
        return arr.map((item) => {
          const found = pool.find(p => p.toLowerCase() === item.toLowerCase() || p.toLowerCase().includes(item.toLowerCase()) || item.toLowerCase().includes(p.toLowerCase()));
          return found || item;
        }).filter(Boolean);
      };

      matched = Array.from(new Set(mapToPool(matched)));
      missing = Array.from(new Set(mapToPool(missing)));

      // Remove overlaps
      missing = missing.filter(m => !matched.includes(m));

      // Ensure counts
      while (matched.length < 2) {
        const pick = pool[Math.floor(Math.random()*pool.length)];
        if (!matched.includes(pick) && !missing.includes(pick)) matched.push(pick);
      }
      if (matched.length > 4) matched = matched.slice(0,4);

      while (missing.length < 1) {
        const pick = pool[Math.floor(Math.random()*pool.length)];
        if (!matched.includes(pick) && !missing.includes(pick)) missing.push(pick);
      }
      if (missing.length > 3) missing = missing.slice(0,3);

      // Compute a plausible score (50-90)
      const scoreBase = 50 + (matched.length * 8) - (missing.length * 5) + (Math.floor(Math.random()*11)-5);
      const score = Math.max(50, Math.min(90, Math.round(scoreBase)));

      // Strengths and weaknesses: use parsed bullets if present, otherwise generate
      const strengths = parsed?.strengths && parsed.strengths.length >= 1 ? parsed.strengths.slice(0,4) : matched.map(s => `Experience with ${s}`).slice(0,4);
      const weaknesses = parsed?.weaknesses && parsed.weaknesses.length >= 1 ? parsed.weaknesses.slice(0,4) : missing.map(s => `Limited exposure to ${s}`).slice(0,4);

      // Suggestions: include one specific per missing skill + one general
      const suggestions = [];
      missing.slice(0,3).forEach(s => suggestions.push(`Consider training on ${s} (courses, practice projects, and certifications).`));
      suggestions.push("Broaden impact narrative: add 1–2 quantified achievements per role to improve visibility.");

      // Build final raw text in exact required format
      const lines = [];
      lines.push(`Match Score: ${score}%`, "", "Matched Skills:");
      matched.forEach(s => lines.push(`✔ ${s}`));
      lines.push("", "Missing Skills:");
      missing.forEach(s => lines.push(`✘ ${s}`));
      lines.push("", "Feedback:", "", "Strengths:");
      strengths.forEach(s => lines.push(`- ${s}`));
      lines.push("", "Weaknesses:");
      weaknesses.forEach(s => lines.push(`- ${s}`));
      lines.push("", "Suggestions:");
      suggestions.forEach(s => lines.push(`- ${s}`));

      return {
        matchScore: score,
        matchedSkills: matched,
        missingSkills: missing,
        strengths,
        weaknesses,
        suggestions,
        raw: lines.join("\n"),
      };
    }

    let finalReport = null;
    let usedFallback = false;

    if (aiResult && aiResult.content) {
      // Try to parse the textual response
      const parsed = parseScreeningText(aiResult.content);
      try {
        finalReport = ensureConstraints(parsed || {});
        usedFallback = false;
      } catch (e) {
        // on parse or enforcement failure, fallback
        finalReport = ensureConstraints({});
        usedFallback = true;
      }
    } else {
      // Fallback: generate random but constrained output
      finalReport = ensureConstraints({});
      usedFallback = true;
    }

    // Store into analyses table if supabase is configured
    if (supabase) {
      try {
        await supabase.from("analyses").insert({ filename, raw_text: text.slice(0, 100000), report: finalReport, used_fallback: usedFallback });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn("Failed to save analysis:", err);
      }
    }

    return res.json({ report: finalReport, usedFallback });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: "analysis_failed" });
  }
});

const port = process.env.ANALYZE_PORT || 8788;
app.listen(port, () => {
  // eslint-disable-next-line no-console
  console.log(`Analysis server listening on http://localhost:${port}/api/analyze`);
});
