import { useEffect, useRef, useState } from "react";
import { credentialLike } from "../shared/genie.js";
import { Icon } from "./Art.js";

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: (e: {
    results: ArrayLike<{
      isFinal: boolean;
      0: { transcript: string; confidence?: number };
    }>;
  }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
  start(): void;
  stop(): void;
  abort(): void;
};
type RecognitionConstructor = new () => Recognition;
type VoiceWindow = Window & {
  SpeechRecognition?: RecognitionConstructor;
  webkitSpeechRecognition?: RecognitionConstructor;
};

/** One recording. The browser may end and restart its own sessions within it. */
type Recording = {
  mic?: Recognition;
  /** The draft before recording, then with every finished browser session. */
  start: string;
  text: string;
  /** Words of the current browser session, including unsettled ones. */
  heard: string;
  opened: number;
  failures: number;
  stopping: boolean;
  deadline: number;
  notice?: string;
  timer: ReturnType<typeof setInterval>;
};
const limit = 5 * 60_000;
export const longest = 600;
const join = (...parts: string[]) => parts.filter(Boolean).join(" ");

export function useVoice(draft: (text: string) => void) {
  const w = window as VoiceWindow;
  const Recognition = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  const synth = window.speechSynthesis;
  const canSpeak =
    !!synth && typeof window.SpeechSynthesisUtterance === "function";
  const active = useRef<Recording | undefined>(undefined);
  const speech = useRef<SpeechSynthesisUtterance | undefined>(undefined);
  const [recording, setRecording] = useState(false);
  const [hindi, setHindi] = useState(() => {
    try {
      return window.localStorage.getItem("twiggy.voice") === "hi";
    } catch {
      return false;
    }
  });
  const [speaking, setSpeaking] = useState(false);
  const [notice, setNotice] = useState("");
  const [interim, setInterim] = useState("");
  const [seconds, setSeconds] = useState(0);
  function silence() {
    if (!speech.current) return;
    speech.current = undefined;
    synth.cancel();
    setSpeaking(false);
  }
  /** Ends the recording and keeps every word heard so far. */
  function finish(message?: string) {
    const now = active.current;
    if (!now) return;
    active.current = undefined;
    clearInterval(now.timer);
    try {
      now.mic?.abort();
    } catch {
      // Already closed by the browser.
    }
    const text = join(now.text, now.heard);
    if (now.heard) draft(text);
    setRecording(false);
    setInterim("");
    setNotice(
      message ??
        (text === now.start
          ? "No words heard. Try again or type your request."
          : ""),
    );
  }
  function interrupt() {
    silence();
    finish();
    setNotice("");
  }
  useEffect(() => {
    const pause = () => {
      if (!document.hidden) return;
      silence();
      finish("Recording stopped because this tab was hidden.");
    };
    document.addEventListener("visibilitychange", pause);
    window.addEventListener("pagehide", interrupt);
    return () => {
      document.removeEventListener("visibilitychange", pause);
      window.removeEventListener("pagehide", interrupt);
      interrupt();
    };
  }, []);
  function listen(now: Recording) {
    now.opened = Date.now();
    try {
      const mic = new Recognition!();
      const current = () => active.current === now && now.mic === mic;
      now.mic = mic;
      // Dictated restrictions must arrive in a script the policy can read.
      mic.lang = hindi ? "hi-IN" : "en-IN";
      mic.interimResults = true;
      mic.continuous = true;
      mic.onresult = (e) => {
        if (current()) hear(now, Array.from(e.results));
      };
      // Every other error is followed by the end event, which decides.
      mic.onerror = (e) => {
        if (current() && /not-allowed$/.test(e.error))
          finish("Microphone access denied. Allow access or type instead.");
      };
      mic.onend = () => {
        if (current()) ended(now);
      };
      mic.start();
    } catch {
      ended(now);
    }
  }
  function hear(
    now: Recording,
    results: Parameters<Recognition["onresult"]>[0]["results"][number][],
  ) {
    // The browser repeats the whole session each time, so nothing is appended here.
    const finals: string[] = [];
    const pending: string[] = [];
    for (const result of results) {
      const words = result[0].transcript.trim();
      if (!words) continue;
      if (credentialLike.test(join(now.text, ...finals, ...pending, words))) {
        now.heard = join(...finals);
        draft(join(now.text, now.heard));
        finish(
          "Recording stopped. A phrase looked like a credential and was left out.",
        );
        return;
      }
      if (!result.isFinal) {
        pending.push(words);
        continue;
      }
      // Some phones report each longer guess as a new final result.
      const last = finals.at(-1);
      if (last && result[0].confidence === 0 && words.startsWith(last + " "))
        finals.pop();
      finals.push(words);
    }
    now.heard = join(...finals, ...pending);
    setInterim(join(...pending));
    if (finals.length) draft(join(now.text, ...finals));
  }
  /** The browser closed its session: finish if asked, otherwise carry on quietly. */
  function ended(now: Recording) {
    const instant = !now.heard && Date.now() - now.opened < 2000;
    now.failures = instant ? now.failures + 1 : 0;
    if (now.stopping) return finish(now.notice);
    if (now.failures === 3)
      return finish("Microphone unavailable. Type your request instead.");
    if (now.heard) {
      now.text = join(now.text, now.heard);
      now.heard = "";
      draft(now.text);
      setInterim("");
    }
    listen(now);
  }
  function stop(message?: string) {
    const now = active.current;
    if (!now) return;
    if (now.stopping) return finish(now.notice);
    // The last words may still arrive. Do not wait for them forever.
    now.stopping = true;
    now.notice = message;
    now.deadline = Date.now() + 2000;
    try {
      now.mic?.stop();
    } catch {
      finish(message);
    }
  }
  function begin(text: string) {
    if (!Recognition || active.current) return;
    interrupt();
    const began = Date.now();
    const now: Recording = {
      start: text.trim(),
      text: text.trim(),
      heard: "",
      opened: began,
      failures: 0,
      stopping: false,
      deadline: began + limit,
      timer: setInterval(() => {
        setSeconds(Math.floor((Date.now() - began) / 1000));
        if (Date.now() < now.deadline) return;
        if (now.stopping) finish(now.notice);
        else stop("Stopped after 5 minutes. Your words are kept.");
      }, 1000),
    };
    active.current = now;
    setSeconds(0);
    setRecording(true);
    listen(now);
  }
  function discard() {
    const now = active.current;
    if (!now) return;
    now.heard = "";
    draft(now.start);
    finish("");
  }
  function speak(answer: string, inHindi = false) {
    if (!canSpeak || !answer) return;
    interrupt();
    try {
      const utterance = new window.SpeechSynthesisUtterance(answer);
      utterance.lang = inHindi ? "hi-IN" : "en-IN";
      const local = synth
        .getVoices()
        .find(
          (v) =>
            v.localService &&
            v.lang.toLowerCase().startsWith(inHindi ? "hi" : "en"),
        );
      const selected =
        local ??
        (inHindi
          ? synth.getVoices().find((v) => /^hi(?:-|$)/i.test(v.lang))
          : undefined);
      if (inHindi && !selected) {
        setNotice("इस डिवाइस पर हिंदी आवाज़ उपलब्ध नहीं है।");
        return;
      }
      if (selected) utterance.voice = selected;
      speech.current = utterance;
      setSpeaking(true);
      utterance.onend = utterance.onerror = (e: SpeechSynthesisEvent) => {
        if (speech.current !== utterance) return;
        speech.current = undefined;
        setSpeaking(false);
        if (e.type === "error")
          setNotice("Playback unavailable on this device.");
      };
      synth.speak(utterance);
    } catch {
      silence();
      setNotice("Playback unavailable on this device.");
    }
  }
  return {
    hindi,
    toggleHindi: () => {
      silence();
      setNotice("");
      setHindi(!hindi);
      try {
        window.localStorage.setItem("twiggy.voice", hindi ? "en" : "hi");
      } catch {
        /* Private storage may be disabled. */
      }
    },
    begin,
    interrupt,
    recording,
    canSpeak,
    speaking,
    speak,
    notice: hindi
      ? ((
          {
            "Microphone access denied. Allow access or type instead.":
              "माइक्रोफ़ोन बंद है। अनुमति दें या लिखें।",
            "No words heard. Try again or type your request.":
              "आवाज़ सुनाई नहीं दी। फिर बोलें या लिखें।",
            "Microphone unavailable. Type your request instead.":
              "माइक्रोफ़ोन उपलब्ध नहीं है। कृपया लिखें।",
            "Playback unavailable on this device.":
              "इस डिवाइस पर हिंदी आवाज़ उपलब्ध नहीं है।",
          } as Record<string, string>
        )[notice] ?? notice)
      : notice,
    interim,
    seconds,
    silence,
    discard,
    stop: () => stop(),
    supported: !!Recognition,
  };
}

