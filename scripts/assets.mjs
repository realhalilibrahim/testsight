import { copyFileSync } from 'node:fs'
for (const asset of ['panel.html','style.css']) copyFileSync('src/'+asset,'dist/'+asset)
