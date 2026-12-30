# Optional provider evaluation

The command measures one next-tool decision per synthetic room search. It sends an OpenAI-compatible Chat Completions request with the same tool-call format used by the official browser runtime. It checks the chosen room against the fixture. It does not measure an end-to-end agent run.

## Preview

```sh
npm run evaluate:live
```

The default is a dry run with at most five requests planned and zero network calls. The default URL and model come from the pinned site's manifest and network. Set `AGENTJIT_PROVIDER_URL` to an HTTPS API base such as `https://api.openai.com/v1` and `AGENTJIT_MODEL` to a compatible model if needed. The fixture contains ten fresh-data cases, so the request count is capped at ten even if the configured limit is larger.

## Authorize a run

Only run with `--execute` after approving the provider and budget. Set these values in the current process environment.

| Variable | Meaning |
| --- | --- |
| `AGENTJIT_PROVIDER_KEY` | Provider credential, supplied through a secure prompt or secret manager |
| `AGENTJIT_LIVE_LIMIT` | Maximum requests, default 5 |
| `AGENTJIT_INPUT_USD_PER_MILLION` | Current input price per million tokens |
| `AGENTJIT_OUTPUT_USD_PER_MILLION` | Current output price per million tokens |
| `AGENTJIT_MAX_USD` | Approved estimated spending limit |

For PowerShell, a secure prompt can populate the process environment without placing the key in shell history.

```powershell
$secret = Read-Host "Provider key" -AsSecureString
$env:AGENTJIT_PROVIDER_KEY = [System.Net.NetworkCredential]::new("", $secret).Password
$env:AGENTJIT_LIVE_LIMIT = "5"
# Set the three price and budget variables to the values you approved.
npm run evaluate:live
# Only after reviewing the estimate and authorizing charges:
npm run evaluate:live -- --execute
Remove-Item Env:AGENTJIT_PROVIDER_KEY
Remove-Variable secret
```

The command refuses execution without a key, positive rates and a sufficient explicit budget. It prints the estimate before the first request. The estimate uses UTF-8 request bytes plus a framing allowance and at most 128 output tokens per request. Provider tokenization, pricing and billing may differ. Set a provider-side spending limit as well. There are no automatic retries or redirects. A failed request stops the run.

Results go to the ignored `benchmarks/results/live-latest.json`. Only the selected room correctness, status and provider-reported token counts are retained. Missing usage stays absent. No live run was authorized or performed for this release.
