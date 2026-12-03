import typescript from '@rollup/plugin-typescript';
import replace from '@rollup/plugin-replace';
import { nodeResolve } from '@rollup/plugin-node-resolve';
import terser from '@rollup/plugin-terser';
import { execSync } from "node:child_process";

export const production = !process.env.ROLLUP_WATCH;
// git-commit-id package fails when .git is a file (git submodule/worktree)
const COMMIT_HASH = (() => {
  try {
    return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "dev";
  }
})();
// Версия статического кэша SW: коммит + время сборки. Service Worker отдаёт index.html и
// bundle.js из кэша cache-first, а браузер ставит новый SW, только если его файл изменился.
// Одного коммита мало: сборка с незакоммиченными правками давала тот же SW, и клиенты
// навсегда оставались на старом бандле.
export const COMMIT_HASH_SHORT = `${COMMIT_HASH.substring(0, 8)}-${Date.now().toString(36)}`;
export const replaceConfig =
{
  preventAssignment: true,
  include: "src/service-worker.ts",
  "IS_DEVELOPMENT": () => production ? 'false' : 'true',
  "COMMIT_HASH_SHORT": `"${COMMIT_HASH_SHORT}"`,

};

export default {
  input: 'src/service-worker.ts',
  output: {
    sourcemap: !production,
    dir: 'public',
    format: 'es',
    generatedCode: "es2015",

  },
  plugins: [
    replace(replaceConfig),
    typescript({
      sourceMap: !production,
      inlineSources: !production,
      tsconfig: 'tsconfig-sw.json'
    }),
    nodeResolve(),
    production ? terser() : null,]
};