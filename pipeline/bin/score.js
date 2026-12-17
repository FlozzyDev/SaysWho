#!/usr/bin/env node
import { scoreMain } from '../src/cli.js'

process.exitCode = await scoreMain(process.argv.slice(2))
