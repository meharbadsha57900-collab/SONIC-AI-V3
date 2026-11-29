import { useEffect, useRef, useState } from "react";
import "./App.css";

const CHAT_API = "/api/chat";
const CREATOR = "Adyan";
const CHAT_KEY = "sonic_v3_chats";

const SYSTEM_PROMPT = `You are SONIC, a helpful, friendly AI assistant created by ${CREATOR}. 
Reply in the same language as the user. Be clear, useful, and conversational. 
Do not call the user "Adyan Sensei" unless they explicitly ask you to.`;

function readChats() {
  try { return JSON.parse(localStorage.getItem(CHAT_KEY) || "[]"); }
  catch { return []; }
}
function saveChats(chats) {
  try { localStorage.setItem(CHAT_KEY, JSON.stringify(chats)); } catch {}
}
function makeChat() {
  return { id: crypto.randomUUID?.() || String(Date.now()), title: "New chat", messages: [] };
}
function getSpeechRecognition() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}
function pickVoice(lang, gender) {
  const voices = window.speechSynthesis?.getVoices?.() || [];
  const prefix = lang.split("-")[0].toLowerCase();
  const matches = voices.filter(v => v.lang.toLowerCase().startsWith(prefix));
  if (!matches.length) return null;
  const preferred = gender === "female"
    ? matches.find(v => /female|woman|zira|sara|heera|uzma|swara/i.test(v.name))
    : matches.find(v => /male|man|david|mark|asad|madhur/i.test(v.name));
  return preferred || matches[0];
}
function speak(text, lang, gender) {
  if (!("speechSynthesis" in window)) return false;
  const clean = String(text).replace(/```[\s\S]*?```/g, " code omitted ")
    .replace(/https?:\/\/\S+/g, "").replace(/[*_#>`]/g, " ").trim();
  if (!clean) return false;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(clean);
  utterance.lang = lang;
  utterance.rate = 1;
  utterance.pitch = 1;
  const voice = pickVoice(lang, gender);
  if (voice) utterance.voice = voice;
  window.speechSynthesis.speak(utterance);
  return true;
}

export default function App() {
  const [chats, setChats] = useState(() => {
    const old = readChats();
    return old.length ? old : [makeChat()];
  });
  const [activeId, setActiveId] = useState(() => {
    const old = readChats();
    return old[0]?.id || null;
  });
  const [view, setView] = useState("chat");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [voiceLang, setVoiceLang] = useState("ur-PK");
  const [voiceGender, setVoiceGender] = useState("female");
  const [voiceStatus, setVoiceStatus] = useState("idle");
  const [voiceText, setVoiceText] = useState("");
  const [voiceReply, setVoiceReply] = useState("");
  const [voiceError, setVoiceError] = useState("");
  const [imagePrompt, setImagePrompt] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [imageBusy, setImageBusy] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const recognitionRef = useRef(null);
  const voiceSessionRef = useRef(false);
  const messagesEndRef = useRef(null);

  const activeChat = chats.find(c => c.id === activeId) || chats[0];
  const messages = activeChat?.messages || [];

  useEffect(() => { saveChats(chats); }, [chats]);
  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, busy]);
  useEffect(() => () => {
    voiceSessionRef.current = false;
    try { recognitionRef.current?.abort(); } catch {}
    window.speechSynthesis?.cancel();
  }, []);

  function updateMessages(nextMessages) {
    setChats(prev => prev.map(c => c.id === activeChat?.id
      ? { ...c, messages: nextMessages, title: c.messages.length ? c.title : (nextMessages[0]?.content || "New chat").slice(0, 34) }
      : c));
  }

  async function askAI(history) {
    const response = await fetch(CHAT_API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "system", content: SYSTEM_PROMPT }, ...history] })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    if (!data.reply) throw new Error("AI ne khali jawab bheja.");
    return data.reply;
  }

  async function sendMessage(text = input) {
    const prompt = text.trim();
    if (!prompt || busy || !activeChat) return;
    const next = [...messages, { role: "user", content: prompt }];
    updateMessages(next);
    setInput("");
    setBusy(true);
    setError("");
    try {
      const reply = await askAI(next);
      updateMessages([...next, { role: "assistant", content: reply }]);
      if (autoSpeak) speak(reply, voiceLang, voiceGender);
    } catch (e) {
      setError(e.message || "AI connection failed.");
    } finally { setBusy(false); }
  }

  function newChat() {
    const chat = makeChat();
    setChats(prev => [chat, ...prev]);
    setActiveId(chat.id);
    setView("chat");
    setError("");
  }
  function deleteChat(id) {
    const left = chats.filter(c => c.id !== id);
    const next = left.length ? left : [makeChat()];
    setChats(next);
    if (activeId === id) setActiveId(next[0].id);
  }

  function stopVoice() {
    voiceSessionRef.current = false;
    try { recognitionRef.current?.abort(); } catch {}
    recognitionRef.current = null;
    window.speechSynthesis?.cancel();
    setVoiceStatus("idle");
  }

  async function processVoice(text) {
    if (!voiceSessionRef.current || !text.trim()) return;
    setVoiceText(text);
    setVoiceStatus("thinking");
    setVoiceError("");
    try {
      const reply = await askAI([{ role: "user", content: text }]);
      if (!voiceSessionRef.current) return;
      setVoiceReply(reply);
      setVoiceStatus("speaking");
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(reply.replace(/[*_#>`]/g, " "));
        utterance.lang = voiceLang;
        utterance.rate = 1;
        const voice = pickVoice(voiceLang, voiceGender);
        if (voice) utterance.voice = voice;
        utterance.onend = () => {
          if (voiceSessionRef.current) startListening();
          else setVoiceStatus("idle");
        };
        utterance.onerror = () => {
          if (voiceSessionRef.current) startListening();
          else setVoiceStatus("idle");
        };
        window.speechSynthesis.speak(utterance);
      } else {
        setVoiceError("Is browser mein text-to-speech support nahi hai.");
        startListening();
      }
    } catch (e) {
      setVoiceError(e.message || "AI connection failed.");
      if (voiceSessionRef.current) startListening();
    }
  }

  function startListening() {
    const Recognition = getSpeechRecognition();
    if (!Recognition) {
      setVoiceError("Live speech recognition is not supported in this browser. Chrome ya Edge try karein.");
      setVoiceStatus("idle");
      voiceSessionRef.current = false;
      return;
    }
    if (!voiceSessionRef.current) return;
    try {
      const recognition = new Recognition();
      recognition.lang = voiceLang;
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onstart = () => setVoiceStatus("listening");
      recognition.onresult = event => {
        const text = event.results?.[0]?.[0]?.transcript || "";
        if (text.trim()) processVoice(text.trim());
      };
      recognition.onerror = event => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setVoiceError("Microphone permission allow karein, phir dobara start karein.");
          stopVoice();
        } else if (event.error !== "no-speech" && voiceSessionRef.current) {
          setVoiceError(`Microphone error: ${event.error}`);
        }
      };
      recognition.onend = () => {
        if (voiceSessionRef.current && voiceStatus === "listening") {
          // Recognition normally ends after one utterance; next cycle starts after reply.
        }
      };
      recognitionRef.current = recognition;
      recognition.start();
    } catch (e) {
      setVoiceError(e.message || "Microphone start nahi ho saka.");
      setVoiceStatus("idle");
      voiceSessionRef.current = false;
    }
  }

  function startVoice() {
    if (!getSpeechRecognition()) {
      setVoiceError("Live Voice ke liye Chrome ya Edge use karein.");
      return;
    }
    voiceSessionRef.current = true;
    setVoiceError("");
    setVoiceText("");
    setVoiceReply("");
    setVoiceStatus("listening");
    startListening();
  }

  async function generateImage() {
    if (!imagePrompt.trim() || imageBusy) return;
    setImageBusy(true);
    setImageUrl("");
    try {
      const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(imagePrompt.trim())}?width=1024&height=1024&nologo=true`;
      const response = await fetch(url);
      if (!response.ok) throw new Error("Image service abhi available nahi. Baad mein try karein.");
      setImageUrl(url);
    } catch (e) { setError(e.message); }
    finally { setImageBusy(false); }
  }

  return (
    <div className="sonic-app">
      <aside className={`sidebar ${sidebarOpen ? "open" : "closed"}`}>
        <button className="new-chat" onClick={newChat}>＋ New chat</button>
        <nav className="nav-list">
          <button className={view === "chat" ? "active" : ""} onClick={() => setView("chat")}>💬 AI Chat</button>
          <button className={view === "voice" ? "active" : ""} onClick={() => setView("voice")}>🎙️ Live Voice</button>
          <button className={view === "image" ? "active" : ""} onClick={() => setView("image")}>🎨 Image Studio</button>
        </nav>
        <div className="history-title">CHATS</div>
        <div className="history-list">
          {chats.map(chat => (
            <div className={`history-item ${chat.id === activeId ? "selected" : ""}`} key={chat.id}>
              <button className="history-open" onClick={() => { setActiveId(chat.id); setView("chat"); }}>
                {chat.title}
              </button>
              <button className="delete-chat" aria-label="Delete chat" onClick={() => deleteChat(chat.id)}>×</button>
            </div>
          ))}
        </div>
        <div className="sidebar-foot"><span className="avatar">A</span><div><b>SONIC AI</b><small>Personal assistant</small></div></div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="menu-button" onClick={() => setSidebarOpen(v => !v)}>☰</button>
          <div className="brand">⚡ SONIC <span>AI</span></div>
          <span className="mode-pill">{view === "chat" ? "CHAT" : view === "voice" ? "LIVE" : "STUDIO"}</span>
        </header>

        {view === "chat" && <section className="chat-page">
          <div className="messages">
            {!messages.length && <div className="welcome">
              <div className="logo-orb">⚡</div>
              <h1>What's on your mind today?</h1>
              <p>SONIC se kuch bhi poochho.</p>
              <div className="suggestions">
                {["Mujhe AI samjhao", "Write a short story", "Help me with coding", "Tell me a science fact"].map(s =>
                  <button key={s} onClick={() => setInput(s)}>{s}</button>)}
              </div>
            </div>}
            {messages.map((m, i) => <article className={`message ${m.role}`} key={`${activeChat?.id}-${i}`}>
              <div className="message-avatar">{m.role === "user" ? "YOU" : "⚡"}</div>
              <div className="message-content"><b>{m.role === "user" ? "You" : "SONIC"}</b><p>{m.content}</p>
                {m.role === "assistant" && <button className="small-action" onClick={() => speak(m.content, voiceLang, voiceGender)}>🔊 Listen</button>}
              </div>
            </article>)}
            {busy && <div className="loading">SONIC soch raha hai…</div>}
            <div ref={messagesEndRef} />
          </div>
          {error && <div className="error-banner">{error}</div>}
          <div className="composer">
            <textarea value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
            }} placeholder="Message SONIC…" rows={1} />
            <button onClick={() => sendMessage()} disabled={busy || !input.trim()}>{busy ? "…" : "↑"}</button>
          </div>
          <div className="composer-tools">
            <label><input type="checkbox" checked={autoSpeak} onChange={e => setAutoSpeak(e.target.checked)} /> Read replies aloud</label>
            <span>AI can make mistakes. Check important information.</span>
          </div>
        </section>}

        {view === "voice" && <section className="voice-page">
          <div className={`voice-card ${voiceStatus}`}>
            <button className={`voice-orb ${voiceStatus}`} onClick={() => voiceSessionRef.current ? stopVoice() : startVoice()}>
              <span>🎙️</span>
            </button>
            <h1>{voiceStatus === "listening" ? "Listening…" : voiceStatus === "thinking" ? "Thinking…" : voiceStatus === "speaking" ? "Speaking…" : "Live Voice"}</h1>
            <p>Start dabao, phir apni baat karein. SONIC jawab dega.</p>
            <div className="voice-settings">
              <label>Language
                <select value={voiceLang} disabled={voiceSessionRef.current} onChange={e => setVoiceLang(e.target.value)}>
                  <option value="ur-PK">Urdu</option><option value="hi-IN">Hindi</option><option value="en-US">English</option>
                </select>
              </label>
              <label>Voice
                <select value={voiceGender} onChange={e => setVoiceGender(e.target.value)}>
                  <option value="female">Female</option><option value="male">Male</option>
                </select>
              </label>
            </div>
            {!voiceSessionRef.current
              ? <button className="primary-button" onClick={startVoice}>🎙 Start conversation</button>
              : <button className="stop-button" onClick={stopVoice}>■ End conversation</button>}
            {voiceError && <div className="error-banner">{voiceError}</div>}
            <div className="voice-transcript"><b>YOU</b><p>{voiceText || "Aapki baat yahan nazar aayegi."}</p><b>SONIC</b><p>{voiceReply || "SONIC ka jawab yahan nazar aayega."}</p></div>
          </div>
        </section>}

        {view === "image" && <section className="image-page">
          <h1>Image Studio</h1><p>Apni image ka idea likhein.</p>
          <textarea value={imagePrompt} onChange={e => setImagePrompt(e.target.value)} placeholder="A cinematic futuristic city at sunset…" />
          <button className="primary-button" disabled={imageBusy || !imagePrompt.trim()} onClick={generateImage}>{imageBusy ? "Generating…" : "🎨 Generate image"}</button>
          {imageUrl && <img className="generated-image" src={imageUrl} alt={imagePrompt} />}
          {error && <div className="error-banner">{error}</div>}
        </section>}
      </main>
    </div>
  );
}
