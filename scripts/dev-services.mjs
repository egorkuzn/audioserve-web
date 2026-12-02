// Vite владеет только созданными здесь процессами; уже работающие сервисы не останавливаются.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const children = new Set();

function isListening(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    const finish = (listening) => {
      socket.destroy();
      resolve(listening);
    };
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.setTimeout(600, () => finish(false));
  });
}

async function startMissing({ name, port, command, args, cwd = root, env = {} }) {
  if (await isListening(port)) {
    console.log(`[volna] ${name} уже слушает :${port}; существующий процесс не трогаем`);
    return;
  }
  if (command !== process.execPath && !existsSync(command)) {
    console.warn(`[volna] ${name} не запущен: нет ${command}`);
    return;
  }
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.add(child);
  child.stdout.on("data", (chunk) => process.stdout.write(`[${name}] ${chunk}`));
  child.stderr.on("data", (chunk) => process.stderr.write(`[${name}] ${chunk}`));
  child.once("exit", (code) => {
    children.delete(child);
    console.log(`[volna] ${name} завершился с кодом ${code}`);
  });
  console.log(`[volna] запущен ${name} на :${port}`);
}

export async function startDevServices() {
  mkdirSync(path.join(root, "auth", "vk-cookies.d"), { recursive: true });
  await startMissing({
    name: "audioserve",
    port: 3000,
    command: path.join(root, "server", "target", "release", "audioserve"),
    args: [
      "--no-authentication",
      "--client-dir",
      path.join(root, "web", "dist"),
      "--listen",
      "127.0.0.1:3000",
      path.join(root, "library"),
    ],
  });
  await startMissing({
    name: "vk-import",
    port: 3001,
    command: path.join(root, "importer", "target", "debug", "vk-import"),
    env: {
      VOLNA_LIBRARY: path.join(root, "library"),
      VOLNA_SHARED_SECRET: "devsecret",
      VOLNA_DEV_USER: "egor",
      VOLNA_LISTEN: "127.0.0.1:3001",
      VK_RESOLVER_URL: "http://127.0.0.1:3002",
      AUDIOSERVE_URL: "http://127.0.0.1:3000",
      AUDIOSERVE_PID_FILE: path.join(root, "auth", "dev-audioserve.pid"),
    },
  });
  await startMissing({
    name: "vk-resolver",
    port: 3002,
    command: process.execPath,
    args: ["--experimental-strip-types", path.join(root, "vk-resolver", "dev-node.mjs")],
    env: {
      VK_RESOLVER_PORT: "3002",
      VK_COOKIES_DIR: path.join(root, "auth", "vk-cookies.d"),
    },
  });

  let cleaned = false;
  return () => {
    if (cleaned) return;
    cleaned = true;
    for (const child of children) child.kill("SIGTERM");
    children.clear();
  };
}
