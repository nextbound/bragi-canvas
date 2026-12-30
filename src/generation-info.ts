import { getProvider } from './providers/registry'
import { decodeEstimatedCost, formatEstimatedCost, type EstimatedCost } from './estimated-cost'

// Capture submission separately from the queue's polling and retry windows.
export function generationRequest(bragiGenModelName: string, bragiGenerationProvider: string, bragiGenVersion: string, bragiGenEstimatedCost?: EstimatedCost) {
	return { bragiGenModelName, bragiGenerationProvider, bragiGenVersion, bragiGenSentAt: Date.now(), ...(bragiGenEstimatedCost ? { bragiGenEstimatedCost } : {}) }
}

export function completedFiles(paths: string[], request: ReturnType<typeof generationRequest>) {
	const bragiGenReceivedAt = Date.now()
	return paths.map(file => ({ file, ...request, bragiGenReceivedAt }))
}

export interface InfoRow {
	label: string
	value: string
	kind?: 'date' | 'time' | 'cost'
}

function field(value: unknown): string {
	return typeof value === 'string' ? value.trim() : ''
}

function timestamp(value: unknown): Date | undefined {
	if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return
	const date = new Date(value)
	return Number.isFinite(date.getTime()) ? date : undefined
}

function pad(value: number): string {
	return String(value).padStart(2, '0')
}

function zone(date: Date): string {
	const minutes = -date.getTimezoneOffset()
	const abs = Math.abs(minutes)
	return `UTC${minutes < 0 ? '-' : '+'}${Math.floor(abs / 60)}${abs % 60 ? ':' + pad(abs % 60) : ''}`
}

function timeRows(sent?: Date, received?: Date): InfoRow[] {
	const first = sent ?? received
	if (!first) return []
	const last = received ?? first
	const differentDays = first.toDateString() !== last.toDateString()
	const differentYears = first.getFullYear() !== last.getFullYear()
	const differentZones = first.getTimezoneOffset() !== last.getTimezoneOffset()
	const date = (d: Date, year: boolean) => d.toLocaleDateString('en-US', {
		month: 'short', day: 'numeric', year: year ? 'numeric' : undefined,
	})
	const rows: InfoRow[] = []
	if (!differentYears || !differentZones) {
		rows.push({
			kind: 'date',
			label: differentDays ? (differentYears ? '' : String(first.getFullYear())) : date(first, true),
			value: differentZones ? '' : zone(first),
		})
	}
	function add(label: string, d: Date) {
		const clock = [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join(':')
		const prefix = differentDays ? date(d, differentYears) + '  ' : ''
		const value = prefix + clock + (differentZones ? ' ' + zone(d) : '')
		rows.push({ label, value, kind: 'time' })
	}
	if (sent) add('Sent at', sent)
	if (received) add('Received at', received)
	return rows
}

/** Only persisted result data is authoritative, including on pre-upgrade canvases. */
export function generationRecord(data: Record<string, unknown>) {
	if (data.bragiGenerating || data.ovidGenerating || data.bragiGenerationFailed) return
	const model = field(data.bragiGenModelName)
	const provider = field(data.bragiGenerationProvider)
	const version = field(data.bragiGenVersion)
	const cost = decodeEstimatedCost(data.bragiGenEstimatedCost)
	const sent = timestamp(data.bragiGenSentAt)
	const received = timestamp(data.bragiGenReceivedAt)
	if (!model && !provider && !version && !sent && !received) return
	return { model, provider, version, sent, received, cost }
}

export function generationGroups({ model, provider, version, sent, received, cost }: NonNullable<ReturnType<typeof generationRecord>>): InfoRow[][] {
	const summary: InfoRow[] = []
	if (model) summary.push({ label: 'Model', value: model })
	if (provider) summary.push({ label: 'Provider', value: getProvider(provider)?.name ?? provider })
	if (sent && received && received >= sent) {
		const elapsed = received.getTime() - sent.getTime()
		summary.push({ label: 'Total time', value: `${(Math.round(elapsed / 100) / 10).toFixed(1)} s` })
	}
	if (cost) summary.push({ label: 'Estimated cost', value: formatEstimatedCost(cost), kind: 'cost' })
	const groups = [summary, timeRows(sent, received)]
	if (version) groups.push([{ label: 'Bragi Canvas', value: version.startsWith('v') ? version : 'v' + version }])
	return groups.filter(rows => rows.length)
}
