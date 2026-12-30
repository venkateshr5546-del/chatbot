(() => {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const notice = document.getElementById("voiceNotice");
  const recognition = SpeechRecognition ? new SpeechRecognition() : null;
  let activeInput = null;
  let isSpeaking = false;

  if (recognition) {
    recognition.lang = "en-US";
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.onresult = event => {
      let transcript = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      if (activeInput) {
        activeInput.value = transcript;
        activeInput.dispatchEvent(new Event("input", { bubbles: true }));
      }
      if (notice) notice.textContent = "Review your recognised words, then send when you're ready.";
    };
    recognition.onerror = event => {
      const reason = event.error === "not-allowed"
        ? "Microphone access was blocked. Allow microphone access in your browser settings."
        : "Speech recognition stopped. You can type your message instead.";
      if (notice) notice.textContent = reason;
      window.SpeakSmart.toast(reason, true);
      document.querySelectorAll(".mic-button").forEach(button => button.classList.remove("recording"));
    };
    recognition.onend = () => document.querySelectorAll(".mic-button").forEach(button => button.classList.remove("recording"));
  } else if (notice) {
    notice.textContent = "Speech recognition isn't available in this browser. You can type your message instead.";
  }

  function startRecognition(button, input) {
    if (!recognition) {
      window.SpeakSmart.toast("Speech recognition isn't available in this browser. Please type your message.", true);
      if (notice) notice.textContent = "Speech recognition isn't available in this browser. You can type your message instead.";
      return;
    }
    if (button.classList.contains("recording")) {
      recognition.stop();
      button.classList.remove("recording");
      return;
    }
    activeInput = input;
    button.classList.add("recording");
    if (notice) notice.textContent = "Listening… speak clearly, then review the text.";
    try { recognition.start(); }
    catch {
      button.classList.remove("recording");
      window.SpeakSmart.toast("Microphone is already active. Try again in a moment.", true);
    }
  }

  document.getElementById("micButton")?.addEventListener("click", event => {
    startRecognition(event.currentTarget, document.getElementById("chatInput"));
  });
  document.getElementById("scenarioMic")?.addEventListener("click", event => {
    startRecognition(event.currentTarget, document.getElementById("scenarioInput"));
  });

  document.getElementById("speakToggle")?.addEventListener("click", () => {
    isSpeaking = !isSpeaking;
    document.getElementById("speakToggle").classList.toggle("active", isSpeaking);
    window.SpeakSmart.toast(isSpeaking ? "Tutor replies will be read aloud." : "Reply audio is off.");
  });

  window.SpeakSmart.speakText = (text, button) => {
    if (!("speechSynthesis" in window)) {
      window.SpeakSmart.toast("Text-to-speech isn't available in this browser.", true);
      return;
    }
    if (window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
      if (button) button.innerHTML = '<i class="fa-solid fa-volume-high"></i>';
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    utterance.onend = () => {
      if (button) button.innerHTML = '<i class="fa-solid fa-volume-high"></i>';
    };
    utterance.onerror = () => {
      if (button) button.innerHTML = '<i class="fa-solid fa-volume-high"></i>';
      window.SpeakSmart.toast("Could not play this reply aloud.", true);
    };
    if (button) button.innerHTML = '<i class="fa-solid fa-stop"></i>';
    window.speechSynthesis.speak(utterance);
  };

  window.SpeakSmart.shouldSpeak = () => isSpeaking;
})();
