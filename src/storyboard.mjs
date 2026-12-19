import path from "node:path";

export const ALLOWED_ASPECT_RATIOS = new Set(["16:9", "9:16", "1:1"]);
export const ALLOWED_MODES = new Set(["dry-run", "live"]);
export const ALLOWED_LIVE_CLIP_DURATIONS = new Set([5, 8]);
export const MAX_RELEASE_NOTES_CHARS = 8000;

export const SIGNUP_URL =
  "https://www.wondercraft.ai/auth/signup?utm_source=github_marketplace&utm_medium=action&utm_campaign=exp_github_action_release_video_dec2026&ref=exp_github_action_release_video_dec2026";
export const MCP_URL =
  "https://www.wondercraft.ai/mcp?utm_source=github_marketplace&utm_medium=action&utm_campaign=exp_github_action_release_video_dec2026&ref=exp_github_action_release_video_dec2026";

export function sanitizeOutputDir(workspaceDir, relativeDir) {
  const raw = String(relativeDir || "wondercraft-release-bundle").trim();
  if (!raw || /[\r\n]/.test(raw) || path.isAbsolute(raw)) {
    throw new Error(
      "output_dir must be a safe relative path inside the workspace.",
    );
  }
  const base = path.resolve(workspaceDir);
  const resolved = path.resolve(base, raw);
  if (resolved === base || !resolved.startsWith(base + path.sep)) {
    throw new Error("output_dir escapes workspace directory.");
  }
  return resolved;
}

