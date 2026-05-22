(function () {
  const token = new URLSearchParams(location.search).get("token") || "";
  const input = document.querySelector("#fileInput");
  const list = document.querySelector("#uploadList");
  const pending = [];

  input.addEventListener("change", () => addFiles(input.files));
  window.panelUploads = { consume };

  function addFiles(files) {
    Array.from(files || []).forEach((file) => pending.push(fileItem(file)));
    input.value = "";
    render();
  }

  async function consume() {
    if (!pending.length) {
      return [];
    }
    const snapshot = [...pending];
    const ids = await uploadPending(snapshot);
    clearConsumed(snapshot);
    return ids;
  }

  async function uploadPending(items) {
    const form = new FormData();
    items.forEach((item) => form.append("files", item.file, item.name));
    const response = await fetch("/api/uploads", { method: "POST", headers: authHeaders(), body: form });
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.error || `HTTP ${response.status}`);
    }
    return payload.attachments.map((item) => item.id);
  }

  function clearConsumed(items) {
    items.forEach((item) => URL.revokeObjectURL(item.url));
    items.forEach(removeItem);
    render();
  }

  function removeItem(item) {
    const index = pending.indexOf(item);
    if (index >= 0) {
      pending.splice(index, 1);
    }
  }

  function render() {
    list.replaceChildren(...pending.map(uploadItemNode));
  }

  function uploadItemNode(item) {
    const node = document.createElement("span");
    node.className = item.kind === "image" ? "uploadItem image" : "uploadItem file";
    if (item.kind === "image") { node.append(imageNode(item)); }
    node.append(textNode(`${item.name} · ${formatBytes(item.size)}`), removeButton(item.id));
    return node;
  }

  function fileItem(file) {
    return {
      file,
      id: crypto.randomUUID(),
      kind: file.type.startsWith("image/") ? "image" : "file",
      name: file.name || "attachment.bin",
      size: file.size,
      url: URL.createObjectURL(file),
    };
  }

  function imageNode(item) {
    const image = document.createElement("img");
    image.alt = "";
    image.src = item.url;
    return image;
  }

  function textNode(value) {
    const node = document.createElement("b");
    node.textContent = value;
    return node;
  }

  function removeButton(id) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "×";
    button.addEventListener("click", () => removePending(id));
    return button;
  }

  function removePending(id) {
    const index = pending.findIndex((item) => item.id === id);
    if (index < 0) { return; }
    URL.revokeObjectURL(pending[index].url);
    pending.splice(index, 1);
    render();
  }

  function formatBytes(bytes) {
    if (bytes < 1024) { return `${bytes} B`; }
    if (bytes < 1024 * 1024) { return `${Math.round(bytes / 1024)} KB`; }
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  function authHeaders() {
    return token ? { "Authorization": `Bearer ${token}` } : {};
  }
})();
