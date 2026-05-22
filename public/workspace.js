(function () {
  const state = {
    roots: [],
    currentPath: "",
    selectedPath: "",
  };

  const nodes = {
    chatViewBtn: document.querySelector("#chatViewBtn"),
    workspaceViewBtn: document.querySelector("#workspaceViewBtn"),
    treeTabBtn: document.querySelector("#treeTabBtn"),
    codeTabBtn: document.querySelector("#codeTabBtn"),
    diffTabBtn: document.querySelector("#diffTabBtn"),
    rootBtn: document.querySelector("#rootBtn"),
    workspaceList: document.querySelector("#workspaceList"),
    fileTitle: document.querySelector("#fileTitle"),
    fileMeta: document.querySelector("#fileMeta"),
    fileContent: document.querySelector("#fileContent"),
    diffList: document.querySelector("#diffList"),
    reviewBtn: document.querySelector("#reviewBtn"),
  };

  nodes.chatViewBtn.addEventListener("click", showChat);
  nodes.workspaceViewBtn.addEventListener("click", showWorkspace);
  nodes.treeTabBtn.addEventListener("click", () => setWorkspaceView("tree"));
  nodes.codeTabBtn.addEventListener("click", () => setWorkspaceView("code"));
  nodes.diffTabBtn.addEventListener("click", loadDiff);
  nodes.rootBtn.addEventListener("click", loadRoots);
  nodes.reviewBtn.addEventListener("click", loadDiff);

  window.workspacePanel = {
    showWorkspace,
    showCode: () => showWorkspaceTab("code"),
    showDiff: () => loadDiff().catch(showWorkspaceError),
  };

  setWorkspaceView("tree");
  loadRoots().catch(showWorkspaceError);

  async function loadRoots() {
    const payload = await window.panelApi("/api/workspace/roots");
    state.roots = payload.roots || [];
    renderRoots();
  }

  function renderRoots() {
    nodes.workspaceList.replaceChildren(...state.roots.map((root) => {
      const item = workspaceItem({ name: root, meta: "root", type: "dir" });
      item.addEventListener("click", () => loadTree(root));
      return item;
    }));
  }

  async function loadTree(path) {
    state.currentPath = path;
    const payload = await window.panelApi(`/api/workspace/tree?path=${encodeURIComponent(path)}`);
    const upItem = isRootPath(path) ? [] : [parentItem(path)];
    const items = (payload.items || []).map(treeItem);
    nodes.workspaceList.replaceChildren(...upItem, ...items);
  }

  function treeItem(item) {
    const node = workspaceItem({ name: item.name, meta: item.type, type: item.type });
    node.addEventListener("click", () => {
      const action = item.type === "dir" ? loadTree : loadFile;
      action(item.path).catch(showWorkspaceError);
    });
    return node;
  }

  function parentItem(path) {
    const parent = workspaceItem({ name: "..", meta: path, type: "dir" });
    parent.addEventListener("click", () => loadTree(parentPath(path)).catch(showWorkspaceError));
    return parent;
  }

  async function loadFile(path) {
    const payload = await window.panelApi(`/api/workspace/file?path=${encodeURIComponent(path)}`);
    state.selectedPath = payload.path;
    renderCodeFile({ path: payload.path, content: payload.content });
    setWorkspaceView("code");
  }

  function renderCodeFile({ path, content }) {
    const lines = String(content || "").split(/\r?\n/u);
    nodes.fileTitle.textContent = shortName(path);
    nodes.fileMeta.textContent = `${path} · ${languageName(path)} · ${lines.length} 行`;
    nodes.fileContent.replaceChildren(...lines.map((line, index) => codeLineNode({ line, index })));
  }

  function codeLineNode({ line, index }) {
    const row = document.createElement("div");
    row.className = "codeLine";
    const number = document.createElement("span");
    number.className = "lineNo";
    number.textContent = String(index + 1);
    const code = document.createElement("code");
    code.className = "lineCode";
    code.textContent = line || " ";
    row.append(number, code);
    return row;
  }

  async function loadDiff() {
    setBusy(true);
    try {
      const payload = await window.panelApi("/api/workspace/diff");
      renderDiff(payload.files || []);
      setWorkspaceView("diff");
    } catch (error) {
      nodes.diffList.textContent = `错误: ${error.message}`;
    } finally {
      setBusy(false);
    }
  }

  function renderDiff(files) {
    if (!files.length) {
      nodes.diffList.textContent = "当前没有检测到修改。";
      return;
    }
    nodes.diffList.replaceChildren(...files.map(diffFileNode));
  }

  function diffFileNode(file) {
    const wrapper = document.createElement("section");
    wrapper.className = "diffFile";
    const title = document.createElement("div");
    title.className = "diffTitle";
    title.textContent = file.path;
    wrapper.append(title, ...file.lines.map(diffLineNode));
    return wrapper;
  }

  function diffLineNode(line) {
    const node = document.createElement("pre");
    node.className = `diffLine ${line.type}`;
    node.textContent = `${linePrefix(line.type)}${line.text}`;
    return node;
  }

  function workspaceItem({ name, meta, type }) {
    const item = document.createElement("div");
    item.className = `item workspaceItem ${type}`;
    const title = document.createElement("div");
    title.className = "itemTitle";
    title.textContent = name;
    const detail = document.createElement("div");
    detail.className = "itemMeta";
    detail.textContent = meta || "";
    item.append(title, detail);
    return item;
  }

  function showWorkspace() {
    document.body.classList.add("workspaceMode");
  }

  function showWorkspaceTab(name) {
    showWorkspace();
    setWorkspaceView(name);
  }

  function showChat() {
    document.body.classList.remove("workspaceMode");
  }

  function setBusy(value) {
    nodes.reviewBtn.disabled = value;
  }

  function setWorkspaceView(name) {
    document.body.classList.toggle("workspaceTreeMode", name === "tree");
    document.body.classList.toggle("workspaceCodeMode", name === "code");
    document.body.classList.toggle("workspaceDiffMode", name === "diff");
    setActiveTab(name);
  }

  function setActiveTab(name) {
    nodes.treeTabBtn.classList.toggle("active", name === "tree");
    nodes.codeTabBtn.classList.toggle("active", name === "code");
    nodes.diffTabBtn.classList.toggle("active", name === "diff");
  }

  function showWorkspaceError(error) {
    nodes.fileContent.textContent = `错误: ${error.message}`;
  }

  function parentPath(value) {
    const trimmed = String(value || "").replace(/\/+$/u, "");
    const index = trimmed.lastIndexOf("/");
    return index <= 0 ? "/" : trimmed.slice(0, index);
  }

  function isRootPath(path) {
    return state.roots.includes(path);
  }

  function shortName(value) {
    const parts = String(value || "").split("/");
    return parts[parts.length - 1] || value;
  }

  function languageName(value) {
    const ext = shortName(value).split(".").pop();
    const names = { js: "JavaScript", css: "CSS", html: "HTML", py: "Python", json: "JSON", md: "Markdown" };
    return names[ext] || ext || "text";
  }

  function linePrefix(type) {
    if (type === "add") {
      return "+ ";
    }
    if (type === "remove") {
      return "- ";
    }
    return "  ";
  }
})();
