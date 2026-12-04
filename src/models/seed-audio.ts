import type { ModelConfig } from './types'

export const SEED_AUDIO_SAMPLE_RATES = ['8000', '16000', '24000', '32000', '44100', '48000']
export const SEED_AUDIO_TARGET_LANGUAGES = [
	['en', 'English'], ['zh', 'Chinese'], ['ja', 'Japanese'], ['ko', 'Korean'], ['de', 'German'], ['fr', 'French'],
	['pt-BR', 'Portuguese (Brazil)'], ['th', 'Thai'], ['id', 'Indonesian'], ['vi', 'Vietnamese'], ['ms', 'Malay'],
	['fil', 'Filipino'], ['it', 'Italian'], ['ru', 'Russian'], ['nl', 'Dutch'], ['pl', 'Polish'], ['tr', 'Turkish'],
	['sv', 'Swedish'], ['es-ES', 'Spanish (Spain)'], ['es-MX', 'Spanish (Mexico)'], ['ar', 'Arabic'],
	['pt-PT', 'Portuguese (Portugal)'], ['fi', 'Finnish'], ['da', 'Danish'], ['no', 'Norwegian'], ['cs', 'Czech'],
	['hu', 'Hungarian'], ['el', 'Greek'], ['ro', 'Romanian'], ['hi', 'Hindi'],
]

export const seedAudio15: ModelConfig = {
	id: 'seed-audio-1.5',
	name: 'Seed Audio 1.5',
	type: 'audio',
	supportedProviders: {
		byteplus: { apiModelId: 'dola-seed-audio-1-5-261128', editableApiModelId: true },
		svnewapi: { apiModelId: 'sv-seed-audio-1.5' },
	},
	modes: ['tts', 'video-dubbing', 'stem-separation'],
	params: [
		{
			id: 'output_format', label: 'Format', type: 'select', default: 'wav',
			options: [{ label: 'WAV', value: 'wav' }, { label: 'MP3', value: 'mp3' }],
		},
		{
			id: 'sample_rate', label: 'Sample rate', type: 'select', default: '44100',
			options: SEED_AUDIO_SAMPLE_RATES.map(value => ({ value, label: `${Number(value) / 1000} kHz` })),
		},
		{ id: 'speech_rate', label: 'Speech rate', type: 'range', modes: ['tts'], min: -50, max: 100, step: 1, default: 0 },
		{ id: 'loudness_rate', label: 'Loudness', type: 'range', modes: ['tts'], min: -50, max: 100, step: 1, default: 0 },
		{ id: 'pitch_rate', label: 'Pitch', type: 'range', modes: ['tts'], min: -12, max: 12, step: 1, default: 0 },
		{
			id: 'target_language', label: 'Target language', type: 'select', modes: ['video-dubbing'], default: 'en',
			options: SEED_AUDIO_TARGET_LANGUAGES.map(([value, label]) => ({ value, label })),
		},
	],
}
