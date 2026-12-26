const base = import.meta.env?.BASE_URL ?? '/';
const file = (id, ext) => `${base}films/${id}.${ext}`;

// paper: the ticket stock for this film. neon/mood relight the hall.
export const FILMS = [
  { id: 'orbit', title: 'Monsoon Orbit', line: 'A ferryman rows across a flooded moon to deliver one last letter.',
    facts: ['2 h 11 min', 'Tamil, English subtitles', 'UA 13+'], paper: '#a9d8c4', neon: '#8be6ff', mood: '#0f86b8' },
  { id: 'lamp', title: 'The Last Lamplighter', line: 'The city has forgotten the dark. One old man still walks out to meet it.',
    facts: ['1 h 48 min', 'Hindi, English subtitles', 'U'], paper: '#f2cf73', neon: '#ffbe73', mood: '#5a3fd0' },
  { id: 'salt', title: 'Salt and Thunder', line: 'The night mail has eight coaches, one storm and no brakes.',
    facts: ['2 h 02 min', 'Kannada, English subtitles', 'UA 16+'], paper: '#f3b2ab', neon: '#ff9b86', mood: '#c22f68' },
].map(f => ({ ...f, video: file(f.id, 'mp4'), poster: file(f.id, 'jpg') }));

export const TIMES = { smg: ['10:50', '14:10', '17:50', '21:30'], prism: ['11:15', '14:40', '18:20', '21:50'], grand: ['10:30', '13:45', '17:30', '21:00'] };
