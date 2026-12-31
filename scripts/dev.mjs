import { spawn } from 'node:child_process'

const backend = spawn(process.execPath, ['--env-file=.env.local', 'server/index.mjs'], {
  stdio: 'inherit',
  shell: false,
})
const vite = spawn('npx', ['vite'], { stdio: 'inherit', shell: true })

const kill = () => { backend.kill(); vite.kill() }
process.on('SIGINT', kill)
process.on('SIGTERM', kill)
backend.on('exit', (code) => { if (code !== 0 && code !== null) console.error('backend exited', code) })
vite.on('exit', (code) => { kill(); process.exit(code ?? 0) })