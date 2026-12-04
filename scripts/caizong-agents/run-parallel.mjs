// 并行启动 7 个 Claude Code agent（菜总出门 v0.4 扩展）。
// 用法：node scripts/caizong-agents/run-parallel.mjs [--only titles,lottery] [--timeout 1200000]
// 输出：.caizong-agents/<name>.json / .log；汇总 exit code 与耗时。
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..', '..');
const BRIEFS = join(ROOT, 'docs', 'caizong-expansion', 'briefs');
const OUT = join(ROOT, '.caizong-agents');
mkdirSync(OUT, { recursive: true });

const AGENTS = [
  { name: 'titles', brief: '01-titles.md' },
  { name: 'season-clover', brief: '02-season-clover.md' },
  { name: 'lottery', brief: '03-lottery.md' },
  { name: 'visitors', brief: '04-visitors.md' },
  { name: 'home', brief: '05-home.md' },
  { name: 'social', brief: '06-social.md' },
  { name: 'collection', brief: '07-collection.md' },
];

const args = process.argv.slice(2);
const onlyIdx = args.indexOf('--only');
const only = onlyIdx >= 0 ? args[onlyIdx + 1].split(',') : null;
const timeoutIdx = args.indexOf('--timeout');
const TIMEOUT = timeoutIdx >= 0 ? Number(args[timeoutIdx + 1]) : 20 * 60_000;

const selected = AGENTS.filter((a) => !only || only.includes(a.name));

function runOne(agent) {
  return new Promise((resolvePromise) => {
    const prompt = readFileSync(join(BRIEFS, agent.brief), 'utf8');
    const started = Date.now();
    // Windows 下 shell:true 会经 cmd.exe 截断长参数/破坏引号，改为 stdin 传 prompt（-p 读 stdin）。
    const child = spawn(
      'claude',
      ['-p', '--output-format', 'json', '--allowedTools', 'Read,Glob,Grep,Edit,Write,Bash(npx vitest run:*),Bash(npx tsc:*)'],
      { cwd: ROOT, shell: false, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    child.stdin.write(prompt);
    child.stdin.end();
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      stderr += '\n[run-parallel] timeout, killing\n';
      child.kill('SIGTERM');
    }, TIMEOUT);
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (code) => {
      clearTimeout(timer);
      writeFileSync(join(OUT, `${agent.name}.json`), stdout);
      writeFileSync(join(OUT, `${agent.name}.log`), stderr);
      const ms = Date.now() - started;
      console.log(`[${agent.name}] exit=${code} ${Math.round(ms / 1000)}s`);
      resolvePromise({ name: agent.name, code, ms });
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      writeFileSync(join(OUT, `${agent.name}.log`), String(err));
      console.log(`[${agent.name}] spawn-error: ${err.message}`);
      resolvePromise({ name: agent.name, code: -1, ms: Date.now() - started });
    });
  });
}

console.log(`launching ${selected.length} agents: ${selected.map((a) => a.name).join(', ')}`);
const results = await Promise.all(selected.map(runOne));
const failed = results.filter((r) => r.code !== 0);
console.log(JSON.stringify({ results, failed: failed.map((f) => f.name) }, null, 2));
process.exit(failed.length > 0 ? 1 : 0);