/**
 * Photography slots. Replace the files in public/editorial, or edit these
 * paths, responsive widths, dimensions and alternative text together.
 * Product photos remain managed by the existing catalogue/admin upload flow.
 */
export const editorialPhotos = {
  pantry: {
    src: '/editorial/heritage-pickle-1280.webp',
    srcSet: '/editorial/heritage-pickle-640.webp 640w, /editorial/heritage-pickle-1280.webp 1280w, /editorial/heritage-pickle-1536.webp 1536w',
    width: 1536, height: 1024,
    alt: 'Mango pickle in a traditional ceramic bharani with curry leaves and spices in warm window light',
  },
  kitchen: {
    src: '/editorial/heritage-kitchen-1280.webp',
    srcSet: '/editorial/heritage-kitchen-640.webp 640w, /editorial/heritage-kitchen-1280.webp 1280w',
    width: 1280, height: 853,
    alt: 'Mangoes, curry leaves and pickle spices being prepared on a wooden kitchen table',
  },
} as const;
export type EditorialPhotoKey = keyof typeof editorialPhotos;
