const homeScreen = document.querySelector("#home-screen");
const gameScreen = document.querySelector("#game-screen");
const nameInput = document.querySelector("#player-name");
const codeInput = document.querySelector("#room-code-input");
const homeError = document.querySelector("#home-error");
const createButton = document.querySelector("#create-button");
const joinButton = document.querySelector("#join-button");
const roomCodeDisplay = document.querySelector("#room-code-display");
const copyCodeButton = document.querySelector("#copy-code-button");
const leaveButton = document.querySelector("#leave-button");
const connection = document.querySelector(".connection");
const connectionLabel = document.querySelector("#connection-label");
const canvas = document.querySelector("#arena");
const context = canvas.getContext("2d");
const scoreboard = document.querySelector("#scoreboard");
const playerCount = document.querySelector("#player-count");
const scoreCount = document.querySelector("#score-count");
const canvasHint = document.querySelector("#canvas-hint");
const matchNotice = document.querySelector("#match-notice");

const input = { up: false, down: false, left: false, right: false };
let socket;
let roomCode = "";
let localPlayerId = "";
let players = [];
let noticeTimer;
let reconnecting = false;

function setBusy(isBusy) {
  createButton.disabled = isBusy;
  joinButton.disabled = isBusy;
  homeError.textContent = isBusy ? "Connecting to the arena..." : "";
}

function connect(action) {
  if (socket && socket.readyState === WebSocket.OPEN) socket.close();
  homeError.textContent = "";
  setBusy(true);
  reconnecting = false;
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  socket = new WebSocket(`${protocol}//${location.host}`);

  socket.addEventListener("open", () => {
    socket.send(JSON.stringify({
      type: action,
      name: nameInput.value.trim(),
      ...(action === "join" ? { code: codeInput.value.trim().toUpperCase() } : {}),
    }));
  });
  socket.addEventListener("message", (event) => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      showHomeError("The server sent an invalid response.");
      return;
    }

    if (message.type === "error") {
      if (!roomCode) showHomeError(message.message);
      else showNotice(message.message);
      return;
    }
    if (message.type === "room-joined") {
      roomCode = message.code;
      localPlayerId = message.playerId;
      roomCodeDisplay.textContent = roomCode;
      homeScreen.hidden = true;
      gameScreen.hidden = false;
      setBusy(false);
      updateConnection(true);
      canvasHint.classList.remove("is-hidden");
      return;
    }
    if (message.type === "state") {
      players = message.players;
      updateGameUi();
      return;
    }
    if (message.type === "notice") showNotice(message.text);
  });
  socket.addEventListener("error", () => {
    if (!roomCode) showHomeError("Couldn't connect. Check that the game server is running.");
  });
  socket.addEventListener("close", () => {
    setBusy(false);
    if (roomCode && !reconnecting) {
      reconnecting = true;
      updateConnection(false);
      showNotice("Connection lost. Return home and rejoin the arena.");
    }
  });
}

function showHomeError(message) {
  setBusy(false);
  homeError.textContent = message;
}

function updateConnection(isConnected) {
  connection.classList.toggle("is-disconnected", !isConnected);
  connectionLabel.textContent = isConnected ? "Connected" : "Disconnected";
}

function showNotice(message) {
  matchNotice.textContent = message;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { matchNotice.textContent = ""; }, 3000);
}

function send(message) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function updateGameUi() {
  canvasHint.classList.toggle("is-hidden", players.length > 1);
  playerCount.textContent = `${players.length} ${players.length === 1 ? "fighter" : "fighters"}`;
  scoreCount.textContent = String(players.length).padStart(2, "0");

  const sortedPlayers = [...players].sort((a, b) => b.kills - a.kills || b.power - a.power);
  scoreboard.replaceChildren(...sortedPlayers.map((player) => {
    const entry = document.createElement("div");
    entry.className = "score-entry";
    const marker = document.createElement("i");
    marker.style.backgroundColor = player.color;
    const name = document.createElement("span");
    name.className = "score-name";
    name.textContent = player.name;
    if (player.id === localPlayerId) {
      const you = document.createElement("small");
      you.textContent = "YOU";
      name.append(you);
    }
    const kills = document.createElement("span");
    kills.className = "score-kills";
    kills.textContent = `P${String(player.power).padStart(2, "0")} · ${player.kills} KO`;
    entry.append(marker, name, kills);
    return entry;
  }));
}

