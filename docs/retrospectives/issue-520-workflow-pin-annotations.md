# Workflow pin annotation audit

Related to the [Ledger 9 release migration #520](https://github.com/midnightntwrk/midnight-did/issues/520).

GitHub code scanning reported 20 version mismatches on the release source.
The committed action hashes resolve to the upstream release tags for
`actions/checkout` v6.1.0 and `actions/setup-node` v6.5.0. Update the pin
annotations to those exact tags. The action hashes and the parsed YAML are
identical before and after the change.

The scanner also emits notes for the repository's relative composite-action
references. These use the action from the checked-out source tree after
checkout. Review a syntax migration separately from this annotation change.

When a bot updates an action hash, require the accompanying tag annotation
to resolve to the same upstream commit.
