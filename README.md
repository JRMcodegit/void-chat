# VOID — Private Peer-to-Peer Chat

> **Status: experimental prototype — transparency snapshot: 23 December 2026**  
> **Public website:** <https://jrmcodegit.github.io/void-chat/>  
> **Repository:** <https://github.com/jrmcodegit/void-chat>

VOID is an experimental browser-based, two-person text chat built around WebRTC. Its design avoids a centralized message server: participants exchange connection descriptions manually, then send messages through a WebRTC DataChannel.

**Important: VOID is not anonymous, untraceable, independently audited, or guaranteed to be free of monitoring.** The message path is encrypted by WebRTC, but the website host, credential service, STUN service, TURN relay, internet providers, browsers, and devices can still process or expose connection metadata. This document describes the current implementation and its limitations rather than making broader privacy promises.

---

## 1. Current project status

The current prototype has successfully established a chat connection between a computer using a residential Wi-Fi connection and a phone using mobile data (4G). The application has also successfully obtained temporary TURN credentials from its Cloudflare Worker.

That test confirms that the basic connection flow works in the tested environment. It is **not** a security audit, penetration test, load test, or compatibility test across all browsers and networks.

The project should be treated as experimental software. Do not rely on it as the only communication channel for emergencies, high-risk activity, or information whose exposure could cause harm.

## 2. What the current application does

- Runs in a web browser and is delivered as a static site through GitHub Pages.
- Generates a temporary display name in the form `Guest-XXXX` in the browser.
- Establishes a one-to-one WebRTC peer connection.
- Uses a WebRTC `RTCDataChannel` named `void-chat` to exchange text messages.
- Uses ordered DataChannel delivery.
- Creates an invitation (WebRTC offer) and a response (WebRTC answer) as JSON text for manual exchange between participants.
- Extracts the SHA-256 DTLS certificate fingerprints from the SDP and displays them for manual comparison.
- Requires the user to check the fingerprint-verification checkbox before the message field is enabled.
- Keeps the message list in the page's JavaScript memory; the current client does not send chat messages to the Cloudflare Worker or Coturn as application-level message records.
- Requests fresh STUN/TURN configuration from the credential Worker when a new peer connection is created.

The current client is a text chat prototype. It does not currently provide group chats, user accounts, a directory of users, file transfer, audio calls, video calls, or a centralized contact system.

## 3. Current architecture

```text
                         Static website
                    GitHub Pages (HTML/CSS/JS)
                              |
                 GET /credentials (HTTPS)
                              |
                    Cloudflare Worker
              - checks the browser Origin header
              - applies an IP-based rate limit
              - creates temporary TURN credentials
              - does not handle chat messages
                              |
                   STUN / TURN configuration
                              |
             +----------------+----------------+
             |                                 |
          Browser A                         Browser B
             |                                 |
             +------ WebRTC DataChannel -------+
                      DTLS encrypted

        If direct ICE connectivity is not usable,
        the WebRTC connection can use the Coturn relay.
```

### Components and responsibilities

| Component | Current role | What it is not |
|---|---|---|
| **GitHub Pages** | Publishes the static website (`index.html`, `style.css`, `app.js`). | It is not the chat server or a signaling server. |
| **Browser JavaScript** | Creates the nickname, obtains ICE configuration, negotiates WebRTC, displays fingerprints, and handles messages. | It is not an independently audited security boundary. |
| **Cloudflare Worker** | Serves `GET /credentials`, issues temporary TURN credentials, checks the configured Origin, and applies a rate limit. | It does not route, store, or read chat messages in the current design. |
| **Google public STUN service** | Helps a browser discover its public-facing network mapping for ICE connectivity. | It does not relay the chat payload as a TURN server does. |
| **Coturn on the project operator's HP/Q4OS server** | Provides TURN relay service when ICE selects a relay path. | It is not a message database or a signaling service. |
| **Manual exchange channel** | Carries the invitation and response JSON between participants. | It is not supplied by VOID; participants choose it themselves. |

