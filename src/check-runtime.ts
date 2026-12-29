import { versions } from 'node:process';

/** 檢查 Node.js 主版本，讓開發環境與容器使用相同的執行環境。 */
export function checkRuntime(version: string): void {
  if (!/^24\.\d+\.\d+$/.test(version)) {
    throw new Error(`RecipeHub requires Node.js 24.x. Found ${version}.`);
  }
}

if (import.meta.main) {
  checkRuntime(versions.node);
}
