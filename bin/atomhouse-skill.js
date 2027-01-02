#!/usr/bin/env node
import { formatCliError } from '../skill/scripts/atomhouse.mjs'
import { main } from '../src/cli.js'

main(process.argv.slice(2)).catch((error) => {
  console.error(formatCliError(process.argv.slice(2), error, 'atomhouse-skill'))
  process.exit(1)
})
