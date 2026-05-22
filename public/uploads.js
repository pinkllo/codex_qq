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
    pending.push(...payload.attachments);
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
    list.replaceChildren(...pending.map((item) => {
      const node = document.createElement("span");
      node.textContent = item.name;
      return node;
    }));
  }

  function authHeaders() {
    return token ? { "Authorization": `Bearer ${token}` } : {};
  }

  function showError(error) {
    window.panelChat.append(`上传失败: ${error.message}`, "assistant");
  }
})();
