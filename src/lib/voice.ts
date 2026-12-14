/**
 * The parts of voice mode that are plain text and timing, kept apart from the
 * browser APIs so they can be tested.
 */

/** Saying one of these on its own ends voice mode. */
export const STOP_WORDS =
  /^(stop|stop listening|that'?s all|that'?s it|done|i'?m done|cancel|never ?mind|goodbye|bye|thank you|thanks)[.!]?$/i;

/** After this long with no new words, the sentence is treated as finished. */
export const PAUSE_MS = 1400;

/**
 * The sentence to act on when listening ends. Browsers mark words "final"
 * when they are sure of them, but Safari often ends without marking the last
 * words final, so the latest guess is used rather than dropping what was said.
 */
export function sentenceFrom(finished: string, interim: string): string {
  const done = finished.trim();
  return (done || interim.trim()).replace(/\s+/g, " ");
}

/** What to tell the person when the browser's speech service reports an error. Null: not a problem, just listen again. */
export function voiceProblem(error: string | undefined, isSafari: boolean): string | null {
  switch (error) {
    case undefined:
    case "no-speech":
    case "aborted":
      return null;
    case "not-allowed":
      return "The microphone is blocked. Allow it for this site in the address bar, then try again.";
    case "service-not-allowed":
      return isSafari
        ? "Safari needs Dictation turned on: System Settings, Keyboard, Dictation. Then try again."
        : "This browser won't let the site use speech recognition. Try Chrome, Edge or Safari.";
    case "audio-capture":
      return "No microphone found. Plug one in or pick one in your system settings, then try again.";
    case "network":
      return "The browser couldn't reach its speech service. Check the connection, or try Chrome or Safari.";
    case "language-not-supported":
      return "Your browser can't listen in this language. Switch the browser language to English and try again.";
    default:
      return "Couldn't hear that. Check your microphone and try again.";
  }
}

/**
 * A long reply split into pieces short enough to say in one go. Chrome stops
 * speaking a single long utterance after about 15 seconds.
 */
export function speechChunks(text: string, max = 180): string[] {
  const sentences = text.replace(/\s+/g, " ").trim().match(/[^.!?;:]+[.!?;:]*/g) ?? [];
  const out: string[] = [];
  let current = "";
  for (const raw of sentences) {
    const sentence = raw.trim();
    if (!sentence) continue;
    if (sentence.length > max) {
      if (current) out.push(current);
      current = "";
      for (let i = 0; i < sentence.length; i += max) out.push(sentence.slice(i, i + max).trim());
      continue;
    }
    if (current && current.length + sentence.length + 1 > max) {
      out.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) out.push(current);
  return out;
}

/** How long a piece of speech can reasonably take, as a safety net when the browser never says it finished. */
export function speechTimeout(text: string): number {
  return 2500 + text.length * 90;
}
