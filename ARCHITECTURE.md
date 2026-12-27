# Runtime and trade-offs

![Gateway architecture showing clients, policy checks, routing, providers, the mock ledger and workspace data](evidence/architecture.jpg)

The illustration follows the generation path. The numbered checks are a simplified view. RPM admission happens on entry. On a cache miss, the gateway also reserves tokens and estimated cost before each upstream attempt. The mock ledger feeds verified payment status to the incident lab. Only the reference agent writes a mock payment.

## Local implementation

```text
Browser console ── /ui ── control routes ── refund tools ── SQLite refund ledger
                              │               │
                              ├─ eval jobs ───┤
                              │               ▼
SDK ── /v1/chat/completions ─────────── gateway ─── adapters ── simulator
Evaluator ── /api/eval ── team keys          │             └─ Groq / Gemini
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

**Breaker recovery.** The provider state opens for 30 seconds after three failed operations. One half-open probe can restore service. Upstream 429, 408, network failures and server errors have a bounded retry with jitter. For an upstream 429 on Groq GPT-OSS 120B, the one retry may switch to GPT-OSS 20B within Groq. The reserve attempt has a separate price, appears in the trace, bypasses cache writes and is disabled for pinned model measurements. A local 429 ends the request before dispatch. Chaos skips a provider for the current request. A stream that has emitted content does not fall back to another model. Retry and breaker state is local to one process.

**Cache safety.** Only a narrow set of single-message public refund FAQs are eligible. Requests with digits, personal language, tools, redactions, multiple turns, experiments, streaming or forced failures bypass. Team, request options, policy, intent and active version must match. A local MiniLM vector must clear the threshold before TTL expiry. Rules are deliberately conservative and cannot guarantee zero false hits.

**Refund integrity.** Two simultaneous lookups might both see an unpaid order. The unique database constraint makes the second insert a no-op even if a new tool-call ID arrives. The paired comparison uses two temporary ledger scopes, deletes those sandbox rows after the run and preserves the traces. Retry guarantees cover this local database only.

**What breaks at 10×.** Measure upstream throttles, queue age, SQLite lock waits, local inference saturation and event-loop delay. A second replica would currently split budgets in flight, key RPM and circuit state. Before scaling, separate the control, gateway, agent, evaluation and trace services. Use shared PostgreSQL transactions for usage, payment and prompt releases, pgvector for indexed retrieval, Redis for distributed admission and a durable stream for trace events. Add workload isolation and reconciliation for missing usage. Duplicated or lost provider responses require idempotency beyond a local ledger.

**Limits.** Current pricing uses configurable examples. Missing token usage uses a conservative estimate. Failed upstream attempts may have unknown charges. Float costs and process-local reservations are prototype choices. Average observed response latency informs fastest routing. Quality uses the last applicable evaluation counts. Promotion remains manual. Shadow requests use the alternate model and compare timing and cost. A/B assignment is deterministic per team. Review service boundaries, provisioned budgets and test data before any external deployment.

## Live incident and support

```mermaid
sequenceDiagram
  participant C as Incident lab
  participant A as Reference agent
  participant G as Gateway
  participant P as Gemini
  participant Q as Groq
  participant L as Mock ledger
  C->>A: Stream order T-1042 with injected outage
  A->>G: Request lookup_order
  G->>P: Masked messages and tool definition
  P-->>A: Order ID via gateway
  A->>L: Check previous payment
  A-->>C: NDJSON order and policy events
  alt No previous payment
    A->>G: Verified facts and refund tool
    G-->>C: Log injected failure of primary
    G->>Q: Request issue_mock_refund
    Q-->>A: Tool arguments via gateway
    A->>L: INSERT OR IGNORE 34900 paise
  else Order already refunded
    A-->>C: Report duplicate prevented
  end
  A-->>C: Final result and request trace IDs
```

The app renders event records from the server rather than deriving them from animation timers. The UI stream is newline-delimited JSON, separate from the public SSE interface. A team-scoped order lookup supplies the support assistant with the current mock payment state. The support assistant has no refund tool. Only the reference agent can invoke the mock refund path.

**Read-only MCP.** A stateless Streamable HTTP endpoint at `/mcp` accepts initialization, tool discovery and calls. A browser session can compare teams for yesterday's IST spend with `top_spending_team`. The `trace_summary` and `refund_status` tools read only the selected team. External bearer keys take precedence over cookies and team selectors. Hosted requests look up the hashed key, restore its workspace, validate the active hash and expose only the matching team. The hosted function does not issue a workspace cookie to a bearer-key client. None of the tools can mutate orders or invoke a model.

**Voice.** The Overview action opens the lab and starts one incident in the same user gesture. Hash navigation and reloads never start a run. The voice queue sends short status summaries and reads support replies aloud in their original language. Muting cancels playback, closes the session, clears pending speech and releases the microphone. The browser remembers this setting. The browser must obtain mic permission before sending user audio. A local WebSocket proxy or a short-lived, single-use constrained token on HTTPS connects to Gemini Live. Input is 16 kHz PCM, playback is 24 kHz PCM. The microphone has a 30-second cutoff. The voice guide has no tools. Its replies are explanations and the database is authoritative.

**Images.** A separate gateway request converts a visual style prompt into numeric hues, density, theme and a whitelisted motif. The browser draws the PNG using Canvas, the local courier illustration and the aggregate run data. Generated text never enters executable markup. Light and dark exports also work offline once assets load.

## Netlify deployment

```text
Browser ── static files ─── Netlify CDN
   │
   ├─ UI and API ─── gateway function ─── shared Express routes on loopback
   │                      │                  ├─ Node SQLite in memory
   │                      │                  ├─ Gemini embedding adapter
   │                      │                  └─ generation adapters
   │                      ├─ private Blobs store · conditional writes
   │                      └─ one-use ticket → background evaluation → report
   └─ ephemeral token ─── Gemini Live WebSocket
```

The stage script swaps the database and embedding modules, resolves the fixture path and removes the standalone listener. Each invocation restores a workspace into Node SQLite. UI sessions use an HttpOnly cookie. An index maps a hash of the bearer key to the isolated workspace, then the team table validates the active hash. Key rotation invalidates the previous hash at that second check. The store also holds a request window for each team key and separate abuse throttles. The hosted runtime retains at most 120 cached items per workspace.

Writers take an expiring lease with a conditional blob write. The matching version is required to commit. Reads may see the last committed state during a run. The function drains pending trace inserts and shadow requests before saving. Streamed events can arrive before durable persistence, so an interrupted run needs a ledger check. A busy workspace can return 429. A lease can outlive an interrupted function. This intentionally trades parallel throughput for simpler isolation. The hosted path does not provide the single-process benchmark's concurrency.

Evaluations are paced and use a ticket claimed once. The background worker snapshots state, executes the four groups, publishes progress and merges only new traces, usage deltas and the report under a fresh lease. Concurrent interactive traffic may consume a budget before this merge. The background worker and web processes do not share exact in-flight quota or breaker state. A production replacement should reserve evaluation capacity atomically before scheduling jobs and persist progress with retryable job IDs.