The Worker is a small backend component, so it would be inaccurate to describe the whole project as having no backend at all. The more precise statement is: **VOID has no centralized chat-message backend or automatic signaling server; it does use a backend endpoint to issue TURN credentials.**

## 4. How a chat connection is established

1. Participant A opens VOID and creates an invitation. The browser creates a WebRTC offer and gathers ICE candidates.
2. Participant A sends the invitation JSON to participant B through a separate channel of their choice.
3. Participant B imports the offer and creates an answer. Their browser obtains its own fresh ICE configuration and gathers candidates.
4. Participant B sends the response JSON back to participant A.
5. Participant A imports the response. WebRTC completes ICE connectivity checks and establishes the DataChannel if a usable path exists.
6. Both participants should compare the displayed SHA-256 fingerprints through a separate, trusted channel before checking the verification box.
7. Once the DataChannel is open and the checkbox is selected, the message composer is enabled.

The invitation and response contain SDP and ICE candidate information. **Do not post these codes publicly.** Depending on browser and ICE policy, they can contain network addresses and other connection metadata. They are connection material, not ordinary harmless chat text.

## 5. Encryption and identity verification

### What is encrypted

WebRTC DataChannels require encryption and use DTLS for their transport. The current application sends chat text through this encrypted DataChannel. A TURN server forwards the WebRTC traffic when it is selected as the relay; it does not receive the chat as ordinary application-level plaintext when the DTLS session is operating correctly.

This is transport encryption between the two WebRTC endpoints. VOID does **not** currently implement a separate, independently audited messaging protocol such as the Signal Protocol, Double Ratchet, or a bespoke application-layer encryption system.

### Fingerprints are a manual check

The client extracts the SHA-256 DTLS certificate fingerprint from the SDP and displays the local and remote fingerprints. The checkbox does not calculate or prove that the two people compared the right values. It is a user acknowledgement that they have performed the comparison.

For meaningful protection against a person-in-the-middle during manual offer/answer exchange, participants must compare the fingerprints using a separate channel they trust. If they only exchange the invitation and response through an untrusted channel and do not independently compare fingerprints, the checkbox alone does not authenticate the other person's identity.

A fingerprint identifies the WebRTC certificate used for that connection. It does not establish a real-world identity, prove who owns a device, or prevent a compromised device or modified website from capturing messages.

## 6. Current ICE and TURN configuration

The current client obtains its ICE server list from:

`https://void-turn-auth.void-chat.workers.dev/credentials`

The Worker currently returns:

- A public STUN entry: `stun:stun.l.google.com:19302`.
- A TURN entry for the operator-managed Coturn host on port `3478`, using UDP and TCP transports.
- A temporary username and credential compatible with Coturn's TURN REST authentication mechanism.

The Coturn server is configured with secret-based authentication (`use-auth-secret` and `static-auth-secret`). The shared secret is held as a Cloudflare Worker Secret and in the Coturn server configuration; it must never be committed to the public repository or placed in frontend JavaScript.

Current credential behavior:

- The Worker generates a temporary username containing an expiration timestamp and a random identifier.
- The password is derived using HMAC-SHA1 with the shared secret, as expected by the Coturn TURN REST credential mechanism.
- The configured lifetime is 24 hours.
- The browser requests credentials when it creates a new `RTCPeerConnection` for an offer or answer.
- The current client does not implement a separate in-session credential refresh loop. A new negotiation obtains a new credential pair.

### Current transport limitations

