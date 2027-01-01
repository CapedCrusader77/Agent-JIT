# Live evaluation V3

The V3 harness compares the official browser agent, literal replay, parameterized replay and AgentJIT v2 on the two local demonstrations. The older `evaluate:live` command remains available for its single next-tool decision experiment. The deterministic 120-case suite remains unchanged.

## Preview

```sh
npm run evaluate:live:v3
```

This command makes no provider requests and requires no credentials. It prints the configured model, origin, limits and a conservative maximum estimate when prices are configured. The default provider URL and model come from the pinned Agentic Web guesthouse configuration. Other OpenAI-compatible HTTPS Chat Completions endpoints may be configured.

## Configure an authorized run

### Local Ollama

Install [Ollama](https://docs.ollama.com/quickstart) and pull a local model with tool support. For example, `ollama pull qwen3:4b-instruct`. Quit any existing Ollama server, then start a new server with cloud features disabled. In a separate PowerShell window, run the following commands.

```powershell
$env:OLLAMA_NO_CLOUD = "1"
$env:OLLAMA_CONTEXT_LENGTH = "8192"
ollama serve
```

The V3 local mode accepts only `http://127.0.0.1:11434/v1` and rejects model names containing `cloud`. Before each inference request it also requires `GET /api/status` to report `cloud.disabled: true`. Use an Ollama version that supports this endpoint. The controller connects directly to loopback without using environment proxies. If the status endpoint is unavailable or cloud is enabled, inference is refused. The agent sends tool definitions and conversation history, so allocate at least 8192 context tokens and increase the setting if the model reports a context overflow. Larger contexts require additional memory. The isolated evaluation page extends its top-level turn deadline for Ollama to accommodate multiple requests, with a 30-minute ceiling. Closing or aborting the browser turn cancels outstanding requests.

```powershell
$env:AGENTJIT_PROVIDER_MODE = "ollama"
$env:AGENTJIT_MODEL = "qwen3:4b-instruct"
$env:AGENTJIT_LIVE_LIMIT = "10"
# Optional, for slower CPU inference. Default 600 seconds, maximum 1800.
$env:AGENTJIT_OLLAMA_TIMEOUT_SECONDS = "600"
Remove-Item Env:AGENTJIT_PROVIDER_URL -ErrorAction SilentlyContinue
npm run evaluate:live:v3
# Explicitly start local inference after reviewing the preview.
npm run evaluate:live:v3 -- --execute
```

Local mode requires no API key or paid token rates. The report records zero API charges and still enforces the request limit. Hardware, electricity and model download costs are outside that estimate. Reports identify the Ollama provider mode. The older `evaluate:live` command uses the HTTPS provider configuration.

### HTTPS providers

Set the following variables in the current process. Use a secret manager or secure prompt for the key. Use current prices for the selected model.

| Variable | Meaning |
| --- | --- |
| `AGENTJIT_PROVIDER_URL` | Optional HTTPS API base, without credentials, query or fragment |
| `AGENTJIT_MODEL` | Optional model identifier |
| `AGENTJIT_PROVIDER_KEY` | Provider key, held in the Node process |
| `AGENTJIT_MAX_TASKS` | Task limit, 1–20, default 4 |
| `AGENTJIT_LIVE_LIMIT` | Maximum provider requests, 1–200, default 10 |
| `AGENTJIT_INPUT_USD_PER_MILLION` | Current input price |
| `AGENTJIT_OUTPUT_USD_PER_MILLION` | Current output price |
| `AGENTJIT_MAX_USD` | Explicit approved estimated spend ceiling |

For PowerShell, enter the key securely and set the other values to the provider, prices and limits you have approved.

```powershell
$secret = Read-Host "Provider key" -AsSecureString
$env:AGENTJIT_PROVIDER_KEY = [System.Net.NetworkCredential]::new("", $secret).Password
$env:AGENTJIT_MAX_TASKS = "4"
$env:AGENTJIT_LIVE_LIMIT = "10"
# Set AGENTJIT_PROVIDER_URL, AGENTJIT_MODEL, both price variables and AGENTJIT_MAX_USD.
npm run evaluate:live:v3
# Only after reviewing the estimate and explicitly approving the charges:
npm run evaluate:live:v3 -- --execute
Remove-Item Env:AGENTJIT_PROVIDER_KEY
Remove-Variable secret
```

HTTPS execution requires a key, positive prices and a positive budget. The Node controller checks the request limit and reserves a conservative byte-based input estimate plus 512 output tokens before each request. It reconciles higher provider-reported usage and stops on an overage. A single provider response may exceed the estimate, and provider billing may differ. Set a provider-side spending limit as well. HTTPS requests time out after 60 seconds. Ollama requests use the configurable local timeout. Redirects are rejected, and the harness does not retry. Ctrl+C stops further requests and preserves the last completed report.

The provider key stays in Node. The browser and local server receive a scrubbed environment. The browser talks to an intercepted local endpoint, and only the standard agent method can request a provider completion. Native writes and peer contact are denied. Use the local Chrome installation and stop other demos using the configured ports first. The harness defaults to separate loopback origins on ports 18080 and 18081. Set the two AgentJIT origin variables to change them.

## Dataset and methods

The versioned dataset in `benchmarks/live-dataset.ts` contains 20 tasks, alternating guesthouse and tours. Dates are relative to the UTC run date and the report records its timestamp. Categories cover normal tasks, changed inventory, changed prices, different inputs, empty results, ties, invalid inputs, tool failures, denied permissions and unsupported requests. Controlled changes are applied to local read receipts for every method. Browser contexts are isolated per task and method. Unsupported writes are outside the compiled read contract.

AgentJIT compiles the existing reviewed synthetic training examples and validates the inferred program against separate native-site reads before evaluation. These training examples are distinct from the evaluation inputs. Native validation and compilation time are recorded separately from task execution. No model is used for this training. Literal replay uses the recorded native input and fixed arguments. Parameterized replay binds task input while keeping recorded result-dependent choices fixed. Both perform fresh reviewed native reads. AgentJIT infers selection from the fresh result. The standard agent uses the official runtime and actual provider responses through the controller.

## Interpretation

Reports distinguish completed tasks, safe rejections, failures, compilation rejections, not-applicable and interrupted cases. Correctness includes safe rejections, while completion counts successful tasks. The denominator is the applicable, non-interrupted rows for each method. A standard agent must return the requested structured result and use the matching native inputs.

Token counts come from provider usage. Missing counts and costs remain unavailable. Estimated cost uses the configured per-million rates. Means omit missing values and include sample counts. Savings compare only matching task IDs with measurements on both sides. Latency change is method latency minus standard latency. Time break-even divides combined training and compilation time by mean matched time saved when positive. Cost break-even excludes local compute charges and is zero when positive runtime savings can repay the zero model-training cost. These are estimates. The report includes Wilson 95% intervals for correctness. P95 requires at least 20 applicable observations and may be unavailable for methods with fewer applicable tasks. Small samples and single runs limit conclusions.

## Artifacts

The command writes ignored `benchmarks/results/live-v3-latest.json`, `live-v3-latest.md` and `live-v3-summary.json`. A partial report is saved before startup and after each row. The summary JSON contains derived aggregates. Benchmark Lab imports the validated report locally and can export JSON or Markdown. Imported provenance remains unverified. Scripted smoke reports use a separate `live-v3-test` prefix and are labeled test data. No prompts, provider keys or unrestricted provider responses are saved.

### Recorded local Ollama sample

The [raw live report](../benchmarks/published/ollama-qwen3-4b-sample.json) records one `guesthouse-normal` task with `qwen3:4b-instruct` on Ollama 0.40.26. The model layer SHA-256 was `85e4a5b7b8ef0e48af0e8658f5aaab9c2324c76c1641493f4d1e25fce54b18b9`. The report identifies the code commit and records the measured values.

| Method | Outcome | Model requests | Reported tokens | Latency |
| --- | --- | ---: | ---: | ---: |
| Standard agent | Completed | 4 | 19,124 | 196.8 s |
| Literal replay | Failed correctness check | 0 | 0 | 1.62 s |
| Parameterized replay | Failed correctness check | 0 | 0 | 1.40 s |
| AgentJIT | Completed | 0 | 0 | 1.39 s |

This is one local observation. It does not establish general accuracy or speed. Ollama sampling and hardware can change results. API cost is zero in local mode and excludes hardware and electricity. To repeat the sample, start the cloud-disabled server as above, then use the following commands.

```powershell
ollama pull qwen3:4b-instruct
$env:AGENTJIT_PROVIDER_MODE = "ollama"
$env:AGENTJIT_MODEL = "qwen3:4b-instruct"
$env:AGENTJIT_MAX_TASKS = "1"
$env:AGENTJIT_LIVE_LIMIT = "4"
$env:AGENTJIT_OLLAMA_TIMEOUT_SECONDS = "600"
Remove-Item Env:AGENTJIT_PROVIDER_URL -ErrorAction SilentlyContinue
npm run evaluate:live:v3
npm run evaluate:live:v3 -- --execute
```

## Verification

```sh
npm run check
npm test
npm run test:live:smoke
npm run build
npm run evaluate
npm run evaluate:compare
npm run evaluate:live:v3
npm run test:browser -- --workers=1
npm run conformance
```

The smoke test uses an injected scripted provider and local native reads. It establishes integration behavior and supplies no live model performance evidence. Real provider quality, latency and billing remain unmeasured until an authorized run.
