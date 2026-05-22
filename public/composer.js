(function () {
  const input = document.querySelector("#messageInput");

  input.addEventListener("input", resizeComposer);

  function resizeComposer() {
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  }
})();
