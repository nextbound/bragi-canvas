function fourCC(view: DataView, offset: number): string {
	return String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3))
}

// Walk only the requested MP4/QuickTime boxes. Skip media payloads by size:
// a string such as "soun" in a title or a video frame is not an audio track.
function* boxes(parent: DataView, [type, ...children]: string[]): Generator<DataView> {
	for (let offset = 0; offset + 8 <= parent.byteLength;) {
		const remaining = parent.byteLength - offset
		let size = parent.getUint32(offset)
		let header = 8
		if (size === 1) {
			header = 16
			if (remaining < header) break
			size = parent.getUint32(offset + 8) * 2 ** 32 + parent.getUint32(offset + 12)
		} else if (size === 0) size = remaining
		if (size < header || size > remaining) break
		if (fourCC(parent, offset + 4) === type) {
			const payload = new DataView(parent.buffer, parent.byteOffset + offset + header, size - header)
			if (children.length) yield* boxes(payload, children)
			else yield payload
		}
		offset += size
	}
}

/** Dubbing sends the original video; the provider can support codecs Obsidian cannot decode. */
export function validateDubbingAudioTrack(bytes: ArrayBuffer): void {
	let foundTrack = false
	for (const handler of boxes(new DataView(bytes), ['moov', 'trak', 'mdia', 'hdlr'])) {
		if (handler.byteLength < 12) continue
		foundTrack = true
		if (fourCC(handler, 8) === 'soun') return
	}
	if (!foundTrack) throw new Error('Could not read the video tracks. Choose another MP4 or MOV file.')
	throw new Error('This video has no audio track. Choose a video with audio.')
}

/** Extract the original soundtrack in memory. Keep stereo for the separation model. */
export async function extractVideoSoundtrack(bytes: ArrayBuffer): Promise<ArrayBuffer> {
	const rate = 32000
	const decoder = new OfflineAudioContext(2, 1, rate)
	let decoded: AudioBuffer
	try {
		decoded = await decoder.decodeAudioData(bytes)
	} catch {
		throw new Error('This video has no audio track that Obsidian can decode. Choose a video with playable audio.')
	}
	if (decoded.duration < 2 || decoded.duration > 360) throw new Error('Choose a soundtrack between 2 seconds and 6 minutes long.')
	const channels = Math.min(decoded.numberOfChannels, 2)
	const renderer = new OfflineAudioContext(channels, decoded.length, rate)
	const source = renderer.createBufferSource()
	source.buffer = decoded
	source.connect(renderer.destination)
	source.start()
	const audio = await renderer.startRendering()
	const dataLength = audio.length * channels * 2
	const buffer = new ArrayBuffer(44 + dataLength)
	const view = new DataView(buffer)
	const header = new Uint8Array(buffer)
	header.set(new TextEncoder().encode('RIFF'), 0)
	view.setUint32(4, 36 + dataLength, true)
	header.set(new TextEncoder().encode('WAVEfmt '), 8)
	view.setUint32(16, 16, true)
	view.setUint16(20, 1, true)
	view.setUint16(22, channels, true)
	view.setUint32(24, rate, true)
	view.setUint32(28, rate * channels * 2, true)
	view.setUint16(32, channels * 2, true)
	view.setUint16(34, 16, true)
	header.set(new TextEncoder().encode('data'), 36)
	view.setUint32(40, dataLength, true)
	for (let channel = 0; channel < channels; channel++) {
		const samples = audio.getChannelData(channel)
		for (let frame = 0; frame < samples.length; frame++) {
			const sample = Math.max(-1, Math.min(1, samples[frame]))
			view.setInt16(44 + (frame * channels + channel) * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true)
		}
	}
	return buffer
}

function timestampSeconds(value: string): number {
	const [hours, minutes, seconds, millis] = value.split(/[:,]/).map(Number)
	return hours * 3600 + minutes * 60 + seconds + millis / 1000
}

export function validateDubbingSubtitles(bytes: ArrayBuffer, videoDuration: number): void {
	let text: string
	try {
		text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n').trim()
	} catch {
		throw new Error('Choose a UTF-8 SRT subtitle file.')
	}
	let lastEnd = 0
	for (const [index, block] of text.split(/\n[ \t]*\n/).entries()) {
		const [sequence, timing, ...lines] = block.split('\n')
		const time = timing?.trim().match(/^(\d{2,}:[0-5]\d:[0-5]\d,\d{3})\s+-->\s+(\d{2,}:[0-5]\d:[0-5]\d,\d{3})$/)
		if (!time || Number(sequence) !== index + 1 || !lines.join('').trim()) throw new Error(`Check the numbering, timestamps and text of SRT cue ${index + 1}.`)
		const start = timestampSeconds(time[1])
		const end = timestampSeconds(time[2])
		if (start < lastEnd || end <= start || end - start > 15.00001 || end > videoDuration + 0.001) {
			throw new Error(`SRT cue ${index + 1} must fit the video, last at most 15 seconds and avoid overlaps.`)
		}
		lastEnd = end
	}
}
