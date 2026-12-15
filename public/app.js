// J.A.R.V.I.S. — cliente: voz (Web Speech API), streaming y la interfaz.
(() => {
  const $ = (id) => document.getElementById(id);
  const reactor = $("reactor");
  const statusEl = $("status");
  const liveEl = $("live");
  const log = $("log");
  const form = $("form");
  const input = $("input");
  const wakeBox = $("wake");
  const muteBox = $("mute");
  const voiceSel = $("voice");
  const support = $("support");

  const LANG = "es-ES";
  const WAKE_WORDS = ["jarvis", "yarvis", "jarvi", "chárvis", "charvis"];

  // El historial vive en el navegador (sessionStorage) y se envía en cada petición.
  let history = [];
  try { history = JSON.parse(sessionStorage.getItem("jarvis.history") || "[]"); } catch {}
  const saveHistory = () => {
    try { sessionStorage.setItem("jarvis.history", JSON.stringify(history)); } catch {}
  };
  let ccSession = sessionStorage.getItem("jarvis.cc") || ""; // sesión de Claude Code
  let password = localStorage.getItem("jarvis.key") || "";
  const fullAccessBox = $("fullAccess");
  fullAccessBox.onchange = () => localStorage.setItem("jarvis.full", fullAccessBox.checked ? "1" : "0");
  const cityInput = $("city");
  cityInput.value = localStorage.getItem("jarvis.city") || "";
  cityInput.onchange = () => localStorage.setItem("jarvis.city", cityInput.value.trim());
  let state = "idle"; // idle | listening | thinking | speaking
  let busy = false;

  // ---------- Estado visual ----------
  const LABELS = {
    idle: "Pulsa el reactor o la barra espaciadora para hablar",
    listening: "Te escucho…",
    thinking: "Pensando…",
    speaking: "Hablando. Pulsa el reactor para interrumpir",
  };
  function setState(s, label) {
    state = s;
    document.body.dataset.state = s;
    statusEl.textContent = label || LABELS[s];
  }

  function addMsg(who, text, cls) {
    const div = document.createElement("div");
    div.className = "msg " + cls;
    const tag = document.createElement("span");
    tag.className = "who";
    tag.textContent = who;
    const body = document.createElement("span");
    body.textContent = text;
    div.append(tag, body);
    log.append(div);
    document.body.classList.add("chatting");
    log.scrollTop = log.scrollHeight;
    return body;
  }

  // ---------- Síntesis de voz ----------
  const synth = window.speechSynthesis;
  let voices = [];
  let speakQueue = 0;
  let piperOn = false; // el servidor tiene Piper: voz natural generada en el propio equipo
  let speechGen = 0; // cambia al interrumpir: descarta el audio pendiente
  let playChain = Promise.resolve();
  let currentAudio = null;
  const usePiper = () => piperOn && voiceSel.value === "piper";

  function stopSpeech() {
    speechGen++;
    speakQueue = 0;
    if (synth) synth.cancel();
    if (currentAudio) { currentAudio.pause(); currentAudio = null; }
    playChain = Promise.resolve();
  }

  function loadVoices() {
    if (!synth) return;
    voices = synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith("es"));
    const saved = localStorage.getItem("jarvis.voice");
    voiceSel.innerHTML = "";
    voiceSel.hidden = voices.length === 0 && !piperOn;
    if (piperOn) {
      const o = document.createElement("option");
      o.value = "piper";
      o.textContent = "Piper — voz natural (local)";
      voiceSel.append(o);
    }
    voices.forEach((v, i) => {
      const o = document.createElement("option");
      o.value = i;
      o.textContent = `${v.name} (${v.lang})`;
      if (v.name === saved) o.selected = true;
      voiceSel.append(o);
    });
    if (piperOn && (!saved || saved === "piper" || !voices.some((v) => v.name === saved))) {
      voiceSel.value = "piper";
    } else if (!saved || !voices.some((v) => v.name === saved)) {
      // Elegir la voz más natural disponible.
      let best = 0;
      voices.forEach((v, i) => { if (voiceScore(v) > voiceScore(voices[best])) best = i; });
      voiceSel.value = String(best);
    }
  }

  // Puntuación de naturalidad: voces premium/mejoradas de macOS y voces neuronales primero.
  function voiceScore(v) {
    if (!v) return -1;
    const n = v.name.toLowerCase();
    let s = 0;
    if (/premium/.test(n)) s += 50;
    if (/mejorada|enhanced|neural|natural/.test(n)) s += 40;
    if (/google/.test(n)) s += 30;
    if (/siri/.test(n)) s += 30;
    if (/jorge|diego|pablo|álvaro|alvaro|juan|carlos/.test(n)) s += 5; // voz masculina, al estilo Jarvis
    if (v.lang === "es-ES") s += 3;
    if (v.localService === false) s += 2; // voces en red (suelen sonar mejor)
    if (/grandpa|grandma|bubbles|bells|boing|bad news|good news|organ|zarvox|whisper|wobble|cellos|jester|superstar|trinoids|albert|fred|junior|ralph|kathy|rocko|shelley|eddy|flo|reed|sandy/.test(n)) s -= 100;
    return s;
  }
  if (synth) {
    loadVoices();
    synth.onvoiceschanged = loadVoices;
  }
  voiceSel.onchange = () => {
    if (voiceSel.value === "piper") return localStorage.setItem("jarvis.voice", "piper");
    const v = voices[voiceSel.value];
    if (v) localStorage.setItem("jarvis.voice", v.name);
  };
  const speakOn = $("speakOn");
  muteBox.checked = localStorage.getItem("jarvis.mute") === "1";
  speakOn.checked = !muteBox.checked;
  speakOn.onchange = () => {
    muteBox.checked = !speakOn.checked;
    localStorage.setItem("jarvis.mute", muteBox.checked ? "1" : "0");
    if (muteBox.checked) stopSpeech();
    caption.hidden = !showCaption() || !caption.textContent;
  };

  function speakPiper(text) {
    const gen = speechGen;
    speakQueue++;
    setState("speaking");
    stopRecognition();
    // Se pide el audio ya (en paralelo) y se reproduce en orden.
    const audio = fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-jarvis-key": password },
      body: JSON.stringify({ text }),
    }).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
    const finish = () => {
      if (gen !== speechGen) return;
      speakQueue--;
      if (speakQueue <= 0 && !busy) afterSpeaking();
    };
    playChain = playChain.then(async () => {
      const blob = await audio;
      if (gen !== speechGen) return;
      if (!blob) {
        // Si Piper falla, decir la frase con la voz del navegador.
        if (synth) {
          await new Promise((resolve) => {
            const u = new SpeechSynthesisUtterance(text);
            u.lang = LANG;
            u.onend = u.onerror = resolve;
            synth.speak(u);
          });
        }
        return finish();
      }
      const url = URL.createObjectURL(blob);
      await new Promise((resolve) => {
        const a = new Audio(url);
        currentAudio = a;
        a.onended = a.onerror = () => resolve();
        a.play().catch(() => resolve());
      });
      URL.revokeObjectURL(url);
      currentAudio = null;
      finish();
    });
  }

  function speak(text) {
    text = text.replace(/[*_#`>]/g, "").trim();
    if (!text || muteBox.checked) return;
    if (usePiper()) return speakPiper(text);
    if (!synth) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = LANG;
    const v = voices[voiceSel.value];
    if (v) u.voice = v;
    u.rate = 1;
    u.pitch = 1;
    speakQueue++;
    setState("speaking");
    stopRecognition();
    u.onend = u.onerror = () => {
      speakQueue--;
      if (speakQueue <= 0 && !busy) afterSpeaking();
    };
    synth.speak(u);
  }

  function afterSpeaking() {
    speakQueue = 0;
    setState("idle");
    if (wakeBox.checked) startRecognition();
  }

  // Divide el texto que llega en streaming en frases para hablar mientras se genera.
  function makeSentenceSplitter() {
    let buf = "";
    return {
      push(chunk) {
        buf += chunk;
        let m;
        while ((m = buf.match(/^([\s\S]*?[.!?…;:\n])(\s+)/))) {
          speak(m[1]);
          buf = buf.slice(m[0].length);
        }
      },
      flush() {
        speak(buf);
        buf = "";
      },
    };
  }

  // ---------- Subtítulos y errores (la conversación no se muestra) ----------
  const caption = $("caption");
  const subtitlesBox = $("subtitles");
  subtitlesBox.checked = localStorage.getItem("jarvis.subtitles") === "1";
  const showCaption = () => subtitlesBox.checked || muteBox.checked;
  subtitlesBox.onchange = () => {
    localStorage.setItem("jarvis.subtitles", subtitlesBox.checked ? "1" : "0");
    caption.hidden = !showCaption() || !caption.textContent;
  };
  function showError(text, detail) {
    support.classList.add("error");
    support.textContent = detail ? `${text} (${detail})` : text;
    liveEl.textContent = "";
  }

  // ---------- Conversación con el servidor ----------
  async function ask(text) {
    text = text.trim();
    if (!text || busy) return;
    busy = true;
    stopSpeech();
    stopRecognition();
    liveEl.textContent = "«" + text + "»"; // lo que has dicho, hasta que Jarvis responde
    caption.textContent = "";
    caption.hidden = !showCaption();
    if (support.classList.contains("error")) { support.textContent = ""; support.classList.remove("error"); }
    addMsg("Tú", text, "user");
    setState("thinking");

    const body = addMsg("Jarvis", "", "jarvis");
    const splitter = makeSentenceSplitter();

    try {
      const post = () => fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-jarvis-key": password },
        body: JSON.stringify({
          message: text, history, ccSession, city: cityInput.value,
          fullAccess: fullAccessBox.checked, localTime: new Date().toString(),
        }),
      });
      let res = await post();
      if (res.status === 401) {
        const p = prompt("Contraseña de acceso a Jarvis:");
        if (p) {
          password = p;
          localStorage.setItem("jarvis.key", p);
          res = await post();
        }
      }
      if (!res.ok || !res.body) {
        const e = await res.json().catch(() => ({}));
        if (res.status === 401) localStorage.removeItem("jarvis.key");
        throw new Error(e.error || "HTTP " + res.status);
      }

      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let idx;
        while ((idx = buf.indexOf("\n\n")) >= 0) {
          const raw = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const ev = /^event: (.*)$/m.exec(raw)?.[1];
          const data = JSON.parse(/^data: (.*)$/m.exec(raw)?.[1] || "{}");
          if (ev === "turn") {
            history.push(...data.messages);
            saveHistory();
            if (data.ccSession) {
              ccSession = data.ccSession;
              sessionStorage.setItem("jarvis.cc", ccSession);
            }
          } else if (ev === "status") {
            if (state === "thinking") setState("thinking", data.text);
            else statusEl.textContent = data.text;
          } else if (ev === "text") {
            if (!body.textContent) liveEl.textContent = "";
            body.textContent += data.text;
            caption.textContent = body.textContent;
            log.scrollTop = log.scrollHeight;
            splitter.push(data.text);
          } else if (ev === "error") {
            body.parentElement.classList.add("error");
            body.textContent = data.text;
            showError(data.text, data.detail);
            speak(data.text);
          }
        }
      }
      splitter.flush();
    } catch (err) {
      console.error(err);
      body.parentElement.classList.add("error");
      body.textContent = err.message && !err.message.startsWith("HTTP") && err.name !== "TypeError"
        ? err.message
        : "No consigo contactar con el servidor.";
      showError(body.textContent);
    } finally {
      busy = false;
      if (speakQueue <= 0) afterSpeaking();
    }
  }

  // Restaurar la conversación visible tras recargar la página.
  for (const m of history) {
    if (m.role === "user" && typeof m.content === "string") {
      addMsg("Tú", m.content.replace(/^\[[^\]]*\]\s*/, ""), "user");
    } else if (m.role === "assistant" && Array.isArray(m.content)) {
      const t = m.content.filter((b) => b.type === "text").map((b) => b.text).join("");
      if (t) addMsg("Jarvis", t, "jarvis");
    }
  }

  form.onsubmit = (e) => {
    e.preventDefault();
    const t = input.value;
    input.value = "";
    ask(t);
  };

  $("reset").onclick = () => {
    stopSpeech();
    history = [];
    saveHistory();
    ccSession = "";
    sessionStorage.removeItem("jarvis.cc");
    log.innerHTML = "";
    liveEl.textContent = "";
    caption.textContent = "";
    caption.hidden = true;
    document.body.classList.remove("chatting");
    toggleSettings(false);
    setState("idle");
  };

  // ---------- Panel de ajustes ----------
  const settingsBtn = $("settingsBtn");
  const settingsPanel = $("settings");
  function toggleSettings(open = settingsPanel.hidden) {
    settingsPanel.hidden = !open;
    settingsBtn.setAttribute("aria-expanded", String(open));
  }
  settingsBtn.onclick = (e) => { e.stopPropagation(); toggleSettings(); };
  document.addEventListener("click", (e) => {
    if (!settingsPanel.hidden && !settingsPanel.contains(e.target)) toggleSettings(false);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") toggleSettings(false); });

  // Teclado: muestra u oculta la barra para escribir.
  const keyboardBtn = $("keyboardBtn");
  keyboardBtn.onclick = () => {
    const open = form.hidden;
    form.hidden = !open;
    keyboardBtn.setAttribute("aria-expanded", String(open));
    if (open) input.focus();
  };

  // ---------- Reconocimiento de voz ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  let recActive = false;
  let mode = "push"; // push | wake
  let awaitingCommand = false;

  const isSafari = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);
  if (!SR) {
    support.textContent = "Este navegador no admite reconocimiento de voz. Abre Jarvis con la app Jarvis o con Google Chrome; el texto funciona igual.";
  } else if (isSafari) {
    support.textContent = "En Safari el micrófono falla a menudo. Usa la app Jarvis o Google Chrome para hablar con él.";
  }

  const MIC_ERRORS = {
    "not-allowed": "Permiso de micrófono denegado. Permítelo en el navegador y en Ajustes del Sistema → Privacidad y seguridad → Micrófono.",
    "service-not-allowed": "El reconocimiento de voz no está permitido en este navegador. Usa la app Jarvis o Google Chrome.",
    "audio-capture": "No detecto ningún micrófono. Revisa Ajustes del Sistema → Sonido → Entrada.",
    network: "El reconocimiento de voz necesita internet y no consigue conectarse.",
    "language-not-supported": "El reconocimiento de voz no admite español en este navegador. Usa Google Chrome.",
  };

  function stripWake(t) {
    const lower = t.toLowerCase();
    for (const w of WAKE_WORDS) {
      const i = lower.indexOf(w);
      if (i >= 0) return { found: true, rest: t.slice(i + w.length).replace(/^[\s,.:;!¡?¿]+/, "") };
    }
    return { found: false, rest: t };
  }

  function startRecognition(forceMode) {
    if (!SR || recActive || busy || state === "speaking") return;
    mode = forceMode || (wakeBox.checked ? "wake" : "push");
    rec = new SR();
    rec.lang = LANG;
    rec.interimResults = true;
    rec.continuous = mode === "wake";

    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const t = r[0].transcript;
        if (!r.isFinal) { interim += t; continue; }

        if (mode === "push" || awaitingCommand) {
          awaitingCommand = false;
          ask(t);
          return;
        }
        // Modo escucha continua: solo actúa si oye la palabra de activación.
        const { found, rest } = stripWake(t);
        if (!found) continue;
        if (rest.trim()) {
          ask(rest);
          return;
        }
        awaitingCommand = true;
        liveEl.textContent = "";
        setState("listening", "¿Sí, señor?");
      }
      liveEl.textContent = interim;
    };
    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      support.textContent = MIC_ERRORS[e.error] || "Error del micrófono: " + e.error;
      if (e.error !== "network") wakeBox.checked = false;
    };
    rec.onend = () => {
      recActive = false;
      if (state === "listening") setState("idle");
      // En escucha continua el navegador corta cada cierto tiempo: reiniciar.
      if (wakeBox.checked && !busy && state !== "speaking") setTimeout(() => startRecognition(), 250);
    };

    try {
      rec.start();
      recActive = true;
      setState("listening", mode === "wake" && !awaitingCommand ? "Di «Jarvis» y tu pregunta" : "Te escucho…");
    } catch {
      recActive = false;
    }
  }

  function stopRecognition() {
    if (rec && recActive) {
      rec.onend = () => { recActive = false; };
      try { rec.abort(); } catch {}
    }
    recActive = false;
  }

  reactor.onclick = () => {
    if (state === "speaking") {
      stopSpeech();
      afterSpeaking();
      return;
    }
    if (recActive && mode === "push") {
      stopRecognition();
      setState("idle");
      return;
    }
    stopRecognition();
    startRecognition("push");
  };

  wakeBox.checked = localStorage.getItem("jarvis.wake") === "1";
  wakeBox.onchange = () => {
    localStorage.setItem("jarvis.wake", wakeBox.checked ? "1" : "0");
    stopRecognition();
    if (wakeBox.checked) startRecognition();
    else setState("idle");
  };
  if (wakeBox.checked) startRecognition();

  $("testVoice").onclick = () => {
    stopSpeech();
    speak("Buenas, señor. Todos los sistemas están operativos.");
  };

  // Qué motor usa el servidor (Claude Code o API).
  fetch("/api/config").then((r) => r.json()).then((c) => {
    $("engine").textContent = c.backend === "ollama" ? `Ollama · ${c.model}` : c.backend === "claude-code" ? "Claude Code" : "API de Anthropic";
    if (c.tts === "piper") {
      piperOn = true;
      loadVoices();
    }
    if (c.backend === "ollama" && c.ollama && (!c.ollama.running || !c.ollama.hasModel)) {
      showError(c.ollama.running
        ? `Falta el modelo ${c.model}. Ejecute en un terminal: ${c.pullCommand || "ollama pull " + c.model}`
        : "Ollama no está en marcha. Ábralo o ejecute en un terminal: ollama serve");
    }
    if ((c.backend === "claude-code" || c.backend === "ollama") && c.fullAccessAvailable !== false) {
      $("fullAccessRow").hidden = false;
      const saved = localStorage.getItem("jarvis.full");
      fullAccessBox.checked = saved === null ? c.fullAccessDefault !== false : saved === "1";
    }
  }).catch(() => {});

  $("micBtn").onclick = () => reactor.click();

  // Barra espaciadora = pulsar para hablar (si no estás escribiendo ni en un control).
  document.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    if (e.code === "Space" && !["INPUT", "SELECT", "BUTTON", "TEXTAREA"].includes(tag)) {
      e.preventDefault();
      reactor.click();
    }
  });
})();
