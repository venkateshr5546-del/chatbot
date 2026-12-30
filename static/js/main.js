(() => {
  const titles = {
    dashboard: "Dashboard", chat: "AI Conversation", grammar: "Grammar Correction",
    vocabulary: "Vocabulary Builder", improve: "Sentence Improvement",
    scenarios: "Conversation Scenarios", challenges: "Daily Challenges",
    progress: "My Progress", settings: "Settings"
  };

  window.SpeakSmart = {
    async api(url, options = {}) {
      const response = await fetch(url, {
        ...options,
        headers: { "Content-Type": "application/json", ...(options.headers || {}) }
      });
      let payload;
      try { payload = await response.json(); }
      catch { throw new Error("The server returned an unreadable response."); }
      if (!response.ok) throw new Error(payload.error || "Something went wrong. Please try again.");
      return payload;
    },
    post(url, data) {
      return this.api(url, { method: "POST", body: JSON.stringify(data) });
    },
    toast(message, isError = false) {
      const container = document.getElementById("toastContainer");
      if (!container) return;
      const toast = document.createElement("div");
      toast.className = `app-toast${isError ? " error" : ""}`;
      toast.textContent = message;
      container.appendChild(toast);
      window.setTimeout(() => toast.remove(), 3400);
    },
    setBusy(button, busy, label) {
      if (!button) return;
      if (busy) {
        button.dataset.originalText = button.innerHTML;
        button.disabled = true;
        button.innerHTML = `<span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>${label || "Working…"}`;
      } else {
        button.disabled = false;
        if (button.dataset.originalText) button.innerHTML = button.dataset.originalText;
      }
    },
    setPage(page, push = true) {
      if (!titles[page]) page = "dashboard";
      document.querySelectorAll("[data-section]").forEach(section => {
        section.hidden = section.dataset.section !== page;
      });
      document.querySelectorAll("[data-nav]").forEach(link => {
        const active = link.dataset.nav === page;
        link.classList.toggle("active", active);
        if (active) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
      });
      const title = document.getElementById("pageTitle");
      if (title) title.textContent = titles[page];
      document.body.dataset.page = page;
      if (push) history.pushState({ page }, "", page === "dashboard" ? "/dashboard" : `/${page}`);
      document.getElementById("sidebar")?.classList.remove("open");
      window.dispatchEvent(new CustomEvent("speaksmart:page", { detail: { page } }));
    },
    field(label, value, extraClass = "") {
      const block = document.createElement("div");
      block.className = `result-block ${extraClass}`.trim();
      const heading = document.createElement("strong");
      heading.textContent = label;
      const text = document.createElement("p");
      text.textContent = value || "—";
      block.append(heading, text);
      return block;
    },
    showResult(container, pairs) {
      container.replaceChildren();
      pairs.forEach(([label, value, className]) => {
        if (value !== undefined && value !== null && value !== "") {
          container.appendChild(this.field(label, value, className || ""));
        }
      });
    }
  };

  document.querySelectorAll("[data-nav]").forEach(link => link.addEventListener("click", event => {
    event.preventDefault();
    window.SpeakSmart.setPage(link.dataset.nav);
  }));
  window.addEventListener("popstate", () => {
    const page = location.pathname.split("/").filter(Boolean)[0] || "dashboard";
    window.SpeakSmart.setPage(page, false);
  });
  document.getElementById("mobileMenu")?.addEventListener("click", () => {
    document.getElementById("sidebar").classList.toggle("open");
  });
  document.addEventListener("click", event => {
    const sidebar = document.getElementById("sidebar");
    if (sidebar?.classList.contains("open") && !sidebar.contains(event.target) && !event.target.closest("#mobileMenu")) {
      sidebar.classList.remove("open");
    }
  });

  document.getElementById("grammarForm")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button[type=submit]");
    const result = document.getElementById("grammarResult");
    window.SpeakSmart.setBusy(button, true, "Checking…");
    try {
      const data = await window.SpeakSmart.post("/api/grammar", {
        sentence: document.getElementById("grammarInput").value,
        level: document.getElementById("settingsLevel")?.value || "Beginner"
      });
      window.SpeakSmart.showResult(result, [
        ["Original sentence", data.original, "original-block"],
        ["Corrected sentence", data.corrected],
        ["Why this works", data.explanation],
        ["Grammar rule", data.rule],
        ["Another example", data.example]
      ]);
    } catch (error) {
      result.innerHTML = "";
      const message = document.createElement("div");
      message.className = "error-message";
      message.textContent = error.message;
      result.appendChild(message);
    } finally { window.SpeakSmart.setBusy(button, false); }
  });

  document.getElementById("improveForm")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button[type=submit]");
    const result = document.getElementById("improveResult");
    window.SpeakSmart.setBusy(button, true, "Improving…");
    try {
      const data = await window.SpeakSmart.post("/api/improve-sentence", {
        sentence: document.getElementById("improveInput").value,
        level: document.getElementById("settingsLevel")?.value || "Beginner"
      });
      window.SpeakSmart.showResult(result, [
        ["Original sentence", data.original, "original-block"],
        ["Grammatically corrected", data.corrected],
        ["Natural expression", data.natural],
        ["Professional version", data.professional],
        ["What changed", data.explanation]
      ]);
    } catch (error) {
      result.innerHTML = "";
      const message = document.createElement("div");
      message.className = "error-message";
      message.textContent = error.message;
      result.appendChild(message);
    } finally { window.SpeakSmart.setBusy(button, false); }
  });

  const settingsForm = document.getElementById("settingsForm");
  const levelSelect = document.getElementById("settingsLevel");
  const chatLevel = document.getElementById("chatLevel");
  window.SpeakSmart.api("/api/settings").then(data => {
    if (levelSelect) levelSelect.value = data.level;
    if (chatLevel) chatLevel.value = data.level;
    document.getElementById("levelPill").textContent = data.level;
  }).catch(error => window.SpeakSmart.toast(error.message, true));

  settingsForm?.addEventListener("submit", async event => {
    event.preventDefault();
    const button = settingsForm.querySelector("button[type=submit]");
    const status = document.getElementById("settingsStatus");
    window.SpeakSmart.setBusy(button, true, "Saving…");
    try {
      const data = await window.SpeakSmart.post("/api/settings", { level: levelSelect.value });
      if (chatLevel) chatLevel.value = data.level;
      document.getElementById("levelPill").textContent = data.level;
      status.textContent = "Saved!";
      window.SpeakSmart.toast("Your tutor will adapt to your level.");
    } catch (error) {
      status.textContent = "";
      window.SpeakSmart.toast(error.message, true);
    } finally { window.SpeakSmart.setBusy(button, false); }
  });

  const initialPage = document.body.dataset.page;
  window.SpeakSmart.setPage(initialPage || "dashboard", false);
})();
