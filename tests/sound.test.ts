import { describe, expect, it } from 'vitest';
import { channelOf, DEFAULT_PREFS, parsePrefs, SOUND_FILES, soundForLogEntry, soundsForNewEntries, type SoundName } from '../src/ui/sound';
import type { LogEntry } from '../src/sim/log';

const entry = (id: number, cat: LogEntry['cat'], sev: LogEntry['sev'], title: string): LogEntry => ({
  id, t: 0, cat, sev, title, text: '', count: 1,
});

describe('sound for log entries', () => {
  it('plays the explicit sound for known titles', () => {
    expect(soundForLogEntry(entry(1, 'damage', 'danger', 'Hull breach'))).toBe('hiss');
    expect(soundForLogEntry(entry(2, 'event', 'danger', 'Fire'))).toBe('fire');
    expect(soundForLogEntry(entry(3, 'job', 'info', 'Cable repaired'))).toBe('sparks');
    expect(soundForLogEntry(entry(4, 'event', 'info', 'Goal reached'))).toBe('chime');
  });

  it('falls back to the severity for titles it does not know', () => {
    expect(soundForLogEntry(entry(1, 'system', 'danger', 'Something new'))).toBe('alarm');
    expect(soundForLogEntry(entry(2, 'system', 'warn', 'Machine broke'))).toBe('warning');
  });

  it('is silent for info entries it does not know and for day markers', () => {
    expect(soundForLogEntry(entry(1, 'system', 'info', 'Maintenance due'))).toBeNull();
    expect(soundForLogEntry(entry(2, 'day', 'info', 'Day 3'))).toBeNull();
  });

  it('plays a hurt sound for crew injuries and a death sound for deaths', () => {
    expect(soundForLogEntry(entry(1, 'crew', 'warn', 'Ada burned'))).toBe('hurt');
    expect(soundForLogEntry(entry(2, 'crew', 'danger', 'Ada collapsed'))).toBe('hurt');
    expect(soundForLogEntry(entry(3, 'death', 'danger', 'Ada died'))).toBe('death');
    expect(soundForLogEntry(entry(4, 'death', 'danger', 'All crew lost'))).toBe('death');
  });

  it('only returns sounds that have a file', () => {
    const titles = [
      entry(1, 'damage', 'danger', 'Hull breach'), entry(2, 'event', 'danger', 'Fire'),
      entry(3, 'crew', 'warn', 'Ada burned'), entry(4, 'death', 'danger', 'Ada died'),
      entry(5, 'system', 'danger', 'Other'), entry(6, 'system', 'warn', 'Other'),
    ];
    for (const e of titles) {
      const n = soundForLogEntry(e);
      if (n) expect(SOUND_FILES[n as SoundName]).toMatch(/\.ogg$/);
    }
  });
});

describe('new log entries', () => {
  const log = [entry(1, 'system', 'info', 'New game'), entry(2, 'event', 'danger', 'Fire'), entry(3, 'damage', 'danger', 'Hull breach')];

  it('returns the sounds after the last id, and the new last id', () => {
    expect(soundsForNewEntries(log, 1)).toEqual({ names: ['fire', 'hiss'], lastId: 3 });
  });

  it('plays nothing when there is nothing new', () => {
    expect(soundsForNewEntries(log, 3)).toEqual({ names: [], lastId: 3 });
  });

  it('follows a new log whose ids start again, without playing its history', () => {
    expect(soundsForNewEntries([entry(1, 'event', 'danger', 'Fire')], 50)).toEqual({ names: [], lastId: 1 });
  });
});

describe('sound preferences', () => {
  it('uses the defaults when nothing is saved', () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
  });

  it('reads a saved mute and the three levels', () => {
    expect(parsePrefs('{"muted":true,"master":0.2,"sfx":0.4,"ui":0.9}')).toEqual({ muted: true, master: 0.2, sfx: 0.4, ui: 0.9 });
  });

  it('migrates the old single volume to the master level', () => {
    expect(parsePrefs('{"muted":true,"volume":0.2}')).toEqual({ muted: true, master: 0.2, sfx: 1, ui: 1 });
  });

  it('sends interface sounds to the UI channel and the rest to effects', () => {
    expect(channelOf('click')).toBe('ui');
    expect(channelOf('tick')).toBe('ui');
    expect(channelOf('error')).toBe('ui');
    expect(channelOf('chime')).toBe('ui');
    expect(channelOf('alarm')).toBe('sfx');
  });

  it('clamps the levels and ignores broken data', () => {
    expect(parsePrefs('{"master":7}').master).toBe(1);
    expect(parsePrefs('{"sfx":-1}').sfx).toBe(0);
    expect(parsePrefs('not json')).toEqual(DEFAULT_PREFS);
  });
});
