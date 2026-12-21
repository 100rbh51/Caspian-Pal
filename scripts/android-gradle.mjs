// Runs Gradle tasks in android/ on any OS (gradlew.bat on Windows, ./gradlew elsewhere).
// Usage: node scripts/android-gradle.mjs assembleDebug
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const androidDir = fileURLToPath(new URL('../android/', import.meta.url));
const tasks = process.argv.slice(2);
if (!tasks.length) {
  console.error('Usage: node scripts/android-gradle.mjs <gradle task> [...]');
  process.exit(1);
}
// A .bat file needs cmd.exe; its full path is quoted because project folders often contain spaces.
const result = process.platform === 'win32'
  ? spawnSync(`"${androidDir}gradlew.bat" ${tasks.join(' ')}`, { cwd: androidDir, stdio: 'inherit', shell: true })
  : spawnSync('./gradlew', tasks, { cwd: androidDir, stdio: 'inherit' });
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
