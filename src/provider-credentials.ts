import { PROVIDERS, type ProviderKey } from './providers/registry'
import { migrateSettings } from './settings-migrations'
import type { BragiSettings } from './settings'

type ProviderCredentials = BragiSettings['providers']
type CredentialValues = Partial<ProviderCredentials>

const FORMAT = 'bragi-canvas-provider-credentials'
const VERSION = 1

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function exportProviderCredentials(providers: ProviderCredentials): string {
	const credentials: CredentialValues = {}
	for (const { fields } of PROVIDERS) {
		for (const { key } of fields) credentials[key] = providers[key]
	}
	return JSON.stringify({ format: FORMAT, version: VERSION, providers: credentials }, null, 2) + '\n'
}

export function readProviderCredentials(data: unknown): { names: string[]; values: CredentialValues } {
	if (!isRecord(data) || !isRecord(data.providers)) throw new Error('Choose a Bragi credentials export or a plugin data.json file.')
	if ('format' in data && (data.format !== FORMAT || data.version !== VERSION)) {
		throw new Error('This Bragi credentials export uses an unsupported format.')
	}
	const source = data.providers
	// Reuse legacy aliases and validation on a credential-only snapshot. The
	// migration result never replaces the caller's model, task, or MCP state.
	const legacy = migrateSettings({ providers: source, migrationProviders_1_9: true }, undefined, { strict: true })
	const recognized = new Set<ProviderKey>(PROVIDERS.flatMap(spec => spec.fields.map(field => field.key)))
	if (legacy.errors.some(path => path.startsWith('providers.') && recognized.has(path.slice(10) as ProviderKey))) {
		throw new Error('Some provider credential fields are invalid.')
	}

	const values: CredentialValues = {}
	const names = PROVIDERS.flatMap(spec => {
		if (!spec.fields.some(field => field.type === 'password' && legacy.settings.providers[field.key]?.trim())) return []
		for (const { key } of spec.fields) values[key] = legacy.settings.providers[key]
		return [spec.name]
	}).sort((a, b) => a.localeCompare(b))
	if (!names.length) throw new Error('No saved provider credentials were found in this file.')
	return { names, values }
}
