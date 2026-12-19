import { LoadingImage, type LoadingImageProps } from './loading-image';
import { editorialPhotos, type EditorialPhotoKey } from '@/lib/editorial-photos';

/** One source of truth for editorial photography. These are not catalogue photos. */
export function EditorialPhoto({ photo, ...props }: { photo: EditorialPhotoKey } &
  Omit<LoadingImageProps, 'src' | 'srcSet' | 'width' | 'height' | 'alt'>) {
  const image = editorialPhotos[photo];
  return <LoadingImage {...image} {...props} fit={props.fit ?? 'cover'} />;
}
