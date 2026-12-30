(() => {
  const statsConfig = [
    ["total_conversations", "Conversations", "fa-comments", "lavender"],
    ["total_messages", "Messages practised", "fa-message", "blue-soft"],
    ["grammar_corrections", "Corrections learned", "fa-spell-check", "peach"],
    ["vocabulary_words", "Words saved", "fa-bookmark", "green-soft"],
    ["streak_days", "Practice streak", "fa-fire", "peach", "days"],
    ["challenge_completion", "Today's challenges", "fa-bullseye", "lavender", "%"]
  ];

  function statCard(item, data) {
    const [key, label, icon, color, suffix = ""] = item;
    const card = document.createElement("div");
    card.className = "stat-card";
    const iconBox = document.createElement("span");
    iconBox.className = `stat-icon ${color}`;
    const iconElement = document.createElement("i");
    iconElement.className = `fa-solid ${icon}`;
    iconBox.appendChild(iconElement);
    const text = document.createElement("div");
    const small = document.createElement("small");
    small.textContent = label;
    const value = document.createElement("strong");
    value.textContent = `${data[key] ?? 0}${suffix === "days" && data[key] !== 1 ? " days" : suffix === "days" ? " day" : suffix}`;
    text.append(small, value);
    card.append(iconBox, text);
    return card;
  }

  async function loadProgress() {
    try {
      const data = await window.SpeakSmart.api("/api/progress");
      const dashboard = document.getElementById("dashboardStats");
      const progress = document.getElementById("progressStats");
      if (dashboard) dashboard.replaceChildren(...statsConfig.slice(0, 4).map(item => statCard(item, data)));
      if (progress) progress.replaceChildren(...statsConfig.map(item => statCard(item, data)));
      const pill = document.getElementById("levelPill");
      if (pill) pill.textContent = data.level;
    } catch (error) {
      window.SpeakSmart.toast(error.message, true);
    }
  }

  async function loadChallenges() {
    try {
      const data = await window.SpeakSmart.api("/api/challenges");
      const completed = data.challenges.filter(item => item.completed).length;
      const percent = Math.round(completed / Math.max(data.challenges.length, 1) * 100);
      const date = new Date(`${data.date}T12:00:00`);
      const dateText = date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
      document.getElementById("todayDate").textContent = dateText;
      document.getElementById("challengeDate").textContent = dateText;
      document.getElementById("challengeCount").textContent = completed;
      document.getElementById("challengePercent").textContent = `${percent}%`;
      document.getElementById("challengeProgressBar").style.width = `${percent}%`;

      const list = document.getElementById("challengeList");
      const preview = document.getElementById("challengePreview");
      list.replaceChildren();
      preview.replaceChildren();
      data.challenges.forEach(item => {
        const card = document.createElement("article");
        card.className = `challenge-item panel-card${item.completed ? " completed" : ""}`;
        const icon = document.createElement("span");
        icon.className = "challenge-check";
        icon.innerHTML = item.completed ? '<i class="fa-solid fa-check"></i>' : '<i class="fa-solid fa-sparkles"></i>';
        const content = document.createElement("div");
        content.className = "challenge-item-content";
        const title = document.createElement("h3");
        title.textContent = item.title;
        const description = document.createElement("p");
        description.textContent = item.description;
        content.append(title, description);
        const action = document.createElement("button");
        action.className = "challenge-action";
        action.textContent = item.completed ? "Completed" : "Mark complete";
        action.disabled = item.completed;
        action.addEventListener("click", async () => {
          action.disabled = true;
          try {
            await window.SpeakSmart.post("/api/challenges/complete", { challenge_id: item.id });
            await Promise.all([loadChallenges(), loadProgress()]);
            window.SpeakSmart.toast("Challenge completed — nice work!");
          } catch (error) {
            action.disabled = false;
            window.SpeakSmart.toast(error.message, true);
          }
        });
        card.append(icon, content, action);
        list.appendChild(card);
        if (!item.completed && preview.childElementCount < 1) {
          const line = document.createElement("div");
          line.className = "preview-line";
          line.innerHTML = '<i class="fa-regular fa-circle"></i>';
          const text = document.createElement("span");
          text.textContent = item.title;
          line.appendChild(text);
          preview.appendChild(line);
        }
      });
      if (!preview.childElementCount) {
        const done = document.createElement("div");
        done.className = "preview-line";
        done.innerHTML = '<i class="fa-solid fa-circle-check"></i>';
        const text = document.createElement("span");
        text.textContent = "All today's challenges complete — wonderful!";
        done.appendChild(text);
        preview.appendChild(done);
      }
    } catch (error) { window.SpeakSmart.toast(error.message, true); }
  }

  window.SpeakSmart.refreshDashboard = () => Promise.all([loadProgress(), loadChallenges()]);
  window.SpeakSmart.refreshDashboard();
  window.addEventListener("speaksmart:page", event => {
    if (event.detail.page === "progress" || event.detail.page === "dashboard" || event.detail.page === "challenges") {
      window.SpeakSmart.refreshDashboard();
    }
  });
})();
