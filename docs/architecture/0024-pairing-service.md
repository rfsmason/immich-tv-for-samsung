# 0024 - The pairing service

## Context

Milestone 19 asks for a way to connect a TV without typing a long API key with the remote: the TV shows a code or QR code, the person signs in on a phone, and the TV receives its credentials. The project brief sets an order: a native Immich mechanism first, then local pairing, and only then a small broker, which must be self-hostable, keep no credentials, and never carry Immich traffic.

What was checked (1 December 2026):

- **Immich 3.4.2 (current release)** has no device-pairing flow. Signing in on a phone and handing the result to another device isn't supported.
- **Immich `main` (v4.0.0, alpha)** adds `POST /auth/code` and `POST /auth/exchange`: a signed-in browser creates a one-time code for a PKCE challenge, and the other side exchanges it for a session. Its only use today is the mobile app's passkey sign-in, which receives the code through an `app.immich://` link on the same phone. A TV can't receive such a link, and the code is too long to type, so it still needs a way to reach the TV. It also gives a full session, where the app wants a read-only API key, and it needs a v4 server.
- **Local pairing.** A Tizen web app can't accept connections, and a phone's browser can't reach the TV, so phone and TV can't talk directly.
- **Prior art.** Immich Power Tools, a separate project many Immich users run beside Immich, signs people in with their Immich email and password (its server calls `POST /api/auth/login`) or Immich's OAuth.

## Decision

- **A small service in this repository, `pair-service/`**, run by the Immich owner beside Immich, at the same address under `/tv-pair`. It is optional: a server without it is set up with an API key as before.
- **It creates a read-only key per TV.** After the phone signs in (`POST /api/auth/login`), the service creates an API key with exactly the permissions in README.md's "Required API key permissions" (a test keeps the two lists in step), named "Immich TV – <TV name>", and signs the session out. People who don't use a password paste an API key instead, which the service checks with `GET /api/users/me`.
- **The TV polls; the phone approves.** The TV starts a pairing and gets a secret it alone polls with, a short code, and a QR link carrying a separate token. The phone uses the link or code to approve. The key is given to the TV once, then forgotten. Protocol: `pair-service/README.md`.
- **Nothing is stored.** Pairings live in memory for at most 10 minutes; nothing is written to disk or logged beyond "started", "approved" and "collected".
- **Found from the server address.** A TV looks for the service at `<server>/tv-pair` (a reverse proxy routing that path beside Immich: Traefik, nginx, Caddy, Nginx Proxy Manager, Cloudflare Tunnel), then at `http://<server host>:2284/tv-pair` (no reverse proxy). Without either, nothing changes: the server address and an API key, as before.
- **Node with no dependencies.** Node 22's built-in HTTP server and type stripping run the TypeScript directly, so the image is `node:22-alpine` plus the service's own files.

## Consequences

- This is the self-hosted broker of the brief, deployed next to Immich by the person who owns it. The password passes through the service once, as it does in Immich Power Tools; the service is part of the same installation as Immich, so this adds no new party. A hosted public broker would need the end-to-end encrypted design the brief describes, and isn't part of this decision.
- The TV side (finding `<server>/tv-pair/api/info`, showing the code and QR code, polling) and account profiles are separate changes.
- Publishing a Docker image is left to the project's release process; until then, people build it from `pair-service/`.
- When Immich's own device sign-in reaches a release, the service could use it instead of a password, without changing what the TV sees.
