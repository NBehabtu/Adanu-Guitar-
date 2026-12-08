/* Lesson content. frets: low E -> high E, -1 = don't play (X). fingers: 1 index, 2 middle, 3 ring, 4 pinky. */
(function (root) {
  'use strict';
  const CHORDS = {
    'Em':     { frets: [0, 2, 2, 0, 0, 0],  fingers: [0, 2, 3, 0, 0, 0], pcs: [4, 7, 11], nick: 'E minor',
                tip: 'Two fingers side by side on fret 2. Strum all six strings.' },
    'D6sus2': { frets: [-1, -1, 0, 2, 0, 0], fingers: [0, 0, 0, 1, 0, 0], pcs: [2, 4, 9, 11], nick: 'the one-finger chord',
                tip: 'Just one finger on the G string, fret 2. Start your strum on the D string — skip the two thick strings.' },
    'A7':     { frets: [-1, 0, 2, 0, 2, 0],  fingers: [0, 0, 2, 0, 3, 0], pcs: [9, 1, 4, 7], nick: 'A seven',
                tip: 'Two fingers on fret 2, with an open string between them. Skip the thickest string.' },
    'Fmaj7':  { frets: [-1, -1, 3, 2, 1, 0], fingers: [0, 0, 3, 2, 1, 0], pcs: [5, 9, 0, 4], nick: 'F major seven',
                tip: 'A staircase: fingers 3-2-1 on frets 3-2-1. Top string rings open. Skip the two thick strings.' },
    'Cmaj7':  { frets: [-1, 3, 2, 0, 0, 0],  fingers: [0, 3, 2, 0, 0, 0], pcs: [0, 4, 7, 11], nick: 'C major seven',
                tip: 'Like C, but lift your first finger off. Skip the thickest string.' },
    'C':      { frets: [-1, 3, 2, 0, 1, 0],  fingers: [0, 3, 2, 0, 1, 0], pcs: [0, 4, 7], nick: 'C major',
                tip: 'Three fingers in a diagonal line. Skip the thickest string.' },
    'G':      { frets: [3, 2, 0, 0, 0, 3],   fingers: [2, 1, 0, 0, 0, 3], pcs: [7, 11, 2], nick: 'G major',
                tip: 'Big stretch: two fingers on the thick strings, one on the thinnest. All six strings ring.' },
    'Dm7':    { frets: [-1, -1, 0, 2, 1, 1], fingers: [0, 0, 0, 2, 1, 1], pcs: [2, 5, 9, 0], nick: 'D minor seven',
                tip: 'Lay finger 1 flat across the two thinnest strings at fret 1. Skip the two thick strings.' },
    'Cadd9':  { frets: [-1, 3, 2, 0, 3, 3],  fingers: [0, 2, 1, 0, 3, 4], pcs: [0, 2, 4, 7], nick: 'C add nine',
                tip: 'Fingers 3 and 4 sit side by side on fret 3 of the two thinnest strings.' },
    'A7sus4': { frets: [-1, 0, 2, 0, 3, 0],  fingers: [0, 0, 1, 0, 3, 0], pcs: [9, 2, 4, 7], nick: 'A seven sus four',
                tip: 'Comes right before A7 in the song: move one finger from fret 3 to fret 2.' },
    'Am':     { frets: [-1, 0, 2, 2, 1, 0],  fingers: [0, 0, 2, 3, 1, 0], pcs: [9, 0, 4], nick: 'A minor',
                tip: 'Same shape as E major, moved over one string.' },
    'D':      { frets: [-1, -1, 0, 2, 3, 2], fingers: [0, 0, 0, 1, 3, 2], pcs: [2, 6, 9], nick: 'D major',
                tip: 'A little triangle on the three thinnest strings.' },
    'E':      { frets: [0, 2, 2, 1, 0, 0],   fingers: [0, 2, 3, 1, 0, 0], pcs: [4, 8, 11], nick: 'E major',
                tip: 'E minor plus finger 1 on the G string, fret 1.' },
    'A':      { frets: [-1, 0, 2, 2, 2, 0],  fingers: [0, 0, 1, 2, 3, 0], pcs: [9, 1, 4], nick: 'A major',
                tip: 'Three fingers squeezed into fret 2. Keep the top string ringing.' },
    'Dm':     { frets: [-1, -1, 0, 2, 3, 1], fingers: [0, 0, 0, 2, 3, 1], pcs: [2, 5, 9], nick: 'D minor',
                tip: 'Like D, but the thinnest string goes down to fret 1.' },
    'G7':     { frets: [3, 2, 0, 0, 0, 1],   fingers: [3, 2, 0, 0, 0, 1], pcs: [7, 11, 2, 5], nick: 'G seven',
                tip: 'Like G, but the thinnest string is at fret 1.' },
    'E5':     { frets: [0, 2, 2, -1, -1, -1], fingers: [0, 1, 2, 0, 0, 0], pcs: [4, 11], nick: 'E power chord',
                tip: 'Rock sound! Only the three thickest strings. Rest your strumming hand on the others.' },
    'A5':     { frets: [-1, 0, 2, 2, -1, -1], fingers: [0, 0, 1, 2, 0, 0], pcs: [9, 4], nick: 'A power chord',
                tip: 'Same shape as E5, one string over.' },
    'D5':     { frets: [-1, -1, 0, 2, 3, -1], fingers: [0, 0, 0, 1, 3, 0], pcs: [2, 9], nick: 'D power chord',
                tip: 'Three strings only: D, G and B.' },
    'G5':     { frets: [3, 5, 5, -1, -1, -1], fingers: [1, 3, 4, 0, 0, 0], pcs: [7, 2], nick: 'G power chord',
                tip: 'The classic shape: finger 1 on fret 3, fingers 3 and 4 two frets up.' },
    'C5':     { frets: [-1, 3, 5, 5, -1, -1], fingers: [0, 1, 3, 4, 0, 0], pcs: [0, 7], nick: 'C power chord',
                tip: 'Same shape as G5, moved over one string.' }
  };

  const CHORD_GROUPS = [
    { id: 'first', title: 'First chords', blurb: 'Easiest shapes. Start here.', chords: ['Em', 'D6sus2', 'A7', 'Fmaj7', 'Cmaj7'] },
    { id: 'song', title: 'For “From the Start”', blurb: 'Every chord in the song.', chords: ['Fmaj7', 'D6sus2', 'Cmaj7', 'Em', 'A7', 'C', 'Dm7', 'G', 'Cadd9', 'A7sus4'] },
    { id: 'power', title: 'Power chords', blurb: 'Two-note rock chords. Great with a little crunch.', chords: ['E5', 'A5', 'D5', 'G5', 'C5'] },
    { id: 'classic', title: 'Classic chords', blurb: 'The ones in a million songs.', chords: ['C', 'G', 'D', 'Am', 'Em', 'E', 'A', 'Dm', 'G7'] }
  ];

  // Good Kid's cover of Laufey's "From the Start", capo on fret 1, played with C-family shapes.
  // Chord order from a fan chord chart; bar lengths simplified for practice.
  const b = (...c) => c; // one bar
  const VERSE = [b('Fmaj7'), b('D6sus2'), b('Cmaj7'), b('Cmaj7'), b('Fmaj7'), b('D6sus2'), b('Cmaj7'), b('Cmaj7'),
                 b('Fmaj7'), b('D6sus2'), b('Em'), b('A7'), b('Fmaj7'), b('D6sus2')];
  const CHORUS = [b('Dm7'), b('G'), b('Cadd9'), b('A7sus4', 'A7'), b('Dm7'), b('G'), b('Em'), b('A7'),
                  b('Fmaj7'), b('D6sus2'), b('Cmaj7'), b('Cmaj7')];
  const SONG = {
    title: 'From the Start',
    artist: 'Good Kid (Laufey cover)',
    capo: 1,
    recordBpm: 93,
    listen: 'https://soundcloud.com/goodkidband/from-the-start',
    sections: [
      { id: 'intro', name: 'Intro', bars: [b('Fmaj7'), b('D6sus2'), b('Cmaj7'), b('Cmaj7')] },
      { id: 'verse1', name: 'Verse 1', bars: VERSE },
      { id: 'verse2', name: 'Verse 2', bars: VERSE },
      { id: 'chorus1', name: 'Chorus', bars: CHORUS },
      { id: 'interlude', name: 'Interlude', bars: [b('Fmaj7'), b('D6sus2'), b('C'), b('C'), b('Fmaj7'), b('D6sus2'), b('C'), b('C'),
                                                   b('Fmaj7'), b('D6sus2'), b('Em'), b('A7'), b('Fmaj7'), b('D6sus2')] },
      { id: 'verse3', name: 'Verse 3', bars: VERSE },
      { id: 'chorus2', name: 'Chorus', bars: CHORUS },
      { id: 'outro', name: 'Outro', bars: [b('Fmaj7'), b('D6sus2'), b('Em'), b('A7'), b('Fmaj7'), b('D6sus2'), b('Cmaj7'), b('Cmaj7')] }
    ]
  };

  // 8 slots per bar (eighth notes). 'D' down, 'U' up, '' rest.
  const STRUMS = [
    { id: 'one', name: 'One big strum', pattern: ['D', '', '', '', '', '', '', ''], note: 'Strum once, let it ring. Best for learning the changes.' },
    { id: 'four', name: 'Four downs', pattern: ['D', '', 'D', '', 'D', '', 'D', ''], note: 'Down on every beat: 1, 2, 3, 4.' },
    { id: 'eighths', name: 'Down-up', pattern: ['D', 'U', 'D', 'U', 'D', 'U', 'D', 'U'], note: 'Keep your arm swinging like a pendulum.' },
    { id: 'groove', name: 'Groove', pattern: ['D', '', 'D', 'U', '', 'U', 'D', 'U'], note: 'Down, down-up, up-down-up. Keep the arm moving on the gaps, just miss the strings.' }
  ];

  // Note trainer levels: [stringIndex, fret] positions (0 = low E).
  const pos = (s, frets) => frets.map(f => [s, f]);
  const NOTE_LEVELS = [
    { id: 'open', name: 'Open strings', positions: [0, 1, 2, 3, 4, 5].map(s => [s, 0]) },
    { id: 'lowE', name: 'Low E string', positions: pos(0, [0, 1, 3, 5]) },
    { id: 'A', name: 'A string', positions: pos(1, [0, 2, 3, 5]) },
    { id: 'DG', name: 'D + G strings', positions: [...pos(2, [0, 2, 3]), ...pos(3, [0, 2])] },
    { id: 'BE', name: 'B + high E', positions: [...pos(4, [0, 1, 3]), ...pos(5, [0, 1, 3])] },
    { id: 'all', name: 'Everything (frets 0–3)', positions: [...pos(0, [0, 1, 3]), ...pos(1, [0, 2, 3]), ...pos(2, [0, 2, 3]),
                                                       ...pos(3, [0, 2]), ...pos(4, [0, 1, 3]), ...pos(5, [0, 1, 3])] }
  ];

  const api = { CHORDS, CHORD_GROUPS, SONG, STRUMS, NOTE_LEVELS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GData = api;
})(typeof window !== 'undefined' ? window : globalThis);
