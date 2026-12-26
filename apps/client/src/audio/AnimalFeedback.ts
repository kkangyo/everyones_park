import type { Vec2 } from "@park/shared";
import type { SoundId, SoundVoice } from "./ParkSound";

/** Character-centered radius for every animal sound and text effect (six tiles). */
export const ANIMAL_FEEDBACK_RANGE_PX = 192;
const MAX_VOICES = 4, SOUND_COOLDOWN_MS = 2500, POP_LIFETIME_MS = 1600;
export const ANIMAL_SOUND_FOR_FX = {
  meow: "catMeow", hungry: "catHungry", bark: "dogBark", howl: "dogHowl",
} as const satisfies Record<string, SoundId>;
type AnimalSoundId = (typeof ANIMAL_SOUND_FOR_FX)[keyof typeof ANIMAL_SOUND_FOR_FX];
/** Balance the supplied recordings: the hungry call is much quieter than the bark. */
export const ANIMAL_SOUND_VOLUME: Record<AnimalSoundId, number> = {
  catMeow: .75, catHungry: 2.8, dogBark: .45, dogHowl: .55,
};
const VISUALS: Record<string, { text: string; cls: string; h: number; dx?: number }> = {
  startle: { text: "!", cls: "ex", h: .9 },
  curious: { text: "?", cls: "q", h: .9 },
  heart: { text: "♥", cls: "heart", h: .95 },
  play: { text: "같이 놀자!", cls: "heart", h: .95 },
  sleep: { text: "z", cls: "zz", h: .7, dx: .25 },
  wake: { text: "💤!", cls: "ex", h: .85 },
};
interface Popup { remove(): void }
interface Pending { id: string; at: number; visual: typeof VISUALS[string] }
interface Voice { voice: SoundVoice; sound: AnimalSoundId }

/** Local presentation only: server events remain identical for all visitors. */
export class AnimalFeedback {
  private voices = new Map<string, Voice>();
  private lastSoundAt = new Map<string, number>();
  private pending: Pending[] = [];
  private popups: { id: string; expires: number; element: Popup }[] = [];
  constructor(
    private sound: { play(id: SoundId, volume: number): SoundVoice | undefined },
    private listener: () => Vec2 | null,
    private position: (id: string) => Vec2 | undefined,
    private show: (id: string, text: string, height: number, cls: string, dx?: number) => Popup,
  ) {}

  private volume(id: string): number {
    const listener = this.listener(), animal = this.position(id);
    if (!listener || !animal) return 0;
    const distance = Math.hypot(listener.x-animal.x,listener.y-animal.y);
    return Math.max(0,1-distance/ANIMAL_FEEDBACK_RANGE_PX) ** 1.2;
  }

  emit(id: string, kind: string, now = performance.now()): void {
    if (this.volume(id) <= 0) return;
    const sound = ANIMAL_SOUND_FOR_FX[kind as keyof typeof ANIMAL_SOUND_FOR_FX];
    const previous = this.voices.get(id);
    if (previous && ((sound && sound!==previous.sound) || ["purr","hiss","startle","heart","sleep","wake"].includes(kind))) {
      // Petting, sleep or a startled reaction supersedes an ongoing call.
      previous.voice.stop(); this.voices.delete(id);
    }
    if (sound) {
      const existing = this.voices.get(id);
      // Long clips, including hungry calls, finish before the same animal calls again.
      if (!existing?.voice.playing && now-(this.lastSoundAt.get(id) ?? -Infinity)>=SOUND_COOLDOWN_MS) {
        for (const [key, active] of this.voices) if (!active.voice.playing) this.voices.delete(key);
        if (this.voices.size < MAX_VOICES) {
          const voice = this.sound.play(sound,this.volume(id)*ANIMAL_SOUND_VOLUME[sound]);
          if (voice) { this.voices.set(id,{voice,sound}); this.lastSoundAt.set(id,now); }
        }
      }
    }
    // No meow/bark/howl/hiss/purr onomatopoeia; retain the other animal effects.
    if (kind === "purr") {
      for (let i=0;i<3;i++) this.pending.push({id,at:now+i*260,visual:{text:"♥",cls:"heart",h:.8,dx:.15+i*.12}});
    } else if (VISUALS[kind]) this.pending.push({id,at:now,visual:VISUALS[kind]});
  }

  update(now = performance.now()): void {
    for (const [id, active] of this.voices) {
      const volume = this.volume(id);
      if (!active.voice.playing || volume<=0) { active.voice.stop(); this.voices.delete(id); }
      else active.voice.setVolume(volume*ANIMAL_SOUND_VOLUME[active.sound]);
    }
    const pending = this.pending; this.pending = [];
    for (const event of pending) {
      // Check queued hearts again: the listener or animal may have moved or left.
      if (this.volume(event.id)<=0 || now-event.at>POP_LIFETIME_MS) continue;
      if (event.at>now) { this.pending.push(event); continue; }
      const v=event.visual;
      this.popups.push({id:event.id,expires:now+POP_LIFETIME_MS,element:this.show(event.id,v.text,v.h,v.cls,v.dx)});
    }
    this.popups = this.popups.filter(p => {
      if (now>=p.expires || this.volume(p.id)<=0) { p.element.remove(); return false; }
      return true;
    });
  }

  forget(id: string): void {
    this.voices.get(id)?.voice.stop(); this.voices.delete(id); this.lastSoundAt.delete(id);
    this.pending = this.pending.filter(p=>p.id!==id);
    this.popups = this.popups.filter(p=>{if(p.id!==id)return true;p.element.remove();return false;});
  }
}
