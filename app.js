(() => {
  "use strict";


  // WebRTC ICE configuration
  const ICE_SERVERS = [
    // Public STUN server (for testing)
    {
      urls: "stun:stun.l.google.com:19302"
    },

    // TURN over UDP
    {
      urls: "turn:YOUR_TURN_SERVER:3478?transport=udp",
      username: "YOUR_TURN_USERNAME",
      credential: "YOUR_TURN_PASSWORD"
    },

    // TURN over TCP
    {
      urls: "turn:YOUR_TURN_SERVER:3478?transport=tcp",
      username: "YOUR_TURN_USERNAME",
      credential: "YOUR_TURN_PASSWORD"
    },

    // TURN over TLS
    {
      urls: "turns:YOUR_TURN_SERVER:5349?transport=tcp",
      username: "YOUR_TURN_USERNAME",
      credential: "YOUR_TURN_PASSWORD"
    }
  ];
  const $ = (id) => document.getElementById(id);
  const state = {
    pc: null,
    channel: null,
    role: null,
    localFingerprint: "",
    remoteFingerprint: "",
    verified: false,
    messages: []
  };

  const nickname = `Guest-${randomCode(4)}`;
  $("nickname").textContent = nickname;

  function randomCode(length) {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => alphabet[b % alphabet.length]).join("");
  }

  function setStatus(text, connected = false) {
    $("connectionStatus").textContent = text;
    $("statusDot").classList.toggle("connected", connected);
    $("peerState").textContent = text;
  }

  function showError(message) {
    $("errorBox").textContent = message;
    $("errorBox").classList.remove("hidden");
  }

  function clearError() {
    $("errorBox").textContent = "";
    $("errorBox").classList.add("hidden");
  }

  function setBusy(button, busy, label) {
    button.disabled = busy;
    if (label) button.textContent = busy ? "Working..." : label;
  }

  function parseFingerprint(sdp) {
    const match = sdp && sdp.match(/^a=fingerprint:sha-256\s+(.+)$/mi);
    return match ? match[1].trim().toUpperCase().replace(/:/g, " · ") : "";
  }

  function refreshFingerprints() {
    if (state.localFingerprint) {
      $("localFingerprint").textContent = state.localFingerprint;
      $("copyFingerprintBtn").disabled = false;
    }
    if (state.remoteFingerprint) {
      $("remoteFingerprint").textContent = state.remoteFingerprint;
      $("verifyCheck").disabled = false;
    }
  }

  function updateVerification() {
    state.verified = $("verifyCheck").checked;
    updateComposer();
  }

  function updateComposer() {
    const open = state.channel && state.channel.readyState === "open";
    const canSend = Boolean(open && state.verified);
    $("messageInput").disabled = !canSend;
    $("sendBtn").disabled = !canSend;
    $("messageInput").placeholder = !open
      ? "Waiting for connection..."
      : !state.verified
        ? "Verify the fingerprint first..."
        : "Type a message...";
  }

  function addMessage(text, mine, sender) {
    const empty = $("messages").querySelector(".empty-state");
    if (empty) empty.remove();

    const item = document.createElement("article");
    item.className = `message${mine ? " mine" : ""}`;

    const author = document.createElement("div");
    author.className = "message-author";
    author.textContent = sender;

    const body = document.createElement("div");
    body.className = "message-body";
    body.textContent = text;

    const time = document.createElement("time");
    time.textContent = new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });

    item.append(author, body, time);
    $("messages").append(item);
    $("messages").scrollTop = $("messages").scrollHeight;
    state.messages.push({ text, mine, sender, at: Date.now() });
  }

  function attachChannel(channel) {
    channel.addEventListener("open", () => {
  console.log("[VOID] DataChannel OPEN");
});

channel.addEventListener("close", () => {
  console.log("[VOID] DataChannel CLOSED");
});

channel.addEventListener("error", (event) => {
  console.error("[VOID] DataChannel ERROR:", event);
});
    state.channel = channel;
    channel.onopen = () => {
      setStatus("Channel connected", true);
      updateComposer();
    };
    channel.onclose = () => {
      setStatus("Connection closed", false);
      updateComposer();
    };
    channel.onerror = () => showError("The communication channel encountered an error.");
    channel.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload && payload.type === "message" && typeof payload.text === "string") {
          addMessage(payload.text, false, "Peer");
        }
      } catch {
        showError("An invalid message format was received.");
      }
    };
    updateComposer();
  }

  function createPeerConnection() {
    if (!("RTCPeerConnection" in window)) {
      throw new Error("This browser does not support WebRTC.");
    }
    // No ICE servers: no STUN/TURN lookups are made.
    const pc = new RTCPeerConnection({
      iceServers: ICE_SERVERS,
      iceTransportPolicy: "relay", iceCandidatePoolSize: 0
    });
    state.pc = pc;
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") {
        setStatus("Connection failed", false);
        showError("The direct connection failed. This network may require STUN/TURN, which this project does not use.");
      } else if (pc.connectionState === "disconnected") {
        setStatus("Connection interrupted", false);
      } else if (pc.connectionState === "closed") {
        setStatus("Disconnected", false);
      }
    };
    pc.ondatachannel = (event) => attachChannel(event.channel);
    return pc;
  }

  function waitForIceGathering(pc) {
    if (pc.iceGatheringState === "complete") return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error("Gathering network candidates took too long. Please try again."));
      }, 25000);
      function done() {
        if (pc.iceGatheringState === "complete") {
          cleanup();
          resolve();
        }
      }
      function cleanup() {
        clearTimeout(timeout);
        pc.removeEventListener("icegatheringstatechange", done);
      }
      pc.addEventListener("icegatheringstatechange", done);
      done();
    });
  }

  function encodeDescription(description) {
    return JSON.stringify({
      app: "VOID",
      version: 1,
      type: description.type,
      sdp: description.sdp
    });
  }

  function decodeDescription(raw, expectedType) {
    let data;
    try { data = JSON.parse(raw); }
    catch { throw new Error("Invalid code. Paste the complete JSON content without changes."); }
    if (!data || data.app !== "VOID" || data.version !== 1 ||
      data.type !== expectedType || typeof data.sdp !== "string" ||
      !data.sdp.includes("a=fingerprint:sha-256")) {
      throw new Error(`Invalid or incompatible VOID code. Expected a code of type "${expectedType}".`);
    }
    return { type: data.type, sdp: data.sdp };
  }

  async function createOffer() {
    clearError();
    const button = $("createOfferBtn");
    setBusy(button, true);
    try {
      closeConnection(false);
      state.role = "initiator";
      const pc = createPeerConnection();
      const pc = new RTCPeerConnection({
  iceServers: ICE_SERVERS,
  iceTransportPolicy: "all",
  iceCandidatePoolSize: 0
});
// WebRTC connection diagnostics
pc.addEventListener("signalingstatechange", () => {
  console.log("[VOID] Signaling:", pc.signalingState);
});

pc.addEventListener("iceconnectionstatechange", () => {
  console.log("[VOID] ICE:", pc.iceConnectionState);
});

pc.addEventListener("connectionstatechange", () => {
  console.log("[VOID] Connection:", pc.connectionState);
});

pc.addEventListener("icegatheringstatechange", () => {
  console.log("[VOID] ICE Gathering:", pc.iceGatheringState);
});

pc.addEventListener("icecandidateerror", (event) => {
  console.error("[VOID] ICE Candidate Error:", {
    url: event.url,
    code: event.errorCode,
    text: event.errorText
  });
});
      attachChannel(pc.createDataChannel("void-chat", { ordered: true }));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      setStatus("Preparing invitation...");
      await waitForIceGathering(pc);
      $("offerOutput").value = encodeDescription(pc.localDescription);
      state.localFingerprint = parseFingerprint(pc.localDescription.sdp);
      refreshFingerprints();
      $("copyOfferBtn").disabled = false;
      $("acceptAnswerBtn").disabled = false;
      setStatus("Invitation ready", false);
    } catch (error) {
      showError(error.message || "Could not create the invitation.");
    } finally {
      setBusy(button, false, "Generate invitation ↗");
    }
  }

  async function createAnswer() {
    clearError();
    const button = $("createAnswerBtn");
    setBusy(button, true);
    try {
      closeConnection(false);
      state.role = "responder";
      const offer = decodeDescription($("offerInput").value.trim(), "offer");
      const pc = createPeerConnection();
      await pc.setRemoteDescription(offer);
      state.remoteFingerprint = parseFingerprint(offer.sdp);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      setStatus("Preparing response...");
      await waitForIceGathering(pc);
      $("answerOutput").value = encodeDescription(pc.localDescription);
      state.localFingerprint = parseFingerprint(pc.localDescription.sdp);
      refreshFingerprints();
      $("copyAnswerBtn").disabled = false;
      setStatus("Response ready", false);
    } catch (error) {
      showError(error.message || "Could not create the response.");
    } finally {
      setBusy(button, false, "Generate response");
    }
  }

  async function acceptAnswer() {
    clearError();
    const button = $("acceptAnswerBtn");
    setBusy(button, true);
    try {
      if (!state.pc || state.role !== "initiator") {
        throw new Error("Generate an invitation before importing a response.");
      }
      const answer = decodeDescription($("answerInput").value.trim(), "answer");
      await state.pc.setRemoteDescription(answer);
      state.remoteFingerprint = parseFingerprint(answer.sdp);
      refreshFingerprints();
      setStatus("Negotiating connection...");
    } catch (error) {
      showError(error.message || "Could not accept the response.");
    } finally {
      setBusy(button, false, "Connect");
    }
  }

  async function copyText(text, button, originalLabel) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = "Copied ✓";
      setTimeout(() => { button.textContent = originalLabel; }, 1600);
    } catch {
      showError("Clipboard access failed. Select and copy the text manually.");
    }
  }

  function closeConnection(clearCodes = true) {
    if (state.channel) {
      state.channel.onopen = state.channel.onclose = state.channel.onmessage = null;
      try { state.channel.close(); } catch { }
    }
    if (state.pc) {
      state.pc.onconnectionstatechange = null;
      try { state.pc.close(); } catch { }
    }
    state.channel = null;
    state.pc = null;
    state.localFingerprint = "";
    state.remoteFingerprint = "";
    state.verified = false;
    $("verifyCheck").checked = false;
    $("verifyCheck").disabled = true;
    $("localFingerprint").textContent = "Available after creating an invitation or response.";
    $("remoteFingerprint").textContent = "Available after importing the other person’s code.";
    $("copyFingerprintBtn").disabled = true;
    if (clearCodes) {
      $("offerOutput").value = "";
      $("answerInput").value = "";
      $("offerInput").value = "";
      $("answerOutput").value = "";
      $("copyOfferBtn").disabled = true;
      $("copyAnswerBtn").disabled = true;
      $("acceptAnswerBtn").disabled = true;
    }
    setStatus("Disconnected", false);
    updateComposer();
  }

  $("initiatorTab").addEventListener("click", () => {
    $("initiatorTab").classList.add("active");
    $("responderTab").classList.remove("active");
    $("initiatorTab").setAttribute("aria-selected", "true");
    $("responderTab").setAttribute("aria-selected", "false");
    $("initiatorPanel").classList.remove("hidden");
    $("responderPanel").classList.add("hidden");
  });
  $("responderTab").addEventListener("click", () => {
    $("responderTab").classList.add("active");
    $("initiatorTab").classList.remove("active");
    $("responderTab").setAttribute("aria-selected", "true");
    $("initiatorTab").setAttribute("aria-selected", "false");
    $("responderPanel").classList.remove("hidden");
    $("initiatorPanel").classList.add("hidden");
  });

  $("createOfferBtn").addEventListener("click", createOffer);
  $("createAnswerBtn").addEventListener("click", createAnswer);
  $("acceptAnswerBtn").addEventListener("click", acceptAnswer);
  $("copyOfferBtn").addEventListener("click", () => copyText($("offerOutput").value, $("copyOfferBtn"), "Copy invitation"));
  $("copyAnswerBtn").addEventListener("click", () => copyText($("answerOutput").value, $("copyAnswerBtn"), "Copy response"));
  $("copyFingerprintBtn").addEventListener("click", () => copyText(state.localFingerprint, $("copyFingerprintBtn"), "Copy fingerprint"));
  $("verifyCheck").addEventListener("change", updateVerification);

  $("messageForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const text = $("messageInput").value.trim();
    if (!text || !state.channel || state.channel.readyState !== "open" || !state.verified) return;
    try {
      state.channel.send(JSON.stringify({ type: "message", text }));
      addMessage(text, true, nickname);
      $("messageInput").value = "";
    } catch {
      showError("Could not send the message.");
    }
  });

  $("clearBtn").addEventListener("click", () => {
    state.messages = [];
    $("messages").innerHTML = '<div class="empty-state"><span>◇</span><strong>No messages yet</strong><p>Local chat history cleared.</p></div>';
  });

  window.addEventListener("beforeunload", () => closeConnection(true));
  setStatus("Disconnected", false);
})();
