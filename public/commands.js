(function () {
  const nodes = {
    commandBtn: document.querySelector("#commandBtn"),
    closeCommandBtn: document.querySelector("#closeCommandBtn"),
    sheetBackdrop: document.querySelector("#sheetBackdrop"),
    commandSheet: document.querySelector("#commandSheet"),
    modelSheet: document.querySelector("#modelSheet"),
    statusSheet: document.querySelector("#statusSheet"),
    closeModelBtn: document.querySelector("#closeModelBtn"),
    modelList: document.querySelector("#modelList"),
    messageInput: document.querySelector("#messageInput"),
    messages: document.querySelector("#messages"),
  };

  const localActions = {
    "/model": openModelSheet,
    "/new": () => window.panelChat.newChat(),
    "/resume": () => window.panelChat.openHistory(),
    "/diff": showDiffPanel,
    "/review": showDiffPanel,
    "/clear": () => nodes.messages.replaceChildren(),
    "/status": showPanelStatus,
  };

  nodes.commandBtn.addEventListener("click", openSheet);
  nodes.closeCommandBtn.addEventListener("click", closeSheets);
  nodes.closeModelBtn.addEventListener("click", closeSheets);
  nodes.sheetBackdrop.addEventListener("click", closeSheets);
  document.querySelectorAll("[data-command]").forEach((button) => {
    button.addEventListener("click", () => runCommand(button.dataset.command));
  });
  window.panelCommands = { handleSlashCommand };

  function openSheet() {
    closeSheets();
    document.body.classList.add("sheetOpen");
    nodes.commandSheet.classList.add("open");
  }

  function closeSheets() {
    document.body.classList.remove("sheetOpen");
    nodes.commandSheet.classList.remove("open");
    nodes.modelSheet.classList.remove("open");
    nodes.statusSheet.classList.remove("open");
  }

  function runCommand(command) {
    closeSheets();
    const action = localActions[command];
    if (action) {
      Promise.resolve(action()).catch(showCommandError);
      return;
    }
    insertRawCommand(command);
  }

  function handleSlashCommand(text) {
    const command = String(text || "").trim();
    if (!Object.hasOwn(localActions, command)) {
      return false;
    }
    runCommand(command);
    return true;
  }

  async function openModelSheet() {
    document.body.classList.add("sheetOpen");
    nodes.modelSheet.classList.add("open");
    const config = await window.panelApi("/api/model");
    renderModelOptions(config);
  }

  function renderModelOptions(config) {
    const buttons = config.modelOptions.map((model) => modelButton({ model, current: config.model }));
    nodes.modelList.replaceChildren(...buttons);
  }

  function modelButton({ model, current }) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = model === current ? "active" : "";
    button.textContent = model;
    button.addEventListener("click", () => selectModel(model));
    return button;
  }

  async function selectModel(model) {
    await window.panelApi("/api/model", {
      method: "POST",
      body: JSON.stringify({ model }),
    });
    closeSheets();
    window.panelChat.append(`/model ${model}`, "assistant");
  }

  async function showPanelStatus() {
    const status = await window.panelApi("/api/status");
    const lines = statusLines(status);
    window.panelChat.append(lines.join("\n"), "assistant");
  }

  function showDiffPanel() {
    window.workspacePanel.showWorkspace();
    return window.workspacePanel.showDiff();
  }

  function statusLines(status) {
    return [
      "/status",
      `status: ${status.status}`,
    ];
  }

  function insertRawCommand(command) {
    nodes.messageInput.value = command;
    nodes.messageInput.focus();
    nodes.messageInput.setSelectionRange(command.length, command.length);
  }

  function showCommandError(error) {
    window.panelChat.append(`/error ${error.message}`, "assistant");
  }
})();
