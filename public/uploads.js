(function () {
  const token = new URLSearchParams(location.search).get("token") || "";
  const input = document.querySelector("#fileInput");
  const list = document.querySelector("#uploadList");
  const pending = [];

  input.addEventListener("change", () => uploadFiles(input.files).catch(showError));
  window.panelUploads = { consume };

  async function uploadFiles(files) {
    if (!files.length) {
      return;
    }
    const form = new FormData();
    Array.from(files).forEach((file) => form.append("files", file, file.name));
    const response = await fetch("/api/uploads", { method: "POST", headers: authHeaders(), body: form });
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.error || `HTTP ${response.status}`);
    }
    pending.push(...decorateAttachments(payload.attachments, files));
    render();
    input.value = "";
  }

  function consume() {
    const ids = pending.map((item) => item.id);
    pending.length = 0;
    render();
    return ids;
  }

  function render() {
    list.replaceChildren(...pending.map(uploadItemNode));
  }

  function uploadItemNode(item) {
    const node = document.createElement("span");
    node.className = item.kind === "image" ? "uploadItem image" : "uploadItem file";
    if (item.kind === "image") {
      node.append(imageNode(item));
    }
    node.append(textNode(`${item.name} · ${formatBytes(item.size)}`), removeButton(item.id));
    return node;
  }

  function imageNode(item) {
    const image = document.createElement("img");
    image.alt = "";
    image.src = withToken(item.url);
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
    if (index >= 0) {
      pending.splice(index, 1);
      render();
    }
  }

  function decorateAttachments(attachments, files) {
    return attachments.map((item, index) => ({ ...item, size: files[index]?.size || 0 }));
  }

  function formatBytes(bytes) {
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
      return `${Math.round(bytes / 1024)} KB`;
    }
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  function authHeaders() {
    return token ? { "Authorization": `Bearer ${token}` } : {};
  }

  function withToken(url) {
    return token ? `${url}?token=${encodeURIComponent(token)}` : url;
  }

  function showError(error) {
    window.panelChat.append(`上传失败: ${error.message}`, "assistant");
  }
})();
