export interface Caption {
  start: number;
  end: number;
  text: string;
}

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/;

function parseTime(value: string): number | null {
  const match = TIME.exec(value);
  if (!match) return null;
  return (
    Number(match[1] ?? 0) * 3600 +
    Number(match[2]) * 60 +
    Number(match[3]) +
    Number((match[4] ?? '0').padEnd(3, '0')) / 1000
  );
}

/** Reads both .srt and .vtt; broken cues are skipped. */
export function parseCaptions(source: string): Caption[] {
  const captions: Caption[] = [];
  for (const block of source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/)) {
    const lines = block.split('\n');
    const timing = lines.findIndex((line) => line.includes('-->'));
    if (timing < 0) continue;
    const [from = '', to = ''] = (lines[timing] ?? '').split('-->');
    const start = parseTime(from);
    const end = parseTime(to);
    const text = lines
      .slice(timing + 1)
      .join('\n')
      .replace(/<[^>]*>|\{\\[^}]*\}/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .trim();
    if (start !== null && end !== null && end > start && text) captions.push({ start, end, text });
  }
  return captions.sort((a, b) => a.start - b.start);
}

function formatTime(seconds: number, separator: ',' | '.'): string {
  const total = Math.round(Math.max(0, seconds) * 1000);
  const pad = (value: number, length = 2) => String(value).padStart(length, '0');
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor(total / 60_000) % 60;
  return `${pad(hours)}:${pad(minutes)}:${pad(Math.floor(total / 1000) % 60)}${separator}${pad(total % 1000, 3)}`;
}

export function formatCaptions(captions: readonly Caption[], format: 'srt' | 'vtt'): string {
  const separator = format === 'srt' ? ',' : '.';
  const body = [...captions]
    .sort((a, b) => a.start - b.start)
    .map(({ start, end, text }, index) => {
      const cue = text.replace(/\n{2,}/g, '\n');
      return `${index + 1}\n${formatTime(start, separator)} --> ${formatTime(end, separator)}\n${cue}\n`;
    })
    .join('\n');
  return format === 'vtt' ? `WEBVTT\n\n${body}` : body;
}
