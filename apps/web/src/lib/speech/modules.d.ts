// Just what the app uses of Kokoro's browser build (vite.config.ts aliases it).
declare module 'kokoro-web' {
  export interface KokoroVoice {
    name: string
    language: string
    gender: string
    traits?: string
    targetQuality?: string
    overallGrade?: string
  }
  export class KokoroTTS {
    static from_pretrained(
      model: string,
      options?: { dtype?: 'fp32' | 'fp16' | 'q8' | 'q4' | 'q4f16'; device?: 'wasm' | 'webgpu' | null; progress_callback?: (p: { status: string; file?: string; progress?: number }) => void },
    ): Promise<KokoroTTS>
    get voices(): Record<string, KokoroVoice>
    generate(text: string, options?: { voice?: string; speed?: number }): Promise<{ audio: Float32Array; sampling_rate: number }>
  }
}

declare module 'speech-rule-engine' {
  export function setupEngine(options: Record<string, unknown>): Promise<void>
  export function engineReady(): Promise<void>
  export function toSpeech(mathml: string): string
}
