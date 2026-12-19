import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Cpu,
  Globe,
  ImagePlus,
  Languages,
  Paperclip,
  Radio,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import Sidebar from "./components/Sidebar";
import ChatWindow from "./components/ChatWindow";
import PromptBar from "./components/PromptBar";
import SignalOrb from "./components/SignalOrb";
import {
  extractWakeCommand,
  isSpeechRecognitionSupported,
  speakText,
  startSpeechRecognition,
  stopSpeaking,
} from "./utils/voiceAssistant";
import "./App.css";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8080/api";
const WALLPAPER_STORAGE_KEY = "chat_wallpaper";
const ACTIVE_THREAD_STORAGE_KEY = "chat_active_thread_id";

const saveActiveThreadId = (threadId) => {
  try {
    if (threadId) localStorage.setItem(ACTIVE_THREAD_STORAGE_KEY, threadId);
    else localStorage.removeItem(ACTIVE_THREAD_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
};

const requestJson = async (url, options) => {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(
      data?.details ||
        data?.error ||
        `Request failed (${res.status}) for ${url}`,
    );
  }
  return data;
};
const PROMPT_SOURCES = [
  {
    key: "files",
    name: "Photos & files",
    description: "Upload from this device",
    icon: Paperclip,
    attach: true,
  },
  { key: "web", name: "Web search", description: "Live results", icon: Globe },
];
const PROMPT_COMMANDS = [
  {
    key: "summarize",
    name: "/summarize",
    description: "Digest the thread so far",
  },
];
const PROMPT_MODELS = [
  { key: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite", tag: "Fast" },
  { key: "gemini-3.6-flash", name: "Gemini 3.6 Flash", tag: "Balanced" },
];
const PROMPT_EFFORTS = ["Low", "Medium", "High", "Extra", "Max"];
const VOICE_LANGS = [
  { code: "en-IN", label: "EN/HI", title: "English & Hinglish (en-IN)" },
  { code: "hi-IN", label: "HI", title: "Hindi (hi-IN)" },
  { code: "en-US", label: "EN-US", title: "US English (en-US)" },
];

function App() {
  const [threads, setThreads] = useState([]);
  const [activeThreadId, setActiveThreadId] = useState(() => {
    try {
      return localStorage.getItem(ACTIVE_THREAD_STORAGE_KEY) || null;
    } catch {
      return null;
    }
  });
  const [busy, setBusy] = useState(false);
  const [agentMode, setAgentMode] = useState(true);
  const [loadingThread, setLoadingThread] = useState(false);
  const [error, setError] = useState("");
  const [voicePhase, setVoicePhase] = useState("idle");
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [wakeWordEnabled, setWakeWordEnabled] = useState(false);
  const [voiceLangIndex, setVoiceLangIndex] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [isDictating, setIsDictating] = useState(false);
  const [wallpaper, setWallpaper] = useState(() => {
    try {
      return localStorage.getItem(WALLPAPER_STORAGE_KEY) || "";
    } catch {
      return "";
    }
  });
  const controller = useRef(null);
  const threadFetchController = useRef(null);
  const wallpaperInputRef = useRef(null);
  const sendingRef = useRef(false);
  const stopListenRef = useRef(null);
  const stopWakeRef = useRef(null);
  const wakeRestartTimerRef = useRef(null);
  const sendRef = useRef(null);
  const threadsRef = useRef(threads);

  const voiceLang = VOICE_LANGS[voiceLangIndex] ?? VOICE_LANGS[0];
  const orbState = busy ? "thinking" : voicePhase;

  useEffect(() => {
    threadsRef.current = threads;
  }, [threads]);

  const fetchThreadMessages = useCallback(async (threadId) => {
    threadFetchController.current?.abort();
    const ac = new AbortController();
    threadFetchController.current = ac;
    setLoadingThread(true);

    try {
      const messages = await requestJson(
        `${API_BASE}/thread/${encodeURIComponent(threadId)}`,
        { signal: ac.signal },
      );
      if (!Array.isArray(messages)) return;
      setThreads((prev) =>
        prev.map((t) => (t.threadId === threadId ? { ...t, messages } : t)),
      );
    } catch (err) {
      if (err.name !== "AbortError") {
        setError(err.message);
      }
    } finally {
      if (threadFetchController.current === ac) {
        threadFetchController.current = null;
        setLoadingThread(false);
      }
    }
  }, []);

  useEffect(() => {
    saveActiveThreadId(activeThreadId);
  }, [activeThreadId]);

  useEffect(() => {
    const ac = new AbortController();
    requestJson(`${API_BASE}/thread`, { signal: ac.signal })
      .then((data) => {
        if (!Array.isArray(data)) return;
        setThreads(data);
        const savedId = (() => {
          try {
            return localStorage.getItem(ACTIVE_THREAD_STORAGE_KEY) || null;
          } catch {
            return null;
          }
        })();
        if (savedId && data.some((t) => t.threadId === savedId)) {
          fetchThreadMessages(savedId);
        } else if (savedId) {
          setActiveThreadId(null);
        }
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setError(err.message);
        }
      });
    return () => ac.abort();
  }, [fetchThreadMessages]);

  const activeMessages = useMemo(
    () => threads.find((t) => t.threadId === activeThreadId)?.messages ?? [],
    [threads, activeThreadId],
  );

  const handleNewChat = useCallback(() => {
    controller.current?.abort();
    threadFetchController.current?.abort();
    sendingRef.current = false;
    setBusy(false);
    setLoadingThread(false);
    setError("");
    setActiveThreadId(null);
  }, []);

  const handleSelectThread = useCallback(
    async (threadId) => {
      controller.current?.abort();
      sendingRef.current = false;
      setBusy(false);
      setActiveThreadId(threadId);
      setError("");
      await fetchThreadMessages(threadId);
    },
    [fetchThreadMessages],
  );

  const handleDeleteThread = useCallback(async (threadId) => {
    const snapshot = threadsRef.current;
    setThreads((prev) => prev.filter((t) => t.threadId !== threadId));
    setActiveThreadId((current) => (current === threadId ? null : current));
    setError("");

    try {
      await requestJson(`${API_BASE}/thread/${encodeURIComponent(threadId)}`, {
        method: "DELETE",
      });
    } catch (err) {
      setThreads(snapshot);
      setError(err.message);
    }
  }, []);

  const handleSend = useCallback(
    async (text, meta, options = {}) => {
      const trimmed = text.trim();
      if (!trimmed || sendingRef.current) return;

      sendingRef.current = true;
      stopSpeaking();
      setVoicePhase((prev) => (prev === "speaking" ? "idle" : prev));
      const isNewThread = !activeThreadId;
      const targetId = activeThreadId ?? crypto.randomUUID();
      const confirmed = Boolean(options.confirmed);
      const speakReply = Boolean(options.speakReply);
      const userMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: confirmed ? `Confirmed: ${trimmed}` : trimmed,
      };

      if (isNewThread) {
        setActiveThreadId(targetId);
      }
      setThreads((prev) => {
        const exists = prev.some((t) => t.threadId === targetId);
        if (exists) {
          return prev.map((t) =>
            t.threadId === targetId
              ? { ...t, messages: [...(t.messages ?? []), userMessage] }
              : t,
          );
        }
        return [
          {
            threadId: targetId,
            title: trimmed.slice(0, 60),
            messages: [userMessage],
          },
          ...prev,
        ];
      });

      setBusy(true);
      setError("");
      const ac = new AbortController();
      controller.current = ac;

      try {
        const endpoint = agentMode ? `${API_BASE}/agent/command` : `${API_BASE}/chat`;
        const payload = agentMode
          ? {
              command: trimmed,
              threadId: targetId,
              model: meta?.model?.key,
              confirmed,
            }
          : {
              threadId: targetId,
              message: trimmed,
              model: meta?.model?.key,
            };

        const data = await requestJson(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: ac.signal,
        });

        const assistantMessage = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: data?.reply ?? "",
          ...(Array.isArray(data?.steps) && data.steps.length
            ? { steps: data.steps }
            : {}),
          ...(data?.needsConfirmation
            ? { needsConfirmation: true, originalCommand: trimmed }
            : {}),
        };

        setThreads((prev) => {
          const updated = prev.find((t) => t.threadId === targetId);
          if (!updated) return prev;
          const nextThread = {
            ...updated,
            messages: [...(updated.messages ?? []), assistantMessage],
          };
          return [nextThread, ...prev.filter((t) => t.threadId !== targetId)];
        });

        if (speakReply && autoSpeak && assistantMessage.content) {
          speakText(assistantMessage.content, {
            lang: voiceLang.code,
            onStart: () => setVoicePhase("speaking"),
            onEnd: () =>
              setVoicePhase((prev) => (prev === "speaking" ? "idle" : prev)),
            onError: () =>
              setVoicePhase((prev) => (prev === "speaking" ? "idle" : prev)),
          });
        }
      } catch (err) {
        setThreads((prev) => {
          if (isNewThread) {
            return prev.filter((t) => t.threadId !== targetId);
          }
          return prev.map((t) =>
            t.threadId === targetId
              ? {
                  ...t,
                  messages: (t.messages ?? []).filter(
                    (m) => m.id !== userMessage.id,
                  ),
                }
              : t,
          );
        });
        if (isNewThread) {
          setActiveThreadId((current) => (current === targetId ? null : current));
        }
        if (err.name !== "AbortError") {
          setError(err.message);
        }
      } finally {
        if (controller.current === ac) {
          controller.current = null;
        }
        sendingRef.current = false;
        setBusy(false);
      }
    },
    [activeThreadId, agentMode, autoSpeak, voiceLang.code],
  );

  useEffect(() => {
    sendRef.current = handleSend;
  }, [handleSend]);

  const stopVoiceCapture = useCallback(() => {
    if (stopListenRef.current) {
      stopListenRef.current();
      stopListenRef.current = null;
    }
    setLiveTranscript("");
    setVoicePhase((prev) => (prev === "listening" ? "idle" : prev));
  }, []);

  const startVoiceCommand = useCallback(() => {
    if (!isSpeechRecognitionSupported()) {
      setError("Speech recognition is not supported in this browser. Try Chrome or Edge.");
      return;
    }

    stopSpeaking();
    stopVoiceCapture();
    if (stopWakeRef.current) {
      stopWakeRef.current();
      stopWakeRef.current = null;
    }

    setError("");
    setLiveTranscript("");
    setVoicePhase("listening");

    let captured = "";
    let submitted = false;

    const finishWithText = (text) => {
      if (submitted) return;
      const clean = text.trim();
      if (!clean) return;
      submitted = true;
      stopVoiceCapture();
      sendRef.current?.(clean, null, { speakReply: true });
    };

    const stopFn = startSpeechRecognition({
      lang: voiceLang.code,
      continuous: false,
      interimResults: true,
      onInterim: (text) => {
        setLiveTranscript(text);
      },
      onFinal: (text) => {
        captured = captured ? `${captured} ${text}` : text;
        setLiveTranscript(captured);
        finishWithText(captured);
      },
      onError: (err) => {
        stopVoiceCapture();
        setError(err.message);
      },
      onEnd: () => {
        stopListenRef.current = null;
        if (!submitted && captured.trim()) {
          finishWithText(captured);
        } else {
          setLiveTranscript("");
          setVoicePhase((prev) => (prev === "listening" ? "idle" : prev));
        }
      },
    });

    if (!stopFn) {
      setVoicePhase("idle");
      return;
    }
    stopListenRef.current = stopFn;
  }, [stopVoiceCapture, voiceLang.code]);

  const handleOrbClick = useCallback(() => {
    if (orbState === "speaking") {
      stopSpeaking();
      setVoicePhase("idle");
      return;
    }
    if (orbState === "listening") {
      stopVoiceCapture();
      return;
    }
    if (orbState === "thinking") {
      controller.current?.abort();
      sendingRef.current = false;
      setBusy(false);
      return;
    }
    startVoiceCommand();
  }, [orbState, startVoiceCommand, stopVoiceCapture]);

  const handleDictate = useCallback(
    () =>
      new Promise((resolve) => {
        if (!isSpeechRecognitionSupported()) {
          setError("Speech recognition is not supported in this browser.");
          resolve("");
          return;
        }
        stopSpeaking();
        stopVoiceCapture();
        setIsDictating(true);
        let settled = false;
        let finalBuffer = "";

        const done = (value) => {
          if (settled) return;
          settled = true;
          setIsDictating(false);
          resolve(value.trim());
        };

        const stopFn = startSpeechRecognition({
          lang: voiceLang.code,
          continuous: false,
          interimResults: false,
          onFinal: (text) => {
            finalBuffer = finalBuffer ? `${finalBuffer} ${text}` : text;
            stopFn?.();
            done(finalBuffer);
          },
          onError: (err) => {
            setError(err.message);
            done("");
          },
          onEnd: () => {
            done(finalBuffer);
          },
        });

        if (!stopFn) {
          done("");
        }
      }),
    [stopVoiceCapture, voiceLang.code],
  );

  useEffect(() => {
    if (!wakeWordEnabled || orbState !== "idle" || isDictating) {
      clearTimeout(wakeRestartTimerRef.current);
      if (stopWakeRef.current) {
        stopWakeRef.current();
        stopWakeRef.current = null;
      }
      return undefined;
    }

    if (!isSpeechRecognitionSupported()) {
      return undefined;
    }

    let cancelled = false;

    const launchWakeListener = () => {
      if (cancelled) return;
      stopWakeRef.current = startSpeechRecognition({
        lang: voiceLang.code,
        continuous: true,
        interimResults: false,
        onFinal: (text) => {
          const { detected, command } = extractWakeCommand(text);
          if (!detected) return;
          if (stopWakeRef.current) {
            stopWakeRef.current();
            stopWakeRef.current = null;
          }
          if (command) {
            sendRef.current?.(command, null, { speakReply: true });
          } else {
            startVoiceCommand();
          }
        },
        onError: (err) => {
          if (
            err.message.includes("not-allowed") ||
            err.message.includes("service-not-allowed")
          ) {
            setWakeWordEnabled(false);
            setError("Microphone permission denied for Hey Jarvis wake word.");
          }
        },
        onEnd: () => {
          stopWakeRef.current = null;
          if (!cancelled) {
            wakeRestartTimerRef.current = setTimeout(launchWakeListener, 350);
          }
        },
      });
    };

    launchWakeListener();

    return () => {
      cancelled = true;
      clearTimeout(wakeRestartTimerRef.current);
      if (stopWakeRef.current) {
        stopWakeRef.current();
        stopWakeRef.current = null;
      }
    };
  }, [wakeWordEnabled, orbState, isDictating, voiceLang.code, startVoiceCommand]);

  useEffect(
    () => () => {
      clearTimeout(wakeRestartTimerRef.current);
      stopListenRef.current?.();
      stopWakeRef.current?.();
      stopSpeaking();
    },
    [],
  );

  const handleConfirmCommand = useCallback(
    (command) => {
      if (!command) return;
      handleSend(command, null, { confirmed: true });
    },
    [handleSend],
  );

  const handleStop = useCallback(() => {
    controller.current?.abort();
    stopSpeaking();
    stopVoiceCapture();
    sendingRef.current = false;
    setBusy(false);
  }, [stopVoiceCapture]);

  const handleWallpaperClick = useCallback(() => {
    wallpaperInputRef.current?.click();
  }, []);

  const handleWallpaperChange = useCallback((e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !file.type.startsWith("image/")) return;

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      setWallpaper(reader.result);
      try {
        localStorage.setItem(WALLPAPER_STORAGE_KEY, reader.result);
      } catch {
        // Ignore storage quota errors for large wallpapers
      }
    };
    reader.readAsDataURL(file);
  }, []);

  const handleClearWallpaper = useCallback(() => {
    setWallpaper("");
    try {
      localStorage.removeItem(WALLPAPER_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  return (
    <div className='app-layout'>
      <Sidebar
        threads={threads}
        activeThreadId={activeThreadId}
        onSelectThread={handleSelectThread}
        onNewChat={handleNewChat}
        onDeleteThread={handleDeleteThread}
      />
      <div className='chat-section'>
        {wallpaper ? (
          <div className='wallpaper-bg' aria-hidden='true'>
            <img className='wallpaper-bg__img' src={wallpaper} alt='' />
            <div className='wallpaper-bg__scrim' />
          </div>
        ) : null}
        <div className='wallpaper-controls'>
          <button
            type='button'
            className={`voice-pill-btn${wakeWordEnabled ? " is-active" : ""}`}
            onClick={() => {
              if (!wakeWordEnabled && !isSpeechRecognitionSupported()) {
                setError("Wake-word listening requires Web Speech API (Chrome or Edge).");
                return;
              }
              setWakeWordEnabled((v) => !v);
            }}
            aria-pressed={wakeWordEnabled}
            title='Toggle "Hey Jarvis" wake-word listener'>
            <Radio size={14} strokeWidth={2} aria-hidden='true' />
            <span>Hey Jarvis</span>
          </button>
          <button
            type='button'
            className='voice-pill-btn'
            onClick={() =>
              setVoiceLangIndex((i) => (i + 1) % VOICE_LANGS.length)
            }
            title={voiceLang.title}>
            <Languages size={14} strokeWidth={1.9} aria-hidden='true' />
            <span>{voiceLang.label}</span>
          </button>
          <button
            type='button'
            className='wallpaper-btn'
            onClick={() => {
              if (voicePhase === "speaking") {
                stopSpeaking();
                setVoicePhase("idle");
                return;
              }
              setAutoSpeak((v) => {
                if (v) stopSpeaking();
                return !v;
              });
            }}
            aria-label={autoSpeak ? "Mute voice replies" : "Enable voice replies"}
            title={autoSpeak ? "Voice replies ON" : "Voice replies MUTED"}>
            {autoSpeak ? (
              <Volume2 size={16} strokeWidth={1.9} aria-hidden='true' />
            ) : (
              <VolumeX size={16} strokeWidth={1.9} aria-hidden='true' />
            )}
          </button>
          <button
            type='button'
            className={`agent-toggle-btn${agentMode ? " is-on" : ""}`}
            onClick={() => setAgentMode((v) => !v)}
            aria-pressed={agentMode}
            title={agentMode ? "Jarvis Agent Mode: ON" : "Jarvis Agent Mode: OFF (Chat only)"}>
            <Cpu size={15} strokeWidth={1.9} aria-hidden='true' />
            <span>{agentMode ? "Agent" : "Chat"}</span>
          </button>
          <input
            ref={wallpaperInputRef}
            type='file'
            accept='image/*'
            onChange={handleWallpaperChange}
            hidden
          />
          <button
            type='button'
            className='wallpaper-btn'
            onClick={handleWallpaperClick}
            aria-label='Upload wallpaper'
            title='Upload wallpaper'>
            <ImagePlus size={18} strokeWidth={1.8} aria-hidden='true' />
          </button>
          {wallpaper ? (
            <button
              type='button'
              className='wallpaper-btn wallpaper-btn--clear'
              onClick={handleClearWallpaper}
              aria-label='Remove wallpaper'
              title='Remove wallpaper'>
              <X size={16} strokeWidth={2} aria-hidden='true' />
            </button>
          ) : null}
        </div>
        <div
          className={`voice-orb-dock${
            activeMessages.length === 0 ? " is-hero" : " is-compact"
          }`}>
          <SignalOrb
            state={orbState}
            size={activeMessages.length === 0 ? 132 : 54}
            color='#2852f5'
            highlight='#7ec9ff'
            onClick={handleOrbClick}
            ariaLabel={
              orbState === "speaking"
                ? "Interrupt Jarvis speaking"
                : orbState === "listening"
                  ? "Stop listening"
                  : orbState === "thinking"
                    ? "Cancel current task"
                    : "Tap to speak to Jarvis"
            }
          />
          <div className='voice-orb-status'>
            {orbState === "listening"
              ? liveTranscript || "Listening..."
              : orbState === "thinking"
                ? "Thinking..."
                : orbState === "speaking"
                  ? "Speaking... tap orb to interrupt"
                  : wakeWordEnabled
                    ? 'Wake word active — say "Hey Jarvis" or tap orb'
                    : "Tap orb to talk"}
          </div>
        </div>
        <ChatWindow
          messages={activeMessages}
          isLoading={busy}
          isFetchingHistory={loadingThread}
          onConfirmCommand={handleConfirmCommand}
        />
        {error ? (
          <div className='chat-error' role='alert'>
            <span>{error}</span>
            <button
              type='button'
              className='chat-error__close'
              onClick={() => setError("")}
              aria-label='Dismiss error'>
              <X size={14} strokeWidth={2} aria-hidden='true' />
            </button>
          </div>
        ) : null}
        <div className='prompt-bar-container'>
          <PromptBar
            placeholder='Ask anything'
            sources={PROMPT_SOURCES}
            commands={PROMPT_COMMANDS}
            models={PROMPT_MODELS}
            efforts={PROMPT_EFFORTS}
            busy={busy}
            onSend={handleSend}
            onStop={handleStop}
            onDictate={handleDictate}
            width={760}
          />
        </div>
      </div>
    </div>
  );
}

export default App;
