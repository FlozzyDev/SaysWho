#!/usr/bin/env node
import { analyzeMain } from '../src/cli.js'

process.exitCode = await analyzeMain(process.argv.slice(2))
