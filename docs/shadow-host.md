# Existing agent baseline

For an existing host agent, `shadowAgainstHost` accepts a trusted
`HostBaseline` with an ID, behavior version, declared read tools and a callback.
The callback receives task input and a restricted read function. Each read
validates arguments, checks permission and compares the live contract with its
reviewed descriptor before dispatch. The candidate uses its persisted program
seal and the same permission boundary. The comparison returns both outputs and
a match result.

Use `sealHostBaseline` during review and persist its fingerprint with the
baseline version. Update the version and review it when baseline behavior
changes. The callback is trusted host code and must have no ambient write,
network or model capabilities. JavaScript callbacks cannot be sandboxed by
this API. The host must supply an isolated read-only implementation if those
capabilities would otherwise be available. Shadow execution never activates
the candidate.