- The Worker currently advertises TURN on port `3478` over UDP and TCP.
- TURN over TLS (`turns:`), normally configured on a separate TLS listener, has **not** been configured in the current Worker/Coturn setup.
- Coturn's current configuration disables its TLS and DTLS listeners (`no-tls` / `no-dtls`). This does not disable the DTLS encryption used by the WebRTC DataChannel itself; it means the client-to-TURN transport is not wrapped in TURN/TLS.
- The Coturn relay port range configured for this deployment is UDP `49160–49200`; the router/firewall must continue forwarding the required ports to the HP server.
- The public TURN host is configured in the Worker deployment configuration. Its current address is intentionally not repeated in this README to avoid unnecessarily publishing the operator's residential network endpoint.

### ICE policy: direct connectivity is allowed

The current client uses:

```js
iceTransportPolicy: "all"
```

This allows WebRTC to use an available direct path or a TURN relay path. It usually reduces relay bandwidth and can improve connectivity, but it has a privacy trade-off: direct ICE candidates can reveal network information, including a participant's public IP address, to the other participant depending on browser and network behavior.

For a stricter IP-hiding mode between participants, `iceTransportPolicy: "relay"` can be used. That forces the WebRTC connection to use relay candidates, provided both sides can reach a working TURN service. It increases bandwidth and makes the service more dependent on the Coturn host. The current published client configuration is `all`, not `relay`.

## 7. Privacy: what each party can potentially observe

The following is the honest privacy boundary of the current design. It distinguishes message content from connection metadata.

| Party / service | What it can potentially observe | What the current design does not send it |
|---|---|---|
| **GitHub Pages / hosting infrastructure** | Requests for the website's static files, source IP and normal web-delivery metadata processed by the host/CDN. | The current client code does not send chat messages to GitHub Pages as a chat API. |
| **Cloudflare Worker / platform** | The credential request, source IP available through Cloudflare request metadata, request time, route, Origin header, response status, and rate-limit activity. Platform logging/observability settings may also process request metadata. | The Worker code does not receive the chat message text, chat history, or SDP invitation/response bodies. |
| **Google STUN service** | STUN requests and the network source address/port and timing needed to respond to them. | It is not sent the chat message text by the current application. |
| **Coturn operator / host** | TURN allocations, connecting network endpoints, IP addresses, ports, timing, duration, traffic volume, and authentication/accounting metadata. The relay forwards encrypted WebRTC packets. | It should not see chat plaintext from a correctly established DTLS-protected DataChannel. |
| **Other participant** | The information in the SDP and ICE candidates they receive, plus anything the user sends in chat. With `iceTransportPolicy: "all"`, candidates may reveal public network addresses. | The application does not automatically reveal a verified civil identity; the random guest nickname is not an identity proof. |
| **Internet access providers / network operators** | Connection endpoints, timing, traffic volume, and protocol metadata visible on their network path. | DTLS is intended to prevent passive network observers from reading DataChannel payloads. |
| **The user's device, browser, extensions, and operating system** | The plaintext while the user types, receives, or displays messages; local screen contents and browser process memory. | VOID cannot protect a device that is compromised or monitored locally. |

### Important details

- **No account does not mean no metadata.** A guest nickname is not a real identity, but network connections still have IP addresses and timing information.
- **CORS is not authentication.** The Worker checks the `Origin` header to control browser access from the configured website. A non-browser client can forge an Origin header. The rate limiter is an abuse-reduction measure, not proof that a caller is a legitimate VOID user.
- **Temporary credentials are visible to the browser that requests them.** They are short-lived and derived from a server-side secret, but they are not secret from the user/device receiving them. Do not treat them as permanent account credentials.
- **The Worker uses the source IP as the rate-limit key.** Users behind the same NAT may share a limit; attackers using many source IPs may evade a per-IP limit.
- **Cloudflare is still a third-party service.** Keeping the shared TURN secret in a Worker Secret prevents it from being shipped in the public JavaScript, but it does not make credential requests invisible to Cloudflare.
- **The public STUN service is third-party infrastructure.** Its use means STUN packets are sent to Google-operated infrastructure. The project does not control that service's logs or retention.
- **The self-hosted TURN server is not invisible.** The operator and the network hosting it can observe relay metadata. Self-hosting changes who operates the relay; it does not eliminate metadata.

