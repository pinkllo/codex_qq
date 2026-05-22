(function () {
  window.panelStreamChat = async function panelStreamChat({ token, body, onMessage, onDone }) {
    const response = await fetch("/api/chat/stream", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    await readEventStream({ response, onMessage, onDone });
  };

  async function readEventStream({ response, onMessage, onDone }) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        handleSseChunk({ chunk: buffer, onMessage, onDone });
        return;
      }
      buffer = consumeSseBuffer({ buffer: buffer + decoder.decode(value, { stream: true }), onMessage, onDone });
    }
  }

  function consumeSseBuffer({ buffer, onMessage, onDone }) {
    const parts = buffer.split("\n\n");
    const tail = parts.pop() || "";
    parts.forEach((chunk) => handleSseChunk({ chunk, onMessage, onDone }));
    return tail;
  }

  function handleSseChunk({ chunk, onMessage, onDone }) {
    const event = parseSseChunk(chunk);
    if (event.name === "message") {
      onMessage(JSON.parse(event.data).text || "");
      return;
    }
    if (event.name === "done") {
      onDone(JSON.parse(event.data));
      return;
    }
    if (event.name === "error") {
      throw new Error(JSON.parse(event.data).error || "stream failed");
    }
  }

  function parseSseChunk(chunk) {
    const lines = String(chunk || "").split(/\r?\n/u);
    const name = lines.find((line) => line.startsWith("event:"))?.slice(6).trim() || "";
    const data = lines.filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\n");
    return { name, data };
  }
})();
