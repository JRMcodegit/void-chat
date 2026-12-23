(() => {
  "use strict";


  // ===== CONFIGURAÇÃO DA CONEXÃO =====
  // Troque estes 3 textos somente se você tiver um servidor TURN próprio (Coturn).
  const TURN_HOST = "YOUR_TURN_SERVER";         // Endereço do seu servidor
  const TURN_USERNAME = "YOUR_TURN_USERNAME";   // Usuário do servidor
  const TURN_CREDENTIAL = "YOUR_TURN_PASSWORD"; // Senha do servidor

  // STUN: um "espelho" que mostra ao navegador qual é o endereço dele na internet.
  const ICE_SERVERS = [{ urls: "stun:stun.l.google.com:19302" }]; // STUN público, para testes

  // TURN: um "carteiro" que repassa os dados. Só entra se você preencheu o endereço acima.
  if (TURN_HOST !== "YOUR_TURN_SERVER") {
    ICE_SERVERS.push({ // Coloca o seu servidor na lista
      urls: [
        `turn:${TURN_HOST}:3478?transport=udp`, // Caminho rápido (UDP)
        `turn:${TURN_HOST}:3478?transport=tcp`, // Caminho alternativo (TCP)
        `turns:${TURN_HOST}:5349?transport=tcp` // Caminho protegido (TLS)
      ],
      username: TURN_USERNAME,    // Usuário
      credential: TURN_CREDENTIAL // Senha
    });
  }

  // Atalho para achar um elemento da página pelo "nome" (id).
  const $ = (id) => document.getElementById(id);
  // A "memória" do programa enquanto a página está aberta.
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

  // Sorteia letras e números para o apelido.
  function randomCode(length) {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => alphabet[b % alphabet.length]).join("");
  }

  // Mostra na tela se está conectado ou não.
  function setStatus(text, connected = false) {
    $("connectionStatus").textContent = text;
    $("statusDot").classList.toggle("connected", connected);
    $("peerState").textContent = text;
  }

  // Mostra uma mensagem de erro.
  function showError(message) {
    $("errorBox").textContent = message;
    $("errorBox").classList.remove("hidden");
  }

  // Esconde a mensagem de erro.
  function clearError() {
    $("errorBox").textContent = "";
    $("errorBox").classList.add("hidden");
  }

  // Trava o botão enquanto trabalha e destrava no final.
  function setBusy(button, busy, label) {
    button.disabled = busy; // true = botão travado
    if (busy) button.textContent = "Working..."; // CORRIGIDO: agora o aviso aparece
    else if (label) button.textContent = label;  // Devolve o texto original
  }

  // Pega a "impressão digital" de segurança dentro do código.
  function parseFingerprint(sdp) {
    const match = sdp && sdp.match(/^a=fingerprint:sha-256\s+(.+)$/mi);
    return match ? match[1].trim().toUpperCase().replace(/:/g, " · ") : "";
  }

  // Escreve as impressões digitais na tela.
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

  // Roda quando você marca a caixinha de verificação.
  function updateVerification() {
    state.verified = $("verifyCheck").checked;
    updateComposer();
  }

  // Libera ou bloqueia o campo de mensagem.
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

  // Desenha um balão de mensagem no chat.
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

  // Prepara o "canal": o tubo por onde as mensagens passam.
  function attachChannel(channel) {
    state.channel = channel;
    channel.onopen = () => {
      console.log("[VOID] DataChannel OPEN"); // Anota no Console
      setStatus("Channel connected", true);
      updateComposer();
    };
    channel.onclose = () => {
      console.log("[VOID] DataChannel CLOSED"); // Anota no Console
      setStatus("Connection closed", false);
      updateComposer();
    };
    channel.onerror = (event) => {
      console.error("[VOID] DataChannel ERROR:", event); // Detalhes técnicos
      showError("The communication channel encountered an error."); // Aviso na tela
    };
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

  // Monta a conexão entre os dois navegadores.
  function createPeerConnection() {
    if (!("RTCPeerConnection" in window)) {
      throw new Error("This browser does not support WebRTC.");
    }
    // Cria a conexão (pense nela como uma "linha telefônica").
    const pc = new RTCPeerConnection({
      iceServers: ICE_SERVERS,   // Os ajudantes definidos no topo do arquivo
      iceTransportPolicy: "all", // CORRIGIDO: "relay" exigia um TURN funcionando
      iceCandidatePoolSize: 0    // Não procura caminhos antes da hora
    });
    state.pc = pc; // Guarda a conexão para usar depois

    // "Diário de bordo" no Console (F12), agora para os DOIS participantes.
    pc.addEventListener("signalingstatechange", () => console.log("[VOID] Signaling:", pc.signalingState));
    pc.addEventListener("iceconnectionstatechange", () => console.log("[VOID] ICE:", pc.iceConnectionState));
    pc.addEventListener("connectionstatechange", () => console.log("[VOID] Connection:", pc.connectionState));
    pc.addEventListener("icegatheringstatechange", () => console.log("[VOID] ICE Gathering:", pc.iceGatheringState));
    pc.addEventListener("icecandidateerror", (e) => console.error("[VOID] ICE Candidate Error:", e.url, e.errorCode, e.errorText));
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") {
        setStatus("Connection failed", false);
        showError("The connection failed. These networks may require a working TURN server.");
      } else if (pc.connectionState === "connected" && state.channel?.readyState === "open") {
        setStatus("Channel connected", true); // CORRIGIDO: atualiza o aviso após uma queda rápida
      } else if (pc.connectionState === "disconnected") {
        setStatus("Connection interrupted", false);
      } else if (pc.connectionState === "closed") {
        setStatus("Disconnected", false);
      }
    };
    pc.ondatachannel = (event) => attachChannel(event.channel);
    return pc;
  }

  // Espera o navegador descobrir os caminhos possíveis (até 25 s).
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

  // Transforma o convite/resposta em texto para copiar.
  function encodeDescription(description) {
    return JSON.stringify({
      app: "VOID",
      version: 1,
      type: description.type,
      sdp: description.sdp
    });
  }

  // Lê e confere o texto que você colou.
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

  // Pessoa A: cria o convite.
  async function createOffer() {
    clearError();
    const button = $("createOfferBtn");
    setBusy(button, true);
    try {
      closeConnection(false);
      state.role = "initiator";
      const pc = createPeerConnection(); // CORRIGIDO: a conexão é criada uma única vez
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

  // Pessoa B: cria a resposta ao convite.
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

  // Pessoa A: aceita a resposta e conecta.
  async function acceptAnswer() {
    clearError();
    const button = $("acceptAnswerBtn");
    setBusy(button, true);
    try {
      if (!state.pc || state.role !== "initiator") {
        throw new Error("Generate an invitation before importing a response.");
      }
      // CORRIGIDO: só aceita a resposta se ainda estivermos esperando por ela.
      if (state.pc.signalingState !== "have-local-offer") {
        throw new Error("This response was already applied. Generate a new invitation to try again.");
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

  // Copia um texto (como Ctrl+C).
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

  // Desliga a conexão e limpa a tela.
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

  // Troca entre as abas "iniciar" e "entrar".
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

  // Liga cada botão à sua função.
  $("createOfferBtn").addEventListener("click", createOffer);
  $("createAnswerBtn").addEventListener("click", createAnswer);
  $("acceptAnswerBtn").addEventListener("click", acceptAnswer);
  $("copyOfferBtn").addEventListener("click", () => copyText($("offerOutput").value, $("copyOfferBtn"), "Copy invitation"));
  $("copyAnswerBtn").addEventListener("click", () => copyText($("answerOutput").value, $("copyAnswerBtn"), "Copy response"));
  $("copyFingerprintBtn").addEventListener("click", () => copyText(state.localFingerprint, $("copyFingerprintBtn"), "Copy fingerprint"));
  $("verifyCheck").addEventListener("change", updateVerification);

  // Envia a mensagem digitada.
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

  // Limpa o histórico só na sua tela.
  $("clearBtn").addEventListener("click", () => {
    state.messages = [];
    $("messages").innerHTML = '<div class="empty-state"><span>◇</span><strong>No messages yet</strong><p>Local chat history cleared.</p></div>';
  });

  window.addEventListener("beforeunload", () => closeConnection(true));
  setStatus("Disconnected", false);
})();
