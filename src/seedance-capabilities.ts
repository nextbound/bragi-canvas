export interface SeedanceReferenceLimits {
	images: number
	videos: number
	audios: number
}

export function isSeedance25ModelId(modelId: string): boolean {
	return /seedance-2[.-]5(?:-|$)/.test(modelId)
}

export function getSeedanceReferenceLimits(modelId: string): SeedanceReferenceLimits {
	if (modelId === 'seedance-2.6-flash' || modelId === 'seedance-2.5-flash') {
		return { images: 10, videos: 5, audios: 5 }
	}
	return isSeedance25ModelId(modelId) || modelId === 'seedance-2.6'
		? { images: 30, videos: 10, audios: 10 }
		: { images: 9, videos: 3, audios: 3 }
}
