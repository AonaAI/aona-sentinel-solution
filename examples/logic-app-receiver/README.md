# Push-mode receiver (Logic App)

The default `azuredeploy.json` at the repo root is **pull-mode** — Sentinel
polls Aona's `/v1/events` every 5 minutes. For most SOC use cases this is
the right choice: simple, low-cost, no inbound Azure surface for Aona to
reach.

This directory is a sketch of the **push-mode** alternative for customers
who need sub-minute latency (e.g. real-time SOAR playbooks). It is **not
wired into the wizard** in v1 — treat it as a reference implementation.

## How it works

```
Aona webhook  ─HTTPS POST,  signed HMAC─►  Logic App HTTP trigger
                                            │
                                            ├─ verify X-Aona-Signature
                                            │
                                            └─► Log Analytics
                                                  (Logs Ingestion API
                                                   via managed identity)
```

1. The customer deploys `azuredeploy.json` in this directory. It provisions:
   - A Logic App with HTTP trigger (returns a public callback URL)
   - A Data Collection Endpoint (DCE)
   - A Data Collection Rule (DCR) targeting `AonaEvents_CL`
   - System-assigned MI on the Logic App with `Monitoring Metrics Publisher` on the DCR
2. The customer registers a webhook in Aona's admin:
   - URL = the Logic App's HTTP trigger callback URL
   - Events = `*` (or a subset)
3. Aona sends each event as a signed POST. The Logic App:
   - Verifies the `X-Aona-Signature` HMAC against a customer-stored secret
   - Flattens OCSF → ASIM
   - Calls the Logs Ingestion API with the row

## Trade-offs vs the pull path

| Concern              | Pull (default)              | Push (this directory)         |
|----------------------|-----------------------------|-------------------------------|
| Latency              | ~5 min                       | < 30 sec typical              |
| Customer-side cost   | Cheap (5 polls/hour)         | Logic App per-event           |
| Auth model           | Static API key in Sentinel  | Aona delivers signed payload  |
| Customer ARM surface | 1 connection + Logic App    | DCE + DCR + Logic App + RBAC  |
| Aona outbound        | None                         | Webhook to customer Azure     |
| Replay on outage     | Sentinel resumes polling     | Aona retries with backoff     |

## Status

Stubbed — `azuredeploy.json` is a starting point, not production-ready.
Open an issue if you want this prioritised for your deployment.
