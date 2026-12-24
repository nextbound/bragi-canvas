import { existsSync, readFileSync } from 'fs'
import { unpackStyles } from './canvas-styles.mjs'
import path from 'path'
import { fileURLToPath } from 'url'

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const configPath = path.join(pluginRoot, '.dev-vault-plugin')

function readVaultPluginDir() {
	if (process.env.BRAGI_VAULT_PLUGIN_DIR?.trim()) {
		return process.env.BRAGI_VAULT_PLUGIN_DIR.trim()
	}
	if (existsSync(configPath)) {
		return readFileSync(configPath, 'utf8').trim()
	}
	throw new Error('Set your vault plugin path in .dev-vault-plugin or BRAGI_VAULT_PLUGIN_DIR.')
}

const vaultDir = readVaultPluginDir()
const vaultCss = path.join(vaultDir, 'styles.css')
if (!existsSync(vaultCss)) {
	throw new Error(`Missing ${vaultCss}`)
}

unpackStyles(vaultCss)
console.log('[pull:styles] restored source stylesheets and rebuilt styles.css')
