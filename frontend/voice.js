/**
 * VoiceControl
 * Wraps the browser's Web Speech API.
 * Listens continuously, detects the wake word "akon", and passes whatever comes
 * after it to a callback as the "command", plus the recognizer's alternative
 * transcripts (used server-side as extra readings for misheard song names).
 *
 * Works best in Chrome/Edge (desktop). Safari/Firefox support is limited.
 */
const VoiceControl = (() => {
  // en-IN (not en-US): Indian-English recognition transcribes Hinglish titles
  // ("kesariya", "tum hi ho") far closer to Spotify's romanized titles than en-US,
  // which was mangling them before any matching code ran. Override with
  // window.AKON_SPEECH_LANG = 'en-US' if most users are not in India.
  const LANG = window.AKON_SPEECH_LANG || 'en-IN';

  // "Akon" is not a dictionary word, so recognizers often hear a near-miss.
  // Previously only the exact string "akon" was accepted, so those commands
  // silently vanished (the "random failures").
  const WAKE_RE = /\b(akon|aakon|ekon|acon|a kon|a con|akan|icon)\b/;

  let recognition = null;
  let isListening = false;
  let onCommandCallback = null;

  function init(onCommand) {
    onCommandCallback = onCommand;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert('Speech recognition is not supported in this browser. Please use Chrome or Edge.');
      return false;
    }

    recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = LANG;
    recognition.maxAlternatives = 4; // alternates are fed to the resolver as extra readings

    recognition.onresult = handleResult;

    recognition.onerror = (event) => {
      // "no-speech" and "aborted" are normal/expected in continuous mode — ignore quietly
      if (event.error !== 'no-speech' && event.error !== 'aborted') {
        console.warn('Speech recognition error:', event.error);
      }
    };

    // Browsers auto-stop recognition after a period of silence.
    // Restart immediately so listening feels continuous.
    recognition.onend = () => {
      if (isListening) {
        try {
          recognition.start();
        } catch (e) {
          // already running — safe to ignore
        }
      }
    };

    return true;
  }

  // Text after the FIRST wake word. (The old split(...).pop() used the LAST one,
  // so "akon play lonely by akon" produced an empty command.)
  function afterWake(text) {
    const m = WAKE_RE.exec(text);
    if (!m) return null;
    return text
      .slice(m.index + m[0].length)
      .trim()
      .replace(/^[,.!?\s]+/, '')
      .replace(/[.,!?]+$/, '')
      .trim();
  }

  function handleResult(event) {
    const lastResult = event.results[event.results.length - 1];
    const transcripts = [];
    for (let i = 0; i < lastResult.length; i++) {
      transcripts.push(String(lastResult[i].transcript || '').trim().toLowerCase());
    }

    // Use the most confident transcript that contains the wake word.
    const primaryIdx = transcripts.findIndex((t) => WAKE_RE.test(t));
    if (primaryIdx === -1) return;
    const transcript = transcripts[primaryIdx];
    const command = afterWake(transcript);

    // UI-only side effect (wake flash / chime). Never affects command handling.
    try { window.dispatchEvent(new CustomEvent('akon:wake')); } catch (e) { /* ignore */ }

    const alternatives = transcripts
      .filter((_, i) => i !== primaryIdx)
      .map((t) => afterWake(t) || t)
      .filter((t) => t && t !== command);

    if (window.AkonDebug) {
      window.AkonDebug.log(`Heard "${transcript}" -> command "${command}"` + (alternatives.length ? ` (alts: ${alternatives.join(' / ')})` : ''));
    }

    // UI-only side effect (history strip / searching skeleton).
    try { window.dispatchEvent(new CustomEvent('akon:heard', { detail: { command, transcript } })); } catch (e) { /* ignore */ }

    if (command && onCommandCallback) {
      onCommandCallback(command, transcript, alternatives);
    }
  }

  function start() {
    if (!recognition) return;
    isListening = true;
    try {
      recognition.start();
    } catch (e) {
      // already started — safe to ignore
    }
  }

  function stop() {
    isListening = false;
    if (recognition) recognition.stop();
  }

  return { init, start, stop };
})();
