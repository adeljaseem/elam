import { CommunityVideo } from '@/components/community/video';
import { LoadingImage } from '@/components/loading-image';
import type { Photo } from '@/lib/community/content';

export function CommunityMedia({ media, preview = false, eager = false }: {
  media: Photo; preview?: boolean; eager?: boolean;
}) {
  if (media.media_kind === 'video') {
    return <CommunityVideo key={media.id} media={media} preview={preview} />;
  }
  const url = '/api/community/photo/' + media.id;
  const thumb = Math.max(1, Math.round(media.width * Math.min(1, 600 / Math.max(media.width, media.height))));
  return <LoadingImage
    frameClassName="community-media-frame" frameStyle={{ maxWidth: 'none' }}
    src={url + '?size=small' + (preview ? '&preview=1' : '')}
    srcSet={!preview && thumb < media.width ? url + '?size=small ' + thumb + 'w, ' + url + ' ' + media.width + 'w' : undefined}
    sizes="(max-width: 600px) 94vw, (max-width: 840px) 47vw, 390px"
    alt={media.alt} width={media.width} height={media.height}
    loading={eager ? 'eager' : 'lazy'} decoding="async"
  />;
}
