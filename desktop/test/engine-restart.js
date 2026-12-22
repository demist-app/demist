// The explanation engine (llama-server) dying mid-lecture must cost at most the
// window that was running, not every explanation after it.
//   node test/engine-restart.js
const os = require('os'), fs = require('fs'), path = require('path')
process.env.DEMIST_LLM_TIER = 'tiny'
const llm = require('../native/llm')
const pidFile = path.join(os.homedir(), '.demist', 'llama-server.pid')
const define = async (term, sentence, subject) =>
  (await llm.defineCandidates([{ term, sentence }], subject, 2, () => {}, []))[0]?.definition

;(async () => {
  await llm.preload(() => {})
  if (llm.engineInUse() !== 'server') { console.log('SKIP: llama-server is not in use on this machine'); process.exit(0) }
  const before = await define('osmosis', 'Water moves into the root hair cells by osmosis.', 'Biology')
  const pid = Number(fs.readFileSync(pidFile, 'utf8'))
  process.kill(pid) // the server this test started
  await new Promise(r => setTimeout(r, 500))
  const after = await define('catalyst', 'The catalyst gives the reaction a route with a lower activation energy.', 'Chemistry')
  console.log(`before: ${before}\nafter:  ${after}`)
  const ok = !!before && !!after && llm.engineInUse() === 'server'
  console.log(ok ? 'PASS: the engine came back by itself' : 'FAIL')
  process.exit(ok ? 0 : 1)
})()
