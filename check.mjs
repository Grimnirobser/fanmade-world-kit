#!/usr/bin/env node
import { readFileSync, statSync } from 'node:fs'
import { checkOpenings } from './src/openings.mjs'
import { readMarkers } from './src/glb.mjs'

function read(file, glb = false) {
  const stat = statSync(file)
  if (!stat.isFile() || stat.size > (glb ? 24 : 1) * 1024**2) throw Error('Expected a local file within the size limit')
  const data = readFileSync(file)
  if (glb) return readMarkers(data)
  try { return JSON.parse(data.toString('utf8')) } catch { throw Error('Invalid JSON table') }
}
const args = process.argv.slice(2)
const usage = 'node check.mjs <reference.json> <candidate.json | room.glb>'
if (args.includes('--help') || args.length !== 2) {
  console.log(usage)
  if (!args.includes('--help')) process.exitCode = 2
} else try {
  const [referenceFile, candidateFile] = args
  const ref = read(referenceFile)
  const candidate = /\.glb$/i.test(candidateFile) ?
    { format: ref?.format, place: ref?.place, revision: ref?.revision, openings: read(candidateFile, true) } :
    read(candidateFile)
  const result = checkOpenings(ref, candidate)
  if (result.ok) {
    const summary = result.count > 1 ? result.count + ' openings | ' +
      (result.horizontal * 1000).toFixed(1) + ' mm max horizontal error' : '1 opening | dimensions only'
    console.log('PASS  ' + summary)
  } else {
    for (const issue of result.issues.slice(0, 12)) {
      const fmt = n => issue.measure === 'yaw' ? (n * 180 / Math.PI).toFixed(2) + ' deg' : (n * 1000).toFixed(1) + ' mm'
      console.log('FAIL  ' + issue.ids.join(' -> ') + ' | ' + issue.measure +
        ' ' + fmt(issue.value) + ' | limit ' + fmt(issue.limit))
    }
    if (result.issues.length > 12) console.log(result.issues.length - 12, 'additional discrepancies')
    process.exitCode = 1
  }
} catch (err) {
  console.error('ERROR  ' + (err.code ?? err.message))
  process.exitCode = 2
}
