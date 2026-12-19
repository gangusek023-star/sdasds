import { memo, useEffect, useRef } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import type { Clip, MediaAsset, TimedClip } from '@/types/editor';
import { isTimedClip, sourceTimeAt } from '@/utils/clips';

interface ContentProps {
  clip: Clip;
  scale: number;
  height: number;
  /** Visible part in pixels from the clip's left edge. */
  from: number;
  to: number;
}

function Filmstrip({ clip, asset, scale, height, from, to }: ContentProps & { asset: MediaAsset }) {
  const first = asset.thumbnails[0];
  if (!first) return null;
  const tileWidth = Math.max(16, (height * first.width) / first.height);
  const tiles = [];
  for (let index = Math.floor(from / tileWidth); index * tileWidth < to; index += 1) {
    const local = ((index + 0.5) * tileWidth) / scale;
    const source = isTimedClip(clip) ? sourceTimeAt(clip, Math.min(local, clip.duration)) : 0;
    const position = Math.round((source / Math.max(asset.duration, 0.01)) * asset.thumbnails.length - 0.5);
    const thumbnail = asset.thumbnails[Math.min(asset.thumbnails.length - 1, Math.max(0, position))];
    if (!thumbnail) continue;
    tiles.push(
      <img
        key={index}
        src={thumbnail.objectUrl}
        alt=""
        draggable={false}
        className="pointer-events-none absolute top-0 h-full max-w-none object-cover"
        style={{ left: index * tileWidth, width: tileWidth }}
      />,
    );
  }
  return <>{tiles}</>;
}

function Waveform({
  clip,
  peaks,
  duration,
  scale,
  height,
  from,
  to,
}: ContentProps & { clip: TimedClip; peaks: Float32Array; duration: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const width = Math.max(1, Math.ceil(to - from));
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    canvas.width = width;
    canvas.height = height;
    context.fillStyle = clip.muted ? '#52525b' : '#00E5C3';
    const perSecond = peaks.length / duration;
    for (let x = 0; x < width; x += 2) {
      const a = sourceTimeAt(clip, (from + x) / scale) * perSecond;
      const b = sourceTimeAt(clip, (from + x + 2) / scale) * perSecond;
      const start = Math.max(0, Math.floor(Math.min(a, b)));
      const end = Math.min(peaks.length, Math.max(start + 1, Math.ceil(Math.max(a, b))));
      let peak = 0;
      for (let i = start; i < end; i += 1) peak = Math.max(peak, peaks[i]!);
      const bar = Math.max(1, Math.min(1, peak * clip.volume) * height * 0.9);
      context.fillRect(x, (height - bar) / 2, 1.4, bar);
    }
  }, [clip, peaks, duration, scale, height, from, width]);
  return (
    <canvas ref={ref} className="pointer-events-none absolute top-0" style={{ left: from, width, height }} />
  );
}

export const ClipContent = memo(function ClipContent(props: ContentProps) {
  const { clip, height } = props;
  const assetId = 'assetId' in clip ? clip.assetId : null;
  const asset = useProjectStore((state) =>
    state.project.mediaAssets.find((candidate) => candidate.id === assetId),
  );
  const hasPicture = clip.type === 'video' || clip.type === 'image';
  return (
    <>
      {asset && hasPicture && <Filmstrip {...props} asset={asset} />}
      {asset?.waveformPeaks && clip.type === 'audio' && (
        <Waveform
          {...props}
          clip={clip}
          peaks={asset.waveformPeaks}
          duration={asset.duration}
          height={height}
        />
      )}
      <span className="pointer-events-none sticky left-0 inline-block max-w-full truncate bg-black/55 px-1.5 text-[11px] leading-4 text-white">
        {asset && !asset.objectUrl ? '⚠ ' : ''}
        {clip.type === 'text' ? clip.text : clip.name}
      </span>
    </>
  );
});
