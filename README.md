# VOID — Anonymous P2P Chat

A browser-to-browser chat prototype built with HTML, CSS, JavaScript, and native browser APIs.

## Features

- Direct communication through a WebRTC DataChannel.
- Manual signaling by exchanging JSON offer and answer codes.
- No signaling server.
- No STUN or TURN servers configured.
- No database or persistent message storage.
- Messages are kept only in the page’s memory.
- WebRTC transport encryption through DTLS.
- Manual fingerprint comparison before the message composer is enabled.

## Project structure

```text
void-chat/
├── index.html
├── style.css
├── app.js
└── README.md
```

## Run locally

WebRTC and the Clipboard API require a secure context. Use `localhost` during development or host the three files on a static HTTPS website.

Open the folder in VS Code and run it with a local development server you already have available. The project itself requires no installation, build step, or package manager.

You can also open `index.html` directly to preview the interface, but some browser APIs may not work correctly under `file://`.

## Connect two people

### Person A — starts the conversation

1. Open the website.
2. Under **Start a conversation**, select **Generate invitation**.
3. Copy the complete JSON code and send it to Person B through a separate channel.

### Person B — responds

1. Open the same website.
2. Under **Join a conversation**, paste the invitation.
3. Select **Generate response**.
4. Copy the complete JSON response and send it back to Person A.

### Person A — completes the connection

1. Paste the response you received.
2. Select **Connect**.
3. Wait until the channel status changes to connected.

### Both people — verify the connection

1. Each person copies their own fingerprint.
2. Exchange fingerprints through an independent, trusted channel (for example, a voice call).
3. Compare the peer fingerprint displayed in your chat with the fingerprint the other person reads from their own screen.
4. Enable the verification checkbox only after the fingerprints match.

Sending messages remains disabled until this manual confirmation is checked.

## Privacy and security limitations

- **Absolute anonymity is not guaranteed.** Browsers and networks can still expose metadata to internet providers, network operators, browser vendors, and other parties.
- **Peer-to-peer connections can expose network information.** This project does not query STUN or TURN services, but local ICE candidates may still reveal network information to the peer. mDNS address obfuscation varies by browser and configuration.
- **Connectivity is limited.** NAT, carrier-grade NAT (CGNAT), firewalls, and corporate network policies may prevent a direct connection without STUN or TURN.
- **Manual verification matters.** DTLS encrypts the channel, but exchanging offer and answer codes does not, by itself, authenticate the other person’s identity. Compare fingerprints through an independent trusted channel.
- **No message history is retained by the app.** Reloading or closing the page clears the messages displayed in the interface. This does not control browser, operating-system, screen-capture, or network-level records outside the app.
- **The other participant can record messages.** They can copy, photograph, or otherwise preserve anything displayed to them.
- **Not security-audited.** This is an early prototype, not an audited product for high-risk communications.

## External dependencies

None. The project does not load third-party JavaScript, frameworks, external APIs, web fonts, backend services, databases, STUN servers, or TURN servers.
