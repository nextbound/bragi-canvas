import { normalizePath, type App } from 'obsidian'
import { prepareReferenceUpload, sniffImageMime, type PreparedUpload } from './providers/image-upload-prep'
import { uploadPreparedRef } from './providers/upload'

const MAX_ORIGINAL_BYTES = 11 * 1024 * 1024
const SIZE_ERROR = 'Muse Video reference images must total at most 11 MiB before conversion.'

export async function prepareMuseVideoImages(app: App, imagePaths: string[]): Promise<string[]> {
	const images: PreparedUpload[] = []
	let totalBytes = 0
	for (const imagePath of imagePaths) {
		const file = app.vault.getFileByPath(normalizePath(imagePath))
		if (!file?.stat.size) throw new Error('A Muse Video reference image is missing or empty.')
		if (totalBytes + file.stat.size > MAX_ORIGINAL_BYTES) throw new Error(SIZE_ERROR)
		const bytes = await app.vault.readBinary(file)
		totalBytes += bytes.byteLength
		if (totalBytes > MAX_ORIGINAL_BYTES) throw new Error(SIZE_ERROR)
		const mime = sniffImageMime(bytes)
		if (!mime) throw new Error('A Muse Video reference file could not be recognized as an image.')
		images.push(await prepareReferenceUpload(bytes, 'ref.png', mime, 'Muse Video reference image'))
	}

	// Validate and normalize the entire set before uploading any image.
	const urls: string[] = []
	for (const image of images) urls.push(await uploadPreparedRef(image))
	return urls
}
