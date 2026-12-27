# Runtime and trade-offs

## Local implementation

```text
Browser console ── /ui ── control routes ── refund tools ── SQLite refund ledger
                              │               │
                              ├─ eval jobs ───┤
                              │               ▼
SDK ── /v1/chat/completions ─────────── gateway ─── adapters ── simulator
Evaluator ── /api/eval ── team keys          │             └─ OpenAI / Gemini
                                            ├─ FAQ embedding + SQLite vectors
                                            ├─ token and cost accounting
                                            └─ bounded queue → worker → trace rows
MCP client ── /mcp ── scoped report ──────────────────────────────┘
```

The app runs a single Node HTTP process plus a trace worker. Control routes, the background evaluation loop and reference agent share a gateway module. The reference agent and evaluator hold no direct provider clients. The agent uses a bounded sequence of forced function calls. The model must provide the expected order ID and the server owns the paid amount. The order scenarios are fixtures. The ledger persists independently. A lost confirmation is a simulated UI acknowledgement failure after a committed insert. No external payment system is contacted.

## Data model

| Table | Purpose |
|---|---|
| teams | Workspace, hashed key, policy JSON, token and rupee counters |
| refunds | Unique ledger scope and order ID, amount in paise, receipt |
| prompts | Team-scoped immutable seeded version text. The active alias is in the team configuration. |
| evals | Most recent four-cell report per team. Cases include expected decisions and observed predictions. |
| cache | Team plus request fingerprint, expiry, vector and sanitized reply |
| traces | Request ID, team, timestamp, route, attempts, cost, tokens, latency and redaction categories |
| usage | Aggregate daily cost for the local deployment |

## Walkthrough notes

**Where the request ends.** The synchronous path authenticates, checks RPM and policies, masks fields, checks eligible FAQ embeddings, reserves budget, selects and invokes an adapter, settles reported usage and returns the answer. Ordinary SSE forwards chunks as they arrive. Schema-bound output is buffered for validation and one repair. The bounded event queue sends batches to a worker. Billing does not depend on successful trace writes. A crash can lose queued traces. The evaluation runner uses an in-process background job and can be interrupted on restart.

**Breaker recovery.** The provider state opens for 30 seconds after three failed operations. One half-open probe can restore service. Upstream 429, 408, network failures and server errors have a bounded retry with jitter. Chaos skips a provider for the current request. A stream that has emitted content does not fall back to another model. Retry and breaker state is local to one process.

**Cache safety.** Only a narrow set of single-message public refund FAQs are eligible. Requests with digits, personal language, tools, redactions, multiple turns, experiments, streaming or forced failures bypass. Team, request options, policy, intent and active version must match. A local MiniLM vector must clear the threshold before TTL expiry. Rules are deliberately conservative and cannot guarantee zero false hits.

**Refund integrity.** Two simultaneous lookups might both see an unpaid order. The unique database constraint makes the second insert a no-op even if a new tool-call ID arrives. The paired comparison uses two temporary ledger scopes, deletes those sandbox rows after the run and preserves the traces. Retry guarantees cover this local database only.

**What breaks at 10×.** Measure upstream throttles, queue age, SQLite lock waits, local inference saturation and event-loop delay. A second replica would currently split budgets in flight, key RPM and circuit state. Before scaling, separate the control, gateway, agent, evaluation and trace services. Use shared PostgreSQL transactions for usage, payment and prompt releases, pgvector for indexed retrieval, Redis for distributed admission and a durable stream for trace events. Add workload isolation and reconciliation for missing usage. Duplicated or lost provider responses require idempotency beyond a local ledger.

**Limits.** Current pricing uses configurable examples. Missing token usage uses a conservative estimate. Failed upstream attempts may have unknown charges. Float costs and process-local reservations are prototype choices. Average observed response latency informs fastest routing. Quality uses the last applicable evaluation counts. Promotion remains manual. Shadow requests use the alternate model and compare timing and cost. A/B assignment is deterministic per team. Review service boundaries, provisioned budgets and test data before any external deployment.
