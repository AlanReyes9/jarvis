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

  let sessionId = localStorage.getItem("jarvis.session") || null;
  let state = "idle"; // idle | listening | thinking | speaking
  let busy = false;

  // ---------- Reloj ----------
  const tick = () => {
    $("clock").textContent = new Date().toLocaleString("es-ES", {
      weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
  };
  tick();
  setInterval(tick, 1000);

  // ---------- Estado visual ----------
  const LABELS = { idle: "En espera", listening: "Escuchando…", thinking: "Procesando…", speaking: "Hablando…" };
  function setState(s, label) {
    state = s;
    reactor.className = "reactor " + (s === "idle" ? "" : s);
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
    log.scrollTop = log.scrollHeight;
    return body;
  }

  // ---------- Síntesis de voz ----------
  const synth = window.speechSynthesis;
  let voices = [];
  let speakQueue = 0;

  function loadVoices() {
    if (!synth) return;
    voices = synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith("es"));
    const saved = localStorage.getItem("jarvis.voice");
    voiceSel.innerHTML = "";
    voiceSel.hidden = voices.length === 0;
    voices.forEach((v, i) => {
      const o = document.createElement("option");
      o.value = i;
      o.textContent = `${v.name} (${v.lang})`;
      if (v.name === saved) o.selected = true;
      voiceSel.append(o);
    });
    if (!saved) {
      // Preferir una voz masculina/española si existe.
      const pref = voices.findIndex((v) => /jorge|pablo|alvaro|álvaro|diego|male|hombre/i.test(v.name) && v.lang === "es-ES");
      const es = voices.findIndex((v) => v.lang === "es-ES");
      voiceSel.value = String(pref >= 0 ? pref : es >= 0 ? es : 0);
    }
  }
  if (synth) {
    loadVoices();
    synth.onvoiceschanged = loadVoices;
  }
  voiceSel.onchange = () => {
    const v = voices[voiceSel.value];
    if (v) localStorage.setItem("jarvis.voice", v.name);
  };
  muteBox.checked = localStorage.getItem("jarvis.mute") === "1";
  muteBox.onchange = () => {
    localStorage.setItem("jarvis.mute", muteBox.checked ? "1" : "0");
    if (muteBox.checked && synth) synth.cancel();
  };

  function speak(text) {
    text = text.replace(/[*_#`>]/g, "").trim();
    if (!text || !synth || muteBox.checked) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = LANG;
    const v = voices[voiceSel.value];
    if (v) u.voice = v;
    u.rate = 1.05;
    u.pitch = 0.9;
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

  // ---------- Conversación con el servidor ----------
  async function ask(text) {
    text = text.trim();
    if (!text || busy) return;
    busy = true;
    if (synth) synth.cancel();
    speakQueue = 0;
    stopRecognition();
    liveEl.textContent = "";
    addMsg("TÚ", text, "user");
    setState("thinking");

    const body = addMsg("JARVIS", "", "jarvis");
    const splitter = makeSentenceSplitter();

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, sessionId, localTime: new Date().toString() }),
      });
      if (!res.ok || !res.body) throw new Error("HTTP " + res.status);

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
          if (ev === "session") {
            sessionId = data.sessionId;
            localStorage.setItem("jarvis.session", sessionId);
          } else if (ev === "status") {
            if (state === "thinking") setState("thinking", data.text);
          } else if (ev === "text") {
            body.textContent += data.text;
            log.scrollTop = log.scrollHeight;
            splitter.push(data.text);
          } else if (ev === "error") {
            body.parentElement.classList.add("error");
            body.textContent = data.text;
            speak(data.text);
          }
        }
      }
      splitter.flush();
    } catch (err) {
      console.error(err);
      body.parentElement.classList.add("error");
      body.textContent = "No consigo contactar con el servidor.";
    } finally {
      busy = false;
      if (speakQueue <= 0) afterSpeaking();
    }
  }

  form.onsubmit = (e) => {
    e.preventDefault();
    const t = input.value;
    input.value = "";
    ask(t);
  };

  $("reset").onclick = async () => {
    if (synth) synth.cancel();
    await fetch("/api/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    });
    sessionId = null;
    localStorage.removeItem("jarvis.session");
    log.innerHTML = "";
    setState("idle");
  };

  // ---------- Reconocimiento de voz ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  let recActive = false;
  let mode = "push"; // push | wake
  let awaitingCommand = false;

  if (!SR) {
    support.textContent = "Tu navegador no admite reconocimiento de voz. Usa Chrome o Edge para hablar con Jarvis; el texto funciona igual.";
  }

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
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        support.textContent = "Permiso de micrófono denegado. Actívalo en el navegador para usar la voz.";
        wakeBox.checked = false;
      }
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
      setState("listening", mode === "wake" && !awaitingCommand ? "Di «Jarvis…»" : "Escuchando…");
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
    if (state === "speaking" && synth) {
      synth.cancel();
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

  // Barra espaciadora = pulsar para hablar (si no estás escribiendo).
  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" && document.activeElement !== input) {
      e.preventDefault();
      reactor.click();
    }
  });
})();
