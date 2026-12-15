export const editorFonts = [
  { family: 'Akbar', stack: 'Akbar, sans-serif' },
  { family: 'Futurama Bold', stack: '"Futurama Bold", sans-serif' },
  { family: 'Helvetica Neue LT', stack: '"Helvetica Neue LT", sans-serif' },
];

const [akbar, futuramaBold] = editorFonts;
const captionStyle = {
  allCaps: true,
  bold: false,
  align: 'center',
  verticalAlign: 'bottom',
  color: '#ffffff',
  outlineColor: '#1e2430',
  outline: 2.5,
  shadow: 0,
};

export const textPresets = {
  classic: { label: 'CLASSIC', style: { font: 'Anton, Impact, "Arial Black", sans-serif', bold: true, color: '#ffffff', outline: 2.5, shadow: 5 } },
  subtitles: { label: 'Subtitles', style: { font: '"DM Sans", sans-serif', bold: true, color: '#ffffff', outline: 0, shadow: 8 } },
  captions: { label: 'Closed Captions', style: { font: '"Courier New", monospace', bold: true, color: '#ffffff', outline: 0, shadow: 16 } },
  frinkiac: { label: 'frinkiac', style: { ...captionStyle, font: akbar.stack } },
  morbotron: { label: 'morbotron', style: { ...captionStyle, font: futuramaBold.stack } },
};
