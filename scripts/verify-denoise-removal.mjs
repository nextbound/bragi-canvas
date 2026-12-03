import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { testRuntime } from './test-runtime.mjs'

const { module: runtime, cleanup } = await testRuntime(`
export { migrateSettings, CURRENT_SETTINGS_SCHEMA_VERSION } from './src/settings-migrations'
export { DEFAULT_SETTINGS } from './src/settings'
`)

try {
	const { migrateSettings, CURRENT_SETTINGS_SCHEMA_VERSION, DEFAULT_SETTINGS } = runtime
	assert.ok(CURRENT_SETTINGS_SCHEMA_VERSION >= 18, 'Removing denoiseServiceUrl must advance the settings schema version.')
	assert.equal('denoiseServiceUrl' in DEFAULT_SETTINGS, false)

	const migrated = migrateSettings({
		settingsSchemaVersion: 17,
		outputDir: '_bragi/assets',
		denoiseServiceUrl: 'http://127.0.0.1:17776',
	}, undefined, { strict: true })
	assert.equal(migrated.valid, true)
	assert.equal(migrated.changed, true)
	assert.equal('denoiseServiceUrl' in migrated.settings, false)
	assert.equal(migrated.settings.settingsSchemaVersion, CURRENT_SETTINGS_SCHEMA_VERSION)

	const sources = []
	const walk = dir => {
		for (const name of readdirSync(dir)) {
			const path = join(dir, name)
			if (statSync(path).isDirectory()) walk(path)
			else if (path.endsWith('.ts')) sources.push([path, readFileSync(path, 'utf8')])
		}
	}
	walk('src')
	for (const [path, source] of sources) {
		assert.doesNotMatch(
			source,
			/bragi-denoise|DenoiseChoiceModal|requestNlm35Denoise|BFL_DENOISE_PROMPT|enableColorMatch|colorMatchImage/,
			`${path} must not reference the removed denoise action.`,
		)
	}

	console.log('Denoise removal: settings cleanup and source checks passed.')
} finally {
	await cleanup()
}
