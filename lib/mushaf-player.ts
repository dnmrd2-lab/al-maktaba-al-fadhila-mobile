import {createAudioPlayer, type AudioPlayer} from 'expo-audio';
import {resolveAyahAudio, type AyahSegment} from './mushaf-audio';
export type PlayerSnapshot = {queue: string[]; index: number; playing: boolean; buffering: boolean; repeatAyah: boolean; error: boolean};
let player: AudioPlayer | null = null;
let state: PlayerSnapshot = {queue: [], index: -1, playing: false, buffering: false, repeatAyah: false, error: false};
let ticket = 0, reciter = 7;
let track: AyahSegment | null = null;
let currentUri = '';
let advancing = false;
const listeners = new Set<(s: PlayerSnapshot) => void>();
const update = (change: Partial<PlayerSnapshot>) => {state = {...state, ...change}; for (const f of listeners) f(state);};
export const getPlayerSnapshot = () => state;
export function subscribePlayer(f: (s: PlayerSnapshot) => void) {listeners.add(f); f(state); return () => {listeners.delete(f);};}

function ensurePlayer() {
  if (player) return player;
  player = createAudioPlayer(null, {updateInterval: 100});
  player.addListener('playbackStatusUpdate', ({playing, isBuffering, didJustFinish, currentTime}) => {
    if (!track || advancing || state.index < 0) return;
    if (didJustFinish || (playing && currentTime >= track.end)) {
      if (state.repeatAyah) void playAt(state.index);
      else if (state.index + 1 < state.queue.length) void playAt(state.index + 1);
      else void stopPlayback();
    } else if (playing !== state.playing || isBuffering !== state.buffering) update({playing, buffering: isBuffering});
  });
  return player;
}
async function playAt(index: number) {
  const request = ++ticket;
  advancing = true;
  track = null;
  player?.pause();
  update({index, buffering: true, playing: false, error: false});
  try {
    const segment = await resolveAyahAudio(reciter, state.queue[index]);
    if (request !== ticket) return;
    const p = ensurePlayer();
    if (segment.uri !== currentUri) {
      p.replace({uri: segment.uri});
      currentUri = segment.uri;
    }
    for (let i = 0; !p.isLoaded && i < 80 && request === ticket; i++) await new Promise(r => setTimeout(r, 100));
    if (request !== ticket) return;
    if (!p.isLoaded) throw new Error('audio not ready');
    await p.seekTo(segment.start, 0, 0);
    if (request !== ticket) return;
    track = segment;
    advancing = false;
    p.play();
    update({buffering: false});
  } catch {
    if (request !== ticket) return;
    await stopPlayback();
    currentUri = '';
    update({error: true});
  }
}
export async function playAyahs(keys: string[], index: number, reciterId: number) {
  if (!keys[index]) return;
  reciter = reciterId;
  update({queue: keys, repeatAyah: false});
  await playAt(index);
}
export async function pausePlayback() {player?.pause(); update({playing: false});}
export async function resumePlayback() {if (track) player?.play(); else if (state.index >= 0) await playAt(state.index);}
export async function stopPlayback() {++ticket; track = null; advancing = false; player?.pause(); update({queue: [], index: -1, playing: false, buffering: false, error: false});}
export async function nextAyah() {if (state.index + 1 < state.queue.length) await playAt(state.index + 1);}
export async function prevAyah() {if (state.index > 0) await playAt(state.index - 1);}
export function setRepeatAyah(value: boolean) {update({repeatAyah: value});}
