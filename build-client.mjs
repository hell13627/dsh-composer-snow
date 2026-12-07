import fs from 'node:fs'

const enginePath = new URL('./snow-engine.js', import.meta.url)
const templatePath = new URL('./client.template.js', import.meta.url)
const outputPath = new URL('./client.js', import.meta.url)
const marker = '/*__SNOW_ENGINE__*/'

const engine = fs.readFileSync(enginePath, 'utf8').replace(/^export\s+/gm, '')
const template = fs.readFileSync(templatePath, 'utf8')
if (!template.includes(marker)) throw new Error(`client template is missing ${marker}`)
fs.writeFileSync(outputPath, template.replace(marker, engine))
console.log('built client.js')
