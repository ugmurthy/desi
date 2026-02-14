#!/usr/bin/env node

import { intro, outro, note, spinner, confirm } from '@clack/prompts'
import { isCancel ,log,} from '@clack/prompts'

intro('Clack Full Demo')

note('Getting ready...', 'Starting')



const spin = spinner()
spin.start('Simulating work...')
await new Promise(r => setTimeout(r, 1500))
spin.stop('Work complete!')
await new Promise(r => setTimeout(r, 1500))
spin.message('Work 1/3')
await new Promise(r => setTimeout(r, 1500))
spin.message('Work 2/3')
await new Promise(r => setTimeout(r, 1500))
spin.message('Work 3/3')
await new Promise(r => setTimeout(r, 1500))

const proceed = await confirm({
  message: 'Continue to outro?'
})

if (isCancel(proceed)) {
  outro('👋 Cancelled!')
  process.exit(0)
}

if (proceed) {
  outro('✅ All done! Thanks for using Clack.')
} else {
  outro('Skipped outro.')
}

/*
Info on locations where clack us used
Here are the line numbers with each usage:

src/cli.ts: line 5 @clack/prompts import
src/cli.ts: line 64 log.message(...)
src/cli.ts: line 71 log.info(...)
src/cli.ts: line 78 log.success(...)
src/cli.ts: line 85 log.warn(...)
src/cli.ts: line 92 log.error(...)
src/cli.ts: line 99 note(...)
src/cli.ts: line 712 spinner()
src/cli.ts: line 918 ui.note(...)
src/cli.ts: line 1219 ui.note(...)
src/cli.ts: line 1271 confirm({ ... })
src/cli.ts: line 1275 isCancel(...)

*/