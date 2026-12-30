import { preparePixelLimitedReferenceUpload, type PreparedUpload } from './image-upload-prep'
import type { RefModality } from '../models/types'

export const MACHGEN_MAGI25_MAX_REFERENCE_PIXELS = 16_000_000

/** The authenticated MachGen catalog reports this cap for MAGI-2.5 image
 * references in I2V/R2V. Never apply it to MAGI-2 or another provider. */
export function needsMachGenMagi25PixelLimit(provider: string, modelId: string, modality: RefModality): boolean {
	return provider === 'machgen' && modelId === 'magi-2.5' && modality === 'image'
}

export function prepareMachGenMagi25ReferenceImage(bytes: ArrayBuffer, fileName: string, contentType: string): Promise<PreparedUpload> {
	return preparePixelLimitedReferenceUpload(bytes, fileName, contentType, MACHGEN_MAGI25_MAX_REFERENCE_PIXELS, 'MachGen MAGI-2.5 reference image')
}
