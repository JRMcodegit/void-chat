(() => {
  "use strict";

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

  const nickname = `Visitante-${randomCode(4)}`;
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
    if (label) button.textContent = busy ? "Processando..." : label;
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
      ? "Aguardando conexão..."
      : !state.verified
        ? "Verifique a impressão digital primeiro..."
        : "Escreva uma mensagem...";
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
    time.textContent = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

    item.append(author, body, time);
    $("messages").append(item);
    $("messages").scrollTop = $("messages").scrollHeight;
    state.messages.push({ text, mine, sender, at: Date.now() });
  }

  function attachChannel(channel) {
    state.channel = channel;
    channel.onopen = () => {
      setStatus("Canal conectado", true);
      updateComposer();
    };
    channel.onclose = () => {
      setStatus("Conexão encerrada", false);
      updateComposer();
    };
    channel.onerror = () => showError("O canal de comunicação apresentou um erro.");
    channel.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload && payload.type === "message" && typeof payload.text === "string") {
          addMessage(payload.text, false, "Participante");
        }
      } catch {
        showError("Foi recebida uma mensagem em formato inválido.");
      }
    };
    updateComposer();
  }

  function createPeerConnection() {
    if (!("RTCPeerConnection" in window)) {
      throw new Error("Este navegador não oferece suporte a WebRTC.");
    }
    // Sem servidores ICE: nenhuma consulta a STUN/TURN.
    const pc = new RTCPeerConnection({ iceServers: [], iceCandidatePoolSize: 0 });
    state.pc = pc;
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") {
        setStatus("Falha na conexão", false);
        showError("A conexão direta falhou. A rede pode exigir STUN/TURN, que este projeto não utiliza.");
      } else if (pc.connectionState === "disconnected") {
        setStatus("Conexão interrompida", false);
      } else if (pc.connectionState === "closed") {
        setStatus("Desconectado", false);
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
        reject(new Error("A coleta de candidatos de rede demorou demais. Tente novamente."));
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
    catch { throw new Error("Código inválido. Cole o conteúdo JSON completo, sem alterações."); }
    if (!data || data.app !== "VOID" || data.version !== 1 ||
        data.type !== expectedType || typeof data.sdp !== "string" ||
        !data.sdp.includes("a=fingerprint:sha-256")) {
      throw new Error(`Código VOID inválido ou incompatível. Era esperado um código do tipo "${expectedType}".`);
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
      attachChannel(pc.createDataChannel("void-chat", { ordered: true }));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      setStatus("Preparando convite...");
      await waitForIceGathering(pc);
      $("offerOutput").value = encodeDescription(pc.localDescription);
      state.localFingerprint = parseFingerprint(pc.localDescription.sdp);
      refreshFingerprints();
      $("copyOfferBtn").disabled = false;
      $("acceptAnswerBtn").disabled = false;
      setStatus("Convite pronto", false);
    } catch (error) {
      showError(error.message || "Não foi possível criar o convite.");
    } finally {
      setBusy(button, false, "Gerar convite ↗");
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
      setStatus("Preparando resposta...");
      await waitForIceGathering(pc);
      $("answerOutput").value = encodeDescription(pc.localDescription);
      state.localFingerprint = parseFingerprint(pc.localDescription.sdp);
      refreshFingerprints();
      $("copyAnswerBtn").disabled = false;
      setStatus("Resposta pronta", false);
    } catch (error) {
      showError(error.message || "Não foi possível criar a resposta.");
    } finally {
      setBusy(button, false, "Gerar resposta");
    }
  }

  async function acceptAnswer() {
    clearError();
    const button = $("acceptAnswerBtn");
    setBusy(button, true);
    try {
      if (!state.pc || state.role !== "initiator") {
        throw new Error("Gere um convite antes de importar a resposta.");
      }
      const answer = decodeDescription($("answerInput").value.trim(), "answer");
      await state.pc.setRemoteDescription(answer);
      state.remoteFingerprint = parseFingerprint(answer.sdp);
      refreshFingerprints();
      setStatus("Negociando conexão...");
    } catch (error) {
      showError(error.message || "Não foi possível aceitar a resposta.");
    } finally {
      setBusy(button, false, "Conectar");
    }
  }

  async function copyText(text, button, originalLabel) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = "Copiado ✓";
      setTimeout(() => { button.textContent = originalLabel; }, 1600);
    } catch {
      showError("Não foi possível acessar a área de transferência. Selecione e copie o texto manualmente.");
    }
  }

  function closeConnection(clearCodes = true) {
    if (state.channel) {
      state.channel.onopen = state.channel.onclose = state.channel.onmessage = null;
      try { state.channel.close(); } catch {}
    }
    if (state.pc) {
      state.pc.onconnectionstatechange = null;
      try { state.pc.close(); } catch {}
    }
    state.channel = null;
    state.pc = null;
    state.localFingerprint = "";
    state.remoteFingerprint = "";
    state.verified = false;
    $("verifyCheck").checked = false;
    $("verifyCheck").disabled = true;
    $("localFingerprint").textContent = "Disponível após gerar o convite ou resposta.";
    $("remoteFingerprint").textContent = "Disponível após importar o código da outra pessoa.";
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
    setStatus("Desconectado", false);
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
  $("copyOfferBtn").addEventListener("click", () => copyText($("offerOutput").value, $("copyOfferBtn"), "Copiar convite"));
  $("copyAnswerBtn").addEventListener("click", () => copyText($("answerOutput").value, $("copyAnswerBtn"), "Copiar resposta"));
  $("copyFingerprintBtn").addEventListener("click", () => copyText(state.localFingerprint, $("copyFingerprintBtn"), "Copiar impressão digital"));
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
      showError("Não foi possível enviar a mensagem.");
    }
  });

  $("clearBtn").addEventListener("click", () => {
    state.messages = [];
    $("messages").innerHTML = '<div class="empty-state"><span>◇</span><strong>Nenhuma mensagem ainda</strong><p>O histórico local foi limpo.</p></div>';
  });

  window.addEventListener("beforeunload", () => closeConnection(true));
  setStatus("Desconectado", false);
})();
