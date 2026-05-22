(function () {
  const nodes = {
    commandBtn: document.querySelector("#commandBtn"),
    closeCommandBtn: document.querySelector("#closeCommandBtn"),
    sheetBackdrop: document.querySelector("#sheetBackdrop"),
    commandSheet: document.querySelector("#commandSheet"),
    modelSheet: document.querySelector("#modelSheet"),
    statusSheet: document.querySelector("#statusSheet"),
    closeModelBtn: document.querySelector("#closeModelBtn"),
    closeCommandOptionBtn: document.querySelector("#closeCommandOptionBtn"),
    commandOptionSheet: document.querySelector("#commandOptionSheet"),
    commandOptionTitle: document.querySelector("#commandOptionTitle"),
    commandOptionList: document.querySelector("#commandOptionList"),
    modelList: document.querySelector("#modelList"),
    messages: document.querySelector("#messages"),
    slashCommands: document.querySelector("#slashCommands"),
  };

  const state = {
    commands: [],
    commandIndex: new Map(),
  };

  const clientActions = new Map([
    ["client:model", openModelSheet],
    ["client:new", () => window.panelChat.newChat()],
    ["client:resume", () => window.panelChat.openHistory()],
    ["client:diff", showDiffPanel],
    ["client:review", showDiffPanel],
    ["client:clear", () => window.panelChat.newChat()],
  ]);
  nodes.commandBtn.addEventListener("click", openSheet);
  nodes.closeCommandBtn.addEventListener("click", closeSheets);
  nodes.closeModelBtn.addEventListener("click", closeSheets);
  nodes.closeCommandOptionBtn.addEventListener("click", closeSheets);
  nodes.sheetBackdrop.addEventListener("click", closeSheets);
  window.panelCommands = { handleSlashCommand };
  loadCommands().catch(showCommandError);

  function openSheet() {
    closeSheets();
    document.body.classList.add("sheetOpen");
    nodes.commandSheet.classList.add("open");
    loadCommands().catch(showCommandError);
  }

  function closeSheets() {
    document.body.classList.remove("sheetOpen");
    nodes.commandSheet.classList.remove("open");
    nodes.modelSheet.classList.remove("open");
    nodes.commandOptionSheet.classList.remove("open");
    nodes.statusSheet.classList.remove("open");
  }

  async function loadCommands() {
    const payload = await window.panelApi("/api/commands");
    state.commands = payload.commands || [];
    state.commandIndex = new Map(state.commands.map((command) => [command.name, command]));
    renderCommands();
  }

  function renderCommands() {
    nodes.slashCommands.replaceChildren(...state.commands.map(commandButton));
  }

  function commandButton(command) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = command.status === "ready" ? "" : "detected";
    button.disabled = command.status !== "ready";
    button.title = command.status === "ready" ? command.description : "已检测到，尚未接入 Web 面板";
    button.append(commandName(command), commandDescription(command));
    if (command.status === "ready") {
      button.addEventListener("click", () => runCommand(command.name));
    }
    return button;
  }

  function commandName(command) {
    const node = document.createElement("b");
    node.textContent = command.name;
    return node;
  }

  function commandDescription(command) {
    const node = document.createElement("span");
    node.textContent = command.description || command.status;
    return node;
  }

  function runCommand(command) {
    closeSheets();
    Promise.resolve(runCommandLine(command)).catch(showCommandError);
  }

  function handleSlashCommand(text) {
    const command = commandNameFromLine(text);
    const item = state.commandIndex.get(command);
    if (!item || item.status !== "ready") {
      return false;
    }
    runCommandLine(text).catch(showCommandError);
    return true;
  }

  async function runCommandLine(line) {
    const command = state.commandIndex.get(commandNameFromLine(line));
    const action = clientActions.get(command?.action);
    if (action) {
      await action(command);
      return;
    }
    if (command?.presentation === "options") {
      await openCommandOptionSheet(command);
      return;
    }
    await runServerCommand(line);
  }

  async function runServerCommand(line) {
    const payload = await window.panelApi("/api/commands/run", {
      method: "POST",
      body: JSON.stringify({ command: line }),
    });
    window.panelChat.append((payload.lines || []).join("\n"), "assistant");
  }

  async function openModelSheet() {
    document.body.classList.add("sheetOpen");
    nodes.modelSheet.classList.add("open");
    const config = await window.panelApi("/api/model");
    renderModelOptions(config);
  }

  async function openCommandOptionSheet(command) {
    document.body.classList.add("sheetOpen");
    nodes.commandOptionSheet.classList.add("open");
    nodes.commandOptionTitle.textContent = command.name;
    nodes.commandOptionList.replaceChildren(loadingNode());
    const payload = await commandOptions(command.name);
    renderCommandOptions(payload);
  }

  async function commandOptions(command) {
    const query = new URLSearchParams({ command });
    return window.panelApi(`/api/commands/options?${query}`);
  }

  function renderCommandOptions(payload) {
    nodes.commandOptionTitle.textContent = payload.title || payload.command || "/";
    const children = payload.kind === "groups" ? groupNodes(payload) : toggleNodes(payload);
    nodes.commandOptionList.replaceChildren(...children);
  }

  function toggleNodes(payload) {
    const options = payload.options || [];
    if (!options.length) {
      return [emptyNode("没有可用选项")];
    }
    return options.map((option) => toggleButton({ command: payload.command, option }));
  }

  function groupNodes(payload) {
    const groups = payload.groups || [];
    if (!groups.length) {
      return [emptyNode("没有可用选项")];
    }
    return groups.map((group) => optionGroup({ command: payload.command, group }));
  }

  function toggleButton({ command, option }) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = option.enabled ? "active" : "";
    button.append(optionTitle(option.key), optionMeta([option.stage, option.enabled ? "on" : "off"]));
    button.addEventListener("click", () => updateToggle({ command, option }));
    return button;
  }

  function optionGroup({ command, group }) {
    const section = document.createElement("section");
    const title = document.createElement("h3");
    title.textContent = group.title;
    const buttons = document.createElement("div");
    buttons.className = "optionChoices";
    buttons.replaceChildren(...group.options.map((option) => choiceButton({ command, group, option })));
    section.append(title, buttons);
    return section;
  }

  function choiceButton({ command, group, option }) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = option.active ? "active" : "";
    button.textContent = option.label;
    button.addEventListener("click", () => updateChoice({ command, group, option }));
    return button;
  }

  async function updateToggle({ command, option }) {
    const payload = await updateOptions({ command, key: option.key, value: !option.enabled });
    renderCommandOptions(payload);
  }

  async function updateChoice({ command, group, option }) {
    const payload = await updateOptions({ command, group: group.key, value: option.value });
    renderCommandOptions(payload);
  }

  async function updateOptions(payload) {
    return window.panelApi("/api/commands/options", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  function optionTitle(text) {
    const node = document.createElement("b");
    node.textContent = text;
    return node;
  }

  function optionMeta(parts) {
    const node = document.createElement("span");
    node.textContent = parts.filter(Boolean).join(" · ");
    return node;
  }

  function loadingNode() {
    return emptyNode("加载中");
  }

  function emptyNode(text) {
    const node = document.createElement("p");
    node.className = "sheetEmpty";
    node.textContent = text;
    return node;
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

  function showDiffPanel() {
    window.workspacePanel.showWorkspace();
    return window.workspacePanel.showDiff();
  }

  function showCommandError(error) {
    window.panelChat.append(`/error ${error.message}`, "assistant");
  }

  function commandNameFromLine(line) {
    return String(line || "").trim().split(/\s+/u)[0];
  }
})();
