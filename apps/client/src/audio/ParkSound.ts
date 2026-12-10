import { MUSIC, SOUNDS } from "../assets";

export type SoundId = keyof typeof SOUNDS;
export interface SoundVoice {
  readonly playing: boolean;
  setVolume(volume: number): void;
  stop(): void;
}
type MusicZone = "field" | "snow";

/** 조리 소리가 커지고 작아지는 빠르기 (초당 변화량) */
const SIZZLE_FADE_PER_SEC = 1.5;
/** 배경 음악 크기 (전체 소리 크기에 곱해진다) */
const MUSIC_VOLUME = 0.45;
/** 구역이 바뀔 때 음악이 작아졌다가(바꾸고) 다시 커지는 시간 (초) */
const MUSIC_FADE_SEC = 1.2;

/**
 * 3D 화면 소리 (6-2, Web Audio).
 * 브라우저는 사용자가 누르기 전에 소리를 막으므로, 첫 클릭·터치·키 입력 때 오디오를 만들고 소리 파일을 받는다
 * (그 전에는 AudioContext 를 만들지 않아 자동재생 경고도 없다). 조리 소리 반복·배경 음악은 start() 를 부른 뒤(공원 입장)부터.
 * 배경 음악은 <audio> 하나로 지금 곡만 흘려받는다. 공원에서는 MUSIC.field 를 무작위로 이어 틀고, 눈 놀이 구역에서는 MUSIC.snow 를 반복.
 * 구역이 바뀌면 작아졌다가 곡을 바꾸고 다시 커진다 (경계를 잠깐 들락거리면 곡은 그대로 두고 작아졌다 커지기만)
 */
export class ParkSound {
  private ctx?: AudioContext;
  private master?: GainNode;
  private sizzleGain?: GainNode;
  private music?: HTMLAudioElement;
  private musicGain?: GainNode;
  private musicZone?: MusicZone;
  private musicFade = 0;
  private lastField = "";
  private musicBroken = false;
  private readonly buffers = new Map<SoundId, AudioBuffer>();
  private wanted = false;
  private looping = false;
  private sizzle = 0;
  private volume = 1;
  private muted = false;

  constructor() {
    const unlock = () => {
      for (const ev of EVENTS) removeEventListener(ev, unlock, true);
      void this.unlock();
    };
    for (const ev of EVENTS) addEventListener(ev, unlock, true);
  }

  /** 공원에 들어감: 조리 소리 반복·배경 음악 시작 (소리가 아직 막혀 있으면 풀릴 때) */
  start(): void {
    this.wanted = true;
    this.startLoops();
  }

  /** 전체 소리 크기 0–1 과 음소거 */
  setVolume(volume: number, muted: boolean): void {
    this.volume = volume;
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : volume;
  }

  /** 매 프레임: 조리 소리 목표 크기 (0–1) 쪽으로 천천히 */
  updateSizzle(target: number, dtSec: number): void {
    const step = SIZZLE_FADE_PER_SEC * dtSec;
    this.sizzle += Math.max(-step, Math.min(step, target - this.sizzle));
    if (this.sizzleGain) this.sizzleGain.gain.value = this.sizzle;
  }

  /** 매 프레임: 눈 놀이 구역이면 그 곡으로, 아니면 공원 곡으로 (구역이 바뀌면 작아졌다가 바꾼다) */
  updateMusic(inSnowZone: boolean, dtSec: number): void {
    const music = this.music;
    if (!music || !this.musicGain || !this.wanted) return;
    // 음소거 중에는 멈춰서 받지도 않는다
    if (this.muted || this.volume === 0) { if (!music.paused) music.pause(); return; }
    const want: MusicZone = inSnowZone ? "snow" : "field";
    if (this.musicZone !== want) {
      this.musicFade = Math.max(0, this.musicFade - dtSec / MUSIC_FADE_SEC);
      if (this.musicFade === 0) this.cue(want);
    } else this.musicFade = Math.min(1, this.musicFade + dtSec / MUSIC_FADE_SEC);
    if (music.paused && this.musicZone && !this.musicBroken) music.play().catch(() => {});
    this.musicGain.gain.value = MUSIC_VOLUME * this.musicFade;
  }

