# Release checks

These checks used synthetic orders and isolated sandboxes on 27 December 2026. The public web app, test runner and model evaluation use different workloads.

## Client and deployment

| Check | Result |
|---|---|
| Anonymous GitHub access | Repository, README, architecture and poster fetched successfully without credentials |
| Reproducibility | Fresh Git clone, Node 22.23.5 on macOS ARM64, npm ci, cached encoder files, 20 automated tests passed after updating to 00ebb7d |
| OpenAI JavaScript SDK | An unknown model routed successfully. Forced streamed lookup_order calls returned a tool ID, JSON order argument, tool_calls finish reason and usage through Gemini and Groq during integration testing. |
| Public HTTP contract | Invalid and rotated keys returned 401. Blocked content returned 403. Rate, spend and token exhaustion returned 429. Both forced provider failures returned usable SSE with usage and [DONE]. |
| Voice | Chrome sent a prerecorded spoken question to Gemini Live through its test microphone. The response identified Groq as the fallback. |
| Support | A Hindi question on the hosted app returned a Hindi order-status response. The unit suite checks that support cannot issue a payment. |
| Posters | A style request for an indigo night with gold stars produced a downloadable 1080 × 1350 PNG in Chrome. |
| Reserve model | A stubbed upstream 429 triggered a retry on Groq 20B. Pinned evaluations kept their original model. Both Groq models separately passed real chat and streamed tool checks. |

Run the commands in [the README](../README.md#verification-and-status) to repeat the automated suite and public contract probes. Live tests consume provider quota. The transcript below is the output of the public deployment probe on the release with Groq rate-limit recovery enabled.

```text
PASS 401 invalid_api_key
PASS 403 blocked_topic
PASS 429 rpm_limit
PASS 429 budget_exhausted
PASS 429 token_limit
PASS 401 invalid_api_key
PASS groq outage → gemini stream, usage and terminator
PASS gemini outage → groq stream, usage and terminator
```

## Local concurrency

The following raw summary came from `npm run benchmark` at c85657e. The benchmark uses Node 22, SQLite in memory and a simulated text stream on one machine. It measures server work before the final frame and excludes network delivery. Each request's gateway interval is calculated before computing percentiles. Subtracting the two percentile values would be incorrect.

```json
{"requests":250,"peak":50,"p95_gateway_ms":0.25595899999996163,"p95_total_ms":284.84908300000006,"p95_upstream_ms":284.74325}
```

The hosted function has different persistence and scheduling costs. These numbers cannot establish its p95 or concurrent capacity. The public workspace serializes writes to protect the mock ledger.


## Prompt evaluation

[Full scored output](live-evaluation.json) covers 64 hosted calls. Every cell uses the same 16 synthetic cases. The latency field sums per-case gateway times in milliseconds and excludes the pacing delay. The cost field uses the configured illustrative tariffs. The initial run used a different Groq model and shorter pacing. Both the model and the evaluator instructions changed before the rerun, so the rerun does not isolate the cause of the improvement. Compare v1 and v2 within the same run.

The hosted browser showed all four groups, opened 16 individual case rows, promoted v2 and then restored v1 in the test workspace.

![Hosted Prompt lab after evaluation](prompt-lab.png)

## Integration update

The 21st automated test connects the MCP SDK to the server, discovers three tools, checks report values in separate teams and confirms key rotation denies access. A hosted SDK check matched the team attached to a newly issued test key across the MCP connection. In the browser, one Overview click started a run, the resulting workspace report showed one provider fallback, and a Hindi support answer produced Hindi voice captions. Navigating away and back preserved the mute setting.
