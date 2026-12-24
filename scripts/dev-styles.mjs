import { copyFileSync, existsSync, readFileSync, watch } from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { bundleStyles, styleSources } from './canvas-styles.mjs'

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rootCss = path.join(pluginRoot, 'styles.css')
const configPath = path.join(pluginRoot, '.dev-vault-plugin')

function readVaultPluginDir() {
	if (process.env.BRAGI_VAULT_PLUGIN_DIR?.trim()) {
		return process.env.BRAGI_VAULT_PLUGIN_DIR.trim()
	}
	if (existsSync(configPath)) {
		return readFileSync(configPath, 'utf8').trim()
	}
	throw new Error(
		'Set your vault plugin path in .dev-vault-plugin or BRAGI_VAULT_PLUGIN_DIR.\n' +
			`Example: echo "/path/to/vault/.obsidian/plugins/bragi-canvas" > ${configPath}`,
	)
}

function syncStyles(vaultDir) {
	bundleStyles()
	copyFileSync(rootCss, path.join(vaultDir, 'styles.css'))
	console.log(`[dev:styles] synced ${new Date().toLocaleTimeString()}`)
}

const vaultDir = readVaultPluginDir()
if (!existsSync(vaultDir)) {
	throw new Error(`Vault plugin directory not found: ${vaultDir}`)
}

syncStyles(vaultDir)
for (const source of styleSources) watch(source, () => syncStyles(vaultDir))

console.log('[dev:styles] watching src/styles.css')
console.log(`[dev:styles] vault plugin: ${vaultDir}`)
console.log('[dev:styles] edit the source stylesheets to sync the dev vault plugin folder')
