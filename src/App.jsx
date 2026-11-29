import { useState, useRef, useEffect, useCallback } from "react";
import "./App.css";

const API_URL = "http://localhost:3000/api/chat";
const TTS_URL = "http://localhost:3000/api/tts";
const IMAGE_BASE = "https://image.pollinations.ai/prompt";
const CREATOR = "Adyan Sensei";

const NEURAL_VOICES = {
  "ur-PK": { female: "ur-PK-UzmaNeural", male: "ur-PK-AsadNeural" },
  "hi-IN": { female: "hi-IN-SwaraNeural", male: "hi-IN-MadhurNeural" },
  "en-US": { female: "en-US-AriaNeural", male: "en-US-GuyNeural" },
};

const IMAGE_MODELS = { "Flux (Realistic)": "flux", "Turbo (Fast)": "turbo" };

const IMAGE_STYLES = {
  Realistic: "ultra realistic photo, natural lighting, sharp focus, 8k, photorealistic, detailed skin texture",
  Anime: "anime style, vibrant colors, clean lines, detailed illustration",
  "3D Render": "3d render, octane render, soft studio lighting, highly detailed",
  "Neon Cyberpunk": "neon cyberpunk style, purple and pink glow, futuristic, cinematic lighting",
  Painting: "oil painting, expressive brush strokes, rich colors, artistic",
};

const IMAGE_SIZES = { Square: [1024, 1024], Landscape: [1280, 720], Portrait: [720, 1280] };

const IDENTITY_PROMPT =
  `Your name is SONIC. You were created by ${CREATOR}. If anyone asks who made, created, built, ` +
  `developed or owns you, answer that you were created by ${CREATOR}. Never name any other creator.`;

const CHAT_SYSTEM_PROMPT =
  "You are SONIC, a helpful and friendly AI assistant. Reply in the same language the user writes in. " +
  IDENTITY_PROMPT;

const BASE_VOICE_PROMPT =
  "You are SONIC, a friendly voice assistant. Reply in the same language the user speaks. " +
  "Talk like a warm, relaxed human in one or two short sentences. Do not use emojis, markdown, " +
  "bullet points, symbols, links or code. Be natural and conversational. " +
  IDENTITY_PROMPT;

const DEVANAGARI_PROMPT =
  " IMPORTANT: The speaker can only read Devanagari script. If the user speaks Urdu or Hindi, " +
  "reply in simple spoken Hindustani written ONLY in Devanagari script, never in Arabic/Urdu script.";

function isCreatorQuestion(raw) {
  const t = raw.toLowerCase().replace(/[?؟!.,।۔]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return false;
  const patterns = [
    /\bwho\b.*\b(made|created|built|developed|designed|programmed|invented|owns?)\b.*\b(you|u)\b/,
    /\bwho\b.*\b(your|ur)\b.*\b(creator|developer|maker|owner|founder|programmer|father)\b/,
    /\b(your|ur)\s+(creator|developer|maker|owner|founder|programmer)\b/,
    /\b(tumhe|tumhen|tumhein|tumko|tujhe|tujhko|aapko|apko|aap ko|tum ko)\b.*\b(kis|kisne|kisny|kon|kaun|kon sa)\b.*\b(bana|banaya|bnaya|banai|bnai|banay|bnay)/,
    /\bkis\s?(ne|ny)\b.*\b(bana|banaya|bnaya|banai|bnai|banay|bnay)/,
    /\b(tumhara|tumhari|tera|teri|aapka|apka|aapki|apki)\b.*\b(creator|developer|maker|malik|owner|founder|banane wala|bananay wala)/,
    /(تمہیں|تمھیں|آپ کو|آپکو|تجھے).*(کس نے|کون).*(بنایا|بنائی)/,
    /کس نے.*(بنایا|بنائی)/,
    /(تمہارا|تمھارا|آپ کا|آپکا|تیرا).*(خالق|بنانے والا|مالک|ڈویلپر|بنانے والے|موجد)/,
    /(तुम्हें|आपको|तुझे).*(किसने|कौन).*(बनाया)/,
    /किसने.*बनाया/,
  ];
  return patterns.some((p) => p.test(t));
}

const ROMAN_URDU_HINTS = /\b(tumhe|tumhein|tumko|tujhe|aapko|apko|kisne|kisny|kis ne|kis ny|kon|kaun|banaya|bnaya|tumhara|aapka|apka)\b/i;

function creatorAnswer(question, preferred) {
  const urdu = { text: "مجھے ادیان سینسی نے بنایا ہے۔", lang: "ur-PK" };
  const hindi = { text: "मुझे अदियान सेंसी ने बनाया है।", lang: "hi-IN" };
  const english = { text: `I was created by ${CREATOR}.`, lang: "en-US" };
  let result;
  if (preferred === "devanagari") result = hindi;
  else if (preferred === "english") result = english;
  else if (preferred === "urdu") result = urdu;
  else if (/[\u0600-\u06FF]/.test(question)) result = urdu;
  else if (/[\u0900-\u097F]/.test(question)) result = hindi;
  else if (ROMAN_URDU_HINTS.test(question)) {
    return { text: `Mujhe ${CREATOR} ne banaya hai.`, speak: urdu.text, lang: "ur-PK" };
  } else result = english;
  return { text: result.text, speak: result.text, lang: result.lang };
}

function cleanSpeechText(text) {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_~#>|]/g, " ")
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Component}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitIntoChunks(text) {
  if (!text) return [];
  const parts = text.match(/[^.!?।۔؟\n]+[.!?।۔؟]*/g) || [text];
  const chunks = [];
  let current = "";
  for (const part of parts) {
    const limit = chunks.length === 0 ? 90 : 200;
    if ((current + part).length > limit && current) {
      chunks.push(current.trim());
      current = part;
    } else {
      current += part;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

function waitForVoices() {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    const now = synth.getVoices();
    if (now.length) return resolve(now);
    const done = () => resolve(synth.getVoices());
    const timer = setTimeout(done, 2500);
    synth.addEventListener("voiceschanged", () => { clearTimeout(timer); done(); }, { once: true });
  });
}

function findVoice(voices, lang) {
  const full = lang.toLowerCase();
  const code = full.split("-")[0];
  return (
    voices.find((v) => v.lang.toLowerCase().replace("_", "-") === full) ||
    voices.find((v) => v.lang.toLowerCase().replace("_", "-").startsWith(code)) ||
    null
  );
}

function detectLang(text) {
  if (/[\u0600-\u06FF]/.test(text)) return "ur-PK";
  if (/[\u0900-\u097F]/.test(text)) return "hi-IN";
  return "en-US";
}

function loadImage(url, timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => { img.src = ""; reject(new Error("timeout")); }, timeoutMs);
    img.onload = () => { clearTimeout(timer); resolve(url); };
    img.onerror = () => { clearTimeout(timer); reject(new Error("failed")); };
    img.src = url;
  });
}

