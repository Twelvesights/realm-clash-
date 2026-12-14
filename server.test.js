const assert = require("node:assert/strict");
const test = require("node:test");
const { WebSocket } = require("ws");
const { createServer, makeRoomCode, RoomManager } = require("./server");

function fakeSocket() {
  return {
    readyState: 1,
    messages: [],
    send(message) {
      this.messages.push(JSON.parse(message));
    },
  };
}

test("room codes use six unambiguous characters", () => {
  assert.match(makeRoomCode(), /^[A-HJ-NP-Z2-9]{6}$/);
});

test("players can create and join a room with a normalized code", () => {
  const rooms = new RoomManager();
  const host = fakeSocket();
  const guest = fakeSocket();

  const created = rooms.handleMessage(host, { type: "create", name: "  Hero  " });
  const joined = rooms.handleMessage(guest, {
    type: "join",
    code: created.code.toLowerCase(),
    name: "Guest",
  });

  assert.equal(joined.code, created.code);
  assert.notEqual(joined.playerId, created.playerId);
  assert.equal(rooms.rooms.get(created.code).players.size, 2);
  assert.equal(host.playerName, "Hero");
});

test("attacks eliminate a nearby fighter in front and grant a power level", () => {
  const rooms = new RoomManager();
  const attackerSocket = fakeSocket();
  const targetSocket = fakeSocket();
  const created = rooms.handleMessage(attackerSocket, { type: "create", name: "Attacker" });
  rooms.handleMessage(targetSocket, { type: "join", code: created.code, name: "Target" });
  const room = rooms.rooms.get(created.code);
  const attacker = room.players.get(attackerSocket.playerId);
  const target = room.players.get(targetSocket.playerId);

  attacker.x = 100;
  attacker.y = 100;
  attacker.facingX = 1;
  attacker.facingY = 0;
  target.x = 150;
  target.y = 100;
  target.hp = 10;

  rooms.attack(room, attacker);

  assert.equal(attacker.kills, 1);
  assert.equal(attacker.power, 2);
  assert.equal(target.hp, 100);
  assert.equal(target.power, 1);
});

test("a missing arena code is rejected", () => {
  const rooms = new RoomManager();
  assert.throws(
    () => rooms.handleMessage(fakeSocket(), { type: "join", code: "MISSING", name: "Guest" }),
    /No arena found/,
  );
});

test("the app serves its home screen and accepts players over WebSocket", async (t) => {
  const { server } = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const clients = [];
  t.after(async () => {
    for (const client of clients) client.terminate();
    await new Promise((resolve) => server.close(resolve));
  });

  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const page = await fetch(baseUrl);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /MULTIPLAYER ARENA/);

  async function connect() {
    const client = new WebSocket(`ws://127.0.0.1:${address.port}`);
    clients.push(client);
    await new Promise((resolve, reject) => {
      client.once("open", resolve);
      client.once("error", reject);
    });
    return client;
  }

  const host = await connect();
  const createdResponse = new Promise((resolve) => {
    host.once("message", (data) => resolve(JSON.parse(data.toString())));
  });
  host.send(JSON.stringify({ type: "create", name: "Host" }));
  const created = await createdResponse;
  assert.equal(created.type, "room-joined");

  const guest = await connect();
  const joinedResponse = new Promise((resolve) => {
    guest.once("message", (data) => resolve(JSON.parse(data.toString())));
  });
  guest.send(JSON.stringify({ type: "join", code: created.code, name: "Guest" }));
  const joined = await joinedResponse;
  assert.equal(joined.code, created.code);
  assert.notEqual(joined.playerId, created.playerId);
});
