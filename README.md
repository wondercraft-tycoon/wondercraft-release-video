# Wondercraft Release Video Generator

Put a **30-second launch storyboard** in the GitHub Actions summary when you publish a release. The default run writes a shot list and a narration script locally. No API key or network call is needed by the action.

Live mode can request **one 5 or 8 second AI-generated opening clip** using your paid Wondercraft API key. You still record the product demo and edit the film. The action doesn't generate a narration track, mix music or assemble an MP4.

## Try a release locally

From a fresh clone with Node 24, run this in Bash:

```bash
INPUT_PRODUCT_NAME=Cutroom INPUT_RELEASE_TAG=v2.0 \
INPUT_RELEASE_NOTES='- Compare two cuts side by side
- Jump to a comment by timecode
- Export the approved take' node src/index.mjs
cat wondercraft-release-bundle/voiceover.txt
```

| Time | Narration | Shot direction |
| :--- | :--- | :--- |
| 0 to 6s | Cutroom v2.0 is live. | Open on the two cuts. |
| 6 to 24s | Compare two cuts side by side. Jump to a comment by timecode. Export the approved take. | Record those three actions in the real interface. |
| 24 to 30s | See the full changelog and try v2.0. | Freeze on the result and add a release link. |

The folder also contains `storyboard.json` with prompts and `launch-summary.md`. Use a new `INPUT_OUTPUT_DIR` for each local run. The action won't overwrite an existing folder.

## Add it to GitHub Actions

Replace `RELEASE_SHA` with the full 40-character commit ID of the release you reviewed. Save this workflow in `.github/workflows/launch.yml`:

```yaml
name: Plan a launch video
on:
  release:
    types: [published]
permissions: {}
jobs:
  plan:
    runs-on: ubuntu-latest
    steps:
      - uses: wondercraft-tycoon/wondercraft-release-video@RELEASE_SHA
        with:
          mode: dry-run
          aspect_ratio: '16:9'
          duration_seconds: '30'
```

Use up to three short Markdown bullets in the release body. Start each with a concrete action. The first goes into the opening prompt. To use a reviewed PR summary, supply `release_notes` as plain public highlights. For dry runs only, a regular `README.md` in the workspace can stand in if notes are missing. No checkout is required for the release example.

The job summary appears in Actions. To keep files after the runner exits, use the `storyboard_path`, `voiceover_path` and `summary_path` step outputs in your own artifact upload. Review everything in the notes before publishing. Never supply raw diffs, private text or secrets.

## Optional paid opening clip

Only use a trusted published release with protected tags and a protected environment that requires reviewer approval. Never expose credentials to PRs, forks, `pull_request_target` or untrusted code. The action sends your opening prompt to `api.wondercraft.ai`. A new run can incur another charge.

1. Use `GET https://api.wondercraft.ai/v1/video/models` with your `X-API-KEY` header to choose a text model supporting your aspect ratio and clip length. Check the default resolution's credits per second.
2. Store `WONDERCRAFT_API_KEY` as an environment secret. Set the environment variables `VIDEO_MODEL_ID` and `MAX_CLIP_CREDITS` in GitHub's Variables tab. Set `MAX_CLIP_CREDITS` to your per-run estimate ceiling, not a dollar amount. It defaults to zero. This is a price check before submission, not a billing guarantee.
3. Replace the `plan` job above with this job, substituting your reviewed release commit ID and protected environment name:

```yaml
  clip:
    runs-on: ubuntu-latest
    environment: launch-review
    steps:
      - id: opening
        uses: wondercraft-tycoon/wondercraft-release-video@RELEASE_SHA
        env:
          WONDERCRAFT_API_KEY: ${{ secrets.WONDERCRAFT_API_KEY }}
        with:
          mode: live
          video_model_id: ${{ vars.VIDEO_MODEL_ID }}
          max_credits: ${{ vars.MAX_CLIP_CREDITS }}
          aspect_ratio: '16:9'
          live_clip_duration: '5'
```

The action submits once and polls up to 12 times. `video_job_id` identifies the job. If `video_url` is empty, check `GET /v1/video/{job_id}` before retrying. Treat the temporary URL as private. Don't print it or upload it to a public artifact. The URL is omitted from the summary and files.

The clip comes from a generative AI model, so it can get details wrong. Watch it before you use it, and don't present it as real footage of your product. Wondercraft's [privacy policy](https://support.wondercraft.ai/articles/5545874471-privacy-policy) and [terms](https://www.wondercraft.ai/terms) cover what you send in live mode.

See [action.yml](./action.yml) for all inputs. Run `npm test` for offline tests, including simulated API responses.

## Report a problem

Tell us about errors or poor results in [Issues](https://github.com/wondercraft-tycoon/wondercraft-release-video/issues). Leave out API keys, video links and private release notes. To report the listing itself, contact [GitHub Support](https://support.github.com).

[Try Wondercraft Studio](https://www.wondercraft.ai/auth/signup?utm_source=github_marketplace&utm_medium=action&utm_campaign=exp_github_action_release_video_dec2026&ref=exp_github_action_release_video_dec2026) with 150 free Studio credits. API access requires a paid plan. [Explore Wondercraft MCP](https://www.wondercraft.ai/mcp?utm_source=github_marketplace&utm_medium=action&utm_campaign=exp_github_action_release_video_dec2026&ref=exp_github_action_release_video_dec2026).

[MIT license](./LICENSE)
