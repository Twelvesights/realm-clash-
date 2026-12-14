const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { WebSocket, WebSocketServer } = require("ws");

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const ROOM_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_CODE_LENGTH = 6;
const MAX_PLAYERS = 8;
const WORLD = { width: 960, height: 540 };
const COLORS = ["#5de4c7", "#ff8e72", "#f7c65d", "#8da9ff", "#e88cff", "#8de06f", "#ff729f", "#74c7ff"];
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function makeRoomCode() {
  return Array.from({ length: ROOM_CODE_LENGTH }, () =>
    ROOM_CODE_CHARS[crypto.randomInt(ROOM_CODE_CHARS.length)],
  ).join("");
}

function cleanName(value) {
  if (typeof value !== "string") return "Guest";
  const name = value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 16);
  return name || "Guest";
}

function maxHealth(power) {
  return 100 + (power - 1) * 8;
}

function makePlayer(name, index) {
  return {
    id: crypto.randomUUID(),
    name: cleanName(name),
    color: COLORS[index % COLORS.length],
    x: 120 + Math.random() * (WORLD.width - 240),
    y: 100 + Math.random() * (WORLD.height - 200),
    hp: 100,
    power: 1,
    kills: 0,
    facingX: 1,
    facingY: 0,
    input: { up: false, down: false, left: false, right: false },
    lastAttackAt: 0,
  };
}

class RoomManager {
  constructor() {
    this.rooms = new Map();
  }

  create(ws, name) {
    let code = makeRoomCode();
    while (this.rooms.has(code)) code = makeRoomCode();

    const room = { code, players: new Map() };
    this.rooms.set(code, room);
    this.addPlayer(room, ws, name);
    return { code, playerId: ws.playerId };
  }

  join(ws, code, name) {
    const normalizedCode = typeof code === "string" ? code.trim().toUpperCase() : "";
    const room = this.rooms.get(normalizedCode);
    if (!room) throw new Error("No arena found with that code.");
    if (room.players.size >= MAX_PLAYERS) throw new Error("That arena is full.");

    this.addPlayer(room, ws, name);
    this.broadcast(room, {
      type: "notice",
      text: `${ws.playerName} joined the arena.`,
    });
    return { code: room.code, playerId: ws.playerId };
  }

  addPlayer(room, ws, name) {
    const player = makePlayer(name, room.players.size);
    ws.roomCode = room.code;
    ws.playerId = player.id;
    ws.playerName = player.name;
    room.players.set(player.id, player);
  }

