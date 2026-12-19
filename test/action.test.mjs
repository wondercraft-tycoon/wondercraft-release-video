import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  buildStoryboard,
  renderMarkdownSummary,
  sanitizeOutputDir,
} from "../src/storyboard.mjs";
import {
  renderHeroClip,
  validateJobId,
  validateModelId,
  WONDERCRAFT_API_BASE,
} from "../src/wondercraft.mjs";

test("buildStoryboard produces 3 commercial scenes with exact attribution tags and zero em dashes", () => {
  const sb = buildStoryboard({
    productName: "LaunchKit",
    releaseTag: "v2.4.0",
    releaseNotes:
      "- Faster build caching\n- Native TypeScript checks\n- Instant rollbacks",
    aspectRatio: "16:9",
    durationSeconds: 30,
  });

  assert.equal(sb.product_name, "LaunchKit");
  assert.equal(sb.release_tag, "v2.4.0");
  assert.equal(sb.scenes.length, 3);
  const md = renderMarkdownSummary(sb);
  assert.ok(
    md.includes("utm_campaign=exp_github_action_release_video_dec2026"),
  );
  assert.ok(md.includes("ref=exp_github_action_release_video_dec2026"));
  assert.ok(
    !md.includes("\u2014"),
    "Markdown summary must not include em dashes",
  );
  assert.ok(md.includes("LaunchKit v2.4.0"));
});

test("sanitizeOutputDir blocks path traversal outside workspace", () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "wc-action-ws-"));
  const safe = sanitizeOutputDir(workspace, "artifacts/launch");
  assert.equal(safe, path.join(workspace, "artifacts", "launch"));
  assert.throws(
    () => sanitizeOutputDir(workspace, "../../etc/passwd"),
    /escapes workspace/,
  );
  fs.rmSync(workspace, { recursive: true, force: true });
});

test("action.yml uses node24 and validators enforce strict formats", () => {
  const actionPath = path.resolve(
    path.dirname(new URL(import.meta.url).pathname),
    "..",
    "action.yml",
  );
  const actionYml = fs.readFileSync(actionPath, "utf8");
  assert.ok(actionYml.includes('using: "node24"'));
  assert.equal(WONDERCRAFT_API_BASE, "https://api.wondercraft.ai/v1");
  assert.equal(validateJobId("job_abc-1234"), "job_abc-1234");
  assert.throws(() => validateJobId("../bad/path"));
  assert.equal(validateModelId("veo-3.1"), "veo-3.1");
  assert.throws(() => validateModelId("bad model; rm -rf"));
});

test("renderHeroClip requires explicit video_model_id (no blind list[0]) and logs credit cost", async () => {
  const sb = buildStoryboard({
    productName: "LaunchKit",
    releaseTag: "v2.4.0",
    releaseNotes: "- Faster builds",
  });
  const calls = [];
  const logs = [];
  const mockFetch = async (url, opts) => {
    calls.push({ url, method: opts.method });
    if (url.endsWith("/verify"))
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    if (url.endsWith("/video/models")) {
      return new Response(
        JSON.stringify({
          models: [
            { id: "expensive-pro", credits: 120 },
            {
              id: "fast-clip-v1",
              default_resolution: "720p",
              resolutions: [{ resolution: "720p", credits_per_second: 5 }],
              modes: ["text"],
              aspect_ratios: ["16:9"],
              durations: [5],
            },
          ],
        }),
        { status: 200 },
      );
    }
    if (url.endsWith("/video"))
      return new Response(
        JSON.stringify({ job_id: "job_9876", status: "queued" }),
        { status: 200 },
      );
    if (url.endsWith("/video/job_9876")) {
      return new Response(
        JSON.stringify({
          status: "succeeded",
          url: "https://cdn.wondercraft.ai/v.mp4",
        }),
        { status: 200 },
      );
    }
    return new Response("not found", { status: 404 });
  };

  const dummyApiKey = "x".repeat(16);

  await assert.rejects(
    () =>
      renderHeroClip({
        apiKey: dummyApiKey,
        storyboard: sb,
        preferredModelId: "",
        fetchImpl: mockFetch,
      }),
    /explicit video_model_id/,
  );

  for (const opts of [
    { maxCredits: 24 },
    { maxCredits: 50, liveClipDuration: 8 },
    { maxCredits: 0 },
  ]) {
    await assert.rejects(
      renderHeroClip({
        apiKey: dummyApiKey,
        storyboard: sb,
        preferredModelId: "fast-clip-v1",
        fetchImpl: mockFetch,
        ...opts,
      }),
      /exceeds|support/,
    );
  }
  assert.equal(calls.filter((c) => c.method === "POST").length, 0);
  const result = await renderHeroClip({
    maxCredits: 25,
    apiKey: dummyApiKey,
    storyboard: sb,
    liveClipDuration: 5,
    preferredModelId: "fast-clip-v1",
    fetchImpl: mockFetch,
    sleepImpl: async () => {},
    logImpl: (msg) => logs.push(msg),
  });

  assert.equal(calls.filter((c) => c.method === "POST").length, 1);
  assert.ok(!renderMarkdownSummary(sb, result).includes(result.video_url));
  assert.equal(result.model_id, "fast-clip-v1");
  assert.equal(result.credit_cost, 25);
  assert.equal(result.job_id, "job_9876");
  assert.equal(result.status, "succeeded");
  assert.ok(
    logs.some(
      (l) =>
        l.includes("model_id=fast-clip-v1") && l.includes("credit_cost=25"),
    ),
  );
  assert.ok(
    calls.every((c) => c.url.startsWith("https://api.wondercraft.ai/v1/")),
  );
});

test("offline release writes a plan, never promises a mixed soundtrack", () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), "wc release "));
  try {
    const env = {
      GITHUB_WORKSPACE: ws,
      GITHUB_STEP_SUMMARY: path.join(ws, "summary"),
      GITHUB_EVENT_PATH: path.join(ws, "event"),
      GITHUB_EVENT_NAME: "release",
    };
    fs.writeFileSync(
      env.GITHUB_EVENT_PATH,
      JSON.stringify({
        action: "published",
        repository: { name: "Cutroom" },
        release: {
          tag_name: "v2.0",
          body: "- Compare two cuts side by side\n- Export the approved take",
        },
      }),
    );
    const run = (extra) =>
      spawnSync(process.execPath, ["src/index.mjs"], {
        env: { ...env, ...extra },
        encoding: "utf8",
      });
    assert.equal(run({}).status, 0);
    const summary = fs.readFileSync(env.GITHUB_STEP_SUMMARY, "utf8");
    assert.match(summary, /Cutroom v2.0 is live/);
    assert.match(summary, /does not record narration/);
    assert.match(
      run({
        INPUT_OUTPUT_DIR: "other",
        INPUT_MODE: "live",
        GITHUB_EVENT_NAME: "pull_request_target",
      }).stderr,
      /published release/,
    );
    assert.match(run({}).stderr, /EEXIST/);
    assert.match(
      run({
        INPUT_OUTPUT_DIR: "third",
        INPUT_RELEASE_NOTES: "diff --git a/file b/file",
      }).stderr,
      /not a diff/,
    );
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});