function drawArena() {
  const width = canvas.width;
  const height = canvas.height;
  context.clearRect(0, 0, width, height);
  context.fillStyle = "#141a29";
  context.fillRect(0, 0, width, height);

  context.strokeStyle = "rgba(151, 170, 197, .075)";
  context.lineWidth = 1;
  for (let x = 0; x <= width; x += 40) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, height);
    context.stroke();
  }
  for (let y = 0; y <= height; y += 40) {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(width, y);
    context.stroke();
  }

  context.strokeStyle = "rgba(93, 228, 199, .25)";
  context.lineWidth = 2;
  context.strokeRect(12, 12, width - 24, height - 24);

  for (const player of players) {
    const isLocal = player.id === localPlayerId;
    const radius = 17 + Math.min(player.power - 1, 5);
    context.save();
    context.shadowColor = player.color;
    context.shadowBlur = isLocal ? 20 : 10;
    context.fillStyle = player.color;
    context.beginPath();
    context.arc(player.x, player.y, radius, 0, Math.PI * 2);
    context.fill();
    context.restore();

    context.fillStyle = "#111522";
    context.beginPath();
    context.arc(player.x + player.facingX * radius * .55, player.y + player.facingY * radius * .55, 3.5, 0, Math.PI * 2);
    context.fill();

    const barWidth = 54;
    const barY = player.y - radius - 19;
    context.fillStyle = "rgba(7, 10, 18, .8)";
    context.fillRect(player.x - barWidth / 2, barY, barWidth, 5);
    context.fillStyle = player.hp / player.maxHp > .35 ? "#5de4c7" : "#ff7777";
    context.fillRect(player.x - barWidth / 2, barY, barWidth * Math.max(0, player.hp / player.maxHp), 5);
    context.textAlign = "center";
    context.font = "11px Manrope, sans-serif";
    context.fillStyle = "#f3f5fb";
    context.fillText(`${player.name}${isLocal ? " (YOU)" : ""}`, player.x, barY - 5);
    context.font = "10px DM Mono, monospace";
    context.fillStyle = "#b8c2d4";
    context.fillText(`POWER ${player.power}`, player.x, player.y + radius + 16);
  }

  requestAnimationFrame(drawArena);
}

function publishInput() {
  send({ type: "input", input });
}

function setDirection(direction, isDown) {
  input[direction] = isDown;
  publishInput();
}

function clearInputs() {
  for (const direction of Object.keys(input)) input[direction] = false;
  publishInput();
}

function handleKey(event, isDown) {
  const key = event.key.toLowerCase();
  const directions = {
    w: "up", arrowup: "up",
    s: "down", arrowdown: "down",
    a: "left", arrowleft: "left",
    d: "right", arrowright: "right",
  };
  if (directions[key]) {
    event.preventDefault();
    setDirection(directions[key], isDown);
  } else if (key === " " && isDown && !event.repeat) {
    event.preventDefault();
    send({ type: "attack" });
  }
}

createButton.addEventListener("click", () => connect("create"));
joinButton.addEventListener("click", () => {
  if (!codeInput.value.trim()) {
    showHomeError("Enter an arena code to join.");
    return;
  }
  connect("join");
});
codeInput.addEventListener("input", () => {
  codeInput.value = codeInput.value.replace(/[^a-z0-9]/gi, "").slice(0, 6).toUpperCase();
});
codeInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") joinButton.click();
});
nameInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") createButton.click();
});

copyCodeButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(roomCode);
    copyCodeButton.textContent = "Copied";
    setTimeout(() => { copyCodeButton.textContent = "Copy"; }, 1200);
  } catch {
    showNotice(`Share arena code ${roomCode} with your friends.`);
  }
});

leaveButton.addEventListener("click", () => {
  send({ type: "leave" });
  socket?.close();
  roomCode = "";
  localPlayerId = "";
  players = [];
  gameScreen.hidden = true;
  homeScreen.hidden = false;
  homeError.textContent = "";
  updateConnection(true);
});

window.addEventListener("keydown", (event) => handleKey(event, true));
window.addEventListener("keyup", (event) => handleKey(event, false));
window.addEventListener("blur", clearInputs);

document.querySelectorAll("[data-direction]").forEach((button) => {
  const direction = button.dataset.direction;
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    setDirection(direction, true);
  });
  for (const eventName of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(eventName, () => setDirection(direction, false));
  }
});

document.querySelector("#touch-attack").addEventListener("pointerdown", (event) => {
  event.preventDefault();
  send({ type: "attack" });
});

setInterval(publishInput, 100);
requestAnimationFrame(drawArena);
