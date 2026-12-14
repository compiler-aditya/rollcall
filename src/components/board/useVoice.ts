"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PAUSE_MS, sentenceFrom, speechChunks, speechTimeout, STOP_WORDS, voiceProblem } from "@/lib/voice";

// The Web Speech API isn't in TypeScript's DOM types yet.
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult:
    | ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void)
    | null;
  onend: (() => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionCtor = new () => Recognition;

function speechCtor(): RecognitionCtor | undefined {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

const isSafari = () =>
  typeof navigator !== "undefined" && /Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Edg\//.test(navigator.userAgent);

export interface Voice {
  /** The browser can listen. Chrome, Edge and Safari can; Firefox cannot. */
  supported: boolean;
  /** Voice mode is on. */
  active: boolean;
  /** It is acting on something you said, or saying its reply. */
  busy: boolean;
  /** What it is hearing right now. */
  hearing: string;
  /** The last thing it heard in full, and what it did about it. */
  last: { said: string; reply: string } | null;
  /** Why it stopped, when it stopped because of a problem. Stays until dismissed or voice starts again. */
  problem: string | null;
  dismissProblem: () => void;
  start: () => void;
  stop: () => void;
}

/**
 * Voice mode. It keeps listening, and each time you finish a sentence it
 * hands that sentence to `onSentence`, says the reply out loud, and listens
 * again. It ends when you turn it off or say "stop".
 *
 * The browser does the listening (the Web Speech API). No audio goes to this
 * app's server. Only the sentence, as text, is used.
 */
export function useVoice(onSentence: (sentence: string) => Promise<string>, onProblem?: (message: string) => void): Voice {
  const [supported, setSupported] = useState(false);
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hearing, setHearing] = useState("");
  const [last, setLast] = useState<Voice["last"]>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const state = useRef({ rec: null as Recognition | null, on: false, busy: false, onSentence, onProblem });
  useEffect(() => {
    state.current.onSentence = onSentence;
    state.current.onProblem = onProblem;
  });

  useEffect(() => {
    const timer = setTimeout(() => setSupported(Boolean(speechCtor())), 0);
    return () => clearTimeout(timer);
  }, []);

  const stop = useCallback(() => {
    const s = state.current;
    s.on = false;
    s.rec?.abort();
    s.rec = null;
    window.speechSynthesis?.cancel();
    setActive(false);
    setBusy(false);
    setHearing("");
  }, []);

  /** Utterances being spoken. Held here so the browser can't drop them (and their `end` event) early. */
  const speaking = useRef<SpeechSynthesisUtterance[]>([]);

  /** Say one piece, and resolve when it has been said (or clearly never will be). */
  const sayPiece = useCallback((text: string) => {
    return new Promise<void>((resolve) => {
      const synth = window.speechSynthesis;
      if (!synth || !text) return resolve();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = navigator.language || "en-US";
      utterance.rate = 1.05;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        speaking.current = speaking.current.filter((u) => u !== utterance);
        resolve();
      };
      utterance.onend = finish;
      utterance.onerror = finish;
      speaking.current.push(utterance);
      synth.speak(utterance);
      // Some browsers never fire `end`. Don't let that leave voice mode stuck.
      setTimeout(finish, speechTimeout(text));
    });
  }, []);

  /** Say a reply, in pieces short enough for every browser, and resolve once all of it has been said. */
  const say = useCallback(
    async (text: string) => {
      const synth = window.speechSynthesis;
      if (!synth || !text) return;
      synth.cancel();
      // Chrome can drop an utterance queued in the same moment as cancel().
      await new Promise((r) => setTimeout(r, 60));
      for (const piece of speechChunks(text)) {
        if (!state.current.on) break;
        await sayPiece(piece);
      }
    },
    [sayPiece],
  );

  /** Listening restarts itself after each sentence. This holds the latest version of that. */
  const again = useRef(() => {});

  const listen = useCallback(() => {
    const s = state.current;
    const Ctor = speechCtor();
    if (!Ctor || !s.on || s.busy) return;
    const rec = new Ctor();
    rec.lang = navigator.language || "en-US";
    rec.continuous = false;
    rec.interimResults = true;
    let finished = "";
    let interim = "";
    let pause: ReturnType<typeof setTimeout> | undefined;

    rec.onresult = (e) => {
      // `results` holds everything heard so far, so rebuild the sentence from all of it each time.
      let done = "";
      let guess = "";
      for (let i = 0; i < e.results.length; i++) {
        const piece = e.results[i][0].transcript;
        if (e.results[i].isFinal) done += piece;
        else guess += piece;
      }
      finished = done || finished;
      interim = guess;
      setHearing(`${finished} ${interim}`.trim());
      // Once something has been said, a short pause ends the sentence. Safari doesn't always end it by itself.
      clearTimeout(pause);
      pause = setTimeout(() => {
        try {
          rec.stop();
        } catch {
          // Already stopped.
        }
      }, PAUSE_MS);
    };

    rec.onerror = (e) => {
      const message = voiceProblem(e.error, isSafari());
      // Silence is not a problem: it just listens again.
      if (!message) return;
      s.on = false;
      setProblem(message);
      state.current.onProblem?.(message);
    };

    rec.onend = async () => {
      clearTimeout(pause);
      if (s.rec === rec) s.rec = null;
      if (!s.on) return stop();
      const sentence = sentenceFrom(finished, interim);
      setHearing("");
      if (!sentence) return again.current();
      if (STOP_WORDS.test(sentence)) return stop();

      // The microphone is off while it works and talks, so it never hears itself.
      s.busy = true;
      setBusy(true);
      let reply = "";
      try {
        reply = await state.current.onSentence(sentence);
      } catch {
        reply = "That didn't work. Try again.";
      }
      setLast({ said: sentence, reply });
      if (s.on) await say(reply);
      s.busy = false;
      setBusy(false);
      if (s.on) again.current();
    };

    s.rec = rec;
    try {
      rec.start();
    } catch {
      // Already started. The running one carries on.
    }
  }, [say, stop]);

  useEffect(() => {
    again.current = listen;
  }, [listen]);

  const start = useCallback(() => {
    if (!speechCtor()) return;
    state.current.on = true;
    state.current.busy = false;
    setLast(null);
    setProblem(null);
    setActive(true);
    listen();
  }, [listen]);

  useEffect(() => stop, [stop]);

  const dismissProblem = useCallback(() => setProblem(null), []);

  return { supported, active, busy, hearing, last, problem, dismissProblem, start, stop };
}
