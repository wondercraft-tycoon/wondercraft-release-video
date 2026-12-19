import fs from "node:fs";
import { pathToFileURL } from "node:url";
import path from "node:path";
import {
  ALLOWED_LIVE_CLIP_DURATIONS,
  ALLOWED_MODES,
  buildStoryboard,
  renderMarkdownSummary,
  sanitizeOutputDir,
} from "./storyboard.mjs";
import { renderHeroClip } from "./wondercraft.mjs";

function getInput(name, fallback = "") {
  const key = `INPUT_${name.replace(/ /g, "_").toUpperCase()}`;
  return (process.env[key] ?? fallback).trim();
}

function writeOutput(name, value) {
  const outFile = process.env.GITHUB_OUTPUT;
  if (!outFile) return;
  const safe = String(value ?? "").replace(/\r?\n/g, " ");
  fs.appendFileSync(outFile, `${name}=${safe}\n`, "utf8");
}

function loadReleaseContext(workspaceDir) {
  let notes = getInput("release_notes", "");
  let tag = getInput("release_tag", "");
  let product = getInput("product_name", "");

  const eventPath = process.env.GITHUB_EVENT_PATH;
  if ((!notes || !tag) && eventPath && fs.existsSync(eventPath)) {
    try {
      const event = JSON.parse(fs.readFileSync(eventPath, "utf8"));
      if (!notes && event.release && event.release.body)
        notes = String(event.release.body);
      // Never ingest a PR body or diff automatically. Pass reviewed highlights instead.
      if (!tag && event.release && event.release.tag_name)
        tag = String(event.release.tag_name);
      if (!product && event.repository && event.repository.name)
        product = String(event.repository.name);
    } catch {
      // Ignore malformed event payloads and fall back safely.
    }
  }

  if (!product && process.env.GITHUB_REPOSITORY) {
    product = process.env.GITHUB_REPOSITORY.split("/").pop() || "";
  }

  if (!notes && getInput("mode", "dry-run").toLowerCase() !== "live") {
    const readmePath = path.join(workspaceDir, "README.md");
    if (
      fs.existsSync(readmePath) &&
      fs.lstatSync(readmePath).isFile() &&
      fs.statSync(readmePath).size <= 1024 * 1024
    ) {
      notes = fs.readFileSync(readmePath, "utf8").slice(0, 4000);
    }
  }

  return { product, tag, notes };
}

export async function run() {
  const workspaceDir = process.env.GITHUB_WORKSPACE || process.cwd();
  const mode = getInput("mode", "dry-run").toLowerCase();
  if (!ALLOWED_MODES.has(mode)) {
    throw new Error(`Invalid mode "${mode}". Allowed values: dry-run, live.`);
  }

  const aspectRatio = getInput("aspect_ratio", "16:9");
  const durationSeconds = getInput("duration_seconds", "30");
  const liveClipDuration =
    Number.parseInt(getInput("live_clip_duration", "5"), 10) || 5;
  if (!ALLOWED_LIVE_CLIP_DURATIONS.has(liveClipDuration)) {
    throw new Error("live_clip_duration must be 5 or 8.");
  }

  const outputDir = sanitizeOutputDir(
    workspaceDir,
    getInput("output_dir", "wondercraft-release-bundle"),
  );
  // Reject existing destinations and symlinked parents before any billable call.
  // Parent directories must already exist.
  const realWorkspace = fs.realpathSync(workspaceDir);
  const realParent = fs.realpathSync(path.dirname(outputDir));
  if (
    realParent !== realWorkspace &&
    !realParent.startsWith(realWorkspace + path.sep)
  ) {
    throw new Error("Unsafe output parent.");
  }
  fs.mkdirSync(outputDir);
  const ctx = loadReleaseContext(workspaceDir);

  const storyboard = buildStoryboard({
    productName: ctx.product,
    releaseTag: ctx.tag,
    releaseNotes: ctx.notes,
    aspectRatio,
    durationSeconds,
  });

  let liveResult = null;
  if (mode === "live") {
    if (
      process.env.GITHUB_EVENT_NAME !== "release" ||
      !process.env.GITHUB_EVENT_PATH ||
      JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"))
        .action !== "published"
    ) {
      throw new Error("Live mode requires a published release.");
    }
    liveResult = await renderHeroClip({
      maxCredits: Number(getInput("max_credits", "0")),
      apiKey: process.env.WONDERCRAFT_API_KEY || "",
      storyboard,
      liveClipDuration,
      preferredModelId:
        getInput("video_model_id") ||
        process.env.WONDERCRAFT_VIDEO_MODEL_ID ||
        "",
    });
  }

  const storyboardPath = path.join(outputDir, "storyboard.json");
  const voiceoverPath = path.join(outputDir, "voiceover.txt");
  const summaryPath = path.join(outputDir, "launch-summary.md");

  fs.writeFileSync(
    storyboardPath,
    `${JSON.stringify({ storyboard, live_render: liveResult && { ...liveResult, video_url: undefined } }, null, 2)}\n`,
    "utf8",
  );
  fs.writeFileSync(
    voiceoverPath,
    `${storyboard.scenes.map((s) => `[${s.start_seconds}s-${s.end_seconds}s] ${s.voiceover}`).join("\n")}\n`,
    "utf8",
  );

  const summaryMd = renderMarkdownSummary(storyboard, liveResult);
  fs.writeFileSync(summaryPath, summaryMd, "utf8");

  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `${summaryMd}\n`,
      "utf8",
    );
  }

  writeOutput("storyboard_path", storyboardPath);
  writeOutput("voiceover_path", voiceoverPath);
  writeOutput("summary_path", summaryPath);
  writeOutput("video_job_id", liveResult ? liveResult.job_id : "");
  if (liveResult?.video_url && process.env.GITHUB_ACTIONS === "true") {
    console.log(`::add-mask::${liveResult.video_url.replace(/%/g, "%25")}`);
  }
  writeOutput("video_url", liveResult ? liveResult.video_url : "");

  console.log(
    `Wondercraft Release Video (${mode}) wrote storyboard to ${storyboardPath}`,
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  run().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}
