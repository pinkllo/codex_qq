(function () {
  window.renderMarkdown = function renderMarkdown(text) {
    const root = document.createElement("div");
    root.className = "markdown";
    renderBlocks({ root, lines: String(text || "").split(/\r?\n/) });
    return root;
  };

  function renderBlocks({ root, lines }) {
    let index = 0;
    while (index < lines.length) {
      const line = lines[index];
      if (!line.trim()) {
        index += 1;
        continue;
      }
      if (line.startsWith("```")) {
        index = appendCodeBlock({ root, lines, index });
        continue;
      }
      if (/^#{1,3}\s/u.test(line)) {
        root.append(headingNode(line));
        index += 1;
        continue;
      }
      if (/^\s*[-*]\s+/u.test(line)) {
        index = appendList({ root, lines, index });
        continue;
      }
      index = appendParagraph({ root, lines, index });
    }
  }

  function appendCodeBlock({ root, lines, index }) {
    const code = [];
    let cursor = index + 1;
    while (cursor < lines.length && !lines[cursor].startsWith("```")) {
      code.push(lines[cursor]);
      cursor += 1;
    }
    const pre = document.createElement("pre");
    const codeNode = document.createElement("code");
    codeNode.textContent = code.join("\n");
    pre.append(codeNode);
    root.append(pre);
    return cursor < lines.length ? cursor + 1 : cursor;
  }

  function appendList({ root, lines, index }) {
    const list = document.createElement("ul");
    let cursor = index;
    while (cursor < lines.length && /^\s*[-*]\s+/u.test(lines[cursor])) {
      const item = document.createElement("li");
      appendInline(item, lines[cursor].replace(/^\s*[-*]\s+/u, ""));
      list.append(item);
      cursor += 1;
    }
    root.append(list);
    return cursor;
  }

  function appendParagraph({ root, lines, index }) {
    const parts = [];
    let cursor = index;
    while (cursor < lines.length && shouldJoinParagraph(lines[cursor])) {
      parts.push(lines[cursor]);
      cursor += 1;
    }
    const paragraph = document.createElement("p");
    appendInline(paragraph, parts.join("\n"));
    root.append(paragraph);
    return cursor;
  }

  function shouldJoinParagraph(line) {
    return line.trim() && !line.startsWith("```") && !/^#{1,3}\s/u.test(line) && !/^\s*[-*]\s+/u.test(line);
  }

  function headingNode(line) {
    const level = Math.min(line.match(/^#+/u)[0].length, 3);
    const heading = document.createElement(`h${level}`);
    appendInline(heading, line.replace(/^#{1,3}\s/u, ""));
    return heading;
  }

  function appendInline(parent, text) {
    const parts = String(text || "").split(/(`[^`]+`)/gu);
    for (const part of parts) {
      parent.append(part.startsWith("`") && part.endsWith("`") ? codeNode(part) : document.createTextNode(part));
    }
  }

  function codeNode(text) {
    const node = document.createElement("code");
    node.textContent = text.slice(1, -1);
    return node;
  }
})();
