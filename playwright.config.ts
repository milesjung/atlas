import {defineConfig} from '@playwright/test'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
export default defineConfig({testDir:'e2e',workers:1,use:{baseURL:'http://127.0.0.1:39127',channel:'chrome'},webServer:{command:'npm start -- -p 39127',url:'http://127.0.0.1:39127',env:{ATLAS_DATA_DIR:mkdtempSync(join(tmpdir(),'atlas-e2e-'))}}})
