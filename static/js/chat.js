(() => {
  let conversationId = null;
  let scenario = null;
  const messages = document.getElementById("chatMessages");
  const historyList = document.getElementById("historyList");
  const input = document.getElementById("chatInput");
  const typing = document.getElementById("typingIndicator");

  function appendMessage(target, role, content, feedback = null) {
    const row = document.createElement("div");
    row.className = `message-row ${role === "assistant" ? "tutor-row" : "student-row"}`;
    const avatar = document.createElement("span");
    avatar.className = "message-avatar";
    avatar.innerHTML = role === "assistant" ? '<i class="fa-solid fa-sparkles"></i>' : "Y";
    const body = document.createElement("div");
    body.className = "message-content";
    const bubble = document.createElement("div");
    bubble.className = `message-bubble ${role === "assistant" ? "tutor-bubble" : "student-bubble"}`;
    const text = document.createElement("span");
    text.textContent = content;
    bubble.appendChild(text);
    if (role === "assistant") {
      const audio = document.createElement("button");
      audio.type = "button";
      audio.className = "icon-button message-audio";
      audio.setAttribute("aria-label", "Play or stop this reply");
      audio.innerHTML = '<i class="fa-solid fa-volume-high"></i>';
      audio.addEventListener("click", () => window.SpeakSmart.speakText(content, audio));
      bubble.appendChild(audio);
    }
    const time = document.createElement("span");
    time.className = "message-time";
    time.textContent = role === "assistant" ? "SpeakSmart Tutor" : "You";
    bubble.appendChild(time);
    body.appendChild(bubble);
    if (role === "assistant" && feedback && (feedback.correction || feedback.improved || feedback.vocabulary)) {
      const details = document.createElement("details");
      details.className = "feedback-details";
      const summary = document.createElement("summary");
      summary.textContent = "See your learning notes";
      const notes = document.createElement("div");
      notes.className = "feedback-body";
      const correction = feedback.correction;
      if (correction) {
        notes.append(
          note("Your sentence", correction.original),
          note("A corrected version", correction.corrected),
          note("Why", correction.explanation),
          note("Grammar rule", correction.rule),
          note("Another example", correction.example)
        );
      }
      if (feedback.improved) notes.appendChild(note("A natural way to say it", feedback.improved));
      if (feedback.vocabulary?.word) {
        const vocab = feedback.vocabulary;
        notes.appendChild(note(`Useful word: ${vocab.word}`, vocab.meaning || vocab.example || ""));
      }
      details.append(summary, notes);
      body.appendChild(details);
    }
    row.append(avatar, body);
    target.appendChild(row);
    target.scrollTop = target.scrollHeight;
    if (role === "assistant" && window.SpeakSmart.shouldSpeak()) window.SpeakSmart.speakText(content);
  }

  function note(label, value) {
    const p = document.createElement("p");
    const strong = document.createElement("strong");
    strong.textContent = `${label}: `;
    p.append(strong, document.createTextNode(value || "—"));
    return p;
  }

  async function loadHistory(selectedId = null) {
    try {
      const query = selectedId ? `?conversation_id=${encodeURIComponent(selectedId)}` : "";
      const data = await window.SpeakSmart.api(`/api/history${query}`);
      historyList.replaceChildren();
      if (!data.conversations.length) {
        const empty = document.createElement("p");
        empty.className = "muted small";
        empty.textContent = "Your conversations will appear here.";
        historyList.appendChild(empty);
      }
      data.conversations.forEach(item => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `history-item${item.id === selectedId ? " active" : ""}`;
        button.textContent = item.title;
        button.title = item.title;
        button.addEventListener("click", async () => {
          conversationId = item.id;
          scenario = item.scenario || null;
          const history = await window.SpeakSmart.api(`/api/history?conversation_id=${encodeURIComponent(item.id)}`);
          messages.replaceChildren();
          history.messages.forEach(message => appendMessage(messages, message.role, message.content, message.feedback));
          await loadHistory(item.id);
        });
        historyList.appendChild(button);
      });
    } catch (error) { window.SpeakSmart.toast(error.message, true); }
  }

  async function sendMessage(text, target, isScenario = false) {
    const trimmed = text.trim();
    if (!trimmed) return;
    appendMessage(target, "user", trimmed);
    if (!isScenario) input.value = "";
    else document.getElementById("scenarioInput").value = "";
    if (!isScenario) typing.hidden = false;
    const sendButton = target.closest(".chat-card, .scenario-chat-wrap")?.querySelector(".send-button");
    if (sendButton) sendButton.disabled = true;
    try {
      const data = await window.SpeakSmart.post(isScenario ? "/api/conversation" : "/api/chat", {
        message: trimmed,
        conversation_id: conversationId,
        level: document.getElementById("chatLevel")?.value || "Beginner",
        ...(isScenario ? { scenario } : {})
      });
      conversationId = data.conversation_id;
      appendMessage(target, "assistant", data.reply, data);
      await Promise.all([loadHistory(conversationId), window.SpeakSmart.refreshDashboard()]);
    } catch (error) {
      appendMessage(target, "assistant", `I couldn't reach the tutor just now. ${error.message}`);
    } finally {
      if (!isScenario) typing.hidden = true;
      if (sendButton) sendButton.disabled = false;
    }
  }

  document.getElementById("chatForm")?.addEventListener("submit", event => {
    event.preventDefault();
    sendMessage(input.value, messages);
  });
  input?.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      document.getElementById("chatForm").requestSubmit();
    }
  });
  document.getElementById("clearChat")?.addEventListener("click", () => {
    conversationId = null;
    scenario = null;
    messages.replaceChildren();
    appendMessage(messages, "assistant", "Hi there! I'm happy to practise English with you. What would you like to talk about today?");
    loadHistory();
  });
  document.getElementById("chatLevel")?.addEventListener("change", async event => {
    try {
      const data = await window.SpeakSmart.post("/api/settings", { level: event.target.value });
      document.getElementById("levelPill").textContent = data.level;
      const settings = document.getElementById("settingsLevel");
      if (settings) settings.value = data.level;
    } catch (error) { window.SpeakSmart.toast(error.message, true); }
  });

  const icons = ["fa-id-card", "fa-user-group", "fa-briefcase", "fa-graduation-cap", "fa-bag-shopping", "fa-suitcase-rolling", "fa-utensils", "fa-handshake", "fa-building", "fa-people-group"];
  const scenarioDescriptions = [
    "Make a friendly first impression", "Chat about everyday life", "Practise answering interview questions",
    "Talk about campus and classes", "Find what you need in a shop", "Ask for help on your trip",
    "Order a meal with confidence", "Start a polite conversation", "Communicate clearly at work",
    "Share your thoughts with a group"
  ];
  const picker = document.getElementById("scenarioPicker");
  window.SPEAKSMART_SCENARIOS.forEach((name, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "scenario-card";
    const icon = document.createElement("span");
    icon.className = "scenario-icon";
    icon.innerHTML = `<i class="fa-solid ${icons[index] || "fa-comments"}"></i>`;
    const title = document.createElement("b");
    title.textContent = name;
    const description = document.createElement("small");
    description.textContent = scenarioDescriptions[index] || "Practise a real-life conversation";
    button.append(icon, title, description);
    button.addEventListener("click", () => {
      scenario = name;
      conversationId = null;
      document.getElementById("scenarioTitle").textContent = name;
      document.getElementById("scenarioMessages").replaceChildren();
      document.getElementById("scenarioChatWrap").hidden = false;
      window.SpeakSmart.setPage("scenarios");
      document.getElementById("scenarioChatWrap").scrollIntoView({ behavior: "smooth", block: "start" });
      appendMessage(document.getElementById("scenarioMessages"), "assistant", `Let's practise: ${name}. I'll play the other person. How would you like to begin?`);
    });
    picker.appendChild(button);
  });
  document.getElementById("exitScenario")?.addEventListener("click", () => {
    document.getElementById("scenarioChatWrap").hidden = true;
    conversationId = null;
    scenario = null;
  });
  document.getElementById("scenarioForm")?.addEventListener("submit", event => {
    event.preventDefault();
    sendMessage(document.getElementById("scenarioInput").value, document.getElementById("scenarioMessages"), true);
  });
  document.getElementById("scenarioInput")?.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      document.getElementById("scenarioForm").requestSubmit();
    }
  });
  window.addEventListener("speaksmart:page", event => {
    if (event.detail.page === "chat") loadHistory(conversationId);
  });

  const wordContent = document.getElementById("wordContent");
  const savedWords = document.getElementById("savedWords");
  function renderWord(data) {
    wordContent.replaceChildren();
    document.getElementById("wordLevel").textContent = data.level || "Everyday English";
    const titleRow = document.createElement("div");
    titleRow.className = "word-title-row";
    const title = document.createElement("h2");
    title.textContent = data.word || "New word";
    titleRow.appendChild(title);
    const meaning = document.createElement("p");
    meaning.className = "word-meaning";
    meaning.textContent = data.meaning || "";
    const example = document.createElement("div");
    example.className = "word-example";
    example.textContent = `“${data.example || ""}”`;
    const meta = document.createElement("div");
    meta.className = "word-meta";
    [...(Array.isArray(data.synonyms) ? data.synonyms.map(word => `Similar: ${word}`) : []),
      ...(Array.isArray(data.antonyms) ? data.antonyms.map(word => `Opposite: ${word}`) : [])].forEach(value => {
      const chip = document.createElement("span");
      chip.className = "word-chip";
      chip.textContent = value;
      meta.appendChild(chip);
    });
    if (data.tamil_meaning) {
      const tamil = document.createElement("span");
      tamil.className = "word-chip";
      tamil.textContent = `Tamil: ${data.tamil_meaning}`;
      meta.appendChild(tamil);
    }
    const actionRow = document.createElement("div");
    actionRow.className = "word-actions";
    const challenge = document.createElement("span");
    challenge.className = "muted";
    challenge.textContent = data.challenge || "";
    const save = document.createElement("button");
    save.type = "button";
    save.className = "save-word-button";
    save.innerHTML = '<i class="fa-regular fa-bookmark"></i> Save word';
    save.addEventListener("click", async () => {
      save.disabled = true;
      try {
        await window.SpeakSmart.post("/api/save-word", data);
        save.textContent = "Saved!";
        await loadSavedWords();
        await window.SpeakSmart.refreshDashboard();
      } catch (error) {
        save.disabled = false;
        window.SpeakSmart.toast(error.message, true);
      }
    });
    actionRow.append(challenge, save);
    wordContent.append(titleRow, meaning, example, meta, actionRow);
  }
  async function loadSavedWords() {
    try {
      const data = await window.SpeakSmart.api("/api/vocabulary");
      savedWords.replaceChildren();
      if (!data.words.length) {
        const empty = document.createElement("p");
        empty.className = "muted";
        empty.textContent = "Words you save will be collected here.";
        savedWords.appendChild(empty);
      }
      data.words.forEach(word => {
        const item = document.createElement("div");
        item.className = "saved-word-item";
        const title = document.createElement("b");
        title.textContent = word.word;
        const meaning = document.createElement("span");
        meaning.textContent = `${word.meaning} · ${word.example}`;
        item.append(title, meaning);
        savedWords.appendChild(item);
      });
    } catch (error) { window.SpeakSmart.toast(error.message, true); }
  }
  document.getElementById("newWordButton")?.addEventListener("click", async event => {
    const button = event.currentTarget;
    window.SpeakSmart.setBusy(button, true, "Finding a word…");
    try {
      const data = await window.SpeakSmart.post("/api/vocabulary", {
        level: document.getElementById("settingsLevel")?.value || "Beginner",
        include_tamil: document.getElementById("includeTamil").checked
      });
      renderWord(data);
    } catch (error) { window.SpeakSmart.toast(error.message, true); }
    finally { window.SpeakSmart.setBusy(button, false); }
  });
  loadSavedWords();
  loadHistory();
})();
