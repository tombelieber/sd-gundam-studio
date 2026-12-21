// Synchronous dictionary registration for Node tests, Cloudflare Worker, and publish/install.js.
// Replaced with an empty stub during the code-split browser /play build in arena/pack.mjs.
import * as zh from './locale-dict-zh.mjs'
import { JA_DICT } from './locale-dict-ja.mjs'
import { KO_DICT } from './locale-dict-ko.mjs'
import { TH_DICT } from './locale-dict-th.mjs'
import { registerLocaleDict } from './locale-loader.mjs'

registerLocaleDict('zh', zh)
registerLocaleDict('ja', JA_DICT)
registerLocaleDict('ko', KO_DICT)
registerLocaleDict('th', TH_DICT)
