// Development preview; production continues to use npm start and Render's PORT.
const args = process.argv.slice(2),
  portIndex = args.indexOf("--port");
if (portIndex >= 0) process.env.PORT = args[portIndex + 1];
await import("./index.js");
