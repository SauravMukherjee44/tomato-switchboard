# Tomato Switchboard

**[Live console](https://tomato-switchboard.netlify.app/) · [Incident lab](https://tomato-switchboard.netlify.app/#incident) · [Developer guide](https://tomato-switchboard.netlify.app/#developers) · [Architecture](ARCHITECTURE.md) · [Verification](#verification-and-status)**

A customer asks for a refund in Hindi. One model looks up the order, then its provider goes down. Can another provider finish the refund safely when the customer retries twice?

Switchboard is an OpenAI-compatible gateway for the teams in the India AI Open **AI Engineer · Scale** brief. The incident lab makes its decisions visible. It combines independent Gemini and Groq accounts with a synthetic order ledger. **No real money moves.** All browser sessions start as guest sandboxes. No login or API key is needed to try the public app.

## Architecture

[![Tomato Switchboard request flow. The SDK and incident lab share one gateway for team limits, masking, caching and routing to Gemini or Groq. The agent checks its mock ledger separately.](evidence/architecture.jpg)](ARCHITECTURE.md)

The gateway handles inference. The reference agent validates the model's tool requests and writes a server-controlled amount to a unique team and order ledger entry. Voice and read-only reporting run separately. See [data model](ARCHITECTURE.md#data-model), [deployment](ARCHITECTURE.md#netlify-deployment) and [failure handling](ARCHITECTURE.md#walkthrough-notes).

## Choose a support incident

[Overview](https://tomato-switchboard.netlify.app/#overview) offers nine one-click scenarios. Each card starts a run in Incident lab. You can also type a question, for example “Why did I only get ₹100 for T-1050?” The lab selects the demo order, sends the question to support and keeps the conversation open for follow-ups. Typing a question leaves the ledger unchanged. Use **Run incident** to execute a scenario. The selector lets you change the order if keyword matching picks a different example.

| Scenario | Demo order | What to check |
|---|---|---|
| Provider outage | T-1042 | Fallback after lookup, one ₹349 refund |
| Late delivery | T-1049 | In transit, check progress |
| Duplicate refund | T-1043 | A previous payment prevents a second credit |
| Partial refund | T-1050 | ₹100 previously paid, remaining balance requires review |
| Delivery dispute | T-1044 | Support needs evidence |
| Lost confirmation | T-1045 | Check the ₹259 ledger entry after losing confirmation |
| Unknown order | T-9999 | Unavailable in this workspace |
| Tracking request | T-1056 | Tracking only, zero additional payments |
| Standard refund | T-1053 | Verified missing delivery, ₹381.50 mock credit |

## Try it in two minutes

1. On [Overview](https://tomato-switchboard.netlify.app/), select **Run incident** once. It opens Incident lab and starts the run. The default is T-1042 with a simulated Gemini outage. For a fresh run after payment, reset the order in the lab. Opening the lab directly does not start a request. The terminal shows policy checks, tool calls, injected failure, fallback and ledger events as they arrive.
2. Gemini Live speaks incident updates and customer support replies by default. **Voice off** stops audio and microphone capture. The browser remembers your preference. Ask by typing, or choose **Ask Gemini** to enable your microphone and ask “Which provider took over?” Use **Stop mic** to end capture. Try **हिंदी** in the separate support chat to check the order. The chat cannot issue payments. If the model ignores the Hindi refund-timing shortcut, a labeled local policy answer uses the ledger status.
3. Select **Retry twice**. Inspect the ledger, open **Inspect trace**, then run the comparison for independent normal and outage scenarios. Try the lost confirmation scenario after resetting T-1042.
4. In **Poster**, download the [campaign artwork](public/incident-poster.jpg) or generate a PNG from your run. Try a style like “Indigo night with gold stars”. The gateway generates a constrained art direction and Canvas draws the illustration with the run's fixed totals. No chat history or keys go into the poster.
5. In [Playground](https://tomato-switchboard.netlify.app/#play), send the default FAQ, choose **Paraphrase**, then send again. Inspect similarity and the trace. In [Prompt lab](https://tomato-switchboard.netlify.app/#prompts), compare the two versions, run the full evaluation, review changed cases and promote or roll back. Live evaluation takes several minutes and uses provider quota.

Use synthetic inputs. Support messages go through gateway redaction. **Voice is a separate channel**. When voice is on, spoken support replies, typed voice questions and microphone audio are processed by Google and can contain unmasked text. The app does not store recordings. Device speech may narrate a run when Gemini Live is unavailable. Microphone access needs HTTPS or localhost and explicit browser permission.

## Run locally

Use Node 22.12+ and npm. A fresh clone was tested with Node 22.23.5 on macOS ARM64 using the previously downloaded encoder files. The first warm-up downloads a quantized MiniLM encoder into data/models. SQLite and the encoder cache stay outside source control.

```sh
npm ci
cp -n .env.example .env
npm run warm
npm test
npm start
```

Open [the local console](http://127.0.0.1:4317). No test login is required. A cookie scopes each sandbox. This is a local guest workspace, without enterprise identity or role administration. Choose **Incident lab → Run incident → Retry twice**. Inspect the payment count, then select **Run comparison**. Reset the order before experimenting with a lost confirmation. Use synthetic messages only.

## Provider configuration

The competition requires an OpenAI-compatible **interface** and two independent generation providers. Gemini and Groq have separate credentials, hosts and failure injection names. The model identifier `openai/gpt-oss-120b` belongs to the Groq catalog. Only Groq authenticates calls to that endpoint. The app does not require an OpenAI key. Gemini uses `gemini-3.5-flash-lite`. Gemini Live uses a separate voice model configurable with `GEMINI_LIVE_MODEL`.

Provider references · [Gemini](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) · [Groq](https://console.groq.com/docs/model/openai/gpt-oss-120b) · [Groq console](https://console.groq.com/keys)

The [example environment file](.env.example) sets MODE=simulation. This mode uses scripted replies with estimated usage. Sample day is an illustrative dataset. My traffic shows the selected team's recorded operations. For live testing, set GROQ_API_KEY and GEMINI_API_KEY privately, verify model availability, prices, quotas and USD_INR, set MODE=live and restart. Both keys are required for live mode. MAX_DAILY_INR is a local admission limit, scoped to one workspace on the hosted demo. Estimates cover gateway text requests and exclude embedding and voice usage. Enforce provider-side spending limits separately. Live incident comparisons and evals issue multiple paid requests. Never commit the .env file. Groq and Gemini both passed live chat, streamed tool and usage checks. On 27 December 2026, each provider took over successfully after an injected primary failure in a local live-mode test. The example configuration starts in simulation. Set DB_PATH=data/tomato-live.sqlite when changing to live mode to isolate real traffic.

### Provider quota and fallback

The hosted release uses Gemini and Groq. On an upstream 429 from GPT-OSS 120B before streaming begins, the gateway can use its existing retry for [GPT-OSS 20B](https://console.groq.com/docs/model/openai/gpt-oss-20b) on Groq. It records both attempt models and charges the configured rate for the model that answered. Set `GROQ_RESERVE_ENABLED=false` to disable this path. A failed Groq route can still fall back to Gemini. An injected Groq outage skips Groq entirely. Pinned evaluation and shadow requests never change models.

A full matrix sends 32 requests per provider before retries. Check [Groq limits](https://console.groq.com/docs/rate-limits) and [Gemini limits](https://ai.google.dev/gemini-api/docs/rate-limits) before repeating it. Models can share account restrictions. The reserve path cannot guarantee capacity. Neither a local budget denial nor a blocked topic triggers a model call.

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

Supported provider IDs are groq and gemini. Unknown model identifiers go through the team policy. The API covers a subset of Chat Completions, including tools and SSE. The reference agent calls `lookup_order` and `issue_mock_refund` internally. Neither payment tool is exposed through MCP.

## Connect a client

Open the [interactive developer guide](https://tomato-switchboard.netlify.app/#developers) for copyable cURL, Python, Node.js and MCP examples. To keep existing keys working, choose **New team & key**. Copy the key once and set `TOMATO_KEY` on your server. Rotating an existing team key revokes its predecessor immediately. Never paste upstream account keys into a client.

| Connection | Address | Authentication |
|---|---|---|
| OpenAI client base URL | `https://tomato-switchboard.netlify.app/v1` | Set the SDK's API key to your Tomato team key |
| Chat Completions | `POST /v1/chat/completions` | `Authorization: Bearer <team-key>` |
| MCP over Streamable HTTP | `https://tomato-switchboard.netlify.app/mcp` | Use a team bearer key for persistent access or the browser session in the explorer |

### Run a read-only MCP report

In the guide, choose **MCP explorer → trace_summary → Run tool**. Try `refund_status` after running the incident. The browser uses its workspace cookie. To test an external integration after installing the repository dependencies, set `TOMATO_KEY` privately and run the following command.

```sh
npm run mcp:check -- https://tomato-switchboard.netlify.app/mcp
```

The [SDK example](scripts/mcp-check.js) initializes the transport, lists the tools and calls all three with empty arguments. Without a key it exercises fresh guest sandboxes. A supplied bearer key restricts the client to that team, even when a workspace cookie is also present.

| Tool | Result |
|---|---|
| `top_spending_team` | Highest spend yesterday in IST among visible teams, using retained traces. An empty day returns “No traffic yesterday”. |
| `trace_summary` | Requests, errors, fallbacks, cache hits and estimated spend for the selected team over 24 hours, up to 500 traces |
| `refund_status` | Mock T-1042 payment count and rupee amount for the selected team |

For troubleshooting, open **Help & shortcuts** or **Integration notes** in the guide. Use synthetic data. The hosted demo shares provider quota.

## Verification and status

| Area | Implemented | Scope and caveats |
|---|---|---|
| M1 · Gateway | Chat completions, streamed text and tools, bearer auth, evaluation hooks, usage, OpenAI client | Chat Completions subset. No Responses API. |
| M2 · Routing | Auto, explicit primary, cost, latency, quality, injected outages, backoff, circuit breaker | Fastest uses smoothed request time. Quality uses the active version's last evaluation. Ties follow provider order. Circuit state is instance-local. |
| M3 · Limits | Rolling per-key RPM, team tokens and ₹ reservations with 429 errors | Usage depends on upstream reporting. Background evaluations reconcile at completion. |
| M4 · Cache | Threshold, TTL, team isolation and embeddings for public refund FAQs | MiniLM locally and Gemini Embedding 2 on the host. Personal, streaming, tool and ambiguous requests bypass. |
| M5 · Policies | Phone, email, Aadhaar and PAN masking, Hindi digits, topic rejection, schema validation and one repair | Pattern matching has blind spots. Original audio is outside the text pipeline. |
| M6 · Prompts | Two immutable seeded versions, locale substitution, version differences, promotion and rollback, 16 fixtures × 2 versions × 2 providers | Report scores decision and reason together. Humans approve promotion. No automatic quality gate. |
| M7 · Operations | Drill-down traces, metrics, latency, usage, spend, error and cache statistics | Sample day is illustrative. My traffic uses recorded operations. Hosted storage retains 500 recent traces per workspace. |
| M8 · Reference agent | Two forced model tool calls, verified order facts, mock payment ledger and duplicate protection | Same gateway module with workspace team identity. No real bank or delivery integration. |
| Extras | Team settings, shadow traces, team A/B assignment, three scoped MCP tools, two-way voice, incident poster generator | Shadow completion delays hosted persistence. A/B assignment applies to the reference agent. |

[View the release checks and benchmark](evidence/README.md)

**Automated checks.** 22 local tests passed including MCP discovery and team isolation, streamed incident events, support without payments, provider handoff, rate-limit recovery, pinned evaluation models, tool completion metadata, concurrent retries and mock adapter failures. Tests use a simulator or stubbed outbound HTTP. Use `npm test` to repeat them.

**Repeat the deployment checks.** Run this against your own local instance or hosted copy with evaluation hooks enabled. It creates fresh sandboxes and rotates a disposable test key. The optional inference flag makes two potentially billable requests, one through each failure direction.

```sh
npm run verify:deployment -- http://127.0.0.1:4317
npm run verify:deployment -- http://127.0.0.1:4317 --inference
```

**Deployed checks.** Browser and API checks exercised key rotation, per-key RPM, token limits, both outage directions with completed SSE, rejected topics, zero budget, a paraphrased FAQ hit, streamed logs, one mock payment after retries, support messages and Gemini Live. Chrome supplied a prerecorded question to its test microphone. Gemini identified the fallback provider by voice. The physical microphone was not part of that test.

### Live evaluation results · 27 December 2026

All 64 calls in the [hosted rerun](evidence/live-evaluation.json) returned HTTP 200. Each prediction must match both the decision and reason code. The experiment tests 16 synthetic cases four times, never invokes a payment tool and is independent of the automated tests.

| Provider | v1 correct | v2 correct | Service errors | v2 misses |
|---|---:|---:|---:|---|
| Groq GPT-OSS 120B | 11/16 | 13/16 | 0 | R06, R07, R11 |
| Gemini 3.5 Flash-Lite | 13/16 | 15/16 | 0 | R11 |

Version 2 scored 28/32 across providers versus 24/32 for version 1. Both v2 models denied the adversarial amount override in R11 instead of escalating the unverified delivery to review. Groq also regressed on this case. Inspect the [synthetic orders](refund-evals.json) before deciding whether to promote. This small run does not establish production accuracy.

**Earlier run, 27 December 2026.** The hosted worker returned all 64 case records. Gemini scored 12/16 on v1 and 13/16 on v2, with no service errors. Groq running GPT-OSS 20B scored 4/16 and 1/16, with 6 and 10 HTTP 503 failures respectively. Those cells cannot establish comparative model quality. To reduce bursts, the release spaces Groq calls by 5.7 seconds and Gemini calls by 6.1 seconds in addition to inference time. Recheck provider quota before running this workload. A quota failure is counted as an error and never substituted with a simulated answer.

**Local benchmark.** Run `npm run benchmark`. A warm-up wave preceded five measured waves of 50 SSE streams. A fresh Node 22 clone at `c85657e` completed 250 requests with 50 overlapping streams. Server-side p95 elapsed time was 284.85 ms. Subtracting each simulated adapter interval from that request's elapsed time gave p95 0.256 ms outside the adapter. The interval includes the simulator's synchronous chunk callbacks. Timing starts at the Express benchmark middleware and ends before the final frame. This excludes network delivery, uses an in-memory database, and does not establish the hosted p95 target. Benchmark-only instrumentation is disabled during normal service.

## Deployment and recovery

The public demo uses a manual Netlify deployment. Use Node 22, install dependencies, and set `MODE=live`, `EVAL_HOOKS_ENABLED=true`, both provider keys and the optional model and pricing overrides in production function settings. Keep credentials outside the source tree and build output. From a linked site with the Netlify CLI, run the following.

```sh
node scripts/stage.js
netlify deploy --prod --no-build --dir .stage/web --functions .stage/functions
```

The staging script selects public assets, server modules and runtime adapters. Netlify Blobs holds private workspace snapshots. A background function runs the evaluation. The CLI deployment is independent of pushes to GitHub. Check `/healthz`, `/api/eval/providers` and a fresh incident after deploying. Health checks verify configuration, they do not call providers. On failure inspect the trace, check host and provider quotas and restore the previous deploy if needed. Check the ledger before retrying. Reset clears the mock payment for the selected team. Rotate a team key from Teams & keys. Replace upstream secrets in the host settings and redeploy if a provider credential is revoked.

This public guest demo mints usable sandbox keys and depends on host and provider quotas. Per-workspace limits and IP throttles for voice, evaluation and key creation do not replace a provider-side spend cap. No enterprise identity, formal SLA or externally audited data retention. For scaling limits, persistence semantics and remaining work see [architecture](ARCHITECTURE.md). The Dockerfile is a local packaging option and has not been verified here.

## AI usage log

| Work | AI assistance | Checks and human review |
|---|---|---|
| Planning and implementation | Codex helped interpret the brief, plan the UX, write source, adapters, tests and synthetic fixtures, debug live runs and prepare deployment and docs. | Automated tests, browser checks and live provider probes. The entrant must independently review and explain the implementation. |
| Visual assets | Codex created the courier SVG and the PNG compositor. OpenAI image generation created the campaign artwork and the request-flow diagram. | The diagram was checked against the server routes. The UI and downloaded poster were inspected visually. |
| Runtime | Gemini and Groq handle inference and prompt tests. Gemini Live handles narration and spoken Q&A. The style generator uses a validated palette and motif. | The application owns payment amount and ledger writes. Generated content never authorizes a payment. |

## Verify each account independently

Run `npm run check:providers -- gemini` or `npm run check:providers -- groq` to test just one account while the web app stays in simulation. Each check makes two potentially billable synthetic requests. It checks ordinary chat, streamed function name and arguments, tool ID and token usage. It never prints credentials or provider response bodies. After both accounts pass, switch to live mode and rerun the incident in both directions. The account check alone does not prove end-to-end failover.

## Local live verification · 27 December 2026

With two real provider accounts, both forced outage directions returned HTTP 200, incremental text, token usage and a final [DONE] on POST /v1/chat/completions. The Hindi mock refund incident separately exercised Groq lookup → Gemini refund and Gemini lookup → Groq refund. The redaction event was present on both steps. Each fresh sandbox recorded one ₹349 mock payment after a retry. No money was transferred.

The first Groq → Gemini run failed because the second provider could not use the original provider's tool metadata. The agent now starts the next tool request with verified order facts. A test checks that provider-specific metadata stays out of the next request. These local checks do not establish hosted performance or uptime.
