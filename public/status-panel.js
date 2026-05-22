(function () {
  const nodes = {
    statusBtn: document.querySelector("#statusBtn"),
    closeBtn: document.querySelector("#closeStatusBtn"),
    sheet: document.querySelector("#statusSheet"),
    panel: document.querySelector("#statusPanel"),
  };

  nodes.statusBtn.addEventListener("click", () => openStatus().catch(showError));
  nodes.closeBtn.addEventListener("click", closeStatus);

  async function openStatus() {
    document.body.classList.add("sheetOpen");
    nodes.sheet.classList.add("open");
    renderStatus(await window.panelApi("/api/status"));
  }

  function closeStatus() {
    document.body.classList.remove("sheetOpen");
    nodes.sheet.classList.remove("open");
  }

  function renderStatus(status) {
    nodes.panel.replaceChildren(
      sectionNode("服务", serviceRows(status)),
      sectionNode("工作区", status.workspaceRoots || []),
      sectionNode("最近日志", status.log || [], "pre"),
    );
  }

  function serviceRows(status) {
    return [
      `状态: ${status.status}`,
      `运行中任务: ${status.activeTasks}`,
      `Codex 工作目录: ${status.codexWorkdir}`,
      `health: ${status.ports?.health}`,
      `panel: ${status.ports?.panel}`,
      `onebot: ${status.ports?.onebot}`,
    ];
  }

  function sectionNode(title, rows, kind = "list") {
    const section = document.createElement("section");
    const heading = document.createElement("h3");
    const body = document.createElement(kind === "pre" ? "pre" : "div");
    heading.textContent = title;
    body.className = kind === "pre" ? "statusLog" : "statusRows";
    body.textContent = rows.length ? rows.join("\n") : "暂无";
    section.append(heading, body);
    return section;
  }

  function showError(error) {
    window.panelChat.append(`状态读取失败: ${error.message}`, "assistant");
  }
})();
