# Security Policy

## Reporting a vulnerability

Please do not open public issues for security vulnerabilities. Report them
privately instead — on GitHub, use the repository's **Security** tab and choose
**Report a vulnerability** (private vulnerability reporting), or contact a
maintainer directly.

Please include:

- what the issue is, and its impact,
- steps to reproduce (a proof-of-concept if you have one),
- the affected component (Soroban contracts / Next.js app / Stellar runtime / API) and network.

We aim to acknowledge reports within 72 hours and to keep you updated on
remediation.

## Scope notes

- Stellar Testnet deployments hold no real funds — but logic bugs in Soroban
  contracts or transaction builders are still valuable reports.
- Never test against Stellar Mainnet contracts or other users' funds.
- If you find a leaked key or secret in the repository, report it privately;
  do not use it.
