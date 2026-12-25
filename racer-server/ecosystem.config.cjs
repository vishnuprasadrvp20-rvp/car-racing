/** pm2 / Colyseus Cloud. One process: rooms live in memory, so more would split the lobby. */
module.exports = {
  apps: [{ name: "vp-car-racer", script: "src/index.ts", interpreter: "node", interpreter_args: "--import tsx", instances: 1, time: true }],
};