  handleMessage(ws, message) {
    if (typeof message.type !== "string") {
      throw new Error("Invalid message.");
    }

    if (!ws.roomCode) {
      if (message.type === "create") {
        return { type: "room-joined", ...this.create(ws, message.name) };
      }
      if (message.type === "join") {
        return { type: "room-joined", ...this.join(ws, message.code, message.name) };
      }
      throw new Error("Create an arena or join one with a code.");
    }

    const room = this.rooms.get(ws.roomCode);
    const player = room?.players.get(ws.playerId);
    if (!room || !player) throw new Error("Your arena session has ended.");

    if (message.type === "input") {
      const input = message.input;
      if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw new Error("Invalid movement input.");
      }
      for (const direction of ["up", "down", "left", "right"]) {
        player.input[direction] = input[direction] === true;
      }
      return null;
    }
    if (message.type === "attack") {
      this.attack(room, player);
      return null;
    }
    if (message.type === "leave") {
      this.removePlayer(ws);
      return null;
    }
    throw new Error("Unknown game action.");
  }

  attack(room, attacker) {
    const now = Date.now();
    if (now - attacker.lastAttackAt < 450) return;
    attacker.lastAttackAt = now;

    let target;
    let closestDistance = 84;
    for (const player of room.players.values()) {
      if (player.id === attacker.id) continue;
      const dx = player.x - attacker.x;
      const dy = player.y - attacker.y;
      const distance = Math.hypot(dx, dy);
      const facingDot = distance === 0 ? 1 : (dx * attacker.facingX + dy * attacker.facingY) / distance;
      if (distance < closestDistance && facingDot > 0.25) {
        target = player;
        closestDistance = distance;
      }
    }

    if (!target) return;
    target.hp -= 18 + (attacker.power - 1) * 4;
    if (target.hp > 0) return;

    attacker.kills += 1;
    attacker.power = Math.min(10, attacker.power + 1);
    target.power = Math.max(1, target.power - 1);
    target.hp = maxHealth(target.power);
    target.x = 120 + Math.random() * (WORLD.width - 240);
    target.y = 100 + Math.random() * (WORLD.height - 200);
    this.broadcast(room, {
      type: "notice",
      text: `${attacker.name} eliminated ${target.name}!`,
    });
  }

  tick() {
    for (const room of this.rooms.values()) {
      for (const player of room.players.values()) {
        const dx = Number(player.input.right) - Number(player.input.left);
        const dy = Number(player.input.down) - Number(player.input.up);
        const length = Math.hypot(dx, dy);
        if (length === 0) continue;

        player.facingX = dx / length;
        player.facingY = dy / length;
        const speed = 220 * (1 + (player.power - 1) * 0.025);
        player.x = Math.max(24, Math.min(WORLD.width - 24, player.x + (dx / length) * speed / 20));
        player.y = Math.max(24, Math.min(WORLD.height - 24, player.y + (dy / length) * speed / 20));
      }

      this.broadcast(room, {
        type: "state",
        code: room.code,
        players: Array.from(room.players.values(), (player) => ({
          id: player.id,
          name: player.name,
          color: player.color,
          x: player.x,
          y: player.y,
          hp: player.hp,
          maxHp: maxHealth(player.power),
          power: player.power,
          kills: player.kills,
          facingX: player.facingX,
          facingY: player.facingY,
        })),
      });
    }
  }

  removePlayer(ws) {
    const room = this.rooms.get(ws.roomCode);
    if (!room) return;
    const player = room.players.get(ws.playerId);
    if (player) {
      room.players.delete(ws.playerId);
      this.broadcast(room, { type: "notice", text: `${player.name} left the arena.` });
    }
    if (room.players.size === 0) this.rooms.delete(room.code);
    ws.roomCode = undefined;
    ws.playerId = undefined;
  }

  broadcast(room, message) {
    const serialized = JSON.stringify(message);
    for (const ws of room.players.keys()) {
      if (ws.readyState === WebSocket.OPEN) ws.send(serialized);
    }
  }
}

function createServer() {
  const rooms = new RoomManager();
  const server = http.createServer(async (req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    } catch {
      res.writeHead(400).end("Bad request");
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end("Method not allowed");
      return;
    }

    const relativePath = pathname === "/" ? "index.html" : pathname.slice(1);
    const filePath = path.resolve(PUBLIC_DIR, relativePath);
    if (filePath !== PUBLIC_DIR && !filePath.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
      res.writeHead(403).end("Forbidden");
      return;
    }

    try {
      const body = await fs.readFile(filePath);
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[path.extname(filePath)] || "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      });
      res.end(req.method === "HEAD" ? undefined : body);
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "EISDIR") {
        res.writeHead(404).end("Not found");
        return;
      }
      console.error("Unable to serve static file:", error);
      res.writeHead(500).end("Internal server error");
    }
  });

  const webSockets = new WebSocketServer({ server, maxPayload: 4096 });
  webSockets.on("connection", (ws) => {
    ws.on("message", (raw) => {
      try {
        const message = JSON.parse(raw.toString());
        const response = rooms.handleMessage(ws, message);
        if (response) ws.send(JSON.stringify(response));
      } catch (error) {
        ws.send(JSON.stringify({ type: "error", message: error.message }));
      }
    });
    ws.on("close", () => rooms.removePlayer(ws));
  });

  const timer = setInterval(() => rooms.tick(), 50);
  server.on("close", () => clearInterval(timer));
  return { server, rooms };
}

if (require.main === module) {
  const { server } = createServer();
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Realm Clash is running on port ${PORT}`);
  });
}

module.exports = { createServer, makeRoomCode, RoomManager };