const USERS_KEY = "sonic_users";
const SESSION_KEY = "sonic_session";
const CHATS_KEY = "sonic_chats";

function getUsers() { try { return JSON.parse(localStorage.getItem(USERS_KEY) || "[]"); } catch { return []; } }
function saveUsers(users) { localStorage.setItem(USERS_KEY, JSON.stringify(users)); }
function getSession() { try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch { return null; } }
function setSession(email) { if (email) localStorage.setItem(SESSION_KEY, JSON.stringify({ email, at: Date.now() })); else localStorage.removeItem(SESSION_KEY); }
function hashPassword(pw) { let h = 0; for (let i = 0; i < pw.length; i++) { h = (h << 5) - h + pw.charCodeAt(i); h |= 0; } return "h" + Math.abs(h).toString(36) + "_" + pw.length; }

function registerUser(name, email, password) {
  const users = getUsers();
  const norm = email.trim().toLowerCase();
  if (users.some((u) => u.email === norm)) return { ok: false, error: "Ye email pehle se registered hai. Login karo." };
  if (password.length < 6) return { ok: false, error: "Password kam se kam 6 characters ka hona chahiye." };
  const user = { name: name.trim(), email: norm, password: hashPassword(password), createdAt: Date.now() };
  users.push(user); saveUsers(users); setSession(norm);
  return { ok: true, user };
}

function loginUser(email, password) {
  const users = getUsers();
  const norm = email.trim().toLowerCase();
  const user = users.find((u) => u.email === norm);
  if (!user) return { ok: false, error: "Is email se koi account nahi mila." };
  if (user.password !== hashPassword(password)) return { ok: false, error: "Password galat hai." };
  setSession(norm);
  return { ok: true, user };
}

function getChats(email) { try { const all = JSON.parse(localStorage.getItem(CHATS_KEY) || "{}"); return all[email] || []; } catch { return []; } }
function saveChats(email, chats) { try { const all = JSON.parse(localStorage.getItem(CHATS_KEY) || "{}"); all[email] = chats; localStorage.setItem(CHATS_KEY, JSON.stringify(all)); } catch {} }

