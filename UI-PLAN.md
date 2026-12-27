# Tomato Switchboard · Product and interface plan

**Design test** — A reviewer should understand the customer problem, trigger a failure and find proof of the refund without reading setup instructions. A platform engineer should be able to trace that same request and explain routing, time and cost.

## The user journey

1. **Overview** opens with the ₹349 incident, an original courier illustration and one prominent action. The gateway metrics follow it. Sample day illustrates the visual design. My traffic is computed from the selected team's recorded requests. Keep the source visible at all times.
2. **Incident lab** pairs an order and a Hindi message with a request timeline. Use real product nouns such as order, refund and receipt. Show the payment amount separately from inference spend. On phone, move the customer controls above the timeline and bring results into view on completion.
3. **Compare two runs** repeats the same order in separate ledgers. Mark the outcome successful only when payment count, amount, retry status and route match the expected scenario in each run. Give retries the same visual importance as initial attempts.
4. **Traces** provides the evidence. Filter failures or fallbacks and select a row for metadata. Preserve timestamps, provider, usage and request IDs. Never save the original phone number in traces.
5. **Playground** lets reviewers change the provider, force a failure, test a paraphrase and try mixed-script PII. A useful extra test is to create another team and send the same FAQ. It should miss the cache.
6. **Prompt lab** shows version text and a four-cell experiment with case details. Distinguish a measured provider run from a simulator test. Next iteration should show a case-by-case change view and block unsafe promotions after safety evals exist.
7. **Teams & keys** and **Gateway settings** separate infrequent, higher-risk actions from observation. Confirm a key replacement and display its value once. Show team identity in the header before any configuration change.

## Design system

| Element | Implementation | Why |
|---|---|---|
| Brand | Original skewed tomato wordmark, courier on a red scooter, small AI badge | Evokes Indian food delivery without borrowing another company's graphics |
| Color | Tomato red #DB263F, ink #202029, canvas #FAFAFB, pale peach hero | Primary action remains easy to find. Red also signals a failed attempt, paired with text. |
| Typography | Local Plus Jakarta Sans headings, Inter controls, tabular metrics and monospace IDs | Strong hierarchy and comparable costs. Device fonts support Hindi. |
| Information | 224px desktop sidebar, constrained content width, two-column work area, mobile drawer and stacked panels | Keep business context visible beside machine evidence |
| State | Amber simulator badge, labeled sample switch, explicit idle, working, failed and empty states | Distinguish an outage from an empty team and a simulation from real traffic |
| Motion | Brief hover transitions and reduced-motion support | Avoid unnecessary animation in incident analysis |

## Judge walkthrough

Start in the incident lab. Choose T-1042, Gemini and Provider outage. Run it, open the attempts, then retry twice. Show a single payment. Switch to T-1043 and explain that the order was already refunded. Run the paired comparison. Reset T-1042 and choose Lose confirmation. Check the receipt, then retry. Finish in Traces and open the request with the fallback. Demonstrate an FAQ hit and switch teams to show isolation.

## Production review still required

- Test physical iOS Safari and Android Chrome, keyboard-only navigation, focus return, screen readers, 200% zoom and contrast. Current verification covers desktop Chrome and mobile viewport emulation.
- Preserve form drafts and request history through failures, add per-field errors, provider health checks and expiry messaging. Use linked trace IDs in the paired report and a searchable trace drawer.
- Replace anonymous sandbox sessions with authenticated roles for a private deployment. Require explicit authorization for key administration. Enforce tenant limits outside the UI.
- Replace synthetic examples with observed traffic for any judging claim. Keep the sample switch available for design inspection only.

## Delivered interaction details

The incident lab pairs a bilingual support conversation with an event stream. Actionable evidence includes a copyable redacted terminal, trace links and a separate mock payment ledger. The header team menu links directly to support and team management. A voice waveform follows playback. Microphone capture begins only after a separate choice. The console and support text work without voice.

The poster dialog renders a preview and downloads a 1080 × 1350 PNG. The optional AI style input changes palette and decoration while keeping ledger totals intact. The prompt comparison highlights new instructions and shows improved and regressed cases for each provider after a full run.

## Developer experience

The Overview action starts a single run. Direct navigation opens the lab in its current state. Voice reads support replies and incident updates until switched off. The team menu links to support. Workspace help is searchable by topic. Developer guide provides current-origin endpoints, copyable client examples, a live read-only MCP explorer and troubleshooting instructions.
