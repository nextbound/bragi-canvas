import type { EstimatedCost } from '../estimated-cost'
import type { SeedanceDraftMetadata, SeedanceFinalResolution } from '../seedance-draft'
import type { AudioMode } from '../models/types'

export interface GeneratedImage {
	filePath: string
	/** Wall time when this image reached the client, before writing it to the vault. */
	receivedAt: number
}

export interface GenerateImageResult extends GeneratedImage {
	estimatedCost?: EstimatedCost
	additionalImages?: GeneratedImage[]
	warning?: string
}

export interface GenerateVideoResult {
	estimatedCost?: EstimatedCost
	billedCompletionTokens?: number
	done: boolean
	taskId?: string
	filePath?: string
}

export interface PendingImage {
	filePath?: never
	done: false
	taskId: string
}

export type ImageCheckResult = PendingImage | (GenerateImageResult & { done: true })

export interface ImageProvider {
	name: string
	generateImage(prompt: string, options?: Record<string, unknown>, catalogModelId?: string): Promise<GenerateImageResult | PendingImage>
	checkImageStatus?(apiModelId: string, taskId: string, onProgress?: (phase: 'downloading') => void): Promise<ImageCheckResult>
}

export interface VideoGenerationContext {
	/** Stable catalog identity for capability checks; never serialize into provider requests. */
	catalogModelId: string
	providerId?: string
}

export interface VideoProvider {
	name: string
	generateVideo(prompt: string, options: Record<string, unknown> | undefined, context: VideoGenerationContext): Promise<GenerateVideoResult>
	generateVideoFromDraft?(draft: SeedanceDraftMetadata, resolution?: SeedanceFinalResolution): Promise<GenerateVideoResult>
	checkStatus?(taskId: string, onProgress?: (phase: 'downloading') => void): Promise<GenerateVideoResult>
}

export type GenerateAudioResult =
	| { done?: true; estimatedCost?: EstimatedCost; filePath: string; filePaths?: never; taskId?: never }
	| { done?: true; estimatedCost?: EstimatedCost; filePaths: string[]; warning?: string; filePath?: never; taskId?: never }
	| { done: false; taskId: string; filePath?: never; filePaths?: never }

export interface VoiceOption {
	id: string
	name: string
	description?: string
	gender?: string
	age?: string
	language?: string | string[]
	category?: string
	tags?: string[]
	previewUrl?: string
	source?: 'builtin' | 'custom' | 'provider'
}

export interface ListVoicesOptions {
	modelId?: string
	bragiModelId?: string
	query?: string
	source?: 'builtin' | 'custom' | 'all'
}

export interface VoiceCloneOptions {
	modelId: string
	audioUrl?: string
	audioBytes?: ArrayBuffer
	filename?: string
	mimeType?: string
	sourceHash: string
	sourcePath: string
	voiceNamePrefix?: string
}

export interface VoiceCloneResult {
	voiceId: string
	name?: string
	previewUrl?: string
	requiresVerification?: boolean
}

export interface VoiceDesignOptions {
	modelId: string
	voicePrompt: string
	previewText: string
	promptHash: string
	voiceNamePrefix?: string
}

export interface VoiceDesignResult {
	voiceId: string
	name?: string
	previewUrl?: string
}

export interface VoicePreviewOptions {
	modelId: string
	voicePrompt: string
	previewText: string
	previewCount?: string | number
}

export interface VoicePreviewResult {
	filePaths: string[]
}

export interface VoiceChangeOptions {
	voiceId: string
	modelId?: string
	audioBytes: ArrayBuffer
	filename?: string
	mimeType?: string
	outputFormat?: string
}

export interface AudioProvider {
	name: string
	generateAudio(prompt: string, options: { mode: AudioMode, modelId?: string, [k: string]: unknown }): Promise<GenerateAudioResult>
	checkStatus?(taskId: string, onProgress?: (phase: 'downloading') => void): Promise<GenerateAudioResult>
	listVoices?(options?: ListVoicesOptions): Promise<VoiceOption[]>
	cloneVoice?(options: VoiceCloneOptions): Promise<VoiceCloneResult>
	designVoice?(options: VoiceDesignOptions): Promise<VoiceDesignResult>
	generateVoicePreviews?(options: VoicePreviewOptions): Promise<VoicePreviewResult>
	changeVoice?(options: VoiceChangeOptions): Promise<GenerateAudioResult>
}