## 8. Storage and logging

### Chat messages

The inspected client stores messages in a JavaScript array and renders them in the current page. It does not write chat history to `localStorage`, `sessionStorage`, IndexedDB, or a project database in the inspected `app.js`. The message array is cleared when the page context is closed or refreshed; the Clear action removes the messages from the current view/state.

This does not guarantee forensic erasure from device memory, browser processes, operating-system swap, backups, screenshots, screen recordings, extensions, crash reports, or a compromised endpoint.

### Application telemetry

The inspected `app.js` contains console diagnostics for WebRTC signaling, ICE gathering, ICE connection, connection state, candidate errors, and DataChannel open/close/error events. These diagnostics are intended for local debugging. The inspected client code does not include a chat analytics SDK or a remote message-logging endpoint.

**Scope limitation:** this review covers the current client JavaScript and the Worker source/configuration that were used for the deployment. The complete `index.html`, `style.css`, GitHub Actions/deployment configuration, repository settings, browser environment, and hosting-provider internal logging have not been independently audited here. Do not interpret the absence of a logger in `app.js` as proof that every layer of the service has zero logs.

### Cloudflare Worker logging

The Worker source does not call `console.log` or write requests to a project database. However, Cloudflare provides platform-level observability and request logging features. The deployed Worker’s current dashboard settings must be checked directly before making any claim that platform logs are disabled or not retained. Cloudflare's documentation explains that Worker logs can contain request details and metadata, and that IP-related headers can remain present in logs.

### Coturn logs

Coturn can produce operational and authentication logs. The current service configuration has not been independently audited for log destinations, retention, rotation, backups, or access controls. The operator should inspect the Coturn configuration, systemd journal, syslog, and server backup policy before claiming that relay metadata is never retained.

## 9. Current protections and current gaps

### Present in the current prototype

- WebRTC DataChannel transport encryption through DTLS.
- Manual exchange of offer/answer instead of a central signaling database.
- Manual display and comparison workflow for DTLS SHA-256 fingerprints.
- No user account system or central chat-history database.
- Temporary TURN credentials with a 24-hour lifetime.
- The permanent TURN shared secret is kept server-side, not in the public frontend.
- Worker CORS check for the configured GitHub Pages origin.
- Worker rate limit configured at 30 credential requests per 60 seconds per source IP.
- TURN relay testing between a residential Wi-Fi network and a mobile-data network.

### Not yet implemented, not verified, or not guaranteed

- No independent security audit, penetration test, or formal threat model.
- No guarantee of anonymity, untraceability, or zero metadata collection.
- No automatic identity verification; users must compare fingerprints out of band.
- No automatic protection against a malicious or compromised GitHub account, repository, deployment pipeline, browser, or device.
- No relay-only default; current policy is `all`, so direct candidates may be used and may reveal public IP information to the peer.
- No TURN over TLS listener in the current deployment.
- No automatic refresh of TURN credentials during an already established peer connection.
- No strong user authentication or proof-of-human mechanism for the public credential endpoint.
- No globally strict quota or robust abuse-prevention system; the per-IP limiter is only an initial safeguard.
- No documented retention policy or completed log audit for Cloudflare platform logs, Coturn logs, or hosting-provider metadata.
- No verified capacity, DDoS-resilience, availability, or large-scale concurrency testing.
- No reviewed security headers, content-security policy, dependency lock/audit policy, or reproducible release pipeline documented here.
- No license was verified in the files reviewed for this snapshot. Add a `LICENSE` file before presenting the repository as open source with a specific reuse license. A public repository alone does not grant permission to reuse code.

## 10. Recommendations before a wider public launch

