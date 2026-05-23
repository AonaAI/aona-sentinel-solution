# Aona — Microsoft Sentinel Solution

Ship Aona Workforce AI Security events into Microsoft Sentinel without writing code.

After ~10 minutes of deployment, your SOC analysts will see Aona policy
violations, DLP redactions, AI-tool discoveries, and agent findings inside
Sentinel — queryable in Log Analytics, surfaced as incidents through analytic
rules, and visualised in a workbook.

[![Deploy to Azure](https://aka.ms/deploytoazurebutton)](https://portal.azure.com/#create/Microsoft.Template/uri/https%3A%2F%2Fraw.githubusercontent.com%2FAonaAI%2Faona-sentinel-solution%2Fmain%2Fazuredeploy.json)

---

## What this deploys

| Resource                       | Purpose                                                                   |
|--------------------------------|---------------------------------------------------------------------------|
| Logic App `aona-events-poller` | Polls `GET /v1/events` every 5 min using your Aona API key.               |
| Custom log table `AonaEvents_CL` | Holds the flattened, ASIM-aligned event rows.                            |
| Saved KQL function `Aona`      | Query helper: `Aona | where EventSeverity == "High"`.                     |
| Analytic rules (6)             | Pre-tuned detections — see [analytic-rules/](analytic-rules/).            |
| Workbook                       | Aona Overview — events over time, top users, top apps, BLOCK rate.       |
| Playbooks (2, optional)        | Notify-Teams and Disable-User-Entra Logic Apps.                          |

The connector uses Aona's **public, OCSF-aligned `/v1/events` API** — the same
contract documented at [aona.ai/docs/api-and-webhooks](https://aona.ai/docs/api-and-webhooks).
No private endpoints, no PII transfer, no raw prompts. Only the event metadata
your `events:read` API key already exposes.

---

## Prerequisites

1. An Azure subscription where you can create a resource group.
2. A Microsoft Sentinel-enabled Log Analytics workspace **(or let this template create one)**.
3. An Aona API key with the `events:read` scope. Create one in the Aona admin
   under **Integrations → Microsoft Sentinel**.

---

## Deployment

### One-click (recommended)

Click **Deploy to Azure** above. Fill in:

- **Workspace name** — your existing Sentinel workspace, or a new one.
- **Aona API base URL** — `https://api.aona.ai` for production, or your
  staging URL.
- **Aona API key** — pasted from the Aona admin. Stored encrypted in the
  Logic App's connection secrets.

### Manual / customised

```bash
az deployment group create \
  --resource-group <your-rg> \
  --template-file azuredeploy.json \
  --parameters \
      workspaceName=<existing-or-new> \
      aonaApiBaseUrl=https://api.aona.ai \
      aonaApiKey=<aona_live_...>
```

---

## What we send to Sentinel

The Logic App flattens each OCSF event into one `AonaEvents_CL` row:

| Sentinel column      | OCSF source                       | Notes                                                |
|----------------------|-----------------------------------|------------------------------------------------------|
| `EventOriginalUid`   | `id`                              | Stable; dedupe key.                                   |
| `EventTime`          | `time`                            | Mapped to `TimeGenerated`.                            |
| `EventType`          | `class_uid` 6005 → "AppActivity"  |                                                       |
| `EventSubType`       | `type_name`                       | policy_violation / dlp_redaction / discovery / …      |
| `EventResult`        | derived from `disposition`        | BLOCK→Failure, WARN/FLAG→Partial, else Success.       |
| `EventSeverity`      | derived                           | High / Medium / Low / Informational.                  |
| `ActorUserId`        | `actor.user.uid`                  | Joins to `IdentityInfo.AccountObjectId` if Entra-sync.|
| `TargetAppName`      | `app.name`                        | ChatGPT, Claude, Gemini, Copilot, …                   |
| `TargetAppId`        | `app.uid`                         |                                                       |
| `SrcOrgId`           | `metadata.tenant_uid`             | Aona `business_id`.                                   |
| `PolicyId`           | enrichments                       |                                                       |
| `DataSecurityRisk`   | enrichments                       | Numeric 0–1.                                          |
| `DataPrivacyRisk`    | enrichments                       | Numeric 0–1.                                          |
| `Disposition`, `Action`, `ChatId` | enrichments / native      | Raw passthrough for advanced KQL.                     |

**Never sent:** raw prompts, redacted prompt text, file contents, conversation
summaries. The `/v1/events` contract guarantees none of those leave Aona.

---

## Query examples

After deployment, run these in **Log Analytics → Logs**:

```kusto
// All events in last 24h
AonaEvents_CL | where TimeGenerated > ago(24h) | order by TimeGenerated desc

// BLOCK events by user
AonaEvents_CL
| where Disposition_s == "BLOCK"
| summarize count() by ActorUserId_g
| order by count_ desc

// Shadow AI discovery — new tools never seen before
AonaEvents_CL
| where EventSubType_s == "discovery"
| summarize FirstSeen=min(TimeGenerated), LastSeen=max(TimeGenerated)
            by TargetAppName_s
| where FirstSeen > ago(7d)

// Severity by tool
AonaEvents_CL
| summarize count() by TargetAppName_s, EventSeverity_s
| order by count_ desc
```

---

## Repo layout

```
.
├── azuredeploy.json                    # One-click ARM template
├── azuredeploy.parameters.json
├── logic-app/                          # Logic App workflow JSON
│   └── poller.workflow.json
├── parser/                             # Saved KQL function (ASIM-style)
│   └── Aona.kql
├── analytic-rules/                     # 6 scheduled rules
├── workbooks/                          # Aona Overview workbook
├── playbooks/                          # Notify-Teams, Disable-User-Entra
├── examples/
│   └── logic-app-receiver/             # Push pattern (v2)
└── scripts/                            # CLI helpers
```

---

## Roadmap

- **v1 (this release)** — pull-based Logic App connector, flat custom table,
  6 detection rules, 1 workbook, 2 playbooks. Sideload from this repo.
- **v2** — push pattern via webhook → customer-deployed Logic App receiver
  (sub-minute latency).
- **v3** — official Microsoft Sentinel Content Hub solution package, ASIM
  parser submitted to Azure-Sentinel.

---

## Security model

- Your Aona API key never leaves your Azure tenant. It is stored in the
  Logic App's Azure Resource Manager template parameters as a
  `secureString`, and surfaces only as a header on outbound HTTPS calls.
- The Logic App's outbound calls go **only** to the Aona API base URL you
  configured.
- Ingestion to Log Analytics uses your workspace's shared key (legacy HTTP
  Data Collector). v2 will switch to the modern Logs Ingestion API with a
  Data Collection Rule and managed identity.
- Aona never connects inbound to your tenant.

---

## License

MIT — see [LICENSE](LICENSE).
