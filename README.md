# Tomato Switchboard

An executable local prototype for India AI Open, AI Engineer · Scale. A Hindi support request, a provider outage and two retries let the reviewer inspect one mock ₹349 payment. The simulator needs no provider keys.

## Run locally

Use Node 22.12+ and npm. The local checks used macOS ARM64 and Node 20.9 with engine warnings from transitive dependencies. Prefer Node 22. The first warm-up downloads a quantized MiniLM encoder into data/models. SQLite and the encoder cache stay outside source control.

```sh
npm ci
cp -n .env.example .env
npm run warm
npm test
npm start
```

Open [the local console](http://127.0.0.1:4317). No test login is required. A cookie scopes each sandbox. This is a local guest workspace, without enterprise identity or role administration. Choose **Incident lab → Run incident → Retry twice**. Inspect the payment count, then select **Run comparison**. Reset the order before experimenting with a lost confirmation. Use synthetic messages only.

## Provider configuration

The competition requires an OpenAI-compatible **interface** and two independent generation providers. Gemini and Groq have separate credentials, hosts and failure injection names. The model identifier `openai/gpt-oss-20b` belongs to the Groq catalog. Only Groq authenticates calls to that endpoint. A subscription with OpenAI is unnecessary. Gemini uses `gemini-3.5-flash-lite`. Verify that both accounts can stream and use tools before counting M1.

Provider references · [Gemini](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) · [Groq](https://console.groq.com/docs/model/openai/gpt-oss-20b) · [Groq console](https://console.groq.com/keys)


The default MODE=simulation uses scripted replies with estimated usage. Sample day is an illustrative dataset. My traffic shows the selected team's recorded operations. For live testing, set GROQ_API_KEY and GEMINI_API_KEY privately, verify model availability, prices, quotas and USD_INR, set MODE=live and restart. Both keys are required for live mode. MAX_DAILY_INR is a local admission limit. Enforce provider-side spending limits separately. Live incident comparisons and evals issue multiple paid requests. Never commit the .env file. Groq and Gemini both passed live chat, streamed tool and usage checks. On 27 December 2026, each provider took over successfully after an injected primary failure in a local live-mode test. The example configuration starts in simulation. Set DB_PATH=data/tomato-live.sqlite when changing to live mode to isolate real traffic.

## Contract

Set EVAL_HOOKS_ENABLED=true to enable evaluation routes. Create a team via the UI for access to its traces. The evaluator endpoint creates a separate team.

```sh
BASE=http://127.0.0.1:4317
curl -s "$BASE/api/eval/providers"
KEY=$(curl -s -X POST "$BASE/api/eval/team" -H 'Content-Type: application/json' \
  -d '{"rpm":10,"budget_inr":5,"blocked_topics":["gambling"]}' | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).api_key')
curl -N "$BASE/v1/chat/completions" -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' -H 'X-Tomato-Chaos: fail-provider=groq' \
  -d '{"model":"auto","messages":[{"role":"user","content":"How long do refunds take?"}],"stream":true}'
```

Supported provider IDs are groq and gemini. Unknown model identifiers go through the team policy. The API covers a subset of Chat Completions, including tools and SSE. MCP uses POST /mcp with Streamable HTTP. The top_spending_team tool scopes yesterday's IST spend to the sandbox cookie. A client without that cookie sees a new sandbox.

## Verification and status

| Area | Local result | Remaining check |
|---|---|---|
| API and routing | Both chaos directions, unknown model, auth, streamed tools, mock upstream failures and circuit recovery tested | Mid-stream network faults and SDK interoperability |
| Controls | RPM, token and ₹ limits, topic blocking, mixed-script PII and JSON repair tested | Reconcile disconnects, calibrate prices, comprehensive leak review |
| Semantic cache | Local 384-dimensional MiniLM embeddings, threshold, TTL, tenant isolation, paraphrase hit and personal bypass | Tune on more labeled negative pairs and measure false hits |
| Prompts | Two seeded versions, locale variable, active alias, 16 cases × 2 models × 2 versions | Simulator results test the pipeline only. Add release gates and complete live evaluation runs. |
| Traces and agent | Asynchronous worker, timeline, dashboard, unique SQLite ledger, paired replay and concurrent retries | Multi-service deployment, durable queue and further tool edge cases |
| Extras | Team settings, shadow comparison, team-level A/B metrics, MCP reporting, Hindi digit masking | Independent MCP client session, experimental traffic and deployed benchmark |

**Test record.** A clean install passed the initial 13 automated tests. The local suite now passes 14 tests including the cross-provider handoff regression. Adapter tests replace outbound HTTP with deterministic responses. Chrome checks covered the seven screens at 375px, a 390px overview and desktop layouts. The initial sample metrics do not describe observed traffic.

**Local benchmark.** Run `npm run benchmark`. A warm-up wave preceded five measured waves of 50 SSE streams. A local run completed 250 requests with 50 overlapping streams. Server-side p95 elapsed time was 284.37 ms. Subtracting each simulated adapter interval from that request's elapsed time gave p95 0.335 ms outside the adapter. The interval includes the simulator's synchronous chunk callbacks. Timing starts at the Express benchmark middleware and ends before the final frame. This excludes network delivery, uses an in-memory database, and does not establish the hosted p95 target. Benchmark-only instrumentation is disabled during normal service.

## Deployment boundary

The Dockerfile is an untested packaging option. Docker was unavailable locally. Mount persistent storage for the database and warm the model before tests. Keep this private until adding abuse controls, sandbox expiration, request and schema complexity limits, production identity and log review. The evaluation hooks mint usable keys. Never publish provider credentials. An always-on public deployment, fresh public repository and submission remain outstanding.

## AI usage log

Codex assisted with competition analysis, product design, the original courier SVG, implementation, synthetic data, tests, troubleshooting and documentation. Checks included automated assertions, a clean install, API and browser walkthroughs and local measurement. The entrant must review the source, verify provider access and explain the decisions personally. No personal authorship declaration has been made.

See [architecture and limitations](ARCHITECTURE.md) and [the interface plan](UI-PLAN.md).

## Verify each account independently

Run `npm run check:providers -- gemini` or `npm run check:providers -- groq` to test just one account while the web app stays in simulation. Each check makes two potentially billable synthetic requests. It checks ordinary chat, streamed function name and arguments, tool ID and token usage. It never prints credentials or provider response bodies. After both accounts pass, switch to live mode and rerun the incident in both directions. The account check alone does not prove end-to-end failover.


## Local live verification · 27 December 2026

With two real provider accounts, both forced outage directions returned HTTP 200, incremental text, token usage and a final [DONE] on POST /v1/chat/completions. The Hindi mock refund incident separately exercised Groq lookup → Gemini refund and Gemini lookup → Groq refund. The redaction event was present on both steps. Each fresh sandbox recorded one ₹349 mock payment after a retry. No money was transferred.

The first Groq → Gemini run failed because the second provider could not use the original provider's tool metadata. The agent now starts the next tool request with verified order facts. A test checks that provider-specific metadata stays out of the next request. These local checks do not establish hosted performance or uptime.
