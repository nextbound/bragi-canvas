const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i
const VIDEO_EXT = /\.(mp4|mov|webm|mkv|m4v)$/i
const AUDIO_EXT = /\.(mp3|wav|flac|m4a|ogg|aac|opus)$/i

export type MediaKind = 'image' | 'video' | 'audio'

export function getMediaKind(filePath: string): MediaKind | null {
	if (IMAGE_EXT.test(filePath)) return 'image'
	if (VIDEO_EXT.test(filePath)) return 'video'
	if (AUDIO_EXT.test(filePath)) return 'audio'
	return null
}
