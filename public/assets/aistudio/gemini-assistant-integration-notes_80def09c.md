# Gemini assistant integration notes

The requested model was verified against the hosted Webdev Forge catalog at `https://forge.manus.ai/v1/models` using the project runtime credentials. The catalog includes `gemini-3.8-flash`; its catalog description is "Long context and multimodal tasks." The assistant uses the OpenAI-compatible server-side endpoint `https://forge.manus.ai/v1/chat/completions` through `BUILT_IN_FORGE_API_URL` and `BUILT_IN_FORGE_API_KEY`; those credentials are never sent to the browser.

The official Manus built-in model guidance is stored at `/home/ubuntu/skills/builtin-llm-models/SKILL.md`. For Gemini-family requests, the documented request shape uses `max_tokens` rather than `max_completion_tokens`. The implementation therefore sends `model: gemini-3.8-flash`, bounded messages, `max_tokens: 1400`, and a low temperature.

The assistant endpoint is `/api/assistant`. It supplies a bounded history and a compact current snapshot context containing KPIs, active alerts, and recent feed headlines. A live smoke test confirmed the route is mounted and returns a safe 503 when the Forge account reports usage exhaustion; the dashboard panel remains available and shows the unavailable state without exposing credentials or disrupting monitoring.
