export type MediaKind = 'image' | 'video' | 'audio'
export interface MediaSource { kind: MediaKind; path: string }
export interface MediaReference extends MediaSource { label: string }

const prefixes = { image: '@img', video: '@vid', audio: '@aud' } as const

/** A path occupies one slot even when several edges point at the same file. */
export function orderMedia(sources: MediaSource[], data: Record<string, unknown>): MediaReference[] {
	const distinct = new Map(sources.map(source => [source.path, source]))
	const ordered = (items: MediaSource[], saved: unknown): MediaSource[] => {
		if (!Array.isArray(saved) || !saved.length) return items
		const remaining = new Map(items.map(item => [item.path, item]))
		const matches: MediaSource[] = []
		for (const path of saved) {
			if (typeof path !== 'string') continue
			const item = remaining.get(path)
			if (!item) continue
			remaining.delete(path)
			matches.push(item)
		}
		return matches.concat([...remaining.values()])
	}

	let items = [...distinct.values()]
	if (Array.isArray(data.bragiMediaOrder)) {
		items = ordered(items, data.bragiMediaOrder)
	} else {
		// Older boards ordered images and audio independently. Preserve their
		// relative positions inside the original connection slots.
		for (const kind of ['image', 'audio'] as const) {
			const saved = kind === 'image' ? data.bragiImageOrder ?? data.ovidImageOrder : data.bragiAudioOrder
			if (!Array.isArray(saved) || !saved.length) continue
			const group = ordered(items.filter(item => item.kind === kind), saved)
			let i = 0
			items = items.map(item => item.kind === kind ? group[i++] : item)
		}
	}
	const counts = { image: 0, video: 0, audio: 0 }
	return items.map(({ kind, path }) => ({ kind, path, label: prefixes[kind] + ++counts[kind] }))
}

/** The gap index is measured before lifting the item out of the row. */
export function moveMedia(refs: MediaReference[], from: number, gap: number): string[] | undefined {
	if (from < 0 || from >= refs.length || gap < 0 || gap > refs.length || gap === from || gap === from + 1) return
	const paths = refs.map(ref => ref.path)
	const [path] = paths.splice(from, 1)
	paths.splice(gap > from ? gap - 1 : gap, 0, path)
	return paths
}