  play(id: SoundId, volume: number): SoundVoice | undefined {
    const buffer = this.buffers.get(id), ctx = this.ctx;
    if (!ctx || !this.master || !buffer || ctx.state !== "running") return;
    const src = ctx.createBufferSource(), gain = ctx.createGain();
    let playing = true;
    gain.gain.value = volume;
    src.buffer = buffer;
    src.connect(gain).connect(this.master);
    src.onended = () => { playing = false; src.disconnect(); gain.disconnect(); };
    src.start();
    return {
      get playing() { return playing; },
      setVolume(value) { if (playing) gain.gain.setTargetAtTime(Math.max(0, value), ctx.currentTime, .04); },
      stop() {
        if (!playing) return;
        playing = false;
        gain.gain.cancelScheduledValues(ctx.currentTime);
        gain.gain.setTargetAtTime(0, ctx.currentTime, .01);
        src.stop(ctx.currentTime + .04);
      },
    };
  }

  private async unlock(): Promise<void> {
    try {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);
      this.setupMusic(this.ctx, this.master);
      const ctx = this.ctx;
      await Promise.all(
        (Object.keys(SOUNDS) as SoundId[]).map(async (id) => {
          try {
            const response = await fetch(`/${SOUNDS[id].url}`);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            this.buffers.set(id, await ctx.decodeAudioData(await response.arrayBuffer()));
          } catch (err) { console.warn(`[sound] ${id} 소리를 받지 못함`, err); }
        }),
      );
      this.startLoops();
    } catch (err) {
      console.warn("[sound] 소리를 켜지 못함", err);
    }
  }

  /**
   * 배경 음악 <audio> 를 Web Audio 에 이어 전체 소리 크기를 따르게 한다.
   * 첫 입력 처리 중(await 전)에 한 번 재생을 걸어야 휴대폰 브라우저가 나중의 재생도 막지 않는다
   */
  private setupMusic(ctx: AudioContext, master: GainNode): void {
    const music = (this.music = new Audio());
    music.preload = "auto";
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0;
    ctx.createMediaElementSource(music).connect(this.musicGain).connect(master);
    // 공원 곡이 끝나면 다른 곡을 무작위로
    music.addEventListener("ended", () => { if (this.musicZone === "field") this.cue("field"); });
    // 받지 못한 곡은 매 프레임 다시 조르지 않고, 조금 쉬었다가 (공원이면 다른 곡으로) 다시 건다
    music.addEventListener("error", () => {
      console.warn("[sound] 배경 음악을 받지 못함", music.src);
      if (this.musicBroken) return;
      this.musicBroken = true;
      setTimeout(() => { this.musicBroken = false; if (this.musicZone) this.cue(this.musicZone); }, 5000);
    });
    this.cue("field");
    if (!this.wanted) music.pause();
  }

  /** 구역의 곡을 건다. 공원 곡은 바로 전 곡이 아닌 것 중 무작위 */
  private cue(zone: MusicZone): void {
    const music = this.music;
    if (!music) return;
    let url: string = MUSIC.snow;
    if (zone === "field") {
      const pool = MUSIC.field.filter((u) => u !== this.lastField);
      url = this.lastField = pool[Math.floor(Math.random() * pool.length)] ?? MUSIC.field[0];
    }
    this.musicZone = zone;
    music.loop = zone === "snow";
    music.src = "/" + encodeURI(url);
    music.play().catch(() => {});
  }

  private startLoops(): void {
    const ctx = this.ctx;
    const sizzle = this.buffers.get("sizzle");
    if (!this.wanted || this.looping || !ctx || !this.master || !sizzle) return;
    this.looping = true;
    const loop = (buffer: AudioBuffer, volume: number) => {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buffer;
      src.loop = true;
      gain.gain.value = volume;
      src.connect(gain).connect(this.master!);
      src.start();
      return gain;
    };
    this.sizzleGain = loop(sizzle, this.sizzle);
  }
}

const EVENTS = ["pointerdown", "keydown", "touchend"] as const;
