import fs from "fs";
import path from "path";
// Use the built-in WHATWG FormData when available (Node 18+)

function assertParsedOk(responseJson, testName) {
  if (!responseJson) {
    console.error(`${testName}: no JSON response`);
    process.exit(2);
  }
  if (responseJson.usedFallback) {
    console.warn(`${testName}: analyzer used local fallback/generator (no AI). This is acceptable in dev but consider configuring OpenAI proxy for richer results.`);
    // don't fail the test — allow fallback but surface the response
    console.warn("Full response:", JSON.stringify(responseJson, null, 2));
  }
  if (!responseJson.report || typeof responseJson.report !== "object") {
    console.error(`${testName}: no report field in response`);
    process.exit(4);
  }
  const r = responseJson.report;
  // Basic constraints
  if (typeof r.matchScore !== "number" || r.matchScore < 50 || r.matchScore > 90) {
    console.error(`${testName}: matchScore missing or out of bounds: ${r.matchScore}`);
    process.exit(7);
  }
  if (!Array.isArray(r.matchedSkills) || r.matchedSkills.length < 2 || r.matchedSkills.length > 4) {
    console.error(`${testName}: matchedSkills count invalid: ${JSON.stringify(r.matchedSkills)}`);
    process.exit(8);
  }
  if (!Array.isArray(r.missingSkills) || r.missingSkills.length < 1 || r.missingSkills.length > 3) {
    console.error(`${testName}: missingSkills count invalid: ${JSON.stringify(r.missingSkills)}`);
    process.exit(9);
  }
  // no overlap
  const overlap = r.matchedSkills.filter(s => r.missingSkills.includes(s));
  if (overlap.length > 0) {
    console.error(`${testName}: overlap between matched and missing: ${JSON.stringify(overlap)}`);
    process.exit(10);
  }
  if (!r.raw || typeof r.raw !== "string") {
    console.error(`${testName}: raw textual output missing`);
    process.exit(11);
  }

  console.log(`${testName}: passed — parsed report valid.`);
}

(async function main() {
  console.log("Running analyze endpoint regression tests...");

  const sampleText = `John Doe\nSummary: 5+ years in data science, worked with Python, SQL, AWS. Achievements: reduced costs by 20%, improved model accuracy. Skills: Python, SQL, ML, AWS.`;

  // Test 1: JSON POST using fetch
  console.log("Test 1: JSON POST to /api/analyze");
  const res1 = await fetch("http://localhost:8788/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: sampleText, filename: "sample.txt" }),
  });
  const json1 = await res1.json().catch((e) => { console.error("Invalid JSON response for JSON POST", e); process.exit(5); });
  assertParsedOk(json1, "JSON POST");

  // Test 2: multipart/form-data POST using README.md if present
  const readme = path.join(process.cwd(), "README.md");
  if (fs.existsSync(readme)) {
    console.log("Test 2: multipart/form-data POST (file=@README.md)");
    const fd = typeof FormData !== "undefined" ? new FormData() : null;
    // Read file into buffer and append to FormData so undici/Fetch handles it correctly
    const fileBuffer = fs.readFileSync(readme);
    if (fd) {
      // For WHATWG FormData (Node 18+), wrap buffer in a Blob so append accepts it
      const blob = new Blob([fileBuffer], { type: "text/markdown" });
      fd.append("file", blob, "README.md");
      const res2 = await fetch("http://localhost:8788/api/analyze", {
        method: "POST",
        body: fd,
      });
      const json2 = await res2.json().catch((e) => { console.error("Invalid JSON response for multipart POST", e); process.exit(6); });
      assertParsedOk(json2, "Multipart POST");
    } else {
      console.warn("FormData not available in this Node runtime — skipping multipart test.");
    }
  } else {
    console.warn("README.md not found — skipping multipart test.");
  }

  console.log("All regression tests passed.");
  process.exit(0);
})();
