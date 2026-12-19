export const WONDERCRAFT_API_BASE = "https://api.wondercraft.ai/v1";
const JOB_ID_RE = /^[A-Za-z0-9_-]{4,128}$/;
const MODEL_ID_RE = /^[A-Za-z0-9._:/-]{2,128}$/;

export function validateJobId(jobId) {
  const id = String(jobId || "").trim();
  if (!JOB_ID_RE.test(id)) {
    throw new Error("Invalid Wondercraft job_id format.");
  }
  return id;
}

export function validateModelId(modelId) {
  const id = String(modelId || "").trim();
  if (!MODEL_ID_RE.test(id)) {
    throw new Error("Invalid Wondercraft model_id format.");
  }
  return id;
}

async function apiJson(
  pathname,
  { method = "GET", apiKey, body = null, fetchImpl = fetch, timeoutMs = 20000 },
) {
  if (!pathname.startsWith("/")) {
    throw new Error("API pathname must start with '/'.");
  }
  const url = `${WONDERCRAFT_API_BASE}${pathname}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method,
      redirect: "error",
      headers: {
        "X-API-KEY": apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { raw: text.slice(0, 300) };
    }
    if (!res.ok) {
      throw new Error(
        `Wondercraft API ${method} ${pathname} failed with HTTP ${res.status}.`,
      );
    }
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveVideoModel({
  apiKey,
  preferredModelId = "",
  fetchImpl = fetch,
}) {
  const explicitId = String(preferredModelId || "").trim();
  if (!explicitId) {
    throw new Error(
      "An explicit video_model_id input (or WONDERCRAFT_VIDEO_MODEL_ID env var) is required in live mode so CI never blindly picks an expensive default model. Run GET https://api.wondercraft.ai/v1/video/models to inspect available models and credit costs.",
    );
  }
  const modelId = validateModelId(explicitId);
  const payload = await apiJson("/video/models", {
    method: "GET",
    apiKey,
    fetchImpl,
  });
  const matched = payload.models?.find((m) => m.id === modelId);
  if (!matched) throw new Error("Configured video_model_id not found.");
  const rate = matched.resolutions?.find(
    (r) => r.resolution === matched.default_resolution,
  )?.credits_per_second;
  if (!Number.isFinite(rate) || rate <= 0)
    throw new Error("Missing default video price.");
  return { modelId, rate, matched };
}

export async function renderHeroClip({
  apiKey,
  storyboard,
  liveClipDuration = 5,
  maxCredits = 0,
  preferredModelId = "",
  pollAttempts = 12,
  pollIntervalMs = 5000,
  fetchImpl = fetch,
  sleepImpl = (ms) => new Promise((r) => setTimeout(r, ms)),
  logImpl = console.log,
}) {
  if (!apiKey || typeof apiKey !== "string" || apiKey.trim().length < 8) {
    throw new Error(
      "WONDERCRAFT_API_KEY environment variable is required when mode=live.",
    );
  }
  const key = apiKey.trim();
  const duration = liveClipDuration === 8 ? 8 : 5;

  await apiJson("/verify", { method: "GET", apiKey: key, fetchImpl });
  const { modelId, rate, matched } = await resolveVideoModel({
    apiKey: key,
    preferredModelId,
    fetchImpl,
  });
  if (
    !matched.modes?.includes("text") ||
    !matched.durations?.includes(duration) ||
    !matched.aspect_ratios?.includes(storyboard.aspect_ratio)
  ) {
    throw new Error("Model does not support the requested text clip settings.");
  }
  const creditCost = rate * duration;
  if (!Number.isFinite(maxCredits) || creditCost > maxCredits) {
    throw new Error(
      `Estimated ${creditCost} credits exceeds max_credits. No job submitted.`,
    );
  }
  logImpl(
    `Wondercraft live render: model_id=${modelId} credit_cost=${creditCost ?? "check Wondercraft billing docs"} duration=${duration}s`,
  );

  const heroPrompt = storyboard.scenes[0].visual_prompt.slice(0, 1000);
  const created = await apiJson("/video", {
    method: "POST",
    apiKey: key,
    fetchImpl,
    body: {
      model_id: modelId,
      resolution: matched.default_resolution,
      prompt: heroPrompt,
      aspect_ratio: storyboard.aspect_ratio,
      duration,
    },
  });

  const jobId = validateJobId(created.job_id || created.id);
  let status = created.status || "queued";
  let videoUrl = created.video_url || created.url || "";

  const maxPolls = Math.min(20, Math.max(1, pollAttempts));
  for (let i = 0; i < maxPolls; i += 1) {
    if (
      videoUrl ||
      status === "completed" ||
      status === "finished" ||
      status === "failed"
    ) {
      break;
    }
    if (i > 0) await sleepImpl(pollIntervalMs);
    const poll = await apiJson(`/video/${encodeURIComponent(jobId)}`, {
      method: "GET",
      apiKey: key,
      fetchImpl,
    });
    status = poll.status || status;
    videoUrl =
      poll.video_url ||
      poll.url ||
      (poll.result && poll.result.url) ||
      videoUrl;
  }

  if (status === "failed")
    throw new Error(`Video job ${jobId} failed. Check it before retrying.`);
  if (videoUrl && !/^https:\/\/[^\s]+$/.test(videoUrl))
    throw new Error("Invalid clip URL.");
  return {
    model_id: modelId,
    credit_cost: creditCost,
    job_id: jobId,
    status,
    video_url: videoUrl,
  };
}