1. Review and explicitly configure Cloudflare Worker observability/logging settings; document what is enabled and what metadata may be retained.
2. Review Coturn logs, systemd/journal retention, log rotation, backups, firewall rules, bandwidth limits, allocation limits, and abuse response.
3. Decide whether the default should remain `iceTransportPolicy: "all"` or become `"relay"`. Explain the privacy and bandwidth trade-off to users.
4. Consider TURN over TLS and a valid certificate, while recognizing that TLS to the relay does not hide relay metadata from the relay operator.
5. Audit `index.html` and `style.css` for external scripts, fonts, analytics, trackers, and unnecessary third-party requests.
6. Add a Content Security Policy and other appropriate security headers where the hosting setup allows it.
7. Review fingerprint UX so users understand that the checkbox is a manual acknowledgement and not automatic identity verification.
8. Add tests for invalid offers/answers, expired credentials, TURN unavailable, network changes, reconnects, browser compatibility, and message handling.
9. Add a clear license, contribution guidelines, a security reporting process, and a public change log.
10. Publish a threat model that explains which adversaries VOID is designed to resist and which it is not.

## 11. Developer and deployment layout

The website is a static frontend. The expected website files are:

```text
void-chat/
├── index.html
├── style.css
├── app.js
└── README.md
```

The credential issuer is a separate Cloudflare Worker project, not part of the browser's chat-message path:

```text
void-turn-auth/
├── package.json
├── wrangler.jsonc
└── src/
    └── index.js
```

The Worker deployment configuration includes the allowed website origin, the TURN host, and the rate-limit binding. The shared secret is added separately as a Cloudflare Secret and configured on Coturn; it must not be placed in `wrangler.jsonc`, `app.js`, or any public file.

### Important deployment notes

- GitHub Pages publishes public static files. Never commit `TURN_SHARED_SECRET`, private credentials, server passwords, or local network configuration to the website repository.
- The Worker credential endpoint must remain compatible with the JSON response expected by `getIceServers()` in `app.js`.
- The current Worker endpoint is `https://void-turn-auth.void-chat.workers.dev/credentials`.
- The configured TURN host is static in the Worker deployment settings. If the operator's public IP changes, the Worker configuration must be updated or a maintained DNS name should be used.
- Keep the Worker project separate from the public frontend repository if that makes it easier to prevent accidental publication of secrets and deployment-only files.

## 12. Privacy statement

VOID aims to minimize centralized handling of message content. In the current design, chat messages travel over a WebRTC DataChannel and are not sent to the credential Worker as chat records. There is no centralized message history database or automatic signaling server.

However, **VOID does not currently guarantee that users cannot be identified, that network metadata is not collected, that no provider can monitor connection activity, or that the application is free from all tracking across every delivery layer**. GitHub Pages, Cloudflare, the STUN service, Coturn, internet providers, browsers, and devices each have different visibility into requests or network activity.

The project will only make stronger privacy claims after the relevant code, deployment settings, logging behavior, and operational practices have been audited and documented.

## 13. Technical references

- [MDN — Using WebRTC data channels](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Using_data_channels) — DataChannel behavior and DTLS transport encryption.
- [MDN — WebRTC connectivity](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Connectivity) — signaling, SDP, ICE candidates, and connectivity paths.
- [IETF RFC 8656 — TURN](https://www.rfc-editor.org/rfc/rfc8656.html) — TURN relay protocol.
- [Coturn configuration](https://github.com/coturn/coturn/blob/master/docker/coturn/turnserver.conf) — `use-auth-secret` and TURN REST authentication configuration.
- [Cloudflare Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) — platform logging and request metadata.
- [GitHub Pages documentation](https://docs.github.com/en/pages) — static site publishing.

---

## 14. Disclaimer

VOID is provided as an experimental open-source project **without warranty**. It is not a substitute for a professionally reviewed secure-messaging system. Use it with an understanding of the limitations described above, and do not assume that the project provides anonymity or protection against a compromised device, malicious code delivery, traffic analysis, or a capable network observer.
