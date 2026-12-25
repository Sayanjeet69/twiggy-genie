import { useEffect, useRef, useState } from "react";
import { credentialLike } from "../shared/genie.js";
import { Icon } from "./Art.js";

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: (e: {
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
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

export function useVoice(draft: (text: string) => void) {
  const w = window as VoiceWindow;
  const Recognition = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  const synth = window.speechSynthesis;
  const canSpeak =
    !!synth && typeof window.SpeechSynthesisUtterance === "function";
  const mic = useRef<Recognition | undefined>(undefined);
  const speech = useRef<SpeechSynthesisUtterance | undefined>(undefined);
  const [recording, setRecording] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [lang, setLang] = useState("en-IN");
  const [notice, setNotice] = useState("");
  const [interim, setInterim] = useState("");
  function silence() {
    if (!speech.current) return;
    speech.current = undefined;
    synth.cancel();
    setSpeaking(false);
  }
  function interrupt() {
    silence();
    const current = mic.current;
    mic.current = undefined;
    current?.abort();
    setRecording(false);
    setInterim("");
    setNotice("");
  }
  useEffect(() => {
    const pause = () => {
      if (document.hidden) interrupt();
    };
    document.addEventListener("visibilitychange", pause);
    window.addEventListener("pagehide", interrupt);
    return () => {
      document.removeEventListener("visibilitychange", pause);
      window.removeEventListener("pagehide", interrupt);
      interrupt();
    };
  }, []);
  function begin() {
    if (!Recognition || mic.current) return;
    interrupt();
    try {
      const active = new Recognition();
      mic.current = active;
      active.lang = lang;
      active.interimResults = true;
      active.continuous = false;
      let received = false;
      active.onresult = (e) => {
        if (mic.current !== active) return;
        const all = Array.from(e.results);
        const transcript = all
          .map((r) => r[0].transcript)
          .join(" ")
          .trim();
        if (credentialLike.test(transcript) || transcript.length > 600) {
          interrupt();
          setNotice(
            "Transcript blocked. Type a shorter request without credentials.",
          );
          return;
        }
        if (!transcript || !all.every((r) => r.isFinal)) {
          setInterim(transcript);
          return;
        }
        received = true;
        setInterim("");
        draft(transcript);
      };
      active.onerror = (e) => {
        if (mic.current !== active) return;
        interrupt();
        setNotice(
          e.error === "not-allowed"
            ? "Microphone access denied. Allow access or type instead."
            : "Could not recognize speech. Try another language or type instead.",
        );
      };
      active.onend = () => {
        if (mic.current !== active) return;
        mic.current = undefined;
        setRecording(false);
        setInterim("");
        setNotice(
          received
            ? ""
            : "No final transcript. Try again or type your request.",
        );
      };
      active.start();
      setRecording(true);
    } catch {
      interrupt();
      setNotice("Microphone unavailable. Type your request instead.");
    }
  }
  function speak(answer: string) {
    if (!canSpeak || !answer) return;
    interrupt();
    try {
      const utterance = new window.SpeechSynthesisUtterance(answer);
      // The verified response is English even when dictation is in Hindi.
      utterance.lang = "en-IN";
      const local = synth
        .getVoices()
        .find((v) => v.localService && v.lang.startsWith("en"));
      if (local) utterance.voice = local;
      speech.current = utterance;
      setSpeaking(true);
      utterance.onend = utterance.onerror = (e:SpeechSynthesisEvent) => {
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
    begin,
    interrupt,
    recording,
    canSpeak,
    speaking,
    speak,
    notice,
    interim,
    stop: () => {
      try {
        mic.current?.stop();
      } catch {
        interrupt();
      }
    },
    lang,
    setLang,
    supported: !!Recognition,
  };
}

export function VoiceBar({
  voice,
  busy,
  hasDraft,
}: {
  voice: ReturnType<typeof useVoice>;
  busy: boolean;
  hasDraft: boolean;
}) {
  return (
    <>
      <div className="voice">
        {voice.supported ? (
          <>
            <button
              type="button"
              className="pill"
              disabled={busy || (!voice.recording && hasDraft)}
              onClick={voice.recording ? voice.stop : voice.begin}
            >
              <Icon name="mic" />
              {voice.recording ? "Stop recording" : "Dictate"}
            </button>
            <select
              aria-label="Voice input language"
              disabled={busy || voice.recording}
              value={voice.lang}
              onChange={(e) => voice.setLang(e.target.value)}
            >
              <option value="en-IN">English (India)</option>
              <option value="hi-IN">हिन्दी (India)</option>
            </select>
            {voice.recording && (
              <button type="button" className="link" onClick={voice.interrupt}>
                Discard
              </button>
            )}
          </>
        ) : (
          <small>Dictation unavailable in this browser. Type instead.</small>
        )}
        {voice.speaking && (
          <button type="button" className="pill" onClick={voice.interrupt}>
            Stop playback
          </button>
        )}
        {!voice.canSpeak && <small>Speech playback unsupported.</small>}
      </div>
      {voice.supported && (
        <small>
          {voice.recording
            ? "Listening… " + voice.interim
            : hasDraft
              ? "Clear the message to dictate again."
              : "Your browser may process voice online. Avoid private details."}
        </small>
      )}
      {voice.notice && <small role="status">{voice.notice}</small>}
    </>
  );
}
