# Changelog

## 0.1.0 — 2026-05-23 (preview)

Initial public preview of the Aona — Microsoft Sentinel Solution.

**Shipped:**
- Pull-based connector via Logic App polling `GET /v1/events` every 5 minutes.
- Custom log table `AonaEvents_CL` populated via HTTP Data Collector API.
- Saved KQL function `Aona` normalising rows for downstream queries.
- 6 scheduled analytic rules (sensitive data → consumer LLM, repeat offender,
  shadow AI discovery, after-hours risk, source-code exfil, agent finding).
- Workbook: Aona — Workforce AI Security (count tiles, timechart, disposition
  pie, latest-events grid).
- 2 playbooks (Notify-Teams, Revoke-Entra-Sessions). Both opt-in.
- One-shot ingestion script (`scripts/aona-to-sentinel-once.mjs`) for
  smoke-testing without deploying ARM.

**Verified:** 23 May 2026 against staging `aona-apis-web-staging.azurewebsites.net`
with 400 events ingested into `AonaEvents_CL` and visible in the
Sentinel workbook.

**Known limitations:**
- `TargetAppName` is currently filled with `"Aona"` for every row. This
  reflects an upstream issue in `/v1/events` where `app.name` carries the
  product, not the AI tool the user was interacting with. Fix tracked in
  the main `aona-ai-apis` repo; this connector will surface the right
  value automatically once the API is updated (no Sentinel-side change
  needed).
- Uses the legacy HTTP Data Collector API for ingestion; will migrate to
  the Logs Ingestion API + DCR in v0.2.0.

**Out of scope for v0.1.0:** Content Hub submission, push-mode receiver
(stub only — see `examples/logic-app-receiver/`).
