// The recorded-to-file sounds the game ships with, unpacked from the page itself so nothing has to be fetched.
import { FILES } from './sounds/index.ts';
export async function sample(ctx: AudioContext, name: string): Promise<AudioBuffer> {
  if (!FILES[name]) throw new Error(`No sound called ${name}`);
  const text = atob(FILES[name]), bytes = new Uint8Array(text.length); for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return tighten(ctx, await ctx.decodeAudioData(bytes.buffer));
}
/** Some browsers leave the MP3 encoder's silence in front (up to 50 ms), which would make every shot feel late. */
function tighten(ctx: AudioContext, b: AudioBuffer): AudioBuffer {
  const d = b.getChannelData(0); let peak = 0; for (const v of d) peak = Math.max(peak, Math.abs(v));
  const at = Math.max(0, d.findIndex((v) => Math.abs(v) > peak * 0.03) - 24); if (!at) return b;
  const o = ctx.createBuffer(b.numberOfChannels, b.length - at, b.sampleRate); for (let c = 0; c < b.numberOfChannels; c++) o.copyToChannel(b.getChannelData(c).subarray(at), c); return o;
}
