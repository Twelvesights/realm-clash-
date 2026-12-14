# Realm Clash

Realm Clash is a browser-based multiplayer arena game. Create a room and share
its six-character join code, or enter a friend's code to join their arena.
Players move with **WASD** or the arrow keys and attack with **Space**. Each
elimination increases the winner's power level; getting eliminated costs one
level, down to level 1.

## Run locally

Requires Node.js 18 or newer.

```sh
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000) in one or more browser
windows. Rooms exist only while at least one player is connected.

## Deploy online

This project includes a Render Blueprint in [`render.yaml`](./render.yaml).
Push the project to GitHub, then create a Blueprint in Render and select this
repository. Render will build and start the web service using the included
configuration. Once deployment finishes, open the generated `onrender.com`
URL, create an arena, and share that URL and its six-character code with your
friends. The app uses WebSockets for live multiplayer, so deploy it as a web
service rather than a static site.

The server keeps room state in memory. Rooms are temporary and do not survive a
server restart or redeploy.

Run the automated tests with `npm test`.
