import { normalizePath, type App } from 'obsidian'
import { prepareReferenceUpload, sniffImageMime, type PreparedUpload } from './providers/image-upload-prep'
import { uploadPreparedRef } from './providers/upload'

const MAX_ORIGINAL_BYTES = 11 * 1024 * 1024

export async function prepareMuseReferenceImages(app: App, imagePaths: string[], modelName: 'Muse Image' | 'Muse Video' | 'Muse Video 2.0'): Promise<string[]> {
	const sizeError = `${modelName} reference images must total at most 11 MiB before conversion.`
	const images: PreparedUpload[] = []
	let totalBytes = 0
	for (const imagePath of imagePaths) {
		const file = app.vault.getFileByPath(normalizePath(imagePath))
		if (!file?.stat.size) throw new Error(`A ${modelName} reference image is missing or empty.`)
		if (totalBytes + file.stat.size > MAX_ORIGINAL_BYTES) throw new Error(sizeError)
		const bytes = await app.vault.readBinary(file)
		totalBytes += bytes.byteLength
		if (totalBytes > MAX_ORIGINAL_BYTES) throw new Error(sizeError)
		const mime = sniffImageMime(bytes)
		if (!mime) throw new Error(`A ${modelName} reference file could not be recognized as an image.`)
		images.push(await prepareReferenceUpload(bytes, 'ref.png', mime, `${modelName} reference image`))
	}

	// Validate and normalize the entire set before uploading any image.
	const urls: string[] = []
	for (const image of images) urls.push(await uploadPreparedRef(image))
	return urls
}
