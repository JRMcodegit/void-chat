(() => {
  "use strict";

  // ===== CONFIGURAÇÃO DA AUTENTICAÇÃO TURN =====
  // URL pública do Cloudflare Worker. Não é um segredo.
  const TURN_CREDENTIALS_URL =
    "https://void-turn-auth.void-chat.workers.dev/credentials";

  // Solicita credenciais temporárias a cada nova negociação.
  // A senha permanente do Coturn nunca é enviada ao navegador.
  async function getIceServers() {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    try {
      const response = await fetch(TURN_CREDENTIALS_URL, {
        method: "GET",
        cache: "no-store",
        credentials: "omit",
        signal: controller.signal
      });

      if (!response.ok) {
        throw new Error(
          `TURN credential service returned HTTP ${response.status}.`
        );
      }

      const data = await response.json();

      if (
        !data ||
        !Array.isArray(data.iceServers) ||
        data.iceServers.length < 2
      ) {
        throw new Error(
          "The TURN credential service returned an invalid response."
        );
      }

      const turnServer = data.iceServers.find(server =>
        server &&
        server.username &&
        server.credential &&
        server.urls
      );

      if (!turnServer) {
        throw new Error(
          "Temporary TURN credentials were not included in the response."
        );
      }

      return data.iceServers;

    } catch (error) {
      if (error.name === "AbortError") {
        throw new Error(
          "The TURN credential request timed out. Please try again."
        );
      }

      throw error;

    } finally {
      clearTimeout(timeoutId);
    }
  }

  // Atalho para encontrar elementos da página pelo ID.
  const $ = (id) => document.getElementById(id);

  // Estado da aplicação.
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

  // Gera um código aleatório.
  function randomCode(length) {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = new Uint8Array(length);

    crypto.getRandomValues(bytes);

    return Array.from(
      bytes,
      b => alphabet[b % alphabet.length]
    ).join("");
  }

  // Atualiza o status da conexão.
  function setStatus(text, connected = false) {
    $("connectionStatus").textContent = text;
    $("statusDot").classList.toggle("connected", connected);
    $("peerState").textContent = text;
  }

  // Exibe uma mensagem de erro.
  function showError(message) {
    $("errorBox").textContent = message;
    $("errorBox").classList.remove("hidden");
  }

  // Limpa mensagens de erro.
  function clearError() {
    $("errorBox").textContent = "";
    $("errorBox").classList.add("hidden");
  }

  // Controla o estado dos botões.
  function setBusy(button, busy, label) {
    button.disabled = busy;

    if (busy) {
      button.textContent = "Working...";
    } else if (label) {
      button.textContent = label;
    }
  }

  // Extrai a impressão digital do SDP.
  function parseFingerprint(sdp) {
    const match = sdp &&
      sdp.match(/^a=fingerprint:sha-256\s+(.+)$/mi);

    return match
      ? match[1].trim().toUpperCase().replace(/:/g, " · ")
      : "";
  }

  // Atualiza as impressões digitais na interface.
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

  // Atualiza a verificação de identidade.
  function updateVerification() {
    state.verified = $("verifyCheck").checked;
    updateComposer();
  }

  // Habilita ou bloqueia o campo de mensagens.
  function updateComposer() {
    const open =
      state.channel &&
      state.channel.readyState === "open";

    const canSend = Boolean(open && state.verified);

    $("messageInput").disabled = !canSend;
    $("sendBtn").disabled = !canSend;

    $("messageInput").placeholder = !open
      ? "Waiting for connection..."
      : !state.verified
        ? "Verify the fingerprint first..."
        : "Type a message...";
  }

  // Adiciona uma mensagem à interface.
  function addMessage(text, mine, sender) {
    const empty = $("messages").querySelector(".empty-state");

    if (empty) {
      empty.remove();
    }

    const item = document.createElement("article");
    item.className = `message${mine ? " mine" : ""}`;

    const author = document.createElement("div");
    author.className = "message-author";
    author.textContent = sender;

    const body = document.createElement("div");
    body.className = "message-body";
    body.textContent = text;

    const time = document.createElement("time");

    time.textContent = new Date().toLocaleTimeString(
      "en-US",
      {
        hour: "2-digit",
        minute: "2-digit"
      }
    );

    item.append(author, body, time);

    $("messages").append(item);
    $("messages").scrollTop = $("messages").scrollHeight;

    state.messages.push({
      text,
      mine,
      sender,
      at: Date.now()
    });
  }

  // Configura o canal de comunicação.
  function attachChannel(channel) {
    state.channel = channel;

    channel.onopen = () => {
      console.log("[VOID] DataChannel OPEN");

      setStatus("Channel connected", true);
      updateComposer();
    };

    channel.onclose = () => {
      console.log("[VOID] DataChannel CLOSED");

      setStatus("Connection closed", false);
      updateComposer();
    };

    channel.onerror = (event) => {
      console.error("[VOID] DataChannel ERROR:", event);

      showError(
        "The communication channel encountered an error."
      );
    };

    channel.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);

        if (
          payload &&
          payload.type === "message" &&
          typeof payload.text === "string"
        ) {
          addMessage(payload.text, false, "Peer");
        }

      } catch {
        showError("An invalid message format was received.");
      }
    };

    updateComposer();
  }

  // Cria uma conexão WebRTC com credenciais temporárias.
  async function createPeerConnection() {
    if (!("RTCPeerConnection" in window)) {
      throw new Error(
        "This browser does not support WebRTC."
      );
    }

    // Busca credenciais novas antes de cada negociação.
    setStatus("Preparing secure connection...");

    const iceServers = await getIceServers();

    // Cria a conexão com STUN e TURN.
    const pc = new RTCPeerConnection({
      iceServers,
      iceTransportPolicy: "relay",
      iceCandidatePoolSize: 0
    });

    state.pc = pc;

    // Diagnósticos WebRTC.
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
  const details = {
    url: event.url || "Unknown",
    code: event.errorCode,
    text: event.errorText || "No description"
  };

  console.error("[VOID] ICE Candidate Error:", details);

  showError(
    `ICE Server Error\n` +
    `URL: ${details.url}\n` +
    `Code: ${details.code}\n` +
    `Details: ${details.text}`
  );
});

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") {
        setStatus("Connection failed", false);

        showError(
          "The connection failed. These networks may require a working TURN server."
        );

      } else if (
        pc.connectionState === "connected" &&
        state.channel?.readyState === "open"
      ) {
        setStatus("Channel connected", true);

      } else if (pc.connectionState === "disconnected") {
        setStatus("Connection interrupted", false);

      } else if (pc.connectionState === "closed") {
        setStatus("Disconnected", false);
      }
    };

    pc.ondatachannel = (event) => {
      attachChannel(event.channel);
    };

    return pc;
  }

  // Aguarda a conclusão da coleta de candidatos ICE.
  function waitForIceGathering(pc) {
    if (pc.iceGatheringState === "complete") {
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        cleanup();

        reject(
          new Error(
            "Gathering network candidates took too long. Please try again."
          )
        );
      }, 25000);

      function done() {
        if (pc.iceGatheringState === "complete") {
          cleanup();
          resolve();
        }
      }

      function cleanup() {
        clearTimeout(timeout);

        pc.removeEventListener(
          "icegatheringstatechange",
          done
        );
      }

      pc.addEventListener(
        "icegatheringstatechange",
        done
      );

      done();
    });
  }

  // Codifica a oferta ou resposta para compartilhamento.
  function encodeDescription(description) {
    return JSON.stringify({
      app: "VOID",
      version: 1,
      type: description.type,
      sdp: description.sdp
    });
  }

  // Valida e decodifica códigos recebidos.
  function decodeDescription(raw, expectedType) {
    let data;

    try {
      data = JSON.parse(raw);

    } catch {
      throw new Error(
        "Invalid code. Paste the complete JSON content without changes."
      );
    }

    if (
      !data ||
      data.app !== "VOID" ||
      data.version !== 1 ||
      data.type !== expectedType ||
      typeof data.sdp !== "string" ||
      !data.sdp.includes("a=fingerprint:sha-256")
    ) {
      throw new Error(
        `Invalid or incompatible VOID code. Expected a code of type "${expectedType}".`
      );
    }

    return {
      type: data.type,
      sdp: data.sdp
    };
  }

  // Pessoa A: cria o convite.
  async function createOffer() {
    clearError();

    const button = $("createOfferBtn");

    setBusy(button, true);

    try {
      closeConnection(false);

      state.role = "initiator";

      // Busca credenciais temporárias e cria a conexão.
      const pc = await createPeerConnection();

      attachChannel(
        pc.createDataChannel(
          "void-chat",
          { ordered: true }
        )
      );

      const offer = await pc.createOffer();

      await pc.setLocalDescription(offer);

      setStatus("Preparing invitation...");

      await waitForIceGathering(pc);

      $("offerOutput").value =
        encodeDescription(pc.localDescription);

      state.localFingerprint =
        parseFingerprint(pc.localDescription.sdp);

      refreshFingerprints();

      $("copyOfferBtn").disabled = false;
      $("acceptAnswerBtn").disabled = false;

      setStatus("Invitation ready", false);

    } catch (error) {
      showError(
        error.message || "Could not create the invitation."
      );

    } finally {
      setBusy(
        button,
        false,
        "Generate invitation ↗"
      );
    }
  }

  // Pessoa B: cria a resposta ao convite.
  async function createAnswer() {
    clearError();

    const button = $("createAnswerBtn");

    setBusy(button, true);

    try {
      closeConnection(false);

      state.role = "responder";

      const offer = decodeDescription(
        $("offerInput").value.trim(),
        "offer"
      );

      const pc = await createPeerConnection();

      await pc.setRemoteDescription(offer);

      state.remoteFingerprint =
        parseFingerprint(offer.sdp);

      const answer = await pc.createAnswer();

      await pc.setLocalDescription(answer);

      setStatus("Preparing response...");

      await waitForIceGathering(pc);

      $("answerOutput").value =
        encodeDescription(pc.localDescription);

      state.localFingerprint =
        parseFingerprint(pc.localDescription.sdp);

      refreshFingerprints();

      $("copyAnswerBtn").disabled = false;

      setStatus("Response ready", false);

    } catch (error) {
      showError(
        error.message || "Could not create the response."
      );

    } finally {
      setBusy(
        button,
        false,
        "Generate response"
      );
    }
  }

  // Pessoa A: aceita a resposta e conecta.
  async function acceptAnswer() {
    clearError();

    const button = $("acceptAnswerBtn");

    setBusy(button, true);

    try {
      if (!state.pc || state.role !== "initiator") {
        throw new Error(
          "Generate an invitation before importing a response."
        );
      }

      // Só aceita a resposta se ainda estiver esperando por ela.
      if (
        state.pc.signalingState !== "have-local-offer"
      ) {
        throw new Error(
          "This response was already applied. Generate a new invitation to try again."
        );
      }

      const answer = decodeDescription(
        $("answerInput").value.trim(),
        "answer"
      );

      await state.pc.setRemoteDescription(answer);

      state.remoteFingerprint =
        parseFingerprint(answer.sdp);

      refreshFingerprints();

      setStatus("Negotiating connection...");

    } catch (error) {
      showError(
        error.message || "Could not accept the response."
      );

    } finally {
      setBusy(button, false, "Connect");
    }
  }

  // Copia textos para a área de transferência.
  async function copyText(text, button, originalLabel) {
    if (!text) {
      return;
    }

    try {
      await navigator.clipboard.writeText(text);

      button.textContent = "Copied ✓";

      setTimeout(() => {
        button.textContent = originalLabel;
      }, 1600);

    } catch {
      showError(
        "Clipboard access failed. Select and copy the text manually."
      );
    }
  }

  // Encerra a conexão e limpa os estados.
  function closeConnection(clearCodes = true) {
    if (state.channel) {
      state.channel.onopen = null;
      state.channel.onclose = null;
      state.channel.onmessage = null;

      try {
        state.channel.close();
      } catch {}
    }

    if (state.pc) {
      state.pc.onconnectionstatechange = null;

      try {
        state.pc.close();
      } catch {}
    }

    state.channel = null;
    state.pc = null;

    state.localFingerprint = "";
    state.remoteFingerprint = "";
    state.verified = false;

    $("verifyCheck").checked = false;
    $("verifyCheck").disabled = true;

    $("localFingerprint").textContent =
      "Available after creating an invitation or response.";

    $("remoteFingerprint").textContent =
      "Available after importing the other person’s code.";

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

  // Troca entre as abas de iniciar e entrar.
  $("initiatorTab").addEventListener("click", () => {
    $("initiatorTab").classList.add("active");
    $("responderTab").classList.remove("active");

    $("initiatorTab").setAttribute(
      "aria-selected",
      "true"
    );

    $("responderTab").setAttribute(
      "aria-selected",
      "false"
    );

    $("initiatorPanel").classList.remove("hidden");
    $("responderPanel").classList.add("hidden");
  });

  $("responderTab").addEventListener("click", () => {
    $("responderTab").classList.add("active");
    $("initiatorTab").classList.remove("active");

    $("responderTab").setAttribute(
      "aria-selected",
      "true"
    );

    $("initiatorTab").setAttribute(
      "aria-selected",
      "false"
    );

    $("responderPanel").classList.remove("hidden");
    $("initiatorPanel").classList.add("hidden");
  });

  // Liga os botões às respectivas funções.
  $("createOfferBtn").addEventListener(
    "click",
    createOffer
  );

  $("createAnswerBtn").addEventListener(
    "click",
    createAnswer
  );

  $("acceptAnswerBtn").addEventListener(
    "click",
    acceptAnswer
  );

  $("copyOfferBtn").addEventListener("click", () =>
    copyText(
      $("offerOutput").value,
      $("copyOfferBtn"),
      "Copy invitation"
    )
  );

  $("copyAnswerBtn").addEventListener("click", () =>
    copyText(
      $("answerOutput").value,
      $("copyAnswerBtn"),
      "Copy response"
    )
  );

  $("copyFingerprintBtn").addEventListener("click", () =>
    copyText(
      state.localFingerprint,
      $("copyFingerprintBtn"),
      "Copy fingerprint"
    )
  );

  $("verifyCheck").addEventListener(
    "change",
    updateVerification
  );

  // Envia mensagens pelo DataChannel.
  $("messageForm").addEventListener("submit", (event) => {
    event.preventDefault();

    const text = $("messageInput").value.trim();

    if (
      !text ||
      !state.channel ||
      state.channel.readyState !== "open" ||
      !state.verified
    ) {
      return;
    }

    try {
      state.channel.send(
        JSON.stringify({
          type: "message",
          text
        })
      );

      addMessage(text, true, nickname);

      $("messageInput").value = "";

    } catch {
      showError("Could not send the message.");
    }
  });

  // Limpa o histórico local da tela.
  $("clearBtn").addEventListener("click", () => {
    state.messages = [];

    $("messages").innerHTML =
      '<div class="empty-state"><span>◇</span><strong>No messages yet</strong><p>Local chat history cleared.</p></div>';
  });

  // Encerra a conexão ao fechar a página.
  window.addEventListener("beforeunload", () => {
    closeConnection(true);
  });

  setStatus("Disconnected", false);

})();