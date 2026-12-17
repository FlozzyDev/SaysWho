#!/usr/bin/env node
import { enrollMain } from '../src/cli.js'

process.exitCode = await enrollMain(process.argv.slice(2))