export function extractHighlights(markdown, maxItems = 3) {
  const clipped = String(markdown || "").slice(0, MAX_RELEASE_NOTES_CHARS);
  if (/^(?:diff --git |@@ |--- |\+\+\+ )/m.test(clipped)) {
    throw new Error("Use reviewed public release highlights, not a diff.");
  }
  const lines = clipped.split(/\r?\n/);
  const bullets = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^[-+]{3}|^@@/.test(line)) continue;
    const bulletMatch = line.match(/^[-*+]\s+(.+)$/);
    if (bulletMatch) {
      const cleaned = cleanMarkdownInline(bulletMatch[1]);
      if (cleaned.length >= 12) bullets.push(cleaned);
    }
    if (bullets.length >= maxItems) break;
  }

  if (bullets.length === 0) {
    for (const rawLine of lines) {
      const cleaned = cleanMarkdownInline(rawLine.replace(/^#+\s*/, ""));
      if (cleaned.length >= 18) {
        bullets.push(cleaned);
      }
      if (bullets.length >= maxItems) break;
    }
  }

  if (bullets.length === 0) {
    throw new Error(
      "Supply a public release highlight of at least 12 characters as a Markdown bullet.",
    );
  }

  return bullets.slice(0, maxItems);
}

function cleanMarkdownInline(text) {
  return String(text)
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*~`<>|\[\]\\]/g, "")
    .replace(/[\u2014\u2013]/g, ":")
    .replace(/\s+-\s+/g, ": ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
}

export function buildStoryboard({
  productName,
  releaseTag,
  releaseNotes,
  aspectRatio = "16:9",
  durationSeconds = 30,
}) {
  if (!ALLOWED_ASPECT_RATIOS.has(aspectRatio)) {
    throw new Error(
      `Unsupported aspect_ratio "${aspectRatio}". Use 16:9, 9:16, or 1:1.`,
    );
  }

  const totalSec = Math.min(
    30,
    Math.max(15, Number.parseInt(String(durationSeconds), 10) || 30),
  );
  const product =
    cleanMarkdownInline(productName || "Your Product") || "Your Product";
  const version =
    cleanMarkdownInline(releaseTag || "latest release") || "latest release";
  const highlights = extractHighlights(releaseNotes, 3);

  const hookEnd = Math.round(totalSec * 0.2);
  const proofEnd = Math.round(totalSec * 0.8);

  const framing =
    aspectRatio === "9:16"
      ? "vertical 9:16 mobile-first kinetic product typography and crisp UI motion"
      : aspectRatio === "1:1"
        ? "square 1:1 centered product framing with crisp motion graphics"
        : "widescreen 16:9 clean studio UI showcase with smooth camera glide";

  const sentences = highlights.map((h) => (/[.!?]$/.test(h) ? h : `${h}.`));
  const hookText = `${product} ${version} is live.`;
  const proofBody = sentences.join(" ");
  const ctaText = `See the full changelog and try ${version}.`;

  const scenes = [
    {
      index: 1,
      role: "Hook",
      start_seconds: 0,
      end_seconds: hookEnd,
      voiceover: hookText,
      visual_prompt: `Open on the result: ${sentences[0]} ${product} ${version}, ${framing}. Hold the final frame for a title overlay. No generated labels or logos.`,
    },
    {
      index: 2,
      role: "Feature Proof",
      start_seconds: hookEnd,
      end_seconds: proofEnd,
      voiceover: proofBody,
      visual_prompt: `Record the real interface in ${aspectRatio}. Show one action per cut: ${proofBody} Keep the cursor still between actions.`,
    },
    {
      index: 3,
      role: "Call to Action",
      start_seconds: proofEnd,
      end_seconds: totalSec,
      voiceover: ctaText,
      visual_prompt: `Freeze on the result. Add the ${product} ${version} title and a link to the release notes in the edit.`,
    },
  ];

  const fullVoiceover = scenes.map((s) => s.voiceover).join(" ");
  const wordCount = fullVoiceover.split(/\s+/).filter(Boolean).length;

  return {
    schema_version: "1.0.0",
    product_name: product,
    release_tag: version,
    aspect_ratio: aspectRatio,
    duration_seconds: totalSec,
    estimated_word_count: wordCount,
    highlights,
    music_prompt: `Upbeat modern SaaS product launch music bed, clean muted electric guitar and warm subtle synth pulse, instrumental only, ${totalSec} seconds.`,
    scenes,
    first_60s_mcp_prompt: `Plan separate assets for a ${totalSec}-second ${aspectRatio} launch edit for ${product} ${version}: ${proofBody} Quote the costs for an opening clip, narration and instrumental music. Wait for approval before generation.`,
    links: {
      signup: SIGNUP_URL,
      mcp: MCP_URL,
    },
  };
}

export function renderMarkdownSummary(storyboard, liveResult = null) {
  const rows = storyboard.scenes
    .map(
      (s) =>
        `| ${s.index} | ${s.role} | ${s.start_seconds}s to ${s.end_seconds}s | ${s.voiceover.replace(/\|/g, "/")} |`,
    )
    .join("\n");

  const liveSection = liveResult
    ? [
        "",
        "### Live Wondercraft Render",
        `- Model ID: \`${liveResult.model_id}\``,
        `- Video Job ID: \`${liveResult.job_id}\``,
        `- Status: \`${liveResult.status}\``,
        liveResult.video_url
          ? "Opening clip ready. Use the private video_url step output."
          : "Check the existing job before submitting another render.",
      ].join("\n")
    : [
        "",
        "### Optional opening clip",
        "This preview used no API key or network connection. Live mode requests one 5s or 8s clip on a trusted release. It does not record narration, add music or edit the film.",
        `A paid API key, explicit model and credit limit are required. [Studio sign-up](${SIGNUP_URL}) includes 150 free Studio credits, not free API access. [Explore MCP](${MCP_URL}).`,
      ].join("\n");

  return [
    `## Wondercraft Launch Storyboard: ${storyboard.product_name} (${storyboard.release_tag})`,
    "",
    `- Aspect Ratio: \`${storyboard.aspect_ratio}\``,
    `- Duration: \`${storyboard.duration_seconds}s\` (${storyboard.estimated_word_count} spoken words)`,
    "",
    "| Scene | Beat | Timing | Voiceover |",
    "| --- | --- | --- | --- |",
    rows,
    "",
    ...storyboard.scenes.map((s) => `- **${s.role}:** ${s.visual_prompt}`),
    ...(storyboard.scenes.some(
      (s) =>
        s.voiceover.split(/\s+/).length >
        2.6 * (s.end_seconds-s.start_seconds),
    )
      ? [
          "Shorten the script before recording. At least one beat exceeds 156 words per minute.",
        ]
      : []),
    "",
    "### Optional planning prompt for Wondercraft MCP",
    "```text",
    storyboard.first_60s_mcp_prompt,
    "```",
    liveSection,
    "",
  ].join("\n");
}
