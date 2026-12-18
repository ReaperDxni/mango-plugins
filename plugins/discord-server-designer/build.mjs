import { build } from 'vite'
import { writeFile } from 'node:fs/promises'

// The Mango module loads from a blob. Resolve the one external, Vue, at activation.
const result = await build({
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    write: false,
    target: 'es2023',
    minify: false,
    cssMinify: false,
    lib: { entry: 'src/main.ts', formats: ['iife'], name: 'designer', cssFileName: 'styles' },
    rolldownOptions: { external: ['vue'], output: { globals: { vue: 'hostVue' } } },
  },
})
const output = [result].flat().flatMap((item) => item.output)
const js = output.find((part) => part.type === 'chunk')
const css = output.find((part) => part.fileName === 'styles.css')
if (!css || !js || js.imports.some((id) => id !== 'vue') || js.dynamicImports.length || output.length !== 2)
  throw new Error('Expected one self-contained plugin module and one stylesheet.')
const banner = '/* Generated from src by npm run build. See THIRD-PARTY.txt for licenses. */\n'
await writeFile(
  'main.js',
  banner +
    'export function activate(mango) {\nconst hostVue = mango.vue\n' +
    js.code +
    '\nreturn designer.activate(mango)\n}\n',
)
await writeFile('styles.css', banner + css.source)
