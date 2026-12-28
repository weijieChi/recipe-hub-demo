import { versions } from 'node:process';

export function checkRuntime(version: string): void {
  if (!/^24\.\d+\.\d+$/.test(version)) {
    throw new Error(`RecipeHub requires Node.js 24.x. Found ${version}.`);
  }
}

if (import.meta.main) {
  checkRuntime(versions.node);
}