type VoiceProps = {
  voice: ReturnType<typeof useVoice>;
  text: string;
};

export function Microphone({
  voice,
  text,
  busy,
}: VoiceProps & { busy: boolean }) {
  if (!voice.supported) return null;
  return (
    <button
      type="button"
      className="microphone"
      disabled={busy && !voice.recording}
      title={
        voice.recording
          ? "Stop recording"
          : voice.hindi
            ? "हिंदी में बोलें"
            : "Dictate in English"
      }
      onClick={() => (voice.recording ? voice.stop() : voice.begin(text))}
    >
      <Icon name="mic" />
      {voice.recording ? (
        <>
          Stop<span className="sr-only"> recording</span>
        </>
      ) : (
        <span className="sr-only">Dictate</span>
      )}
    </button>
  );
}

export function VoiceBar({ voice, text }: VoiceProps) {
  return (
    <>
      {voice.recording && (
        <div className="voice">
          <strong>
            Recording {Math.floor(voice.seconds / 60)}:
            {String(voice.seconds % 60).padStart(2, "0")}
          </strong>
          <button type="button" className="link" onClick={voice.discard}>
            Discard
          </button>
          <span>{voice.interim || "Listening…"}</span>
        </div>
      )}
      {voice.speaking && (
        <button type="button" className="pill" onClick={voice.interrupt}>
          <Icon name="stop" /> Stop playback
        </button>
      )}
      {voice.notice && (
        <small className="voice-notice" role="status">
          <Icon name="info" />
          {voice.notice}
        </small>
      )}
      {text.length > longest && (
        <small role="status">
          {text.length} of {longest} characters. Nothing was removed. Shorten it
          to send.
        </small>
      )}
    </>
  );
}
