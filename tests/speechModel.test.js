import { describe, it, expect } from "vitest";
import {
  WHISPER_MODEL_MB,
  createDownloadProgress,
  connectionProfile,
  hasWebSpeech,
  isWhisperReady,
  isWhisperDeclined,
  declineWhisperModel,
} from "../src/lib/utils/speech.js";

describe("speech model helpers", () => {
  it("advertises a realistic model size", () => {
    expect(WHISPER_MODEL_MB).toBeGreaterThan(10);
    expect(WHISPER_MODEL_MB).toBeLessThan(200);
  });

  it("starts at zero and ignores events without a file", () => {
    const track = createDownloadProgress(40);
    expect(track(null)).toBeNull();
    expect(track({ status: "initiate" })).toBeNull();
    expect(track({ status: "progress" })).toBeNull();
    expect(track({ status: "progress", file: "a.onnx", loaded: 0 })).toEqual({
      percent: 0,
      loadedMb: 0,
      totalMb: 40,
    });
  });

  it("adds bytes across files instead of restarting per file", () => {
    const track = createDownloadProgress(40);
    const mb = 1024 * 1024;
    expect(track({ status: "progress", file: "encoder.onnx", loaded: 10 * mb }).percent).toBe(25);
    // Second file starts at 0: the bar must not jump back to zero.
    const mid = track({ status: "progress", file: "decoder.onnx", loaded: 0 });
    expect(mid.percent).toBe(25);
    expect(mid.loadedMb).toBe(10);
    // Both files now counted together.
    const both = track({ status: "progress", file: "decoder.onnx", loaded: 10 * mb });
    expect(both.percent).toBe(50);
    expect(both.loadedMb).toBe(20);
  });

  it("never reports 100 while the model is still initialising", () => {
    const track = createDownloadProgress(40);
    const mb = 1024 * 1024;
    expect(track({ status: "progress", file: "a", loaded: 40 * mb }).percent).toBe(99);
    expect(track({ status: "progress", file: "a", loaded: 400 * mb }).percent).toBe(99);
  });

  it("counts a finished file at its full size", () => {
    const track = createDownloadProgress(40);
    const mb = 1024 * 1024;
    expect(track({ status: "done", file: "a", total: 20 * mb }).percent).toBe(50);
  });

  it("never counts the same file twice", () => {
    const track = createDownloadProgress(40);
    const mb = 1024 * 1024;
    track({ status: "progress", file: "a", loaded: 20 * mb });
    const again = track({ status: "progress", file: "a", loaded: 5 * mb });
    expect(again.percent).toBe(50);
  });

  it("reports an unknown connection when the browser exposes no hints", () => {
    const profile = connectionProfile();
    expect(profile).toMatchObject({ saveData: false, metered: false });
    expect(typeof profile.known).toBe("boolean");
  });

  it("has no speech engine and no loaded model in a bare test process", () => {
    expect(hasWebSpeech()).toBe(false);
    expect(isWhisperReady()).toBe(false);
  });

  it("remembers a decline so the prompt is not repeated", () => {
    expect(isWhisperDeclined()).toBe(false);
    declineWhisperModel();
    expect(isWhisperDeclined()).toBe(true);
  });
});
