const getSpeechRecognitionCtor = () =>
  typeof window !== "undefined"
    ? window.SpeechRecognition || window.webkitSpeechRecognition || null
    : null;

export const isSpeechRecognitionSupported = () =>
  Boolean(getSpeechRecognitionCtor());

export const isSpeechSynthesisSupported = () =>
  typeof window !== "undefined" && "speechSynthesis" in window;

const WAKE_WORD_REGEX =
  /\b(?:hey|ok|okay|hi|hello)?\s*(?:jarvis|jarvish|jarves)\b[,:\s-]*(.*)/i;

export const extractWakeCommand = (transcript) => {
  const cleaned = String(transcript || "").trim();
  const match = WAKE_WORD_REGEX.exec(cleaned);
  if (!match) {
    return { detected: false, command: "" };
  }
  return {
    detected: true,
    command: (match[1] || "").trim(),
  };
};

export const cleanTextForSpeech = (text) =>
  String(text || "")
    .replace(/```[\s\S]*?```/g, " Code snippet omitted. ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "link")
    .replace(/[*_~>#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const splitIntoChunks = (text, maxLen = 200) => {
  if (text.length <= maxLen) return [text];
  const sentences = text.match(/[^.!?]+[.!?]*/g) || [text];
  const chunks = [];
  let buffer = "";

  for (const s of sentences) {
    const part = s.trim();
    if (!part) continue;
    if ((buffer + " " + part).trim().length <= maxLen) {
      buffer = (buffer + " " + part).trim();
    } else {
      if (buffer) chunks.push(buffer);
      buffer = part;
    }
  }
  if (buffer) chunks.push(buffer);
  return chunks;
};

let speechSessionId = 0;

export const stopSpeaking = () => {
  speechSessionId += 1;
  if (isSpeechSynthesisSupported()) {
    window.speechSynthesis.cancel();
  }
};

const pickVoice = (lang) => {
  if (!isSpeechSynthesisSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  const prefix = (lang || "en-IN").split("-")[0].toLowerCase();
  return (
    voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase() && v.localService) ||
    voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ||
    voices[0]
  );
};

export const speakText = (
  text,
  { lang = "en-IN", rate = 1.03, pitch = 0.98, onStart, onEnd, onError } = {}
) => {
  if (!isSpeechSynthesisSupported()) {
    onEnd?.();
    return () => {};
  }

  const spoken = cleanTextForSpeech(text);
  if (!spoken) {
    onEnd?.();
    return () => {};
  }

  stopSpeaking();
  const session = speechSessionId;
  const chunks = splitIntoChunks(spoken);
  const voice = pickVoice(lang);
  let started = false;

  const speakNext = (index) => {
    if (session !== speechSessionId) return;
    if (index >= chunks.length) {
      onEnd?.();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(chunks[index]);
    utterance.lang = lang;
    utterance.rate = rate;
    utterance.pitch = pitch;
    if (voice) utterance.voice = voice;

    utterance.onstart = () => {
      if (session !== speechSessionId) return;
      if (!started) {
        started = true;
        onStart?.();
      }
    };

    utterance.onend = () => {
      if (session !== speechSessionId) return;
      speakNext(index + 1);
    };

    utterance.onerror = (event) => {
      if (session !== speechSessionId) return;
      if (event.error === "canceled" || event.error === "interrupted") return;
      onError?.(new Error(`Speech synthesis error: ${event.error}`));
      onEnd?.();
    };

    window.speechSynthesis.speak(utterance);
  };

  speakNext(0);

  return () => {
    if (session === speechSessionId) {
      stopSpeaking();
      onEnd?.();
    }
  };
};

export const startSpeechRecognition = ({
  lang = "en-IN",
  continuous = false,
  interimResults = true,
  onInterim,
  onFinal,
  onError,
  onEnd,
} = {}) => {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    onError?.(new Error("Speech recognition is not supported in this browser."));
    return null;
  }

  const recognition = new Ctor();
  recognition.lang = lang;
  recognition.continuous = continuous;
  recognition.interimResults = interimResults;
  recognition.maxAlternatives = 1;

  let stopped = false;

  recognition.onresult = (event) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const text = result[0]?.transcript || "";
      if (result.isFinal) {
        onFinal?.(text.trim());
      } else {
        interim += text;
      }
    }
    if (interim.trim()) {
      onInterim?.(interim.trim());
    }
  };

  recognition.onerror = (event) => {
    if (stopped || event.error === "aborted") return;
    if (event.error === "no-speech" && continuous) return;
    onError?.(new Error(`Voice recognition error: ${event.error}`));
  };

  recognition.onend = () => {
    if (!stopped) {
      onEnd?.();
    }
  };

  try {
    recognition.start();
  } catch (err) {
    onError?.(err);
    return null;
  }

  return () => {
    stopped = true;
    try {
      recognition.abort();
    } catch {
      // Ignore abort errors on already-stopped recognition
    }
  };
};