function newChatObject() {
  return { id: "c_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7), title: "New chat", messages: [], createdAt: Date.now(), updatedAt: Date.now() };
}

// ---------- AUTH SCREEN ----------
function AuthScreen({ onAuth }) {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function submit(e) {
    e.preventDefault();
    setError(""); setBusy(true);
    setTimeout(() => {
      const result = mode === "login" ? loginUser(email, password) : registerUser(name, email, password);
      setBusy(false);
      if (!result.ok) { setError(result.error); return; }
      onAuth(result.user);
    }, 200);
  }

  function quickDemo() {
    const demo = getUsers().find((u) => u.email === "demo@sonic.ai");
    if (!demo) registerUser("Demo User", "demo@sonic.ai", "demo123");
    else setSession("demo@sonic.ai");
    onAuth({ name: "Demo User", email: "demo@sonic.ai" });
  }

  return (
    <div className="auth-screen">
      <div className="auth-bg-glow" />
      <div className="auth-card">
        <div className="auth-brand"><span className="brand-icon">⚡</span><span>SONIC<span className="brand-highlight"> AI</span></span></div>
        <h1 className="auth-title">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
        <p className="auth-sub">{mode === "login" ? "Sign in to continue." : "Join SONIC in seconds."}</p>
        <form onSubmit={submit} className="auth-form">
          {mode === "register" && (
            <div className="auth-field">
              <label>Full name</label>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Adyan Sensei" required minLength={2} />
            </div>
          )}
          <div className="auth-field">
            <label>Email</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required />
          </div>
          <div className="auth-field">
            <label>Password</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required minLength={6} />
          </div>
          {error && <div className="auth-error">{error}</div>}
          <button className="auth-submit" type="submit" disabled={busy}>{busy ? "..." : mode === "login" ? "Sign in" : "Create account"}</button>
        </form>
        <div className="auth-switch">
          {mode === "login" ? <>New here? <button onClick={() => { setMode("register"); setError(""); }}>Create account</button></> : <>Have an account? <button onClick={() => { setMode("login"); setError(""); }}>Sign in</button></>}
        </div>
        <div className="auth-divider"><span>or</span></div>
        <button className="auth-demo" onClick={quickDemo}>Try demo account</button>
        <p className="auth-credit">Created by {CREATOR}</p>
      </div>
    </div>
  );
}

// ---------- MAIN APP ----------
function App() {
  const [user, setUser] = useState(() => {
    const s = getSession();
    if (!s) return null;
    const u = getUsers().find((x) => x.email === s.email);
    return u ? { name: u.name, email: u.email } : null;
  });

  const [view, setView] = useState("chat"); // chat | voice | image
  const [chats, setChats] = useState([]);
  const [activeChatId, setActiveChatId] = useState(null);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [speakingIndex, setSpeakingIndex] = useState(-1);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const chatEndRef = useRef(null);

  // image
  const [imgPrompt, setImgPrompt] = useState("");
  const [imgStyle, setImgStyle] = useState("Realistic");
  const [imgSize, setImgSize] = useState("Square");
  const [imgModel, setImgModel] = useState("Flux (Realistic)");
  const [imgLoading, setImgLoading] = useState(false);
  const [imgError, setImgError] = useState("");
  const [imgResult, setImgResult] = useState(null);
  const [imgGallery, setImgGallery] = useState([]);
  const [imgStatus, setImgStatus] = useState("");

  // live voice
  const [voiceLanguage, setVoiceLanguage] = useState("ur-PK");
  const [voiceGender, setVoiceGender] = useState("female");
  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceState, setVoiceState] = useState("idle"); // idle | listening | thinking | speaking
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [voiceReply, setVoiceReply] = useState("");
  const [voiceHistory, setVoiceHistory] = useState([]);
  const [voiceNote, setVoiceNote] = useState("");
  const voiceLangRef = useRef("ur-PK");
  const genderRef = useRef("female");
  const sessionRef = useRef(false);
  const waitingRef = useRef(false);
  const recognizerRef = useRef(null);
  const ttsAbortRef = useRef(null);
  const audioRef = useRef(null);
  const speakIdRef = useRef(0);
  const utterancesRef = useRef([]);
  const serverDownRef = useRef(false);
  const voiceHistoryRef = useRef([]);
  const planRef = useRef(null);
  const restartTimerRef = useRef(null);
  const chatAbortRef = useRef(null);
  const lastDirectCallRef = useRef(0);

  useEffect(() => { voiceLangRef.current = voiceLanguage; planRef.current = null; }, [voiceLanguage]);
  useEffect(() => { genderRef.current = voiceGender; }, [voiceGender]);

  useEffect(() => {
    if (!user) return;
    const loaded = getChats(user.email);
    setChats(loaded);
    if (loaded.length > 0) setActiveChatId(loaded[0].id);
    else {
      const fresh = newChatObject();
      setChats([fresh]); setActiveChatId(fresh.id); saveChats(user.email, [fresh]);
    }
  }, [user]);

  useEffect(() => { if (user && chats.length > 0) saveChats(user.email, chats); }, [chats, user]);
  useEffect(() => { waitForVoices(); return () => stopAllVoice(); }, []);
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [chats, activeChatId, chatLoading]);
  useEffect(() => {
    if (view !== "chat") { stopChatAudio(); setSpeakingIndex(-1); }
    if (view !== "voice") stopLiveVoice(false);
  }, [view]);

  const activeChat = chats.find((c) => c.id === activeChatId);
  const messages = activeChat ? activeChat.messages : [];

  function updateActiveChat(updater) {
    setChats((prev) => prev.map((c) => (c.id === activeChatId ? { ...updater(c), updatedAt: Date.now() } : c)));
  }

  // ================= AUDIO =================
  function stopChatAudio() {
    speakIdRef.current += 1;
    ttsAbortRef.current?.abort();
    if (audioRef.current) {
      audioRef.current.onended = null; audioRef.current.onerror = null;
      try { audioRef.current.pause(); } catch {}
      audioRef.current = null;
    }
    window.speechSynthesis.cancel();
  }

  function stopAllVoice() {
    sessionRef.current = false; waitingRef.current = false;
    clearTimeout(restartTimerRef.current); chatAbortRef.current?.abort();
    if (recognizerRef.current) {
      const r = recognizerRef.current;
      r.onend = null; r.onresult = null; r.onerror = null; r.onstart = null;
      try { r.abort(); } catch {}
      recognizerRef.current = null;
    }
    stopChatAudio();
  }

  function handleLogout() {
    stopAllVoice();
    setSession(null); setUser(null);
    setChats([]); setActiveChatId(null);
    setImgGallery([]); setImgResult(null);
    setVoiceHistory([]); setVoiceReply(""); setVoiceTranscript("");
    setVoiceActive(false); setVoiceState("idle");
  }

  function createNewChat() {
    const fresh = newChatObject();
    setChats((prev) => [fresh, ...prev]);
    setActiveChatId(fresh.id);
    setView("chat");
    setChatInput("");
  }

  function deleteChat(id) {
    setChats((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (next.length === 0) {
        const fresh = newChatObject();
        setActiveChatId(fresh.id);
        return [fresh];
      }
      if (activeChatId === id) setActiveChatId(next[0].id);
      return next;
    });
  }

  // ================= IMAGE =================
  async function toEnglishPrompt(text) {
    if (!/[^\x00-\x7F]/.test(text)) return text;
    try {
      const response = await fetch(API_URL, {
        method: "POST", headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          messages: [
            { role: "system", content: "Translate the user's image idea into one detailed English image generation prompt. Output only the prompt, no quotes, no extra text." },
            { role: "user", content: text },
          ],
        }),
      });
      const data = await response.json().catch(() => ({}));
      const reply = (data.reply || "").trim();
      return response.ok && reply && reply.length < 500 ? reply : text;
    } catch { return text; }
  }

  async function generateImage() {
    const idea = imgPrompt.trim();
    if (!idea || imgLoading) return;
    setImgLoading(true); setImgError(""); setImgStatus("Preparing...");
    try {
      const english = await toEnglishPrompt(idea);
      const finalPrompt = english + ", " + IMAGE_STYLES[imgStyle];
      const [width, height] = IMAGE_SIZES[imgSize];
      const modelId = IMAGE_MODELS[imgModel];
      const seed = Math.floor(Math.random() * 1e9);
      const wait = 15000 - (Date.now() - lastDirectCallRef.current);
      if (wait > 0) { setImgStatus(`Cooldown: ${Math.ceil(wait / 1000)}s...`); await new Promise((r) => setTimeout(r, wait)); }
      setImgStatus(`Generating with ${imgModel}...`);
      lastDirectCallRef.current = Date.now();
      const url = `${IMAGE_BASE}/${encodeURIComponent(finalPrompt)}?width=${width}&height=${height}&seed=${seed}&model=${modelId}&nologo=true&enhance=true`;
      let imageUrl = null;
      for (let attempt = 0; attempt < 3 && !imageUrl; attempt++) {
        try {
          if (attempt > 0) { setImgStatus(`Retry ${attempt + 1}/3...`); await new Promise((r) => setTimeout(r, 4000)); }
          imageUrl = await loadImage(url + `&_r=${attempt}`, 80000);
        } catch {}
      }
      if (!imageUrl) throw new Error("Image timed out. Free tier busy — wait 15 seconds and try again.");
      const item = { url: imageUrl, prompt: idea, style: imgStyle, size: imgSize, model: imgModel };
      setImgResult(item); setImgGallery((old) => [item, ...old].slice(0, 8));
    } catch (error) { setImgError(error.message); }
    finally { setImgLoading(false); setImgStatus(""); }
  }

  async function downloadImage(url) {
    try {
      const response = await fetch(url); const blob = await response.blob();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob); link.download = "sonic-image.png"; link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    } catch { window.open(url, "_blank"); }
  }

  // ================= TTS CORE =================
  async function fetchAudio(text, lang, signal) {
    const table = NEURAL_VOICES[lang] || NEURAL_VOICES["en-US"];
    const response = await fetch(TTS_URL, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal,
      body: JSON.stringify({ text, voice: table[genderRef.current] || table.female }),
    });
    if (!response.ok) throw new Error("TTS failed");
    const blob = await response.blob();
    if (!blob.size) throw new Error("Empty audio");
    return blob;
  }

  function speakServer(text, { lang, onStart, onEnd, onFail }) {
    const chunks = splitIntoChunks(cleanSpeechText(text));
    const id = ++speakIdRef.current;
    if (chunks.length === 0) { onEnd?.(id); return id; }
    ttsAbortRef.current?.abort();
    const controller = new AbortController(); ttsAbortRef.current = controller;
    const jobs = chunks.map((c) => fetchAudio(c, lang, controller.signal));
    jobs.forEach((j) => j.catch(() => {}));
    (async () => {
      let started = false;
      for (let i = 0; i < jobs.length; i++) {
        let blob;
        try { blob = await jobs[i]; } catch {
          if (id !== speakIdRef.current) return;
          if (!started) { onFail?.(id); return; }
          continue;
        }
        if (id !== speakIdRef.current) return;
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audioRef.current = audio;
        await new Promise((resolve) => {
          audio.onplay = () => { if (!started) { started = true; if (id === speakIdRef.current) onStart?.(id); } };
          audio.onended = resolve; audio.onerror = resolve;
          audio.play().catch(() => { if (!started && id === speakIdRef.current) onFail?.(id); resolve(); });
        });
        URL.revokeObjectURL(url);
        if (id !== speakIdRef.current) return;
      }
      if (id === speakIdRef.current) onEnd?.(id);
    })();
    return id;
  }

  function speakBrowser(text, { lang, voice, onStart, onEnd, onSilent }) {
    const synth = window.speechSynthesis;
    const chunks = splitIntoChunks(cleanSpeechText(text));
    const id = ++speakIdRef.current;
    if (chunks.length === 0) { onEnd?.(id); return id; }
    if (synth.speaking || synth.pending) synth.cancel();
    utterancesRef.current = [];
    let started = false;
    const watchdog = setTimeout(() => { if (!started && id === speakIdRef.current) { synth.cancel(); onSilent?.(id); } }, 5000);
    setTimeout(() => {
      if (id !== speakIdRef.current) return;
      chunks.forEach((chunk, i) => {
        const u = new SpeechSynthesisUtterance(chunk);
        u.lang = lang; u.rate = 1; u.pitch = 1; u.volume = 1;
        if (voice) u.voice = voice;
        u.onstart = () => { if (!started) { started = true; clearTimeout(watchdog); if (id === speakIdRef.current) onStart?.(id); } };
        if (i === chunks.length - 1) { u.onend = () => { clearTimeout(watchdog); onEnd?.(id); }; }
        u.onerror = (e) => {
          if (e.error === "canceled" || e.error === "interrupted") return;
          clearTimeout(watchdog);
          if (id === speakIdRef.current) onSilent?.(id, e.error);
        };
        utterancesRef.current.push(u); synth.speak(u);
      });
      synth.resume();
    }, 120);
    return id;
  }

  async function browserPlan(lang) {
    const voices = await waitForVoices();
    if (lang === "ur-PK") {
      const urdu = findVoice(voices, "ur-PK");
      if (urdu) return { lang: "ur-PK", voice: urdu, devanagari: false };
      const hindi = findVoice(voices, "hi-IN");
      if (hindi) return { lang: "hi-IN", voice: hindi, devanagari: true };
      return { lang: "ur-PK", voice: null, devanagari: false };
    }
    return { lang, voice: findVoice(voices, lang), devanagari: false };
  }

  async function speakAny(text, { lang, onStart, onEnd, onSilent }) {
    const fallback = async () => {
      serverDownRef.current = true; planRef.current = null;
      const plan = await browserPlan(lang);
      speakBrowser(text, { lang: plan.lang, voice: plan.voice, onStart, onEnd, onSilent });
    };
    if (serverDownRef.current) {
      const plan = await browserPlan(lang);
      speakBrowser(text, { lang: plan.lang, voice: plan.voice, onStart, onEnd, onSilent });
      return;
    }
    speakServer(text, { lang, onStart, onEnd, onFail: fallback });
  }

  async function resolvePlan() {
    if (planRef.current) return planRef.current;
    const lang = voiceLangRef.current;
    if (!serverDownRef.current) {
      try {
        await fetchAudio(lang === "en-US" ? "Hello" : "ہیلو", lang, AbortSignal.timeout(8000));
        planRef.current = { natural: true, devanagari: false }; setVoiceNote("");
        return planRef.current;
      } catch { serverDownRef.current = true; }
    }
    const bp = await browserPlan(lang);
    planRef.current = { natural: false, devanagari: bp.devanagari };
    setVoiceNote("TTS server offline — using browser voice." + (bp.devanagari ? " Replies in Devanagari." : ""));
    return planRef.current;
  }

  // ================= TEXT CHAT =================
  async function sendMessage() {
    const text = chatInput.trim();
    if (!text || chatLoading || !activeChat) return;
    const userMsg = { role: "user", content: text, at: Date.now() };
    const updatedMessages = [...messages, userMsg];
    const newTitle = messages.length === 0 ? (text.length > 40 ? text.slice(0, 40) + "…" : text) : activeChat.title;
    updateActiveChat((c) => ({ ...c, messages: updatedMessages, title: newTitle }));
    setChatInput("");

    if (isCreatorQuestion(text)) {
      const answer = creatorAnswer(text);
      const nextMsgs = [...updatedMessages, { role: "assistant", content: answer.text, speak: answer.speak, speakLang: answer.lang, at: Date.now() }];
      updateActiveChat((c) => ({ ...c, messages: nextMsgs }));
      if (autoSpeak) speakChatMessage(answer.speak, nextMsgs.length - 1, answer.lang);
      return;
    }

    setChatLoading(true);
    try {
      const apiMessages = updatedMessages.map(({ role, content }) => ({ role, content }));
      const response = await fetch(API_URL, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: [{ role: "system", content: CHAT_SYSTEM_PROMPT }, ...apiMessages] }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "AI request failed");
      const reply = data.reply || "I could not generate a reply.";
      const nextMsgs = [...updatedMessages, { role: "assistant", content: reply, at: Date.now() }];
      updateActiveChat((c) => ({ ...c, messages: nextMsgs }));
      if (autoSpeak) speakChatMessage(reply, nextMsgs.length - 1);
    } catch (error) {
      const nextMsgs = [...updatedMessages, { role: "assistant", content: "Error: " + error.message, at: Date.now() }];
      updateActiveChat((c) => ({ ...c, messages: nextMsgs }));
    } finally { setChatLoading(false); }
  }

  function speakChatMessage(text, index, langOverride) {
    if (speakingIndex === index) { stopChatAudio(); setSpeakingIndex(-1); return; }
    speakAny(text, {
      lang: langOverride || detectLang(text),
      onStart: () => setSpeakingIndex(index),
      onEnd: () => setSpeakingIndex(-1),
      onSilent: () => setSpeakingIndex(-1),
    });
  }

  // ================= LIVE VOICE =================
  const startListening = useCallback(() => {
    if (!sessionRef.current || waitingRef.current) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { setVoiceNote("Voice needs Chrome/Edge."); stopLiveVoice(true); return; }

    if (recognizerRef.current) {
      const old = recognizerRef.current;
      old.onend = null; old.onresult = null; old.onerror = null; old.onstart = null;
      try { old.abort(); } catch {}
    }

    try {
      const recognition = new SR();
      recognition.lang = voiceLangRef.current;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      let handled = false;
      recognition.onstart = () => { if (sessionRef.current && !waitingRef.current) setVoiceState("listening"); };

      recognition.onresult = (event) => {
        if (handled) return;
        let interim = ""; let final = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0].transcript;
          if (event.results[i].isFinal) final += piece; else interim += piece;
        }
        if (!final.trim()) { if (interim.trim()) setVoiceTranscript(interim.trim()); return; }
        handled = true;
        const spoken = final.trim();
        setVoiceTranscript(spoken);
        waitingRef.current = true;
        try { recognition.stop(); } catch {}
        handleUserSpoke(spoken);
      };

      recognition.onerror = (e) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          setVoiceNote("Microphone permission denied."); stopLiveVoice(true); return;
        }
        if (e.error === "audio-capture") { setVoiceNote("No microphone."); stopLiveVoice(true); return; }
        if (e.error === "no-speech") { /* silent, restart */ }
      };

      recognition.onend = () => {
        if (sessionRef.current && !waitingRef.current) {
          clearTimeout(restartTimerRef.current);
          restartTimerRef.current = setTimeout(() => { if (sessionRef.current && !waitingRef.current) startListening(); }, 200);
        }
      };

      recognizerRef.current = recognition;
      recognition.start();
    } catch (err) {
      setVoiceNote("Mic error: " + err.message);
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = setTimeout(() => { if (sessionRef.current && !waitingRef.current) startListening(); }, 1500);
    }
  }, []);

  async function handleUserSpoke(text) {
    if (!text || !sessionRef.current) return;
    setVoiceState("thinking");

    const plan = await resolvePlan();
    const systemPrompt = BASE_VOICE_PROMPT + (plan.devanagari ? DEVANAGARI_PROMPT : "");

    if (isCreatorQuestion(text)) {
      const preferred = voiceLangRef.current === "en-US" ? "english" : plan.devanagari ? "devanagari" : "urdu";
      const answer = creatorAnswer(text, preferred);
      if (!sessionRef.current) return;
      voiceHistoryRef.current = [...voiceHistoryRef.current, { role: "user", content: text }, { role: "assistant", content: answer.text }].slice(-8);
      setVoiceHistory(voiceHistoryRef.current);
      setVoiceReply(answer.text);
      speakVoiceReply(answer.speak, answer.lang);
      return;
    }

    const history = [...voiceHistoryRef.current, { role: "user", content: text }].slice(-8);
    chatAbortRef.current?.abort();
    const controller = new AbortController(); chatAbortRef.current = controller;
    const timeout = setTimeout(() => controller.abort(), 30000);

    try {
      const response = await fetch(API_URL, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ messages: [{ role: "system", content: systemPrompt }, ...history] }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "AI request failed");
      const reply = (data.reply || "").trim();
      if (!reply) throw new Error("Empty reply");
      if (!sessionRef.current) return;
      voiceHistoryRef.current = [...history, { role: "assistant", content: reply }].slice(-8);
      setVoiceHistory(voiceHistoryRef.current);
      setVoiceReply(reply);
      speakVoiceReply(reply);
    } catch (error) {
      if (!sessionRef.current) return;
      waitingRef.current = false;
      setVoiceState("listening");
      setVoiceNote(error.name === "AbortError" ? "Reply timed out." : "Error: " + error.message);
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = setTimeout(() => { if (sessionRef.current && !waitingRef.current) startListening(); }, 800);
    } finally { clearTimeout(timeout); }
  }

  function speakVoiceReply(text, langOverride) {
    setVoiceState("speaking");
    speakAny(text, {
      lang: langOverride || (voiceLangRef.current === "en-US" ? "en-US" : detectLang(text)),
      onStart: () => { if (sessionRef.current) setVoiceState("speaking"); },
      onEnd: (id) => finishVoiceSpeaking(id),
      onSilent: (id, err) => {
        setVoiceNote("No sound" + (err ? " (" + err + ")" : "") + ". Check volume.");
        finishVoiceSpeaking(id);
      },
    });
  }

  function finishVoiceSpeaking(id) {
    if (id !== speakIdRef.current) return;
    waitingRef.current = false;
    if (sessionRef.current) {
      setVoiceState("listening");
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = setTimeout(() => { if (sessionRef.current && !waitingRef.current) startListening(); }, 150);
    }
  }

  function startLiveVoice() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { setVoiceNote("Voice needs Chrome/Edge."); return; }

    const unlock = new SpeechSynthesisUtterance(" "); unlock.volume = 0;
    window.speechSynthesis.cancel(); window.speechSynthesis.speak(unlock);

    voiceHistoryRef.current = []; setVoiceHistory([]);
    planRef.current = null; serverDownRef.current = false;
    sessionRef.current = true; waitingRef.current = false;
    setVoiceActive(true); setVoiceState("listening");
    setVoiceTranscript(""); setVoiceReply("");
    setVoiceNote("");
    resolvePlan();
    startListening();
  }

  function stopLiveVoice(userInitiated = true) {
    sessionRef.current = false; waitingRef.current = false;
    clearTimeout(restartTimerRef.current);
    chatAbortRef.current?.abort();
    if (recognizerRef.current) {
      const r = recognizerRef.current;
      r.onend = null; r.onresult = null; r.onerror = null; r.onstart = null;
      try { r.abort(); } catch {}
      recognizerRef.current = null;
    }
    stopChatAudio();
    setVoiceActive(false);
    setVoiceState("idle");
    if (userInitiated) setVoiceNote("Conversation ended.");
  }

  function interruptVoice() {
    if (!sessionRef.current) return;
    stopChatAudio();
    chatAbortRef.current?.abort();
    waitingRef.current = false;
    setVoiceState("listening");
    clearTimeout(restartTimerRef.current);
    restartTimerRef.current = setTimeout(() => { if (sessionRef.current && !waitingRef.current) startListening(); }, 100);
  }

  if (!user) {
    return <AuthScreen onAuth={(u) => setUser({ name: u.name, email: u.email })} />;
  }

  const sortedChats = [...chats].sort((a, b) => b.updatedAt - a.updatedAt);

  return (
    <div className="gpt-app">
      <aside className={`gpt-sidebar ${sidebarOpen ? "open" : "closed"}`}>
        <div className="gpt-sidebar-top">
          <button className="gpt-new-chat" onClick={createNewChat}>
            <span className="gpt-plus">＋</span><span>New chat</span>
          </button>
        </div>

        <div className="gpt-sidebar-section">
          <button className={`gpt-nav-btn ${view === "chat" ? "active" : ""}`} onClick={() => setView("chat")}><span>💬</span> AI Chat</button>
          <button className={`gpt-nav-btn ${view === "voice" ? "active" : ""}`} onClick={() => setView("voice")}><span>🎙️</span> Live Voice</button>
          <button className={`gpt-nav-btn ${view === "image" ? "active" : ""}`} onClick={() => setView("image")}><span>🎨</span> Image Studio</button>
        </div>

        <div className="gpt-sidebar-divider" />
        <div className="gpt-history-label">Chats</div>
        <div className="gpt-history">
          {sortedChats.map((c) => (
            <div key={c.id} className={`gpt-history-item ${activeChatId === c.id && view === "chat" ? "active" : ""}`} onClick={() => { setActiveChatId(c.id); setView("chat"); }}>
              <span className="gpt-history-title">{c.title}</span>
              <button className="gpt-history-delete" onClick={(e) => { e.stopPropagation(); deleteChat(c.id); }} title="Delete">🗑</button>
            </div>
          ))}
        </div>

        <div className="gpt-sidebar-bottom">
          <div className="gpt-user-row">
            <div className="gpt-user-avatar">{(user.name || "U")[0].toUpperCase()}</div>
            <div className="gpt-user-info">
              <span className="gpt-user-name">{user.name}</span>
              <span className="gpt-user-plan">Free plan</span>
            </div>
            <button className="gpt-logout" onClick={handleLogout} title="Log out">↪</button>
          </div>
        </div>
      </aside>

      <div className="gpt-main">
        <header className="gpt-topbar">
          <button className="gpt-menu-btn" onClick={() => setSidebarOpen(!sidebarOpen)}>☰</button>
          <div className="gpt-topbar-title">⚡ SONIC <span>AI</span></div>
          <div className="gpt-topbar-right">
            <span className="gpt-model-badge">{view === "voice" ? "LIVE" : view === "image" ? "STUDIO" : "CHAT"}</span>
          </div>
        </header>

        {view === "chat" && (
          <div className="gpt-chat-container">
            <div className="gpt-chat-scroll">
              {messages.length === 0 ? (
                <div className="gpt-empty">
                  <div className="gpt-empty-logo">⚡</div>
                  <h1>What's on your mind today?</h1>
                  <p>Ask SONIC anything — code, ideas, images, or just talk.</p>
                  <div className="gpt-suggestions">
                    {["Explain quantum computing simply", "Write a short poem about the moon", "Help me debug a React hook", "Ideas for a cyberpunk story"].map((s) => (
                      <button key={s} className="gpt-suggestion" onClick={() => setChatInput(s)}>{s}</button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="gpt-messages">
                  {messages.map((message, index) => (
                    <div className={`gpt-msg ${message.role}`} key={index}>
                      <div className="gpt-msg-avatar">{message.role === "user" ? (user.name || "U")[0].toUpperCase() : "⚡"}</div>
                      <div className="gpt-msg-body">
                        <div className="gpt-msg-role">{message.role === "user" ? "You" : "SONIC"}</div>
                        <div className="gpt-msg-text">{message.content}</div>
                        {message.role === "assistant" && (
                          <div className="gpt-msg-actions">
                            <button className={speakingIndex === index ? "gpt-action-btn active" : "gpt-action-btn"} onClick={() => speakChatMessage(message.speak || message.content, index, message.speakLang)} title="Read">{speakingIndex === index ? "■" : "🔊"}</button>
                            <button className="gpt-action-btn" onClick={() => navigator.clipboard.writeText(message.content)} title="Copy">⧉</button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                  {chatLoading && (
                    <div className="gpt-msg assistant">
                      <div className="gpt-msg-avatar">⚡</div>
                      <div className="gpt-msg-body">
                        <div className="gpt-msg-role">SONIC</div>
                        <div className="typing"><i></i><i></i><i></i></div>
                      </div>
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </div>
              )}
            </div>
            <div className="gpt-composer-wrap">
              <div className="gpt-composer">
                <textarea value={chatInput} onChange={(e) => setChatInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); } }} placeholder="Message SONIC..." rows={1} />
                <button className="gpt-send" onClick={sendMessage} disabled={chatLoading || !chatInput.trim()}>{chatLoading ? "…" : "↑"}</button>
              </div>
              <div className="gpt-composer-foot">
                <span>SONIC can make mistakes. Verify important info.</span>
                <button className={autoSpeak ? "gpt-toggle on" : "gpt-toggle"} onClick={() => { if (autoSpeak) { stopChatAudio(); setSpeakingIndex(-1); } setAutoSpeak(!autoSpeak); }}>{autoSpeak ? "🔊 Voice on" : "🔇 Voice off"}</button>
              </div>
            </div>
          </div>
        )}

        {view === "voice" && (
          <div className="gpt-voice-container">
            <div className="gpt-voice-stage">
              <div className={`gpt-orb ${voiceState}`} onClick={() => { if (!voiceActive) startLiveVoice(); else interruptVoice(); }}>
                <div className="gpt-orb-inner">🎙️</div>
                <div className="gpt-orb-pulse" />
              </div>
              <h1 className="gpt-voice-title">
                {voiceState === "listening" && "Listening..."}
                {voiceState === "thinking" && "Thinking..."}
                {voiceState === "speaking" && "Speaking..."}
                {voiceState === "idle" && "Live Voice"}
              </h1>
              <p className="gpt-voice-sub">
                {voiceState === "idle" && "Tap the orb to start a natural conversation."}
                {voiceState === "listening" && "Speak naturally. Pause when done."}
                {voiceState === "thinking" && "SONIC is processing your words."}
                {voiceState === "speaking" && "Tap the orb to interrupt."}
              </p>

              {voiceNote && <p className="gpt-voice-note">{voiceNote}</p>}

              <div className="gpt-voice-controls">
                <div className="gpt-voice-control">
                  <label>LANGUAGE</label>
                  <select value={voiceLanguage} disabled={voiceActive} onChange={(e) => setVoiceLanguage(e.target.value)}>
                    <option value="ur-PK">Urdu</option>
                    <option value="hi-IN">Hindi</option>
                    <option value="en-US">English</option>
                  </select>
                </div>
                <div className="gpt-voice-control">
                  <label>VOICE</label>
                  <select value={voiceGender} onChange={(e) => setVoiceGender(e.target.value)}>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                  </select>
                </div>
              </div>

              {voiceActive ? (
                <button className="gpt-voice-stop" onClick={() => stopLiveVoice(true)}>■ End conversation</button>
              ) : (
                <button className="gpt-voice-start" onClick={startLiveVoice}>🎙 Start conversation</button>
              )}
            </div>

            <div className="gpt-voice-live">
              <div className="gpt-voice-live-col">
                <div className="gpt-voice-live-label">YOU</div>
                <div className="gpt-voice-live-text">{voiceTranscript || "Your words will appear here."}</div>
              </div>
              <div className="gpt-voice-live-col">
                <div className="gpt-voice-live-label">SONIC</div>
                <div className="gpt-voice-live-text">{voiceReply || "SONIC's reply will appear here."}</div>
              </div>
            </div>

            {voiceHistory.length > 0 && (
              <div className="gpt-voice-history">
                <div className="gpt-voice-live-label">CONVERSATION</div>
                {voiceHistory.map((h, i) => (
                  <div key={i} className={`gpt-voice-line ${h.role}`}>
                    <span className="gpt-voice-line-role">{h.role === "user" ? "You" : "SONIC"}</span>
                    <span className="gpt-voice-line-text">{h.content}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {view === "image" && (
          <div className="gpt-image-container">
            <div className="gpt-image-head">
              <h1>Image Studio</h1>
              <p>Describe an idea. SONIC will draw it.</p>
            </div>
            <div className="gpt-image-panel">
              <textarea className="gpt-image-prompt" value={imgPrompt} onChange={(e) => setImgPrompt(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); generateImage(); } }} placeholder="A purple dragon flying over a neon city at night..." rows={2} />
              <div className="gpt-image-chips">
                <div className="gpt-chip-group"><label>MODEL</label><div className="gpt-chip-row">{Object.keys(IMAGE_MODELS).map((m) => (<button key={m} className={imgModel === m ? "gpt-chip on" : "gpt-chip"} onClick={() => setImgModel(m)}>{m}</button>))}</div></div>
                <div className="gpt-chip-group"><label>STYLE</label><div className="gpt-chip-row">{Object.keys(IMAGE_STYLES).map((s) => (<button key={s} className={imgStyle === s ? "gpt-chip on" : "gpt-chip"} onClick={() => setImgStyle(s)}>{s}</button>))}</div></div>
                <div className="gpt-chip-group"><label>SIZE</label><div className="gpt-chip-row">{Object.keys(IMAGE_SIZES).map((s) => (<button key={s} className={imgSize === s ? "gpt-chip on" : "gpt-chip"} onClick={() => setImgSize(s)}>{s}</button>))}</div></div>
              </div>
              <button className="gpt-generate" onClick={generateImage} disabled={imgLoading || !imgPrompt.trim()}>{imgLoading ? "Creating..." : "🎨 Generate image"}</button>
            </div>
            {imgError && <div className="gpt-image-error">{imgError}</div>}
            {imgLoading && (<div className="gpt-image-stage"><div className="spinner" /><p>{imgStatus || "Painting..."}</p></div>)}
            {!imgLoading && imgResult && (
              <div className="gpt-image-stage">
                <img src={imgResult.url} alt={imgResult.prompt} className="gpt-image-out" />
                <p className="gpt-image-caption">{imgResult.prompt}</p>
                <div className="gpt-image-actions">
                  <button className="gpt-ghost" onClick={() => downloadImage(imgResult.url)}>⬇ Download</button>
                  <button className="gpt-ghost" onClick={generateImage}>↻ New version</button>
                </div>
              </div>
            )}
            {imgGallery.length > 1 && (
              <div className="gpt-gallery">
                <div className="gpt-gallery-label">Recent</div>
                <div className="gpt-gallery-grid">
                  {imgGallery.map((item, i) => (<button key={i} className="gpt-gallery-item" onClick={() => setImgResult(item)}><img src={item.url} alt={item.prompt} /></button>))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default App;