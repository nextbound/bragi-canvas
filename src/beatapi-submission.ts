import { recordValue } from './runtime-values'

/** Persisted with the pending queue before the first POST. No API key is stored. */
export interface BeatApiSubmission {
	kind: 'images' | 'videos'
	key: string
	body: string
	createdAt: number
	account: string
}

export function decodeBeatApiSubmission(value: unknown): BeatApiSubmission | undefined {
	const raw = recordValue(value)
	const { kind, key, body, createdAt, account } = raw
	if ((kind !== 'images' && kind !== 'videos') || typeof key !== 'string' ||
		!/^[0-9a-f-]{36}$/.test(key) || typeof body !== 'string' || body.length > 100000 ||
		typeof createdAt !== 'number' || !Number.isFinite(createdAt) || createdAt <= 0 ||
		typeof account !== 'string' || !/^[0-9a-f]{64}$/.test(account)) return
	try {
		const params = recordValue(JSON.parse(body))
		if (params.model !== (kind === 'images' ? 'seedream-5.5' : 'seedance-2.6')) return
	} catch { return }
	return { kind, key, body, createdAt, account }
}
