import { useCallback, useMemo, useRef, useState } from 'react'
import { Globe, ImagePlus, Paperclip, X } from 'lucide-react'
import Sidebar from './components/Sidebar'
import ChatWindow from './components/ChatWindow'
import PromptBar from './components/PromptBar'
import './App.css'

const WALLPAPER_STORAGE_KEY = 'chat_wallpaper'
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
  { key: "gemini-2.5-flash", name: "Gemini 2.5 Flash", tag: "Fast" },
  { key: "gemini-2.5-pro", name: "Gemini 2.5 Pro", tag: "Flagship" },
];
const PROMPT_EFFORTS = ["Low", "Medium", "High", "Extra", "Max"];

function App() {
  const [threads, setThreads] = useState([])
  const [activeThreadId, setActiveThreadId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [wallpaper, setWallpaper] = useState(() => {
    try {
      return localStorage.getItem(WALLPAPER_STORAGE_KEY) || ''
    } catch {
      return ''
    }
  })
  const controller = useRef(null)
  const wallpaperInputRef = useRef(null)

  const activeMessages = useMemo(
    () => threads.find((t) => t.threadId === activeThreadId)?.messages ?? [],
    [threads, activeThreadId],
  );

  const handleNewChat = useCallback(() => {
    controller.current?.abort();
    setBusy(false);
    setActiveThreadId(null);
  }, []);

  const handleSelectThread = useCallback((threadId) => {
    setActiveThreadId(threadId);
  }, []);

  const handleDeleteThread = useCallback((threadId) => {
    setThreads((prev) => prev.filter((t) => t.threadId !== threadId));
    setActiveThreadId((current) => (current === threadId ? null : current));
  }, []);

  const handleSend = useCallback(
    async (text) => {
      const userMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: text,
      };
      const targetId = activeThreadId ?? crypto.randomUUID();
      if (!activeThreadId) {
        setActiveThreadId(targetId);
      }
      setThreads((prev) => {
        const exists = prev.some((t) => t.threadId === targetId);
        if (exists) {
          return prev.map((t) =>
            t.threadId === targetId
              ? { ...t, messages: [...t.messages, userMessage] }
              : t,
          );
        }
        return [
          {
            threadId: targetId,
            title: text.slice(0, 40),
            messages: [userMessage],
          },
          ...prev,
        ];
      });
      setBusy(true);
      controller.current = new AbortController();
      // TODO: connect to backend /api/chat
      setBusy(false);
    },
    [activeThreadId],
  );

  const handleStop = useCallback(() => {
    controller.current?.abort();
    setBusy(false);
  }, []);

  const handleWallpaperClick = useCallback(() => {
    wallpaperInputRef.current?.click()
  }, [])

  const handleWallpaperChange = useCallback((e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !file.type.startsWith('image/')) return

    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') return
      setWallpaper(reader.result)
      try {
        localStorage.setItem(WALLPAPER_STORAGE_KEY, reader.result)
      } catch {
        // Ignore storage quota errors for large wallpapers
      }
    }
    reader.readAsDataURL(file)
  }, [])

  const handleClearWallpaper = useCallback(() => {
    setWallpaper('')
    try {
      localStorage.removeItem(WALLPAPER_STORAGE_KEY)
    } catch {
      // Ignore storage errors
    }
  }, [])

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
            title='Upload wallpaper'
          >
            <ImagePlus size={18} strokeWidth={1.8} aria-hidden='true' />
          </button>
          {wallpaper ? (
            <button
              type='button'
              className='wallpaper-btn wallpaper-btn--clear'
              onClick={handleClearWallpaper}
              aria-label='Remove wallpaper'
              title='Remove wallpaper'
            >
              <X size={16} strokeWidth={2} aria-hidden='true' />
            </button>
          ) : null}
        </div>
        <ChatWindow messages={activeMessages} isLoading={busy} />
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
            width={760}
          />
        </div>
      </div>
    </div>
  );
}

export default App;
